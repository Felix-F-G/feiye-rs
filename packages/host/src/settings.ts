/**
 * 应用设置（M0-6 起：侧栏宽度与折叠态；M0-8 扩主题/自动保存/字号；M1-250 扩外观）。
 *
 * 纯函数 + 可注入后端：解析/校验/合并只在这一份，渲染层（localStorage 或 main
 * 进程文件经 IPC）和浏览器预览包共用，不许两边各写一套校验。
 *
 * 校验口径：**坏数据不许抛**。设置读不出来就用默认值——一次设置丢失不该让编辑器起不来。
 * 版本号不认识时整份退回默认值；认识的旧版本（v1、v2）按 `migrate` 升级，不猜别的格式
 * （v2→v3 只迁正文默认字号，见 `SETTINGS_VERSION`）。
 */

import { normalizeRecentFiles } from './recent-files'

export interface SidebarSettings {
  /** CSS px，已夹在 [MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH]。 */
  readonly width: number
  readonly collapsed: boolean
}

/** 主题模式（M0-8）：`system` 跟随操作系统的 `prefers-color-scheme`。 */
export type ThemeMode = 'light' | 'dark' | 'system'

/**
 * 外观（形状轴，M1-250）：两套皮的尺寸口径跟这个键走（外壳四栏高、标签条高、
 * 按皮默认侧栏宽）。与 `apps/desktop/src/shared/shell.ts` 的 `ShellStyle` 同名同义，
 * 但两处各持字面量、**不互相 import**：host 是纯 TS 包，不依赖 desktop 的构建面。
 */
export type ShellStyle = 'settings' | 'outlook' | 'mac'

/** 缺键/坏值时的外观：outlook 是 1.4 之前的形状，旧文件读回来保持原样。 */
export const DEFAULT_SHELL_STYLE: ShellStyle = 'outlook'

/**
 * R7-6 2.1.0：按平台取默认外观——mac 落 `mac` 风格（浅灰侧栏+白内容+细边+圆角），
 * Windows 仍 `outlook`（平铺风，逐值不变）。`platform` 只认 `darwin`。
 */
export function defaultStyleFor(platform: string = 'win32'): ShellStyle {
  return platform === 'darwin' ? 'mac' : DEFAULT_SHELL_STYLE
}

/** 未知值不抛、退回默认外观；坏值「该告警」由 `partial` 另报（与 `normalizeThemeMode` 同口径）。 */
export function normalizeStyle(value: unknown): ShellStyle {
  return value === 'settings' || value === 'outlook' || value === 'mac' ? value : DEFAULT_SHELL_STYLE
}

/**
 * 按皮的默认侧栏宽（M1-250，两值都在 spec §2.5 的 [200, 560] 硬约束之内）。
 * settings 皮版心窄、侧栏也窄一档（280）；outlook 皮取 300（1.4 新装默认）；mac 皮 260。
 */
export const SIDEBAR_DEFAULT_WIDTHS: Readonly<Record<ShellStyle, number>> = {
  settings: 280,
  outlook: 300,
  mac: 260,
}

/**
 * mac 一套的默认侧栏宽（m1-299，spec 1.11.0 §2.2 ⑥ ⑤ 项）：240。
 *
 * 两套皮在 mac 上同值——去白卡后版式只剩一条竖线，侧栏没有「窄一档」的理由。
 * win 侧仍读 `SIDEBAR_DEFAULT_WIDTHS`，逐值不变。
 */
export const SIDEBAR_DEFAULT_WIDTHS_MAC: Readonly<Record<ShellStyle, number>> = {
  settings: 240,
  outlook: 240,
  mac: 240,
}

/**
 * 侧栏默认宽的平台轴（m1-299）：`platform` 收 `process.platform` 原值，只认 `darwin`，
 * 缺省 `win32`（容器是 Linux，不许按 `process.platform` 猜）。
 */
