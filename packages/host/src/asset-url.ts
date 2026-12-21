/**
 * 本地图片资源协议 `md-asset://`（M0-16 / ADR-0006「本地图片：Electron 侧协议」）。
 *
 * 纯函数、不碰 fs、不 import electron：URL 的编解码与越界判定都能在 Linux 容器里单测，
 * 真正的文件读取在 `apps/desktop/src/main/asset-protocol.ts`。
 *
 * 形态：`C:\Users\x\文档\` → `md-asset:///c:/Users/x/%E6%96%87%E6%A1%A3/`
 * - 盘符小写，反斜杠转 `/`；
 * - 每个路径段单独 `encodeURIComponent`（空格、中文、`#`、`?` 都能往返）；
 * - 目录形态统一保留尾部 `/`，相对地址才有稳定的解析基准；
 * - UNC（`\\server\share`）**不生成也不反解**：本协议只服务本机盘符路径。
 */

import { dirName, toFileKey } from './windows-path'

/** 协议名固定（票面约定，不叫 `media`/`asset`）。 */
export const ASSET_SCHEME = 'md-asset'

const ASSET_PREFIX = `${ASSET_SCHEME}://`

const DRIVE_ABSOLUTE = /^[a-z]:[\\/]/i

/** 远程 / 内联资源原样透传；本地文件一律走协议。 */
const PASSTHROUGH_SRC = /^(?:https?|data|blob):/i

/** 任何带 scheme 或 `//` 开头的地址（`file:`、`javascript:` 等）。 */
const ABSOLUTE_SRC = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i

/**
 * 目录绝对路径 → `md-asset://` 基准 URL；不是「盘符 + 绝对路径」时返回 null。
 *
 * 传 `null`（未保存文档）也返回 null：调用方据此降级成 `unresolved` 占位，
 * 不允许回退成原文 `src`（ADR-0006：不偷偷读本地文件）。
 */
export function assetBaseUrl(directory: string | null | undefined): string | null {
  if (typeof directory !== 'string') return null
  const raw = directory.trim()
  if (raw === '') return null
  // UNC 与设备路径不在本协议范围内：`\\server\share`、`\\?\C:\...`
  if (raw.startsWith('\\\\') || raw.startsWith('//')) return null
  if (!DRIVE_ABSOLUTE.test(raw)) return null

  const forward = raw.replace(/\\/g, '/')
  const drive = forward.slice(0, 1).toLowerCase()
  const rest = forward
    .slice(2)
    .replace(/\/{2,}/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
  const segments = rest === '' ? [] : rest.split('/')
  const encoded = segments.map((segment) => encodeURIComponent(segment)).join('/')
  return `${ASSET_PREFIX}/${drive}:/${encoded === '' ? '' : `${encoded}/`}`
}

/**
 * `md-asset://` URL → Windows 绝对路径（反斜杠、盘符大写）；非法形态返回 null。
 *
 * 反解是白名单校验的入口，所以严格：编码后的段里再出现 `/`、`\` 或 `..`
 * 说明有人在用编码做穿越（`%2e%2e`），一律拒绝。
 */
export function assetUrlToPath(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null
  const raw = url.trim()
  if (!raw.toLowerCase().startsWith(ASSET_PREFIX)) return null

  let rest = raw.slice(ASSET_PREFIX.length)
  const cut = rest.search(/[?#]/)
  if (cut >= 0) rest = rest.slice(0, cut)
  // 期望形态：`/c:/Users/x/`（host 为空、盘符前有一个分隔符）
  if (!rest.startsWith('/')) return null
  rest = rest.slice(1)

  const driveMatch = /^([a-z]):(.*)$/i.exec(rest)
  if (!driveMatch) return null
  const [, drive, tail] = driveMatch
  if (tail !== '' && !tail.startsWith('/')) return null

  const parts = tail.split('/').slice(1)
  // 尾部 `/` 是目录形态，不是空段；其余空段（`//`）属非法形态
  const trailingSlash = tail.endsWith('/')
  const encodedSegments = trailingSlash ? parts.slice(0, -1) : parts
  const segments: string[] = []
  for (const encoded of encodedSegments) {
    let decoded: string
    try {
      decoded = decodeURIComponent(encoded)
    } catch {
      return null
    }
    if (decoded === '' || decoded === '.' || decoded === '..') return null
    // 段里出现分隔符 = 用编码伪造层级；`%2F` / `%5C` 都算
    if (/[\\/]/.test(decoded)) return null
    segments.push(decoded)
  }

  const head = `${drive.toUpperCase()}:\\`
  if (segments.length === 0) return head
  return `${head}${segments.join('\\')}${trailingSlash ? '\\' : ''}`
}

/**
 * 渲染层用：把 Markdown 里的图片地址解析成可加载 URL。
 *
 * - 远程（`http`/`https`）、`data:`、`blob:` 原样透传；
 * - `file:` 及其他协议返回 null（Electron 侧不放开 `file://`，ADR-0006）；
 * - 未保存文档（`docPath === null`）返回 null；
 * - 相对地址必须落在文档目录内，解析出目录外（`../..`）返回 null。
 *
 * 返回 null 时调用方只能降级，**不许**回退成原文 `src`。
 */
export function resolveLocalAssetUrl(src: string, docPath: string | null): string | null {
  const trimmed = src.trim()
  if (trimmed === '') return null
  if (PASSTHROUGH_SRC.test(trimmed)) return trimmed
  if (ABSOLUTE_SRC.test(trimmed)) return null
  if (!docPath) return null

  const base = assetBaseUrl(dirName(docPath))
  if (!base) return null

  let resolved: URL
  try {
    resolved = new URL(trimmed.replace(/\\/g, '/'), base)
  } catch {
    return null
  }
  // 目录边界：`../x.png` 解析后落在基准之外，直接拒绝
  if (!resolved.href.startsWith(base)) return null
  return resolved.href
}

/** 文档目录的比较键（白名单查表用）；拿不到目录返回 null。 */
export function assetRootKey(docPath: string | null): string | null {
  if (!docPath) return null
  const directory = dirName(docPath)
  if (!DRIVE_ABSOLUTE.test(directory)) return null
  return toFileKey(directory)
}
