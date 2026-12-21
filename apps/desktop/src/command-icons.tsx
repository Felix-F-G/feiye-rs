/**
 * 命令栏图标（M1-170）：16px 线性图标。几何逐字出处＝
 * `design-lab/look-dev-v1/CMD-ICONS-1.6.md` §2（2026-11-27 观感重绘；Chief
 * 订正拍板：导出照稿拆两颗文档形、侧栏保原外廓只换描边、caret 不进本笔）。
 * 原 cmdbar-icons-v2 A 终稿沿革见 M1-170 票面拍板节。
 *
 * 两处例外（都以更新的稿为准，不再指 CMD-ICONS-1.6）：`FormatIcon` 照 M1-271 的
 * 「A」单字形、`SettingsIcon` 照 M1-274 的 H3 八齿齿轮（`design-lab/commandbar-1.7/
 * CMD-BAR-PLAN.md` §8.1）。设置那颗是把「圆环＋8 辐条」的稿错改回来，不是新设计。
 *
 * 口径（出处＝M1-170 票面订正节，唯一权威指路）：
 * - 每档独立 `viewBox`＝尺寸本身，**不做运行时缩放**：这里只落 16px 档，
 *   `viewBox="0 0 16 16"`、坐标直落设备像素；
 * - 16px 档描边 1.6px（占 10%）。沿革：M1-170 原以「2px 像素对齐」为硬下限
 *   （锋哥 2026-11-22 定），已被 2026-11-27 观感拍板覆盖为 1.6，原句留票面
 *   作沿革、不再作驳回依据；
 * - 图形色一律 `currentColor`——按钮 hover/active 改 `color` 时图标跟着变，
 *   不在 SVG 里写死颜色；
 * - 装饰性图形：`aria-hidden` + `focusable="false"`，可访问名只由按钮的
 *   `aria-label` 提供（栏上量测行也不进可访问树）。
 *
 * 导出：`ExportHtmlIcon`／`ExportPdfIcon` 照稿逐字两颗（判据＝跟 HTML 版
 * 一致；16px 下与「打开」文档形近似是稿自身问题，观察票另记，不在本笔
 * 折中）。原托盘 `ExportIcon` 过渡件已随 M1-227 第③步删除（接线完成，
 * `App.tsx` 两钮各接一颗）；`more-` 只在有收项时出现在
 * 「更多」触发钮上。
 */
import type { JSX } from 'react'

/** 一颗命令栏图标：无 props、尺寸与颜色全由 class 与 `currentColor` 决定。 */
export type CommandIcon = () => JSX.Element

