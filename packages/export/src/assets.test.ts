/**
 * M0-9 自包含的另一半：CSS 里的 `url()`（KaTeX 字体）内联。
 *
 * 票面验收「KaTeX CSS/字体全部内联」只能靠这条链路证明：调用方注入 `katex.min.css` 原文，
 * 字体由 `AssetLoader` 读成 data URI，最终 `<style>` 里不许再出现 `url(fonts/…)`。
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { parseDocument } from '@md-studio/markdown-core'
import { tokensFor } from '@md-studio/themes'
import { describe, expect, it } from 'vitest'
import { collectCssUrls, inlineCssUrls, pruneLegacyFontFormats, warnRemoteCssUrls } from './assets'
import { EXPORT_CSP, exportHtml, renderDocument, type AssetLoader } from './index'
import type { ExportRenderOptions, ExportWarning, ResolvedTheme } from './types'

/**
 * 真实 KaTeX 样式表原文。
 *
 * 为什么用 `node:fs` 而不是 `import css from 'katex/dist/katex.min.css?raw'`：Vitest 会把
 * `*.css?raw` / `?inline` 都交给 CSS 处理链，当前配置下拿到空串（实测 0 字节），测了等于没测。
 * 只有测试文件允许碰 `node:*`（dependency-cruiser 的 `no-node-builtins-outside-host` 豁免
 * `.test.ts`），产品代码仍然零 fs。
 */
const katexCss = readFileSync(
  createRequire(import.meta.url).resolve('katex/dist/katex.min.css'),
  'utf8',
)

const lightTheme: ResolvedTheme = {
  id: 'light',
  mode: 'light',
  tokens: tokensFor('light'),
}

/** 每个字体文件都返回同一段假 data URI，够断言「被替换」且不必读真实 800KB。 */
const fontLoader = (): AssetLoader => ({
  load: async (src) => ({ dataUri: `data:font/woff2;base64,${src.length}`, bytes: 64 }),
})

const options = (overrides: Partial<ExportRenderOptions> = {}): ExportRenderOptions => ({
  theme: lightTheme,
  docPath: 'C:\\docs\\demo.md',
  ...overrides,
})

describe('collectCssUrls', () => {
  it('去重、跳过 data:/锚点/远程，只留需要读的本地相对路径', () => {
    const css = [
      '@font-face{src:url(fonts/a.woff2)}',
      "@font-face{src:url('fonts/b.woff2') format('woff2')}",
      '@font-face{src:url("fonts/a.woff2")}',
      '.x{background:url(data:image/png;base64,AAA)}',
      '.y{filter:url(#id)}',
      '.z{background:url(https://cdn.example/x.png)}',
    ].join('\n')
    expect(collectCssUrls(css)).toEqual(['fonts/a.woff2', 'fonts/b.woff2'])
  })
})

describe('pruneLegacyFontFormats：只留 woff2', () => {
  it('真实 katex.min.css：60 条 url() 收到 20 条 woff2，woff/ttf 一条不剩', () => {
    const pruned = pruneLegacyFontFormats(katexCss)
    const urls = collectCssUrls(pruned)
    expect(urls).toHaveLength(20)
    expect(urls.every((url) => url.endsWith('.woff2'))).toBe(true)
    // 每个 @font-face 的 src 仍非空、仍是合法逗号分隔
    expect(pruned).not.toMatch(/src\s*:\s*[;}]/)
    expect(pruned).not.toMatch(/,\s*,/)
  })

  it('保留 local() 与 data:、保留不带格式后缀的 url()，只删 woff/ttf/otf', () => {
    const css =
      '@font-face{src:local("KaTeX_Main"),url(fonts/a.woff2) format("woff2"),url(fonts/a.woff) format("woff"),url(fonts/a.ttf) format("truetype")}'
    const pruned = pruneLegacyFontFormats(css)
    expect(pruned).toContain('local("KaTeX_Main")')
    expect(pruned).toContain('url(fonts/a.woff2) format("woff2")')
    expect(pruned).not.toContain('a.woff)')
    expect(pruned).not.toContain('a.ttf')
  })

  it('src 里只有兜底格式时整条保留：宁可多内联也不让 @font-face 变空', () => {
    const css = '@font-face{src:url(fonts/only.woff) format("woff")}'
    expect(pruneLegacyFontFormats(css)).toBe(css)
  })

  it('不动非 src 声明里的 url()（背景图等）', () => {
    const css = '.x{background-image:url(images/bg.woff)}'
    expect(pruneLegacyFontFormats(css)).toBe(css)
  })
})

