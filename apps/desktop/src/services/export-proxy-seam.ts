/**
 * M1-72 测试 seam：导出链假代取器注入口（验收 1，Chief 2026-11-16 口径）。
 *
 * e2e（浏览器腿）把「假代取器」从这里注进 `createBrowserAssetLoader` 的默认
 * fetchImpl：收到 http(s) URL 后**映射成同源 URL**再页面 fetch（`connect-src 'self'`
 * 本就放行同源，CSP 零改），bytes 由 Playwright `route.fulfill` 供给——只钉
 * 「代取通道被调用、返回 bytes 后内联进产物成 data URL」，不冒充真 IPC。
 *
 * 产品路径零行为变化：未注入时 `peek()` 返回 null，默认参回落页面 fetch
 * （save-fault.ts 同款「未注入＝null＝零行为」语义）。
 *
 * `ExportFetch` 类型单源在此：export-assets 引用本文件（单向），若放回那边会构成
 * seam ↔ assets 循环 import（depcruise no-circular 实证红过一次）。
 */

/** 导出链 fetch 契约：入 URL、出 Response（失败在实现内归非 ok，不 reject）。 */
export type ExportFetch = (url: string) => Promise<Response>

let armed: ExportFetch | null = null

/** 注入假代取器（e2e 经测试桥调用；产品路径从不调用）。 */
export function armExportProxyFetch(impl: ExportFetch): void {
  armed = impl
}

/** 清除注入，恢复真实页面 fetch 路径。 */
export function disarmExportProxyFetch(): void {
  armed = null
}

/** 工厂默认参求值时问一次：有注入返回注入实现，无注入返回 null。 */
export function peekExportProxyFetch(): ExportFetch | null {
  return armed
}
