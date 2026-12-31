/**
 * 外壳层跨端共享常量（M1-6）。
 *
 * 四栏高（标题行 / 命令栏 / 状态栏 / 标签条）自 M1-249 起**按皮取值**，唯一来源是本文件
 * 的 `SHELL_METRICS`（`settings` / `outlook` 两套；数列顺序＝标题行／命令栏／状态栏／标签条，
 * 取值见 Designer v3 §6.1、spec 1.4 §2.4，括注顺序已由 Chief 2026-11-29 裁定按实物订正）；
 * m1-299 起多了**平台轴**：mac 读同文件的 `SHELL_METRICS_MAC`（两套皮同值），外壳门控值
 * `ShellPlatform` 也在这里：
 * - main 侧喂给 overlay 高度（标题行减 `SHELL_TITLEBAR_SEPARATOR_HEIGHT` 那 1px，见下）；
 * - 渲染层启动时按 `html[data-style]` 取一套，注入 `--shell-*-height` 四个 CSS 变量；
 *   顶栏、命令栏、状态栏、标签条与全部避让都只消费变量。
 * 改高度只改这两张表之一（`SHELL_METRICS` 管 win，`SHELL_METRICS_MAC` 管 mac）。
 * 单位是 DIP / CSS 逻辑像素，两边同单位，高 DPI 不漂。
 */
import { isMacHost } from './host-platform'

export type ShellStyle = 'settings' | 'outlook' | 'mac'

/** 一套皮的四栏高（单位 DIP / CSS 逻辑像素）。 */
export interface ShellMetrics {
  /** 标题行：含底边那 1px 线（overlay 矩形取它减 1，见 `SHELL_TITLEBAR_SEPARATOR_HEIGHT`）。 */
  readonly titlebar: number
  /** 命令栏：两套皮同值 44，切皮时这一行不动；WCO overlay 高度不含它。 */
  readonly commandBar: number
  /** 状态栏：窗口底部通栏，不进 WCO overlay。 */
  readonly statusBar: number
  /** 标签条：`.tabs` 的 border-box 高（四条让位规则不变，只加 height）。 */
  readonly tabStrip: number
}

export const SHELL_METRICS: Record<ShellStyle, ShellMetrics> = {
  // 标题行两套统一 44（锋哥 2026-11-30 拍板选 A）：切外观时命令栏与它上面那排按钮
  // 纹丝不动——此前 settings 48 / outlook 44，切到设置风整排按钮被带下去 4px
  // （1.4.0 真机回填格 3）。按钮宽/字号/间距/内边距两套本来就一致，不许拿它们追这个跳。
  settings: { titlebar: 44, commandBar: 44, statusBar: 28, tabStrip: 36 },
  outlook: { titlebar: 44, commandBar: 44, statusBar: 26, tabStrip: 34 },
  // R7-6 2.1.0: mac 风格（macOS look，偏紧凑；win 上也可选）。
  mac: { titlebar: 44, commandBar: 40, statusBar: 24, tabStrip: 32 },
}

/**
 * mac 一套壳（m1-299，spec 1.11.0 §2.2 ⑥）：mac 版式走**平台轴**、不走外观轴——
 * 两套皮在 mac 上同值（去白卡后两套皮的形状差已不存在）。
 *
 * 标题行仍 44（mac 不用 WCO overlay：`window-chrome.ts` 对非 win32 直接返回 {}）；
 * 其余三栏按 macOS 原生密度收窄。win 侧读数仍由 `SHELL_METRICS` 原样给，逐值不变。
 */
export const SHELL_METRICS_MAC: ShellMetrics = {
  titlebar: 44,
  commandBar: 36,
  statusBar: 22,
  tabStrip: 32,
}

/**
 * 外壳平台门控值＝`html[data-platform]` 的两个取值（m1-299）。
 * win 是缺省：无桥（浏览器腿／预览包）落这里，「Windows 不变」因此是结构性的。
 */
export type ShellPlatform = 'win' | 'mac'

/**
 * `process.platform` 原值 → 门控值。只认 `darwin`；`win32`／`linux`／无桥的
 * `undefined` 一律落 `win`（Linux 不做，按 win 口径跑）。
 *
 * 「是不是 mac」仍只由 `host-platform.ts` 的 `isMacHost` 判（平台判定单源），
 * 这里只把它翻成 CSS 门控用的短名。
 */
export function shellPlatformOf(platform: string | undefined): ShellPlatform {
  return platform !== undefined && isMacHost(platform) ? 'mac' : 'win'
}

