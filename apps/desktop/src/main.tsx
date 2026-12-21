import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@renderer/App'
import { ErrorBoundary } from '@renderer/ErrorBoundary'
import { installRendererDiagnostics } from '@renderer/services/diagnostics'
import {
  startInputDiagProbe,
  startModeSwitchHeartbeat,
  startRafAliveProbe,
} from '@renderer/services/mode-switch-diag'
import { installWcoInsetMeter } from '@renderer/services/wco-inset'
import { installStartupMarks } from '@renderer/services/startup-timings'
import { readHostBridge } from '@renderer/services/electron-file-service'
import { defaultEolForPlatform, setPlatformDefaultEol } from '@renderer/services/line-endings'
import { applyShellMetrics } from '@renderer/services/shell-metrics'
import { disableBrowserSavePicker, isE2E } from '@renderer/testing/test-bridge'
import { parseSettings } from '@md-studio/host'
import { setKeymapPlatform } from '@md-studio/editor-core'
import {
  resolveShellStyle,
  SHELL_COMMAND_GAP,
  SHELL_COMMAND_GROUP_GAP,
  SHELL_COMMAND_PADDING_LEFT,
  shellPlatformOf,
} from './shared/shell'
// KaTeX 的版式与公式字体都在这里；不引会让公式退化成裸 HTML+MathML
import 'katex/dist/katex.min.css'
// 主题 token（ADR-0005，M0-11）：light.css 产出 `:root`，dark.css 产出 `[data-theme="dark"]`，
// base.css 是文档排版（选择器只命中 `.md-document` / `.md-html`，不碰编辑器 chrome）。
// 顺序 token 先、结构后：下面 widgets.css 里的 `var(--md-*, …)` 靠这几层给值。
// 切主题只换 `<html data-theme>` 属性，不重算样式、不重建编辑器。
import '@md-studio/themes/light.css'
import '@md-studio/themes/dark.css'
import '@md-studio/themes/base.css'
// widget 骨架样式：表格 / 图片 / Mermaid / 代码块 / HTML 沙箱的 class 实现（M0-15 冻结的契约）。
// 只消费 `var(--md-*, fallback)`、不定义 token：M0-11 之前这行不存在，widget DOM 在、CSS 规则 0 条，
// 于是表格无边框、无列宽、长单元格溢出到隔壁列。
import '@md-studio/themes/widgets.css'
import './styles.css'

// m1-296 键位平台 seam：**渲染进程一处设定**，早于任何 EditorState／命令表求值。
// 平台值只从 preload 的 `host.platform`（主进程 `process.platform` 原值）取，
// 不读 navigator.platform——同一台机器两套判据在 mac 上必然分叉。
// 无桥（浏览器预览包／e2e 浏览器腿）不设，落 editor-core 自带的探测口径（等于旧行为）。
// 显式 `null` 复位：浏览器腿里若前一次（同进程热重载）设过，这里也要清掉。
const hostPlatform = readHostBridge()?.platform
setKeymapPlatform(hostPlatform === undefined ? null : hostPlatform === 'darwin' ? 'mac' : 'win')
// m1-296 新文档缺行换行（scope §9）：同一个平台读数、同一个时点设一次。
// Windows 仍是 CRLF；mac 改 LF；无桥（浏览器腿）保持 CRLF，见 services/line-endings.ts。
setPlatformDefaultEol(defaultEolForPlatform(hostPlatform))

// m1-299 平台门控：mac 版式整段挂在 `html[data-platform='mac']` 上（styles.css 文件尾），
// win 是缺省——无桥（浏览器腿）落 `win`，mac 段因此一条都不命中，「Windows 不变」是结构性
// 的而不是靠选择器恰好不匹配。属性与 `data-style` / `data-theme` 同层、同样必须早于首渲染。
const shellPlatform = shellPlatformOf(hostPlatform)
document.documentElement.dataset['platform'] = shellPlatform

// 必须在 App 里的组合根创建 FileService 之前：picker 是构造时探测的
if (isE2E()) disableBrowserSavePicker()