export function sidebarDefaultWidthFor(
  style: ShellStyle,
  platform: string = 'win32',
): number {
  return platform === 'darwin' ? SIDEBAR_DEFAULT_WIDTHS_MAC[style] : SIDEBAR_DEFAULT_WIDTHS[style]
}

export interface AutosaveSettings {
  readonly enabled: boolean
  /** 键入停止多久后写盘，已夹在 [MIN_AUTOSAVE_INTERVAL_MS, MAX_AUTOSAVE_INTERVAL_MS]。 */
  readonly intervalMs: number
}

export interface EditorSettings {
  /** 编辑器正文字号（CSS px），已夹在 [MIN_EDITOR_FONT_SIZE, MAX_EDITOR_FONT_SIZE]。 */
  readonly fontSize: number
  /**
   * M1-86 专注模式：只高亮光标所在段落，其余段落淡化。
   *
   * 为什么加在 v2 里不升版本号：新键有确定默认值（`false`），缺键即默认，
   * 旧 v2 文件读回来语义无损；当时升版本只会触发一次无必要的迁移（当时的
   * `migrate` 只处理 v1→v2 的侧栏口径）。版本号后来因 M1-231 的字号迁移升到 v3，
   * 本键仍不参与迁移：缺键取默认，不是坏数据。
   */
  readonly focusMode: boolean
  /**
   * M1-87 打字机模式：光标所在行恒定保持在视口垂直居中附近，视图跟随滚动。
   *
   * 与 `focusMode` 同一条理由，加在 v2 里不升版本号：新键有确定默认值（`false`），
   * 缺键即默认，旧 v2 文件读回来语义无损；当时升 v3 会把「v2 无此键」这种零迁移内容的
   * 路径强加给合法文件。（v3 后来由 M1-231 的字号迁移带来，本键仍然不参与迁移。）
   */
  readonly typewriterMode: boolean
  /**
   * M1-261 光标行淡底色：光标所在行铺一层很淡的底色（编辑器核心侧
   * `activeLineHighlight` 扩展，装饰由 CM6 原生 `highlightActiveLine()` 供给）。
   *
   * 与 `focusMode`／`typewriterMode` 同一条理由：新键有确定默认值，缺键即默认，
   * 不升 `SETTINGS_VERSION`、不参与迁移。**默认 `true`**（与上面两个模式不同）——
   * 本票来由就是「光标所在行要看得见」，默认关等于没做；真机若偏好关档，
   * 改默认常量一行即可。
   */
  readonly activeLineHighlight: boolean
  /**
   * R7-6 2.1.0：正文字体（CSS font-family 串）；空串＝用主题默认（`--md-font-family`）。
   * 与 `fontSize` 同口径：缺键默认空串，不升 SETTINGS_VERSION。
   */
  readonly fontFamily: string
  /** R7-6 2.1.0：代码字体（CSS font-family 串）；空串＝用主题默认（`--md-mono-font-family`）。 */
  readonly codeFontFamily: string
}

/** R7-6 2.1.0：字体-family 最大长度（防手改进超长串）。 */
export const MAX_FONT_FAMILY_LENGTH = 200

/** 归一字体-family 串：trim、限长、去掉 `;{}` 等会破 CSS 的字符；空→空串。 */
export function normalizeFontFamily(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value
    .replace(/[;{}<>]/g, '')
    .trim()
    .slice(0, MAX_FONT_FAMILY_LENGTH)
}

/**
 * 上次确认的对话框目录（M1-258）：两条**独立**记录，各自对应一处对话框。
 *
 * 与 `recentFiles` 同层、同 normalize／patch 通道，加在 v3 里不升版本号（缺键＝
 * `{}`＝没有记录，退回系统默认目录）。这里只存目录**字符串**，不保证它还存在——
 * 可用性检查在 main 弹对话框前做（`existingDirectory`），解析期不碰盘。
 */
