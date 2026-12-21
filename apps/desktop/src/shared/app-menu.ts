/**
 * 应用菜单的**唯一模型**（M1-157 单入口应用菜单）。
 *
 * 为什么要有这一层：口味要求（票面验收①）是「菜单项↔快捷键↔现有功能三列对账表，一项不缺」。
 * 只要原生菜单（主进程 `menu-template.ts`）与顶栏下拉（渲染层）各自维护一份清单，
 * 这张表就永远对不准——两处漂移没人看得出来。所以菜单的**分组、顺序、文案、快捷键、
 * 勾选态、启用态**全部只在本文件定义一次：
 *   - 主进程把模型映射成 `MenuItemConstructorOptions`（原生菜单→快捷键仍然生效）；
 *   - 渲染层把同一个模型渲染成顶栏下拉面板（单入口按钮）；
 *   - 单测直接拿模型做对账表断言，不需要 Electron 运行时。
 *
 * 本文件**纯数据、零运行时依赖**（只 import 同目录的 `product.ts` 显示名常量，不 import
 * electron、不碰 DOM），两条腿都能直接吃。
 *
 * 动作执行仍归主进程：每个命令有稳定 `id`，渲染层只把 id 发回来，主进程按同一张
 * 分派表执行——下拉点「撤销」和按 Ctrl+Z 走到的是同一处逻辑，不出现两套实现。
 * role 类命令（撤销/剪切/缩放…）的键位由 Electron role 默认提供，模型里
 * `acceleratorSource: 'role-default'` 如实标注，不自造键位字符串。
 */

import {
  EDITOR_COMMAND_LABELS,
  EDITOR_MENU_GROUPS,
  type EditorCommandId,
  type EditorCommandMenuGroup,
} from './editor-command-menu'
import { PRODUCT_DISPLAY_NAME } from './product'

/** 菜单命令的稳定 id（对账表、IPC、测试都按它对齐，不许改名）。 */
export type AppMenuCommandId =
  | 'file.open'
  | 'file.save'
  | 'file.save-as'
  | 'file.export-html'
  | 'file.export-pdf'
  | 'file.settings'
  | 'file.quit'
  | 'edit.undo'
  | 'edit.redo'
  | 'edit.cut'
  | 'edit.copy'
  | 'edit.paste'
  | 'edit.select-all'
  | 'edit.search-workspace'
  | 'view.source-mode'
  | 'view.focus-mode'
  | 'view.typewriter-mode'
  | 'view.zoom-reset'
  | 'view.zoom-in'
  | 'view.zoom-out'
  | 'view.reload'
  | 'view.devtools'
  | 'view.toggle-fullscreen'
  | 'help.about'
  | 'recent.clear'
  /**
   * m1-306：mac 原生菜单补的三条渲染层开关。id 是新造的（语义与本机键位/面板同一件
   * 事，不是编辑器命令），点击一律只把意图推回渲染层，主进程不自己记状态。
   */
  | 'view.toggle-sidebar'
  | 'view.toggle-theme'
  | 'edit.find-replace'
  /**
   * m1-306：编辑器命令（31 条）复用 `DEFAULT_COMMANDS` 的 name，不新造——原生菜单的
   * 「格式／段落／插入」三组逐条点下去，走的仍是命令栏/右键同一条 `runEditorCommand`。
   */
  | EditorCommandId

export type AppMenuGroupId = 'file' | 'edit' | 'view' | 'help' | 'format' | 'block' | 'insert'

/**
 * 快捷键来源：
 * - `explicit`＝我们自己挂的 accelerator（模型里给出字符串，原生菜单逐字照挂）；
 * - `role-default`＝Electron role 自带默认键位（撤销/剪贴板/缩放/重载…），
 *   模型不写字符串——自造一个 guessed 值会让对账表变成虚构契约。
 */
export type AppMenuAcceleratorSource = 'explicit' | 'role-default' | 'renderer'

export interface AppMenuCommandEntry {
  readonly kind: 'command'
  readonly id: AppMenuCommandId
  readonly label: string
  readonly accelerator?: string
  readonly acceleratorSource: AppMenuAcceleratorSource
  /** Electron role 名（有该字段即由 role 执行，主进程不再自写回调）。 */
  readonly role?: string
  readonly enabled?: boolean
}