// M1-249／M1-251：外壳四栏高（标题行 / 命令栏 / 状态栏 / 标签条）单源＝shared/shell.ts 的
// SHELL_METRICS，按皮取值；styles.css 只消费 `var(--shell-*-height)`，不写死像素。
// 皮的真值在设置里（`settings.style`）：Electron 首帧用 preload 的同步设置快照取，缺键/坏值
// 照 normalizeStyle 口径落默认皮（spec 1.4 §1）；`dataset.style` 必须**先于**注入写好——
// themes 的 `html[data-style=…]` 两段与四栏高都吃它，晚一帧就是先按邮件风排一遍再跳。
// 注入点只有一个（services/shell-metrics.ts），切皮时由 App 的同名 effect 再调一次。
// m1-299：同一函数再收平台轴——mac 走 SHELL_METRICS_MAC，传原始 `hostPlatform`；
// 无桥时它是 `undefined`，函数默认参数落 `'win32'`（默认值必须是 win，见该函数注释）。
const initialStyle = resolveShellStyle(
  (() => {
    const raw = readHostBridge()?.settings?.snapshot()
    return raw ? parseSettings(raw).style : undefined
  })(),
)
document.documentElement.dataset['style'] = initialStyle
applyShellMetrics(initialStyle, hostPlatform)

// M1-51：命令栏按钮间距同模式单源（shared/shell.ts）——溢出决策纯函数与
// CSS gap 消费同一常量，见 SHELL_COMMAND_GAP 注释。
document.documentElement.style.setProperty('--shell-command-gap', `${SHELL_COMMAND_GAP}px`)

// m1-299：命令栏左内衬同模式单源（mac 让红绿灯 20px，win 16px）。CSS 只消费
// `var(--shell-command-padding-left)`；右内衬仍是 `--shell-space-4`，win 左右都 16。
document.documentElement.style.setProperty(
  '--shell-command-padding-left',
  `${SHELL_COMMAND_PADDING_LEFT[shellPlatform]}px`,
)

// M1-170：分组间距同模式单源——组首按钮的额外左边距由 CSS 用本变量算
// （GROUP_GAP − GAP，组内相邻两颗已按 gap 计过），溢出决策按同一常量补宽。
document.documentElement.style.setProperty(
  '--shell-command-group-gap',
  `${SHELL_COMMAND_GROUP_GAP}px`,
)

// M1-50 WCO 安全区 JS 量测（ued.md §8.3，bug4 止血）：env(titlebar-area-right)
// 在真机 125% 缩放下不可信（取证实测走 16px 兜底），改由这里测出的
// --shell-wco-inset-right 喂 styles.css。首渲染前测一帧，geometrychange/resize
// 跟随；浏览器腿 API 缺/满宽 → 变量缺省或 0px → max 兜底 16px（fallback 等价）。
installWcoInsetMeter(window)

// M1-6 Mica 一次性握手（Chief 令：同步 argv，不走异步 IPC）：必须在**首渲染前**
// 置 data-mica——`html[data-mica='on'] body { background: transparent }` 若晚于
// 首帧，body 会从不透明底跳到透明，正是真机清单 A「亮色首帧」要防的两次底色。
// 无桥（浏览器 / e2e / 预览包）或降级（main 未带 MICA_ARGV_FLAG）不置属性，
// Mica 段样式整体不生效 = 现状。
if (readHostBridge()?.shell?.mica === true) {
  document.documentElement.dataset['mica'] = 'on'
}

// M1-24 渲染层取证面：error / unhandledrejection 两个全局钩子先于 React 挂载
// 装好，首帧异常也留痕；返回的 report 复用给 ErrorBoundary（同一条落盘出口）。
const rendererDiagnostics = installRendererDiagnostics(window)

// W346 诊断构建：常态心跳（5 秒一条 hb）从这里起；模式切换时它自己提速
// （200ms × 300 条）。无桥（浏览器腿）心跳静默，见 mode-switch-diag.ts。
startModeSwitchHeartbeat(window)

// W366 诊断构建补两条探针（常态即活，不等切换突发窗）：raf-alive 每秒一条
// （画面还在不在画）；input-recv/key-recv 挂 document 捕获阶段（键进没进页面、
// Ctrl+/ 有没有被收到，比任何业务代码都早）。无桥静默，见 mode-switch-diag.ts。
startRafAliveProbe(window)
startInputDiagProbe(window)

// #W527 按键取证件（m1-282 真机 Ctrl+Shift+0）：只在 `VITE_KEY_PROBE=1` 的构建里
// 动态加载——常规构建这里被常量折叠成死分支，连 chunk 与标记串都不进产物
// （自证：`grep -r KEY_PROBE_V1 apps/desktop/out` 0 命中）。
if (import.meta.env.VITE_KEY_PROBE === '1') {
  void import('./editor/key-probe').then((probe) => probe.startKeyProbe())
}

const container = document.getElementById('root')
if (!container) throw new Error('未找到 #root 挂载点')

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary report={rendererDiagnostics.report}>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

// M1-139 启动计时（0.18.0 两件之一）：render 之后才排首帧/可输入两个时刻，
// 无桥（浏览器腿）整段 no-op。这里只报时刻，不写盘——落盘在 main，异步。
installStartupMarks(window)