export interface LastOpenDirs {
  /** 「打开 Markdown」对话框：上次确认时，所选文件所在的**父目录**。 */
  readonly file?: string
  /** 「选择文件夹」对话框：上次确认的目录**本身**。 */
  readonly workspace?: string
}

export interface WorkspaceSettings {
  readonly version: 3
  /** 外观（形状轴，M1-250）：决定外壳尺寸与按皮默认侧栏宽；缺键＝`DEFAULT_SHELL_STYLE`。 */
  readonly style: ShellStyle
  readonly sidebar: SidebarSettings
  readonly theme: ThemeMode
  readonly autosave: AutosaveSettings
  readonly editor: EditorSettings
  /**
   * M1-157「最近打开」：文件路径，头部＝最近一次，上限 `RECENT_FILES_LIMIT`。
   *
   * 与 `focusMode`／`typewriterMode` 同一条理由，加在 v2 里不升版本号：新键有确定
   * 默认值（`[]`），缺键即默认，旧 v2 文件读回来语义无损；当时升 v3 只会让所有合法
   * 文件被迫走一遍零内容迁移。（v3 后来由 M1-231 的字号迁移带来，本键仍然不参与迁移。）
   *
   * 失效路径（文件被删/改名）**不在解析期剔除**：解析是纯函数、不碰盘，剔除发生在
   * main 进程打开时（弹「文件不存在，已从最近打开移除」后写回设置）。
   */
  readonly recentFiles: readonly string[]
  /**
   * R7-6 2.1.0 护眼模式：true＝暖纸配色（亮/暗各一套暖色 token，见 themes 的
   * `html[data-eye-care]` 段）；导出 HTML/PDF 仍按亮/暗（不把 PDF 发黄）。缺键默认 false。
   */
  readonly eyeCare: boolean
  /**
   * M1-258「记住上次位置」：两处对话框各自的起始目录。缺键＝`{}`＝无记录。
   *
   * 只在用户**确认**对话框后写回；取消不记。同样不参与版本迁移、不升版本号。
   */
  readonly lastOpenDirs: LastOpenDirs
}

/**
 * 设置格式版本。v3（M1-231）：正文默认字号 15→16，并做 v2→v3 迁移。
 *
 * v2 的 `editor.fontSize` 默认值是 15，但 15 从没对正文生效过——正文一直读主题的
 * `--md-font-size`（16px），设置只改 `.cm-editor` 外壳（M0-8）。M1-231 把设置接到正文
 * 之后，不迁移老文件的话，升过级的装机正文会从 16 掉到 15、版心 640→600。所以 v2 文件
 * 里的 15 一律按 16 读（只读不改写别的字段）；v3 起 15 是合法选择，不再迁移、不回写。
 */
export const SETTINGS_VERSION = 3

export const MIN_SIDEBAR_WIDTH = 200
export const MAX_SIDEBAR_WIDTH = 560
/**
 * 历史默认侧栏宽（1.3 及更早）。**1.4 起没有取值路径**：默认宽按外观取
 * （`SIDEBAR_DEFAULT_WIDTHS`），越界与非有限值也按当皮默认收口。
 * 保留导出只为兼容既有引用，新代码不要拿它当默认值。
 */
export const DEFAULT_SIDEBAR_WIDTH = 260

export const MIN_EDITOR_FONT_SIZE = 12
export const MAX_EDITOR_FONT_SIZE = 24
/** 正文默认字号：等于主题 `--md-font-size` 的默认值（16px），默认态视觉零变化（M1-231）。 */
export const DEFAULT_EDITOR_FONT_SIZE = 16
/** v2 文件里那个「默认」字号。它只对 `.cm-editor` 生效过，正文从来是 16px（M1-231 迁移读它）。 */
const V2_EDITOR_FONT_SIZE = 15

export const MIN_AUTOSAVE_INTERVAL_MS = 500
export const MAX_AUTOSAVE_INTERVAL_MS = 60_000
export const DEFAULT_AUTOSAVE_INTERVAL_MS = 2000

