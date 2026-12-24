import type { AssetData, AssetLoader, DiagramRenderer } from '@md-studio/export'
import { resolveLocalAssetUrl } from '@md-studio/host'
import { createMermaidRenderer, type MermaidRendererOptions } from '@md-studio/widgets/impl'

import { readHostBridge } from './electron-file-service'
import { peekExportProxyFetch } from './export-proxy-seam'

/**
 * M1-52 装配侧：导出资源读取 + Mermaid 渲染器的 Electron 腿实现。
 *
 * 分工照旧（ADR-0003/0006）：`@md-studio/export` 只管「AST → HTML」，资源怎么读、
 * 图怎么渲由宿主注入；本模块是渲染层（Chromium 环境）的实现，不碰 node fs——
 * 本地文件走 `md-asset://` 协议（主进程白名单读取，asset-protocol.ts 开了
 * `supportFetchAPI`），远程图原样 fetch。拿不到一律返回 `null` 不抛：
 * 超时/超限/失败的 warning 由 walk.ts 的三态分支记，状态栏可见（Chief 硬验收①）。
 */

/** fetch 可注入：单测用假实现，生产用全局 fetch（渲染层拿 md-asset:// 与 https:// 都走它）。 */
/** 导出链 fetch 契约——类型单源在 export-proxy-seam（防 seam ↔ assets 循环 import），此处转发导出。 */
export type { ExportFetch } from './export-proxy-seam'

import type { ExportFetch } from './export-proxy-seam'

const MIME_BY_EXTENSION: Record<string, string> = {
  avif: 'image/avif',
  bmp: 'image/bmp',
  gif: 'image/gif',
  ico: 'image/x-icon',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
}

/** URL 扩展名是文档作者的口径，优先级最高；查询串不参与判断。 */
function extensionMime(url: string): string | null {
  const path = url.split(/[?#]/)[0] ?? url
  const match = /\.([a-z0-9]+)$/i.exec(path)
  if (match?.[1] === undefined) return null
  return MIME_BY_EXTENSION[match[1].toLowerCase()] ?? null
}

/** 服务端声明兜底：只认 image/*，text/html 之类不冒充图片。 */
function headerMime(response: Response): string | null {
  const raw = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? ''
  return raw.startsWith('image/') ? raw : null
}

/** 魔数兜底：扩展名与 header 都靠不住时，PNG/JPEG/GIF/WEBP 的字节不会说谎。 */
function sniffMime(bytes: Uint8Array): string | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif'
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45
  ) {
    return 'image/webp'
  }
  return null
}

/** 大文件分块转 base64：一次 spread 几 MB 会爆调用栈。 */
function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/** `data:` 已经是内联形态：原样返回（Chief 加固，2026-11-16）——walk.ts 平时会在
 * loader 之前跳过，这行是防御：万一漏进来，也不许对一张本来就能显示的图报「读取失败」假警。 */
function inlineDataAsset(src: string): AssetData | null {
  const comma = src.indexOf(',')
  if (comma < 0) return null
  const meta = src.slice(0, comma)
  const payload = src.slice(comma + 1)
  const bytes = /;base64$/i.test(meta)
    ? Math.floor((payload.length * 3) / 4) - (payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0)
    : payload.length
  return { dataUri: src, bytes }
}

/**
 * fetch → bytes → mime 判定 → base64 data URI 的共用尾段（M1-70）：两条腿的 loader
 * 只在「URL 怎么来」上分岔（Electron：resolveLocalAssetUrl → md-asset://；浏览器：
 * new URL(src, window.location)），拿到 URL 之后读、嗅、编码是**同一套机器**，
 * 抽成这一个函数防两腿各写一份后漂移。
 */
async function fetchAsAssetData(url: string, fetchImpl: ExportFetch): Promise<AssetData | null> {
  try {
    const response = await fetchImpl(url)
    if (!response.ok) return null
    const buffer = await response.arrayBuffer()
    if (buffer.byteLength === 0) return null
    const bytes = new Uint8Array(buffer)
    const mime =
      extensionMime(url) ?? headerMime(response) ?? sniffMime(bytes) ?? 'application/octet-stream'
    return { dataUri: `data:${mime};base64,${toBase64(bytes)}`, bytes: buffer.byteLength }
  } catch {
    return null
  }
}