export interface AppMenuCheckboxEntry {
  readonly kind: 'checkbox'
  readonly id: AppMenuCommandId
  readonly label: string
  readonly checked: boolean
  /**
   * M1-240：勾选项也能自己挂键位（F11 全屏是「有勾选态的命令」，模型里既不是
   * role-default 也不是渲染层自管）。之前只有命令项带得动 accelerator，全屏项
   * 因此无处安放——加可选字段而不是另开一种 kind：勾选态与键位是同一件菜单项的两个面。
   */
  readonly accelerator?: string
  readonly acceleratorSource: AppMenuAcceleratorSource
}

export interface AppMenuSeparator {
  readonly kind: 'separator'
}

/** 最近打开的一条（路径原样保留——Windows 反斜杠路径是文件层事实，不在这里归一化）。 */
export interface AppMenuRecentEntry {
  readonly kind: 'recent'
  readonly path: string
  readonly label: string
}

export type AppMenuRecentChild = AppMenuRecentEntry | AppMenuSeparator | AppMenuCommandEntry

export interface AppMenuSubmenuEntry {
  readonly kind: 'submenu'
  readonly id: 'file.recent'
  readonly label: string
  /** 列表为空时置灰（票面硬性限制②），但仍可见——不可用与不存在要能分开看。 */
  readonly enabled: boolean
  readonly children: readonly AppMenuRecentChild[]
}

export type AppMenuEntry =
  | AppMenuCommandEntry
  | AppMenuCheckboxEntry
  | AppMenuSeparator
  | AppMenuSubmenuEntry

export interface AppMenuGroup {
  readonly id: AppMenuGroupId
  readonly label: string
  readonly entries: readonly AppMenuEntry[]
}

/**
 * 某个菜单命令在模型里申明的 Electron role（没申明＝undefined）。
 *
 * 执行侧（main 的 `menu-invoke.ts`）按它路由：有 role 的交给 `webContents`／`quit()`，
 * 没有的走 handler 分派表。**从模型走一遍拿**而不是另写一张 id→role 表——两张表
 * 就是两处漂移，而这正是本文件存在的理由。
 */
const ROLE_BY_ID = (() => {
  const roles = new Map<string, string>()
  const walk = (entries: readonly (AppMenuEntry | AppMenuRecentChild)[]): void => {
    for (const entry of entries) {
      if (entry.kind === 'submenu') walk(entry.children)
      else if (entry.kind === 'command' && entry.role !== undefined) roles.set(entry.id, entry.role)
    }
  }
  for (const group of createAppMenuModel({ focusMode: false, typewriterMode: false, recentFiles: [] })) {
    walk(group.entries)
  }
  return roles
})()

/** role 查询（Menu 命令执行侧唯一入口）。 */
export function appMenuRoleOf(id: string): string | undefined {
  return ROLE_BY_ID.get(id)
}

/**
 * 最近打开上限（票面硬性限制②，Chief #25126 定死，不许实现时自选）。
 *
 * 权威源在 `@md-studio/host` 的 `recent-files`（截断也发生在那里），这里只做再导出，
 * 免得宿主侧和菜单侧各写一个 10 日后漂移。
 */
export { RECENT_FILES_LIMIT } from '@md-studio/host'

export interface AppMenuState {
  /**
   * M1-236 源码模式。**真值只在渲染层**（App 的本地 state，不落设置——票面边界
   * 「不做跨会话模式记忆，重启回 hybrid」），所以这里可选：主进程侧的菜单镜像拿不到
   * 它，恒按 false 出；从 M1-157 起原生菜单栏不显示，可见入口只有顶栏下拉，勾选态
   * 由 App 逐帧传真值。
   */
  readonly sourceMode?: boolean
  /**
   * M1-240 全屏。**真值在窗口上**（主进程 `win.isFullScreen()`），这里只是镜像：
   * 不传＝按未全屏出（浏览器腿没有窗口，恒 false）。
   */
  readonly fullscreen?: boolean
  readonly focusMode: boolean
  readonly typewriterMode: boolean
  /** 已按最近时间倒序、已去重、已截断到上限（处置口径在 `@md-studio/host` 的纯函数里）。 */
  readonly recentFiles: readonly string[]
  /**
   * m1-296：键位列（`win`／`mac`），给「模型里要按平台出不同 accelerator」的项用
   * （目前只有全屏：win `F11`、mac `Cmd+Option+F`）。
   *
   * 为什么不在这里 import editor-core 的 `currentKeymapPlatform()`：本文件**纯数据、
   * 零运行时依赖**（本仓库硬规则），模型被主进程与渲染层两腿共用，而主进程 Node 里
   * 那个 seam 的默认值恒是 `win`。所以平台必须由调用方显式传：
   * - 渲染层：顶栏下拉传 seam 当前值（`main.tsx` 首帧前已按 preload 平台设好）；
   * - 主进程：`createMenuTemplate(..., platform)` 由 `process.platform` 换算后传入。
   * 缺省 `win`——旧调用点与既有单测（win 口径）逐字不变。
   */
  readonly keymapPlatform?: 'win' | 'mac'
}