/**
 * 按外观取整套出厂设置（新装、恢复出厂、缺键兜底共用同一个源）。
 *
 * 只有外观与侧栏默认宽两处按皮不同，其余各组与 1.3 一致；侧栏默认宽再按平台分
 * （m1-299：mac 240，win 见 `SIDEBAR_DEFAULT_WIDTHS`）。
 */
export function defaultSettingsFor(
  style: ShellStyle = defaultStyleFor('win32'),
  platform: string = 'win32',
): WorkspaceSettings {
  return {
    version: SETTINGS_VERSION,
    style,
    sidebar: { width: sidebarDefaultWidthFor(style, platform), collapsed: false },
    theme: 'system',
    autosave: { enabled: true, intervalMs: DEFAULT_AUTOSAVE_INTERVAL_MS },
    editor: {
      fontSize: DEFAULT_EDITOR_FONT_SIZE,
      focusMode: false,
      typewriterMode: false,
      // M1-261：默认开（票面定案），关档只是把装饰卸载，不改任何 token 值。
      activeLineHighlight: true,
      fontFamily: '',
      codeFontFamily: '',
    },
    recentFiles: [],
    eyeCare: false,
    lastOpenDirs: {},
  }
}

/**
 * 出厂默认设置＝outlook 外观的实例（D-113②：常量保留，另配 `defaultSettingsFor`）。
 *
 * 为什么不用纯工厂：仓库里有几十处 `DEFAULT_SETTINGS.xxx` 属性访问（含 `toEqual` 断言），
 * 工厂化要把它们连根翻一遍、收益为零。按皮取默认走 `defaultSettingsFor(style)`。
 */
export const DEFAULT_SETTINGS: WorkspaceSettings = defaultSettingsFor(DEFAULT_SHELL_STYLE)

/**
 * 侧栏宽度归一：取整 + 夹范围；非有限值退回**该皮、该平台**默认宽度（拖拽/手改配置都可能给出垃圾）。
 */
export function clampSidebarWidth(
  value: number,
  style: ShellStyle = DEFAULT_SHELL_STYLE,
  platform: string = 'win32',
): number {
  if (!Number.isFinite(value)) return sidebarDefaultWidthFor(style, platform)
  return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.round(value)))
}

export function clampEditorFontSize(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_EDITOR_FONT_SIZE
  return Math.min(MAX_EDITOR_FONT_SIZE, Math.max(MIN_EDITOR_FONT_SIZE, Math.round(value)))
}

export function clampAutosaveInterval(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_AUTOSAVE_INTERVAL_MS
  return Math.min(MAX_AUTOSAVE_INTERVAL_MS, Math.max(MIN_AUTOSAVE_INTERVAL_MS, Math.round(value)))
}

export function normalizeThemeMode(value: unknown): ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 「字符串数组」= 数组且每项都是字符串（空数组合法，`[]` 就是默认值）。 */
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

