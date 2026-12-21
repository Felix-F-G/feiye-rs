/**
 * CSS 里的 `url()` 内联（KaTeX 字体、代码主题里的图片等）。
 *
 * 导出物 CSP 是 `font-src data:`，所以字体必须先变成 data URI；本包不读文件系统，
 * 由调用方注入 `AssetLoader`（字体等 `url()` 资源经它取回内联，Node 单测注入 fake）。
 */
import type { AssetLoader, ExportRenderOptions, ExportWarning } from './types'

const CSS_URL = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g

function isInline(src: string): boolean {
  return src.startsWith('data:') || src.startsWith('#')
}

/** 远程 `url()` 保留原样并记 warning：打开文档即回连，属于隐私问题，用户该知道。 */
function isRemote(src: string): boolean {
  return /^(?:https?:)?\/\//i.test(src)
}

export function collectCssUrls(css: string): string[] {
  const urls = new Set<string>()
  for (const match of css.matchAll(CSS_URL)) {
    const src = match[2]?.trim()
    if (src !== undefined && src.length > 0 && !isInline(src) && !isRemote(src)) urls.add(src)
  }
  return [...urls]
}

const FONT_SRC_DECL = /(\bsrc\s*:\s*)([^;{}]+)/g
/** 兜底字体格式：KaTeX 每个字重写 `woff2 + woff + ttf` 三条。 */
const LEGACY_FONT_URL = /\.(?:woff|ttf|otf)(?:[?#][^)"']*)?$/i

/**
 * 只留 `woff2` 字体源，去掉 `woff` / `ttf` 兜底。
 *
 * KaTeX 的 `@font-face` 每个字重写三条 `url()`，60 个字体全内联等于多背两份无用字体
 * （约 2/3 的字体体积）。目标平台只有 Windows 11 的 Edge/Chromium，`woff2` 全支持
 * （与 W0-9 预览包「去冗余字体」同一口径）。
 *
 * 只改 `src:` 声明；同一 `src` 里必须还有非兜底候选时才删，删完为空就整条保留——
 * 宁可多内联，也不让 `@font-face` 变成空 `src`（那会让公式整段回退系统字体）。
 */
export function pruneLegacyFontFormats(css: string): string {
  return css.replace(FONT_SRC_DECL, (whole, head: string, body: string) => {
    const entries = body
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
    const kept = entries.filter((entry) => {
      const url = /url\(\s*(['"]?)([^'")]+)\1\s*\)/.exec(entry)?.[2]?.trim()
      return url === undefined || !LEGACY_FONT_URL.test(url)
    })
    if (kept.length === entries.length || kept.length === 0) return whole
    return `${head}${kept.join(', ')}`
  })
}

export async function inlineCssUrls(
  css: string,
  loader: AssetLoader | undefined,
  options: ExportRenderOptions,
  warnings: ExportWarning[],
): Promise<string> {
  if (loader === undefined) return css

  const maxBytes = options.maxImageBytes ?? 5 * 1024 * 1024
  const timeoutMs = options.assetTimeoutMs ?? 10_000
  const replacements = new Map<string, string>()

  await Promise.all(
    collectCssUrls(css).map(async (src) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const data = await Promise.race([
          loader.load(src),
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), timeoutMs)
          }),
        ])
        if (data === null || data.bytes > maxBytes) {
          warnings.push({
            code: 'CSS_ASSET_NOT_EMBEDDED',
            message: '字体/图片资源未能内联，导出物里仍引用相对路径，离线打开可能缺字',
            source: src,
          })
          return
        }
        replacements.set(src, data.dataUri)
      } catch (error) {
        warnings.push({
          code: 'CSS_ASSET_NOT_EMBEDDED',
          message: `资源读取失败，未内联：${error instanceof Error ? error.message : String(error)}`,
          source: src,
        })
      } finally {
        if (timer !== undefined) clearTimeout(timer)
      }
    }),
  )

  if (replacements.size === 0) return css
  return css.replace(CSS_URL, (whole, _quote: string, src: string) => {
    const data = replacements.get(src.trim())
    return data === undefined ? whole : `url("${data}")`
  })
}

/** 远程 `url()` 的 warning 单独走一遍：它们不加载，只提示。 */
export function warnRemoteCssUrls(css: string, warnings: ExportWarning[]): void {
  for (const match of css.matchAll(CSS_URL)) {
    const src = match[2]?.trim()
    if (src !== undefined && isRemote(src)) {
      warnings.push({
        code: 'CSS_ASSET_NOT_EMBEDDED',
        message: '样式里引用了远程资源，打开文档时会回连网络',
        source: src,
      })
    }
  }
}