/**
 * m1-306：把 shared 分组表的一组映射成模型里的一张菜单（mac 原生菜单用）。
 *
 * 条目一律 `acceleratorSource: 'renderer'`——键位归渲染层键位表（与命令栏、右键菜单
 * 同一条 `runEditorCommand`），菜单不挂 accelerator：既不抢键，也不会出现「菜单加速键」
 * 与「编辑器键位」两套键位。
 */
function editorMenuGroup(group: EditorCommandMenuGroup): AppMenuGroup {
  return {
    id: group.id,
    label: group.label,
    entries: group.commands.map((id) => ({
      kind: 'command',
      id,
      label: EDITOR_COMMAND_LABELS[id],
      acceleratorSource: 'renderer',
    })),
  }
}

/**
 * 菜单模型。顺序照 Chief #25108 口径六条的分组写法（下拉是新的，顺序即票面口径；
 * 原生菜单栏不再显示，键位一条未改，见票面 Notes）。
 */
export function createAppMenuModel(state: AppMenuState): readonly AppMenuGroup[] {
  // m1-306：mac 与 win 的菜单结构分流只认这一处判据（`keymapPlatform`，由调用方按
  // 同一张平台单源传入）。win 分支的条目、顺序、文案逐字不变——加平台分叉时只许
  // 往 mac 一侧加，不许动 win 已有行的位置。
  const mac = state.keymapPlatform === 'mac'
  return [
    {
      id: 'file',
      label: '文件',
      entries: [
        { kind: 'command', id: 'file.open', label: '打开…', accelerator: 'CmdOrCtrl+O', acceleratorSource: 'explicit' },
        { kind: 'command', id: 'file.save', label: '保存', accelerator: 'CmdOrCtrl+S', acceleratorSource: 'explicit' },
        {
          kind: 'command',
          id: 'file.save-as',
          label: '另存为…',
          accelerator: 'CmdOrCtrl+Shift+S',
          acceleratorSource: 'explicit',
        },
        {
          kind: 'command',
          id: 'file.export-html',
          label: '导出 HTML…',
          accelerator: 'CmdOrCtrl+Shift+E',
          acceleratorSource: 'explicit',
        },
        {
          kind: 'command',
          id: 'file.export-pdf',
          label: '导出 PDF…',
          accelerator: 'CmdOrCtrl+Shift+P',
          acceleratorSource: 'explicit',
        },
        { kind: 'separator' },
        recentFilesSubmenu(state.recentFiles),
        // m1-306：mac 上「设置…」挪进应用菜单（`Cmd+,`，见 menu-template 的 createMacAppMenu），
        // 文件菜单里不再留——同一个面板不留两个入口。win 侧位置与文案逐字不变。
        ...(mac
          ? []
          : ([{ kind: 'command', id: 'file.settings', label: '设置…', acceleratorSource: 'renderer' }] as const)),
        { kind: 'separator' },
        { kind: 'command', id: 'file.quit', label: '退出', acceleratorSource: 'role-default', role: 'quit' },
      ],
    },
    {
      id: 'edit',
      label: '编辑',
      entries: [
        { kind: 'command', id: 'edit.undo', label: '撤销', acceleratorSource: 'role-default', role: 'undo' },
        { kind: 'command', id: 'edit.redo', label: '重做', acceleratorSource: 'role-default', role: 'redo' },
        { kind: 'separator' },
        { kind: 'command', id: 'edit.cut', label: '剪切', acceleratorSource: 'role-default', role: 'cut' },
        { kind: 'command', id: 'edit.copy', label: '复制', acceleratorSource: 'role-default', role: 'copy' },
        { kind: 'command', id: 'edit.paste', label: '粘贴', acceleratorSource: 'role-default', role: 'paste' },
        // m1-306：mac 的编辑菜单补「粘贴为纯文本」（剪贴板动作归编辑菜单，不塞进格式菜单）。
        ...(mac
          ? ([
              {
                kind: 'command',
                id: 'edit.pastePlainText',
                label: EDITOR_COMMAND_LABELS['edit.pastePlainText'],
                acceleratorSource: 'renderer',
              },
              { kind: 'separator' },
            ] as const)
          : []),
        {
          kind: 'command',
          id: 'edit.select-all',
          label: '全选',
          acceleratorSource: 'role-default',
          role: 'selectAll',
        },
        { kind: 'separator' },
        // m1-306：mac 的查找替换（macOS 惯例放编辑菜单；键位归渲染层，不挂 accelerator）。
        ...(mac
          ? ([{ kind: 'command', id: 'edit.find-replace', label: '查找替换…', acceleratorSource: 'renderer' }] as const)
          : []),
        // M1-5：键位 Ctrl+Shift+F 由渲染层 keydown 自管，菜单不挂 accelerator（口径未变）
        {
          kind: 'command',
          id: 'edit.search-workspace',
          label: '搜索工作区…',
          acceleratorSource: 'renderer',
        },
      ],
    },
    // m1-306：mac 的三张编辑器菜单（格式／段落／插入）夹在「编辑」与「视图」之间，
    // 条目逐条来自 shared 分组表（id 与展示名同一份，不手抄清单）。
    ...(mac ? EDITOR_MENU_GROUPS.map(editorMenuGroup) : []),
    {
      id: 'view',
      label: '视图',
      entries: [
        // m1-306：mac 视图菜单补「侧栏」「切换亮暗主题」两条——mac 上命令栏整排已摘掉，
        // 这两件事必须有菜单入口。键位仍归渲染层（Ctrl+Shift+L／Ctrl+Shift+T，mac 列不同），
        // 所以不挂 accelerator，点击只把意图推回去。
        ...(mac
          ? ([
              {
                kind: 'command',
                id: 'view.toggle-sidebar',
                label: '侧栏',
                acceleratorSource: 'renderer',
              },
              {
                kind: 'command',
                id: 'view.toggle-theme',
                label: '切换亮暗主题',
                acceleratorSource: 'renderer',
              },
              { kind: 'separator' },
            ] as const)
          : []),
        // M1-86／M1-87：勾选态镜像设置真值；键位 F8／F9 归渲染层
        {
          kind: 'checkbox',
          id: 'view.source-mode',
          label: '源码模式',
          // 未传（主进程镜像腿）按关闭出：真值只在渲染层，见 AppMenuState.sourceMode。
          checked: state.sourceMode ?? false,
          acceleratorSource: 'renderer',
        },
        {
          kind: 'checkbox',
          id: 'view.focus-mode',
          label: '专注模式',
          checked: state.focusMode,
          acceleratorSource: 'renderer',
        },
        {
          kind: 'checkbox',
          id: 'view.typewriter-mode',
          label: '打字机模式',
          checked: state.typewriterMode,
          acceleratorSource: 'renderer',
        },
        { kind: 'separator' },
        {
          kind: 'command',
          id: 'view.zoom-reset',
          label: '实际大小',
          // m1-282：不再申明 role，让出 `Ctrl+0`／`Ctrl+Shift+0` 给正文（role 的默认
          // 键位就是 `CmdOrCtrl+0`，留着它主进程还会继续抢键）。键位归渲染层／Core，
          // 菜单项照旧可点，点击由 handler `resetZoom` 执行同一份归零手感。
          acceleratorSource: 'renderer',
        },
        { kind: 'command', id: 'view.zoom-in', label: '放大', acceleratorSource: 'role-default', role: 'zoomIn' },
        { kind: 'command', id: 'view.zoom-out', label: '缩小', acceleratorSource: 'role-default', role: 'zoomOut' },
        { kind: 'separator' },
        { kind: 'command', id: 'view.reload', label: '重新加载', acceleratorSource: 'role-default', role: 'reload' },
        {
          kind: 'command',
          id: 'view.devtools',
          label: '开发者工具',
          acceleratorSource: 'role-default',
          role: 'toggleDevTools',
        },
        { kind: 'separator' },
        // M1-240：全屏放视图段末位（Chief 2026-11-29 群令）。F11 由原生菜单逐字挂上；
        // 勾选态镜像窗口真值（主进程 enter/leave-full-screen → 推渲染层），主进程不另记一份。
        // m1-296：mac 上 F11 是系统「显示桌面」，全屏改挂 `Cmd+Option+F`（mac 官方表）。
        {
          kind: 'checkbox',
          id: 'view.toggle-fullscreen',
          label: '切换全屏',
          accelerator: state.keymapPlatform === 'mac' ? 'Cmd+Option+F' : 'F11',
          checked: state.fullscreen ?? false,
          acceleratorSource: 'explicit',
        },
      ],
    },
    {
      id: 'help',
      label: '帮助',
      entries: [{ kind: 'command', id: 'help.about', label: `关于 ${PRODUCT_DISPLAY_NAME}`, acceleratorSource: 'renderer' }],
    },
  ]
}