/** 一条目录记录的有效值：非字符串、空串、纯空白都＝「没记录」。 */
function usableDir(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

function dirsFrom(file: string | undefined, workspace: string | undefined): LastOpenDirs {
  return {
    ...(file === undefined ? {} : { file }),
    ...(workspace === undefined ? {} : { workspace }),
  }
}

/**
 * 归一「上次目录」（M1-258）：不是对象 → `{}`；栏里空白串／非字符串 → 丢掉该栏。
 * 两栏都空 → `{}`（等价于没有记录，对话框退回系统默认）。
 */
function normalizeLastOpenDirs(value: unknown): LastOpenDirs {
  if (!isRecord(value)) return {}
  return dirsFrom(usableDir(value['file']), usableDir(value['workspace']))
}

/** patch 的按栏合并：**只改 patch 里出现的栏**；出现且为空值＝清掉该栏。 */
function mergeLastOpenDirs(current: LastOpenDirs, patch: LastOpenDirs | undefined): LastOpenDirs {
  if (!patch) return current
  return dirsFrom(
    'file' in patch ? usableDir(patch.file) : current.file,
    'workspace' in patch ? usableDir(patch.workspace) : current.workspace,
  )
}

function parseSidebar(
  value: unknown,
  style: ShellStyle,
  platform: string = 'win32',
): SidebarSettings {
  const defaults = defaultSettingsFor(style, platform).sidebar
  if (!isRecord(value)) return defaults
  return {
    width:
      typeof value['width'] === 'number'
        ? clampSidebarWidth(value['width'], style, platform)
        : defaults.width,
    collapsed: typeof value['collapsed'] === 'boolean' ? value['collapsed'] : defaults.collapsed,
  }
}

function parseAutosave(value: unknown): AutosaveSettings {
  if (!isRecord(value)) return DEFAULT_SETTINGS.autosave
  return {
    enabled:
      typeof value['enabled'] === 'boolean' ? value['enabled'] : DEFAULT_SETTINGS.autosave.enabled,
    intervalMs:
      typeof value['intervalMs'] === 'number'
        ? clampAutosaveInterval(value['intervalMs'])
        : DEFAULT_SETTINGS.autosave.intervalMs,
  }
}

function parseEditor(value: unknown): EditorSettings {
  if (!isRecord(value)) return DEFAULT_SETTINGS.editor
  return {
    fontSize:
      typeof value['fontSize'] === 'number'
        ? clampEditorFontSize(value['fontSize'])
        : DEFAULT_SETTINGS.editor.fontSize,
    focusMode:
      typeof value['focusMode'] === 'boolean'
        ? value['focusMode']
        : DEFAULT_SETTINGS.editor.focusMode,
    typewriterMode:
      typeof value['typewriterMode'] === 'boolean'
        ? value['typewriterMode']
        : DEFAULT_SETTINGS.editor.typewriterMode,
    // M1-261：缺键取默认 `true`（旧文件不带这个键是正常路径，不报 partial）。
    activeLineHighlight:
      typeof value['activeLineHighlight'] === 'boolean'
        ? value['activeLineHighlight']
        : DEFAULT_SETTINGS.editor.activeLineHighlight,
    fontFamily:
      typeof value['fontFamily'] === 'string'
        ? normalizeFontFamily(value['fontFamily'])
        : DEFAULT_SETTINGS.editor.fontFamily,
    codeFontFamily:
      typeof value['codeFontFamily'] === 'string'
        ? normalizeFontFamily(value['codeFontFamily'])
        : DEFAULT_SETTINGS.editor.codeFontFamily,
  }
}

/**
 * 读设置时到底发生了什么。`empty` 是首次启动，`migrated` 是旧版本升级，
 * `corrupt`/`unsupported-version` 是「该告警」的两种；`partial` 是文件合法但个别字段被手改坏。
 */
export type SettingsProblem = 'ok' | 'empty' | 'corrupt' | 'unsupported-version' | 'migrated' | 'partial'

export interface SettingsReport {
  readonly settings: WorkspaceSettings
  readonly problem: SettingsProblem
}

/** 按当前格式构造设置对象：逐项兜底，坏字段落默认值（`platform` 只影响侧栏默认宽）。 */
function buildSettings(
  value: Record<string, unknown>,
  platform: string = 'win32',
): WorkspaceSettings {
  // R7-6 2.1.0：缺 `style` 键时按平台取默认（mac→mac 风格、win→outlook）；有键照 normalizeStyle。
  const style =
    'style' in value ? normalizeStyle(value['style']) : defaultStyleFor(platform)
  return {
    version: SETTINGS_VERSION,
    style,
    sidebar: parseSidebar(value['sidebar'], style, platform),
    theme: normalizeThemeMode(value['theme']),
    autosave: parseAutosave(value['autosave']),
    editor: parseEditor(value['editor']),
    recentFiles: normalizeRecentFiles(value['recentFiles']),
    eyeCare: typeof value['eyeCare'] === 'boolean' ? value['eyeCare'] : DEFAULT_SETTINGS.eyeCare,
    lastOpenDirs: normalizeLastOpenDirs(value['lastOpenDirs']),
  }
}

/**
 * 逐项兜底过的文件要能被识别成 `partial`：字段在但类型不对，说明被人手改过。
 *
 * 缺键**不算**坏数据：旧文件本来就没这个键，缺键取默认值是正常路径——把它报成
 * `partial` 等于让用户看到假告警（M1-86 的 focusMode 起就按这条口径）。
 */
function hasHandEditedFields(value: Record<string, unknown>): boolean {
  const editorRaw = value['editor']
  const focusModeBad =
    isRecord(editorRaw) && 'focusMode' in editorRaw && typeof editorRaw['focusMode'] !== 'boolean'
  const typewriterModeBad =
    isRecord(editorRaw) &&
    'typewriterMode' in editorRaw &&
    typeof editorRaw['typewriterMode'] !== 'boolean'
  // M1-261：同 focusMode／typewriterMode 口径——缺键取默认（`true`）是正常路径。
  const activeLineHighlightBad =
    isRecord(editorRaw) &&
    'activeLineHighlight' in editorRaw &&
    typeof editorRaw['activeLineHighlight'] !== 'boolean'
  // 与 focusMode 同口径：键在场且不是「字符串数组」才算被手改坏；缺键＝默认 `[]`，不报 partial。
  const recentFilesBad = 'recentFiles' in value && !isStringArray(value['recentFiles'])
  // 与 recentFiles 同口径：键在场才判；缺键＝`{}`（无记录）是正常路径。
  // 栏里出现非字符串才算手改坏——空白串只是「没记录」，归一里丢掉即可。
  const dirsRaw = value['lastOpenDirs']
  const lastOpenDirsBad =
    'lastOpenDirs' in value &&
    (!isRecord(dirsRaw) ||
      ('file' in dirsRaw && typeof dirsRaw['file'] !== 'string') ||
      ('workspace' in dirsRaw && typeof dirsRaw['workspace'] !== 'string'))
  // 外观键（M1-250）：**必须**先判「键在场」——1.3 及更早落盘的文件没有这个键，
  // 缺键＝默认 outlook（正常路径），把它报成 partial 等于给老用户一个假告警。
  const styleBad = 'style' in value && normalizeStyle(value['style']) !== value['style']
  const fontFamilyBad =
    isRecord(editorRaw) && 'fontFamily' in editorRaw && typeof editorRaw['fontFamily'] !== 'string'
  const codeFontFamilyBad =
    isRecord(editorRaw) &&
    'codeFontFamily' in editorRaw &&
    typeof editorRaw['codeFontFamily'] !== 'string'
  const eyeCareBad = 'eyeCare' in value && typeof value['eyeCare'] !== 'boolean'
  return (
    !isRecord(value['sidebar']) ||
    !isRecord(value['autosave']) ||
    !isRecord(value['editor']) ||
    normalizeThemeMode(value['theme']) !== value['theme'] ||
    typeof value['autosave']?.['enabled'] !== 'boolean' ||
    typeof value['autosave']?.['intervalMs'] !== 'number' ||
    typeof value['editor']?.['fontSize'] !== 'number' ||
    focusModeBad ||
    typewriterModeBad ||
    activeLineHighlightBad ||
    fontFamilyBad ||
    codeFontFamilyBad ||
    eyeCareBad ||
    recentFilesBad ||
    lastOpenDirsBad ||
    styleBad
  )
}

/**
 * **全程不抛**：任何读不懂的输入都变成「默认值 + 原因」。
 *
 * `platform`（m1-299）只影响「侧栏默认宽」与坏值的兜底值：mac 新装 240、win 300。
 * 缺省 `win32`——既有调用点与单测不改也逐值不变；main 进程显式传 `process.platform`。
 */
export function parseSettingsReport(
  raw: string | null | undefined,
  platform: string = 'win32',
): SettingsReport {
  const fallback = defaultSettingsFor(defaultStyleFor(platform), platform)
  if (!raw) return { settings: fallback, problem: 'empty' }

  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return { settings: fallback, problem: 'corrupt' }
  }
  if (!isRecord(value)) return { settings: fallback, problem: 'corrupt' }

  const version = value['version']
  if (version === 1) {
    // v1 只有侧栏：升级后新增项取默认值，侧栏原样保留（外观键从没有过，按默认皮兜底）
    const style = 'style' in value ? normalizeStyle(value['style']) : defaultStyleFor(platform)
    return {
      settings: {
        ...defaultSettingsFor(style, platform),
        sidebar: parseSidebar(value['sidebar'], style, platform),
      },
      problem: 'migrated',
    }
  }
  if (version === 2) {
    // v2→v3（M1-231）：只把旧的正文默认字号 15 读成 16，其余字段原样保留。
    // `partial` 优先于 `migrated`：字段被手改坏是可操作信息，不能埋进「旧版升级」那一笔里。
    const parsed = buildSettings(value, platform)
    return {
      settings: {
        ...parsed,
        editor: {
          ...parsed.editor,
          fontSize:
            parsed.editor.fontSize === V2_EDITOR_FONT_SIZE
              ? DEFAULT_EDITOR_FONT_SIZE
              : parsed.editor.fontSize,
        },
      },
      problem: hasHandEditedFields(value) ? 'partial' : 'migrated',
    }
  }
  if (version !== SETTINGS_VERSION) {
    return { settings: fallback, problem: 'unsupported-version' }
  }

  return {
    settings: buildSettings(value, platform),
    problem: hasHandEditedFields(value) ? 'partial' : 'ok',
  }
}