function Icon({ children }: { readonly children: JSX.Element }): JSX.Element {
  return (
    <svg
      className="app__cmd-icon"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

/** 侧栏：外框＋左分割线，隐藏/显示共用一颗。外廓保留原 `2,3,12,10`（Chief 2026-11-27：稿里没有这颗，不发明）。 */
export const SidebarIcon: CommandIcon = () => (
  <Icon>
    <>
      <rect x="2" y="3" width="12" height="10" rx="2" />
      <path d="M7 3V13" />
    </>
  </Icon>
)

/** 打开：右上折角文件（照稿 `index.html:194` 逐字）。 */
export const OpenIcon: CommandIcon = () => (
  <Icon>
    <>
      <path d="M4 3h5v3h3v7H4Z" />
      <path d="M9 3v3h3" />
    </>
  </Icon>
)

/** 选择文件夹：单轮廓前檐（照稿 `index.html:195` 逐字）。 */
export const FolderIcon: CommandIcon = () => (
  <Icon>
    <>
      <path d="M2.5 4.5h4l1.3 2H13.5v6H2.5Z" />
    </>
  </Icon>
)

/** 保存：软盘轮廓＋滑片＋下方标签块（照稿 `index.html:196` 逐字）。 */
export const SaveIcon: CommandIcon = () => (
  <Icon>
    <>
      <path d="M3 2.5h7l3 3v8H3Z" />
      <path d="M6 2.5v3h4v-3" />
      <rect x="6" y="8.5" width="4" height="3.5" rx="0.6" />
    </>
  </Icon>
)

/** 导出 HTML：文档＋右上折角＋长横线（照稿 `index.html:197` 逐字）。 */
export const ExportHtmlIcon: CommandIcon = () => (
  <Icon>
    <>
      <path d="M4 2.5h5l3 3v8H4Z" />
      <path d="M9 2.5v3h3" />
      <path d="M6 9.5h4" />
    </>
  </Icon>
)

/** 导出 PDF：同文档形、横线短（照稿 `index.html:198` 逐字）。 */
export const ExportPdfIcon: CommandIcon = () => (
  <Icon>
    <>
      <path d="M4 2.5h5l3 3v8H4Z" />
      <path d="M9 2.5v3h3" />
      <path d="M6 9.5h2.5" />
    </>
  </Icon>
)

/** 视图：矩框＋上分隔线（照稿 `index.html:199` 逐字；稿后挂的 caret 归 M1-226，见下）。 */
export const ViewIcon: CommandIcon = () => (
  <Icon>
    <>
      <rect x="2.5" y="3" width="11" height="10" rx="2" />
      <path d="M2.5 6.5h11" />
    </>
  </Icon>
)

/**
 * 视图按钮后的下拉 caret（M1-226，照稿 `index.html:199` 的挂载形态逐字）。
 *
 * 它是稿里唯一一颗**非 16px 档**：独立 `viewBox 0 0 12 12`、描边 1.4、`round`，
 * 所以**不进 `ALL_ICONS`**——那 8 条 16px 档断言一字不改，几何在
 * `command-icons.test.tsx` 单列钉住。`width`／`height` 写的是**档**（12），
 * 稿里这颗的**渲染**尺寸是 10px、`opacity .65`、`margin-left 1px`（稿 `.caret`
 * 与 `.cmd .caret` 两条规则），落在 `styles.css` 的 `.app__cmd-caret`——
 * 要调渲染大小改样式，别改这里的档。
 */
export const ViewCaretIcon: CommandIcon = () => (
  <svg
    className="app__cmd-icon app__cmd-caret"
    width="12"
    height="12"
    viewBox="0 0 12 12"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M3 4.5 6 7.5 9 4.5" />
  </svg>
)

/**
 * 设置：8 齿锥形深齿齿轮（M1-274 重画，几何单源 `design-lab/commandbar-1.7/CMD-BAR-PLAN.md`
 * §8.1「定稿 H3」：n=8、rTip 6.45、rRoot 4.65、tipFrac .34、rootFrac .60、孔 r2.0，
 * 16 网格；描边沿用全集 1.6）。
 *
 * 前身是「圆环＋8 根辐条」（照 `index.html:200` 逐字）——**稿画错了、我们照稿照错**，
 * 16px 下读成小太阳（锋哥真机报的 bug）。齿形由 8 对「齿顶弧＋齿根弧」用直边连成：
 * 齿顶弧 15.3°、齿根弧 27°，直边近乎径向，所以齿是锥形深齿而不是圆环辐条。
 * 那 8 根辐条的 path 串由单测反向钉死：再被「照稿」改回去会直接红。
 */
export const SettingsIcon: CommandIcon = () => (
  <Icon>
    <>
      <circle cx="8" cy="8" r="2" />
      <path d="M7.14 1.61A6.45 6.45 0 0 1 8.86 1.61L8.73 3.41A4.65 4.65 0 0 1 10.73 4.24L11.91 2.87A6.45 6.45 0 0 1 13.13 4.09L11.76 5.27A4.65 4.65 0 0 1 12.59 7.27L14.39 7.14A6.45 6.45 0 0 1 14.39 8.86L12.59 8.73A4.65 4.65 0 0 1 11.76 10.73L13.13 11.91A6.45 6.45 0 0 1 11.91 13.13L10.73 11.76A4.65 4.65 0 0 1 8.73 12.59L8.86 14.39A6.45 6.45 0 0 1 7.14 14.39L7.27 12.59A4.65 4.65 0 0 1 5.27 11.76L4.09 13.13A6.45 6.45 0 0 1 2.87 11.91L4.24 10.73A4.65 4.65 0 0 1 3.41 8.73L1.61 8.86A6.45 6.45 0 0 1 1.61 7.14L3.41 7.27A4.65 4.65 0 0 1 4.24 5.27L2.87 4.09A6.45 6.45 0 0 1 4.09 2.87L5.27 4.24A4.65 4.65 0 0 1 7.27 3.41L7.14 1.61Z" />
    </>
  </Icon>
)

/** 格式：「A」字形（M1-271，照 Designer 稿 `design-lab/commandbar-1.7/icons/proposed-icons.tsx.txt` 逐字）。 */
export const FormatIcon: CommandIcon = () => (
  <Icon>
    <>
      <path d="M3.7 12.4 8 3.6l4.3 8.8" />
      <path d="M5.6 9.1h4.8" />
    </>
  </Icon>
)

/** 查找替换：放大镜（M1-272，几何照 Designer 稿 `design-lab/commandbar-1.7/CMD-BAR-PLAN.md`
 * §8.2：circle r4.2 ＋ 45° 柄；描边沿用全集 1.6）。镜圈居中偏左上，柄从 45° 边缘拉到
 * 右下角，16px 下与「格式」的 A 同重、同色。 */
export const FindIcon: CommandIcon = () => (
  <Icon>
    <>
      <circle cx="7" cy="7" r="4.2" />
      <path d="M10.15 10.15 13.2 13.2" />
    </>
  </Icon>
)

/** 更多：三点实心，几何不动（与线宽无关）。 */
export const MoreIcon: CommandIcon = () => (
  <Icon>
    <>
      <circle cx="4" cy="8" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="8" r="1.5" fill="currentColor" stroke="none" />
    </>
  </Icon>
)