/**
 * 最近打开子菜单。空列表时仍渲染（置灰＋保留「清空」项置灰），
 * 这样「不可用」和「入口不见了」能区分——票面硬性限制②的空态口径。
 */
function recentFilesSubmenu(recentFiles: readonly string[]): AppMenuSubmenuEntry {
  const children: AppMenuRecentChild[] = recentFiles.map((path) => ({
    kind: 'recent',
    path,
    label: recentLabel(path),
  }))
  children.push({ kind: 'separator' })
  children.push({
    kind: 'command',
    id: 'recent.clear',
    label: '清空最近打开',
    acceleratorSource: 'renderer',
    enabled: recentFiles.length > 0,
  })
  return { kind: 'submenu', id: 'file.recent', label: '最近打开', enabled: recentFiles.length > 0, children }
}

/**
 * 菜单里的文件名（Windows 反斜杠与正斜杠都认）。
 * 只用 basename：菜单是窄面板，全路径放不下，完整路径交给 `title`／悬停提示。
 */
export function recentLabel(path: string): string {
  const parts = path.split(/[\\/]/).filter((part) => part.length > 0)
  return parts.at(-1) ?? path
}

/** 对账表的一行（机读形态）：组/项/快捷键/来源/是否勾选。 */
export interface AppMenuLedgerRow {
  readonly group: string
  readonly id: string
  readonly label: string
  readonly accelerator: string
  readonly acceleratorSource: AppMenuAcceleratorSource
  readonly kind: AppMenuEntry['kind']
  readonly checked?: boolean
}