describe('KaTeX 字体：真实 katex.min.css', () => {
  it('内联后 `<style>` 里没有 url(fonts/…)，字体走 data:', async () => {
    const warnings: ExportWarning[] = []
    const css = await inlineCssUrls(pruneLegacyFontFormats(katexCss), fontLoader(), options(), warnings)
    expect(warnings).toEqual([])
    expect(css).not.toContain('url(fonts/')
    expect(css).toContain('data:font/woff2;base64,')
    // 选择器与其余 CSS 原样保留（不是只留 @font-face）
    expect(css).toContain('.katex')
  })

  it('没有 AssetLoader：原样返回，不记 warning（调用方显式选择不内联）', async () => {
    const warnings: ExportWarning[] = []
    const css = await inlineCssUrls(katexCss, undefined, options(), warnings)
    expect(css).toBe(katexCss)
    expect(warnings).toEqual([])
  })

  it('字体读不到：保留原 url + 每个条目一条 CSS_ASSET_NOT_EMBEDDED', async () => {
    const warnings: ExportWarning[] = []
    const loader: AssetLoader = { load: async () => null }
    const css = await inlineCssUrls('@font-face{src:url(fonts/a.woff2)}', loader, options(), warnings)
    expect(css).toContain('url(fonts/a.woff2)')
    expect(warnings).toHaveLength(1)
    expect(warnings[0]?.code).toBe('CSS_ASSET_NOT_EMBEDDED')
    expect(warnings[0]?.source).toBe('fonts/a.woff2')
  })

  it('超过单资源上限同样不内联（不会把导出物撑爆）', async () => {
    const warnings: ExportWarning[] = []
    const loader: AssetLoader = {
      load: async () => ({ dataUri: 'data:font/woff2;base64,AAAA', bytes: 6 * 1024 * 1024 }),
    }
    const css = await inlineCssUrls('@font-face{src:url(fonts/big.woff2)}', loader, options(), warnings)
    expect(css).toContain('url(fonts/big.woff2)')
    expect(warnings.map((warning) => warning.code)).toEqual(['CSS_ASSET_NOT_EMBEDDED'])
  })

  it('loader 抛错不中断：其余字体照常内联', async () => {
    const warnings: ExportWarning[] = []
    const loader: AssetLoader = {
      load: async (src) => {
        if (src.endsWith('bad.woff2')) throw new Error('EACCES')
        return { dataUri: 'data:font/woff2;base64,OK', bytes: 2 }
      },
    }
    const css = await inlineCssUrls(
      '@font-face{src:url(fonts/bad.woff2)}\n@font-face{src:url(fonts/good.woff2)}',
      loader,
      options(),
      warnings,
    )
    expect(css).not.toContain('url(fonts/good.woff2)')
    expect(css).toContain('url(fonts/bad.woff2)')
    expect(warnings).toHaveLength(1)
    expect(warnings[0]?.message).toContain('EACCES')
  })
})

describe('远程 url()', () => {
  it('只 warning 不改写：导出物里仍引用远程资源，用户要知道打开即回连', () => {
    const warnings: ExportWarning[] = []
    warnRemoteCssUrls('.x{background:url(https://cdn.example/x.png)}', warnings)
    expect(warnings.map((warning) => warning.code)).toEqual(['CSS_ASSET_NOT_EMBEDDED'])
    expect(warnings[0]?.source).toBe('https://cdn.example/x.png')
  })
})

describe('端到端：含 KaTeX 的导出物自包含', () => {
  it('styleSheets.katex 注入后，字体 data URI 落进最终 HTML，CSP font-src data: 对得上', async () => {
    const markdown = '行内 $a^2+b^2$ 与块公式\n\n$$\n\\int_0^1 x\\,dx\n$$\n'
    const result = await exportHtml({
      markdown,
      docPath: 'C:\\docs\\formula.md',
      theme: lightTheme,
      styleSheets: { katex: katexCss },
      assetLoader: fontLoader(),
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const { html } = result.value
    expect(html).toContain(EXPORT_CSP)
    expect(html).toContain('data:font/woff2;base64,')
    expect(html).not.toContain('url(fonts/')
    expect(result.value.warnings).toEqual([])
  })

  it('renderDocument 先裁格式再内联：真实 KaTeX 只读 20 个 woff2，不读 woff/ttf', async () => {
    let calls = 0
    const loader: AssetLoader = {
      load: async () => {
        calls += 1
        return { dataUri: 'data:font/woff2;base64,ONCE', bytes: 4 }
      },
    }
    const { ast } = parseDocument('x')
    const doc = await renderDocument(ast, options({ styleSheets: { katex: katexCss }, assetLoader: loader }))
    expect(doc.css).toContain('data:font/woff2;base64,ONCE')
    // 60 条 url() 里只有 20 个 woff2 需要通过 loader 读；woff/ttf 在裁剪阶段就删了
    expect(calls).toBe(20)
  })
})
