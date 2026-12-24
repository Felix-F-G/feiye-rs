/**
 * R4-8（F6 图片无法打开）：Tauri 腿本地图 URL 解析。
 *
 * `resolveLocalAssetUrl`（@md-studio/host）产出 `md-asset:///c:/...`（Electron 自定义协议口径）。
 * Tauri：macOS 保持 `md-asset://`（WKWebView 自定义 scheme）；Windows WebView2 自定义 scheme
 * 请求归一为 `http://md-asset.localhost/...`（Rust `asset_protocol.rs` handler 已归一兼容两种形态）
 * → 这里把 `md-asset://` 转成 `http://md-asset.localhost/...`，否则 WebView2 路由不到。
 *
 * 只换「本地相对图」的 URL 形态；http(s)/data:/blob: 原样透传（远程图走 host_remote_image_fetch）；
 * 越界/无基准仍返回 null（不偷偷读本地文件）。
 */
import { resolveLocalAssetUrl } from '@md-studio/host'
import { readHostPlatform } from './shell-platform'

/** 纯函数（测试用）：按平台把本地图 URL 从 md-asset:// 归一成 Tauri 实际可路由形态。 */
export function tauriAssetUrl(
  platform: string,
  src: string,
  docPath: string | null,
): string | null {
  const url = resolveLocalAssetUrl(src, docPath)
  if (url === null) return null
  if (!/^md-asset:/i.test(url)) return url
  if (platform === 'darwin') return url
  // md-asset:///c:/... → http://md-asset.localhost/c:/...（host 固定，路径/编码原样保留）
  return url.replace(/^md-asset:\/\/\/?/i, 'http://md-asset.localhost/')
}

/** Tauri 腿 `toAssetUrl`（rendererHost）与导出本地图解析共用；平台取 readHostPlatform()（boot/桥）。 */
export function toTauriAssetUrl(src: string, docPath: string | null): string | null {
  return tauriAssetUrl(readHostPlatform(), src, docPath)
}