/**
 * 三列对账表（票面验收①）的机读形态：从模型摊平，含最近打开子项与分隔线占位。
 * 单测与票面都拿这一份，避免「手抄一张表」再漂移。
 */
export function appMenuLedger(model: readonly AppMenuGroup[]): readonly AppMenuLedgerRow[] {
  const rows: AppMenuLedgerRow[] = []
  for (const group of model) {
    const push = (entries: readonly AppMenuEntry[] | readonly AppMenuRecentChild[]): void => {
      for (const entry of entries) {
        if (entry.kind === 'separator') {
          rows.push({
            group: group.label,
            id: '-',
            label: '（分隔线）',
            accelerator: '',
            acceleratorSource: 'renderer',
            kind: 'separator',
          })
          continue
        }
        if (entry.kind === 'submenu') {
          rows.push({
            group: group.label,
            id: entry.id,
            label: entry.label,
            accelerator: '',
            acceleratorSource: 'renderer',
            kind: 'submenu',
          })
          push(entry.children)
          continue
        }
        if (entry.kind === 'recent') {
          rows.push({
            group: group.label,
            id: 'recent.open',
            label: entry.label,
            accelerator: '',
            acceleratorSource: 'renderer',
            kind: 'command',
          })
          continue
        }
        rows.push({
          group: group.label,
          id: entry.id,
          label: entry.label,
          // 勾选类条目也能带键位（M1-240 全屏 F11）；没有就是空串
          accelerator: entry.accelerator ?? '',
          acceleratorSource: entry.acceleratorSource,
          kind: entry.kind,
          ...(entry.kind === 'checkbox' ? { checked: entry.checked } : {}),
        })
      }
    }
    push(group.entries)
  }
  return rows
}
