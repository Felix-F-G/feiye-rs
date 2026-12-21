/**
 * 外壳四栏高的**唯一注入点**（M1-249 建注入，M1-251 收成一函数）。
 *
 * 四数只来自 `shared/shell.ts`（`SHELL_METRICS` 按皮取值，settings / outlook 两套；
 * mac 走 `SHELL_METRICS_MAC`，平台轴与外观轴正交——m1-299）；这里只把它们写成四个
 * CSS 变量，styles.css 只消费变量、不写裸像素：
 * - 启动：main.tsx 在首渲染前按设置快照里的 `style` 调一次（首帧就是用户那套皮）；
 * - 切皮：App 的 `data-style` effect 按新皮再调一次（只改变量，不重建 DOM、不重载页面）。
 *
 * 为什么必须只有这一处：第二份注入会让「切皮」只改掉其中一个调用点的值，四栏里有一栏
 * 留在旧皮上，而 jsdom/声明侧都看不出来——只有真机重排才露馅。
 */
import { shellMetricsFor, type ShellMetrics, type ShellStyle } from '../shared/shell'

/**
 * 把一套四栏高写成 `<html>` 内联变量；返回写入的四个值（测试与排障读同一份）。
 *
 * `platform` 是 `process.platform` 原值、默认 `'win32'`（见 `shellMetricsFor`：
 * 默认落 win，容器是 Linux，不按本机平台猜）。调用方在启动与切皮两处都传桥读数。
 */
export function applyShellMetrics(
  style: ShellStyle,
  platform: string = 'win32',
  root: HTMLElement = document.documentElement,
): ShellMetrics {
  const metrics = shellMetricsFor(style, platform)
  root.style.setProperty('--shell-titlebar-height', `${metrics.titlebar}px`)
  root.style.setProperty('--shell-command-bar-height', `${metrics.commandBar}px`)
  root.style.setProperty('--shell-status-bar-height', `${metrics.statusBar}px`)
  // 标签条：`.tabs` 的 border-box 高（四条让位规则原样保留，只加 height）。
  root.style.setProperty('--shell-tabstrip-height', `${metrics.tabStrip}px`)
  return metrics
}