/** 读设置：任何解析失败都返回默认值（**不抛**），部分字段坏则只兜底那一项。 */
export function parseSettings(
  raw: string | null | undefined,
  platform: string = 'win32',
): WorkspaceSettings {
  return parseSettingsReport(raw, platform).settings
}

export function serializeSettings(settings: WorkspaceSettings): string {
  return JSON.stringify(settings)
}

/** 设置的落地位置：渲染层用 localStorage，main 进程用 userData 文件。同步接口，够小。 */
export interface SettingsBackend {
  read(): string | null
  write(value: string): void
}

export interface SettingsPatch {
  /** 外观（形状轴，M1-250）：切皮只动这一个键，不动已有的侧栏宽。 */
  readonly style?: ShellStyle
  /** R7-6 2.1.0：护眼模式开关。 */
  readonly eyeCare?: boolean
  readonly sidebar?: Partial<SidebarSettings>
  readonly theme?: ThemeMode
  readonly autosave?: Partial<AutosaveSettings>
  readonly editor?: Partial<EditorSettings>
  /** 整份替换（最近打开是列表语义，不做「加一条」的增量 patch——加法在 host 纯函数里）。 */
  readonly recentFiles?: readonly string[]
  /**
   * 按栏合并（M1-258）：只改出现的栏；出现且为空值（空白串）＝清掉该栏，下次退回系统默认。
   */
  readonly lastOpenDirs?: LastOpenDirs
}

