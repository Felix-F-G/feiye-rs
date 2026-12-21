/**
 * 宿主平台读数（m1-299）：外壳门控与 mac 栏高都吃这一个值。
 *
 * 值只来自 preload 的 `host.platform`（主进程 `process.platform` 原值），不读
 * `navigator.platform`——同一台机器两套判据在 mac 上必然分叉（与 m1-296 键位 seam 同源）。
 *
 * 无桥（浏览器预览包／e2e 浏览器腿）落 `'win32'`：win 是缺省，因此「Windows 不变」
 * 不靠调用点各写一份兜底，而是这条读数的结构性结果。
 *
 * 与 `main.tsx:40` 的区别只在「无桥」语义：键位 seam 需要 `undefined`（落 editor-core
 * 自带探测 = 旧行为），门控/栏高需要确定的平台。两者读的是同一个桥字段。
 */
import { readHostBridge } from './electron-file-service'

export function readHostPlatform(): string {
  return readHostBridge()?.platform ?? 'win32'
}
