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
import { applyFirstFrame } from '@renderer/services/boot'
import { readHostBridge } from '@renderer/services/electron-file-service'
import { disableBrowserSavePicker, isE2E } from '@renderer/testing/test-bridge'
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

// R4-1a 首帧启动对象/桥读数（platform / settings.style / mica）在 React 挂载前落 DOM。
// 来源：Tauri `window.__FEIYE_BOOT__`（boot → tauri-host-bridge 的 platform/settings.snapshot/shell.mica）；
// 无 boot 的浏览器/e2e 腿走原 fallback（win 缺省、默认皮、无 mica）。
// 必须在 App 里的组合根创建 FileService 之前：picker 是构造时探测的（原在首帧块内，重构后保留）
if (isE2E()) disableBrowserSavePicker()

applyFirstFrame(readHostBridge())

// M1-50 WCO 安全区 JS 量测（ued.md §8.3，bug4 止血）：env(titlebar-area-right)
// 在真机 125% 缩放下不可信（取证实测走 16px 兜底），改由这里测出的
// --shell-wco-inset-right 喂 styles.css。首渲染前测一帧，geometrychange/resize
// 跟随；浏览器腿 API 缺/满宽 → 变量缺省或 0px → max 兜底 16px（fallback 等价）。
installWcoInsetMeter(window)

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