export interface SettingsStore {
  /** 当前值（不可变对象，引用变化 = 内容变化）。 */
  get(): WorkspaceSettings
  /** 合并 patch、写后端、通知订阅者；写失败只吞掉（设置丢一次不该让编辑器崩）。 */
  update(patch: SettingsPatch): WorkspaceSettings
  /**
   * 收下别处（另一个窗口 / main 进程广播）推来的整份设置：更新内存并通知订阅者，
   * **不回写后端**（否则两个窗口会互相 ping-pong）。坏数据忽略，返回当前值。
   */
  applyExternal(serialized: string): WorkspaceSettings
  subscribe(listener: (settings: WorkspaceSettings) => void): () => void
}

function mergeSettings(
  current: WorkspaceSettings,
  patch: SettingsPatch,
  platform: string = 'win32',
): WorkspaceSettings {
  // 先定外观、再夹宽度（M1-250）：切皮不带 width 时必须沿用**当前宽度**，
  // 不能被新皮的默认宽顶掉（顺序反了就成了「一切皮侧栏跳回默认」）。
  const style = patch.style ? normalizeStyle(patch.style) : current.style
  return {
    version: SETTINGS_VERSION,
    style,
    sidebar: {
      width: clampSidebarWidth(patch.sidebar?.width ?? current.sidebar.width, style, platform),
      collapsed: patch.sidebar?.collapsed ?? current.sidebar.collapsed,
    },
    theme: patch.theme ? normalizeThemeMode(patch.theme) : current.theme,
    autosave: {
      enabled: patch.autosave?.enabled ?? current.autosave.enabled,
      intervalMs: clampAutosaveInterval(patch.autosave?.intervalMs ?? current.autosave.intervalMs),
    },
    editor: {
      fontSize: clampEditorFontSize(patch.editor?.fontSize ?? current.editor.fontSize),
      focusMode: patch.editor?.focusMode ?? current.editor.focusMode,
      typewriterMode: patch.editor?.typewriterMode ?? current.editor.typewriterMode,
      activeLineHighlight: patch.editor?.activeLineHighlight ?? current.editor.activeLineHighlight,
      fontFamily:
        patch.editor?.fontFamily === undefined
          ? current.editor.fontFamily
          : normalizeFontFamily(patch.editor.fontFamily),
      codeFontFamily:
        patch.editor?.codeFontFamily === undefined
          ? current.editor.codeFontFamily
          : normalizeFontFamily(patch.editor.codeFontFamily),
    },
    recentFiles: patch.recentFiles ? normalizeRecentFiles(patch.recentFiles) : current.recentFiles,
    eyeCare: patch.eyeCare ?? current.eyeCare,
    lastOpenDirs: mergeLastOpenDirs(current.lastOpenDirs, patch.lastOpenDirs),
  }
}