/** 默认皮＝邮件向 `outlook`（锋哥拍板；spec 1.4 §1：`data-style` 缺省即 outlook）。 */
export const DEFAULT_SHELL_STYLE: ShellStyle = 'outlook'

/**
 * 属性串 → 皮。只认两个已知值，其余（缺省 / 拼错 / 非字符串）一律落默认皮——
 * 属性接线（M1-251）传进来的值不必先校验，也不能因为一个错字把外壳打成 undefined。
 */
export function resolveShellStyle(value: unknown): ShellStyle {
  return value === 'settings' || value === 'outlook' || value === 'mac' ? value : DEFAULT_SHELL_STYLE
}

/**
 * 取一套四数：mac（`platform === 'darwin'`）走 `SHELL_METRICS_MAC`，其余走 `SHELL_METRICS[style]`。
 *
 * `platform` 收 `process.platform` **原值**、默认 `'win32'`——默认值必须落在 win：
 * 容器是 Linux，任何「按 `process.platform` 猜」都会把 win 判据跑成非 win，
 * 既有单测与 QA 的 Windows 基线会整片红。调用方显式传平台（main.tsx 传桥读数）。
 */
export function shellMetricsFor(
  style: ShellStyle = DEFAULT_SHELL_STYLE,
  platform: string = 'win32',
): ShellMetrics {
  return platform === 'darwin' ? SHELL_METRICS_MAC : SHELL_METRICS[style]
}

/**
 * WCO overlay 矩形**比标题行矮多少**（M1-115，锋哥真机报「窗口操作区下面没有分割线，
 * 感觉上有点割裂」的治法）：预留 1px 给顶栏底边线，overlay 矩形盖不到这 1px，
 * 分隔线才能通到窗口最右。
 *
 * 差量表达式共两处，都写 `shellMetricsFor(style).titlebar - SHELL_TITLEBAR_SEPARATOR_HEIGHT`：
 * - `window-chrome.ts` 建窗时的 `titleBarOverlay.height`；
 * - `main/index.ts` 切档重设时的 `setTitleBarOverlay({ …, height })`。
 * （标题行本身有三处消费：上面两处，加渲染层注入 `--shell-titlebar-height`。）
 * **禁止裸写 39 / 43**：标题行改一处、overlay 跟着走，差量本身不动。
 * 渲染层 `--shell-titlebar-height` 仍注入整条标题行高（页面顶栏要占满，含那条线）。
 */
export const SHELL_TITLEBAR_SEPARATOR_HEIGHT = 1

/**
 * 命令栏按钮间距（M1-51）：唯一来源。溢出决策（services/overflow-menu.ts 纯函数）
 * 按「可见颗数-1」累计 gap，算的是同一批按钮在 CSS 里的实际间距——CSS 的
 * `gap: var(--shell-command-gap)` 与 TS 决策同引此常量（main.tsx 注入），
 * 两边漂移会让「实测放得下」与「实际放不下」互相打脸。
 */
export const SHELL_COMMAND_GAP = 8

/**
 * 命令栏分组间距（M1-170，Chief 2026-11-22 拍板）：唯一来源，与上面的按钮间距
 * 同一个模式——CSS 消费 `--shell-command-group-gap`（main.tsx 注入），溢出决策
 * 把「组首」那颗按钮的实测宽加上 `GROUP_GAP − GAP` 再交给纯函数（组内相邻两颗
 * 已经按 `gap` 计过一次），于是**组间净距 16px、组内 8px**，量到的宽与视觉一致。
 *
 * 为什么用空隙而不是 1px 竖线（Chief 原话：分组用 16px 空隙、不要 1px 竖线）：
 * 竖线在 125% 缩放下要额外处理像素对齐，而且新增一条垂直视觉线会与按钮自己的
 * 边框抢注意力、暗色下更容易显脏；空隙只用面积表达分组，不引入第二条视觉线。
 */
export const SHELL_COMMAND_GROUP_GAP = 16

/**
 * 命令栏左内衬（m1-299，spec 1.11.0 §2.2 ⑥）：mac 的红绿灯在窗口左上角、占掉一段
 * 标题行与命令栏的左缘，故 mac 命令栏文字起始位要比 win 多让 4px。
 *
 * 与 `SHELL_COMMAND_GAP` 同一模式：main.tsx 首渲染前注入
 * `--shell-command-padding-left`，styles.css 的 `.app__commandbar` 只消费变量。
 * **不进 themes 键面**（§7 已订正：两票零键面耦合，m1-300 不给这个键）。
 * 右内衬仍是 `--shell-space-4`（16px），win 侧左右都是 16、逐值不变。
 */