/**
 * Electron 腿默认 fetch（M1-72，ADR-0014）：`window.host.remoteImage` 桥在场时，
 * http(s) 远程图经主进程代取（渲染页 CSP `connect-src 'self'` 不放开，页面 fetch
 * 拉不了跨源——M1-70 两轮红实证）；`md-asset://` 是本源协议（`supportFetchAPI`，
 * M1-70 相对图绿实证），仍走页面 fetch 直达，不过 IPC。
 *
 * 失败形状：桥面 resolve `{ ok: false }` 时包一个非 ok Response（502），让
 * `fetchAsAssetData` 的 `response.ok` 判定归 null——loader 既有 catch→null→
 * IMAGE_NOT_EMBEDDED 链零改动，失败语义不因换传输改变（验收 5）。
 * 桥缺席（浏览器 dev 腿语境误用 Electron 工厂）回落页面 fetch：行为与旧一致。
 */
function createIpcProxyFetch(): ExportFetch {
  // R4-2：读宿主桥（Electron `window.host` 原值不变；Tauri 走 tauri-host-bridge.remoteImage →
  // host_remote_image_fetch；浏览器腿 undefined → 回落页面 fetch，行为不变）。
  const bridge = readHostBridge()?.remoteImage
  if (bridge === undefined) return (url) => fetch(url)
  return async (url) => {
    // 本地图（md-asset:// 或 Windows 归一后的 http://md-asset.localhost/...）是本源协议/本机源，
    // 走页面 fetch 直达、不过远程图代取桥（R4-8：Windows 归一形态也放行）。
    if (/^md-asset:/i.test(url) || /^https?:\/\/md-asset\.localhost(?:\/|$)/i.test(url)) {
      return fetch(url)
    }
    const result = await bridge.fetch(url)
    if (result.ok && result.bytes !== undefined) {
      return new Response(result.bytes, {
        status: result.status,
        headers: { 'content-type': result.mime ?? 'application/octet-stream' },
      })
    }
    return new Response(null, { status: 502 })
  }
}

/**
 * 导出资源读取器。`docPath` 由调用方**每次导出现取**（未保存文档传 null），
 * 相对地址经 `resolveLocalAssetUrl` 解析：http(s)/data:/blob: 透传，
 * 相对落文档目录内 → `md-asset://`，越界/无基准 → null。
 */
export function createHostAssetLoader(
  docPath: string | null,
  fetchImpl: ExportFetch = createIpcProxyFetch(),
  resolveAssetUrl: (src: string, docPath: string | null) => string | null = resolveLocalAssetUrl,
): AssetLoader {
  return {
    async load(src) {
      if (/^data:/i.test(src.trim())) return inlineDataAsset(src.trim())
      // R4-8：Tauri 腿传 toTauriAssetUrl（Windows 归一为 http://md-asset.localhost/...）；Electron 默认不变
      const url = resolveAssetUrl(src, docPath)
      if (url === null) return null
      // blob: 在导出语境没有稳定内容，取不到就是取不到。
      if (/^blob:/i.test(url)) return null
      return fetchAsAssetData(url, fetchImpl)
    },
  }
}

/**
 * 浏览器腿导出资源读取器（M1-70）。与 `createHostAssetLoader` 共用
 * fetch／MIME 嗅探／base64 机器（上方 `fetchAsAssetData`），只换 URL 解析：
 * 相对地址以 `window.location`（dev server origin）为基准——dev 腿没有真实文件
 * 路径，等价语义：Electron 腿相对文档路径 ↔ dev 腿相对 dev server 根。
 * `docPath` 形参只为对齐 `HtmlExporterDeps.createAssetLoader` 工厂签名，浏览器腿不消费。
 * 只认 http(s)：本地文件协议是 Electron 专属，dev 腿语境一概不取（装配断言有反向守卫）。
 */
export function createBrowserAssetLoader(
  _docPath: string | null,
  fetchImpl: ExportFetch = peekExportProxyFetch() ?? ((url) => fetch(url)),
): AssetLoader {
  return {
    async load(src) {
      const trimmed = src.trim()
      if (/^data:/i.test(trimmed)) return inlineDataAsset(trimmed)
      if (/^blob:/i.test(trimmed)) return null
      let url: URL
      try {
        url = new URL(trimmed, window.location.href)
      } catch {
        return null
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
      return fetchAsAssetData(url.toString(), fetchImpl)
    },
  }
}

/**
 * 导出侧 Mermaid 渲染器：与编辑期同一实现（`createMermaidRenderer`，mermaid 懒加载）。
 * `options` 原样透传（生产零参调用；测试经公开的 `loader`/`sanitizeSvg` seam 注假实现，
 * 同 widgets 测试口径）。渲染失败/超时的降级与 warning 都在 walk.ts（DIAGRAM_FAILED /
 * DIAGRAM_TIMEOUT）。
 */
export function createExportDiagram(options: MermaidRendererOptions = {}): DiagramRenderer {
  return createMermaidRenderer(options)
}