/** `createSettingsStore` 的可选项（m1-299 加平台轴）。 */
export interface SettingsStoreOptions {
  /** `process.platform` 原值，只影响侧栏默认宽与坏值兜底；缺省 `win32`。 */
  readonly platform?: string
}

/**
 * @param backend 读写原语；`createSettingsStore` 只在创建时读一次，之后自己持有内存值。
 * @param options `platform`（m1-299）：main 进程传 `process.platform`，渲染层 localStorage
 *   腿不传即 win32（浏览器预览／e2e 浏览器腿就是这个形态）。
 */
export function createSettingsStore(
  backend: SettingsBackend,
  options: SettingsStoreOptions = {},
): SettingsStore {
  const platform = options.platform ?? 'win32'
  let current = parseSettings(backend.read(), platform)
  const listeners = new Set<(settings: WorkspaceSettings) => void>()

  function notify(): void {
    for (const listener of listeners) listener(current)
  }

  return {
    get(): WorkspaceSettings {
      return current
    },

    update(patch: SettingsPatch): WorkspaceSettings {
      current = mergeSettings(current, patch, platform)
      try {
        backend.write(serializeSettings(current))
      } catch {
        // 隐私模式 / 配额满 / 磁盘只读：值仍留在内存里，本次会话照常生效
      }
      notify()
      return current
    },

    applyExternal(serialized: string): WorkspaceSettings {
      const { settings, problem } = parseSettingsReport(serialized, platform)
      // empty/corrupt/unsupported 一律不采信：不拿垃圾覆盖当前好设置
      if (problem !== 'ok' && problem !== 'partial' && problem !== 'migrated') return current
      current = settings
      notify()
      return current
    },

    subscribe(listener: (settings: WorkspaceSettings) => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