export const SHELL_COMMAND_PADDING_LEFT: Readonly<Record<ShellPlatform, number>> = {
  win: 16,
  mac: 20,
}

/**
 * 最小窗宽（M1-79，Chief 2026-11-17 口径）：唯一来源——main 侧
 * `BrowserWindow.minWidth` 与渲染层「最小窗宽下必收起」红测（overflow-menu.test.ts）
 * 同引此常量，两边不许各写一份数字。
 *
 * 为什么从 720 降到 544：0.8.0 的 720 建在容器字体度量上（容器 Noto 每字约 8px、
 * 真机约 13px）——M1-94 前的 7 颗命令栏按钮在真机 13px 度量下全展开自然宽 ≈533 CSS px，720 的可用宽
 * 688（= 720 − 2×16 命令栏 padding）装得下，「⋯ 更多」在最窄窗永不出现，即 0.8.0 真机缺陷。
 *
 * 544 的算式（明细见 M1-79 票尾）：
 * - 收起触发线（绑定约束）：minWidth − 32 < 真机全展开宽 533 → minWidth < 565；
 *   544 留 21px 触发余量（533 − 512）。
 * - Chief 口径「minWidth < N − 24」（N = 最不利 14px/字度量含「更多」= 704）得 680，
 *   544 满足且余 136px。576 ≈ 真机 N 601.5 − 24，但在真机尺下 576 的可用宽 544 ≥ 533
 *   全展开——一颗都不收、缺陷原样保留（红测尺 B 实证：576 形态下尺 B 红），故不取 576。
 * - 最不利尺（每字 14px）全展开 622：544 下收两颗后 476 ≤ 512，仍有余量，不靠省略号兜底。
 * - 下限依据：544 宽下侧栏折叠时正文 544px（≈41 汉字/行），默认侧栏 260 展开时正文
 *   284px（≈21 汉字/行）；再窄就只剩省略号，不算可用版式，故取此为下限。
 * - M1-94 加第 8 颗「视图」（keep:true）：全展开只会更宽、收窄更早触发，判据「最小
 *   窗宽下必收起」方向不变，544 不动；`overflow-menu.test.ts` 的 WORST_CASE_ITEMS
 *   已同步 8 颗（自然宽 766）。
 *
 * **M1-170：命令栏改「图标＋文字」后，上面这条「最小窗宽下必收起」判据恢复成立**
 * （单形态：锋哥 2026-11-22 拍板「图标＋文字，别做成纯图标」，Chief 2026-11-23
 * 群令钉死 8 颗全带可见文字，不做窄窗 icon-only 两态）。8 颗满排约 752px（盒＝
 * 16 图标＋4 间距＋文字宽＋20 padding〔4px 10px，Chief 2026-11-23 选项①〕＋2 边框，
 * 汉字 1em＝13px；12px padding 的旧口径 784 已作废），544 可用宽 512
 * 装不下，按可收序收 3 颗（`open-folder`／`export-html`／`export-pdf`），keep 5 颗
 * （侧栏／打开／保存／视图／设置）恒在栏上。设计稿 v1 那版「6 纯图标＋视图/设置带字」
 * 的混合体（≈472）已被否，不作宽度依据；实测读数见 M1-170 票尾。常量 544 与上面
 * 全部历史算式原样保留。
 */
export const SHELL_MIN_WINDOW_WIDTH = 544

/**
 * Mica 一次性握手契约值（M1-6，Chief 令 2026-11-15）：main 在 Mica **实际生效**
 * （Win11 22H2+ 且 chrome 构造出 `backgroundMaterial:'mica'`）时把它放进
 * `webPreferences.additionalArguments`，preload 从 `process.argv` 同步读出
 * 暴露给渲染层——渲染层启动即置 `html[data-mica='on']`，走 CSS 降级链。
 *
 * 为什么不走异步 IPC：真机清单 A 有「亮色首帧」验收，异步取值必然出现
 * 「先画不透明底、回来再跳透明」的两次底色闪烁；同步 argv 没有这个窗口。
 * 无 preload（浏览器 / e2e / 预览包）或参数缺省一律当 off，降级即现状。
 */
export const MICA_ARGV_FLAG = '--md-mica=on'
