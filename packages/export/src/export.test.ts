/**
 * M0-9 导出单文件 HTML：端到端单测（TDD 红→绿，票面验收逐条对应）。
 *
 * 不碰 DOM、不读文件、不发网络：math/diagram/code/assetLoader 全部注入 fake，
 * 只有一条 KaTeX、一条 Shiki 走真实适配器，用来钉「依赖真的能用」。
 */
import { readFileSync } from 'node:fs'
import { buildOutline, headingIds, parseDocument } from '@md-studio/markdown-core'
import { tokensFor } from '@md-studio/themes'
import type { DiagramRenderer, MathRenderer, Sanitizer } from '@md-studio/widgets/render'
import { describe, expect, it, vi } from 'vitest'
import {
  EXPORT_CSP,
  composeHtml,
  createKatexMathRenderer,
  createShikiHighlighter,
  exportHtml,
  renderDocument,
  type AssetLoader,
  type CodeHighlighter,
  type ExportRenderOptions,
  type ExportWarning,
  type ResolvedTheme,
} from './index'

const lightTheme: ResolvedTheme = {
  id: 'light',
  mode: 'light',
  tokens: tokensFor('light'),
}

const fakeMath: MathRenderer = {
  renderToString: (tex, { displayMode }) =>
    `<span class="fake-katex${displayMode ? ' fake-katex--display' : ''}">${tex}</span>`,
}

const baseOptions = (overrides: Partial<ExportRenderOptions> = {}): ExportRenderOptions => ({
  theme: lightTheme,
  docPath: 'C:\\docs\\demo.md',
  math: fakeMath,
  ...overrides,
})

const diagramOf = (): DiagramRenderer & { render: ReturnType<typeof vi.fn> } => {
  const render = vi.fn(async (code: string, key: string) => `<svg data-key="${key}">${code}</svg>`)
  return { render }
}

const loaderOf = (files: Readonly<Record<string, string>>): AssetLoader => ({
  load: async (src) =>
    src in files ? { dataUri: files[src] ?? '', bytes: (files[src] ?? '').length } : null,
})

const warningCodes = (warnings: readonly ExportWarning[]): string[] =>
  warnings.map((warning) => warning.code)

async function renderHtml(
  markdown: string,
  overrides: Partial<ExportRenderOptions> = {},
): Promise<{ html: string; warnings: readonly ExportWarning[]; title: string }> {
  const ast = parseDocument(markdown).ast
  const doc = await renderDocument(ast, baseOptions(overrides))
  const html = composeHtml(doc, lightTheme.mode)
  return { html, warnings: doc.warnings, title: doc.meta.title }
}

describe('exportHtml：文档骨架与零脚本', () => {
  it('产出完整文档：doctype / charset / title / 内联 CSS / data-theme', async () => {
    const result = await exportHtml({
      markdown: '# 标题\n\n正文 **粗**。\n',
      docPath: '/docs/demo.md',
      theme: lightTheme,
      math: fakeMath,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return

    const { html } = result.value
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('<meta charset="utf-8">')
    // M0-49 定名：generator 用户可见（页面信息），内部名不改不涉及此处
    expect(html).toContain('<meta name="generator" content="扉页">')
    expect(html).toContain('<title>标题</title>')
    expect(html).toContain('data-theme="light"')
    expect(html).toContain('<style>')
    // token 单源：导出物内联的就是编辑期同一份 CSS 变量
    expect(html).toContain('--md-bg-subtle')
    // 单主题烤色（ADR-0005 2026-11-12 修订）：亮色导出物里不带暗色覆盖块
    expect(html).not.toContain('[data-theme="dark"]')
    expect(html).toContain(`--md-bg: ${tokensFor('light')['--md-bg']};`)
    expect(html).toContain('<main class="md-document" data-md-mode="export">')
    expect(result.value.title).toBe('标题')
  })

  it('暗色导出：:root 直接烤暗色 token，仍不出 [data-theme="dark"] 死代码', async () => {
    const darkTheme: ResolvedTheme = { id: 'dark', mode: 'dark', tokens: tokensFor('dark') }
    const result = await exportHtml({
      markdown: '# 标题\n',
      docPath: '/docs/demo.md',
      theme: darkTheme,
      math: fakeMath,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return

    const { html } = result.value
    expect(html).toContain('data-theme="dark"')
    expect(html).toContain(`--md-bg: ${tokensFor('dark')['--md-bg']};`)
    // 亮色值不得混进暗色导出物（取色等值比较，不是宽松匹配）
    expect(html).not.toContain(`--md-bg: ${tokensFor('light')['--md-bg']};`)
    expect(html).not.toContain('[data-theme="dark"]')
  })

  it('CSP 五项逐字固定，导出物里任何脚本形态都不存在', async () => {
    const { html } = await renderHtml(
      '# t\n\n正文 <https://example.com>\n\n```js\nconst a = 1\n```\n',
    )

    expect(html).toContain(
      `<meta http-equiv="Content-Security-Policy" content="${EXPORT_CSP.replace(/"/g, '&quot;')}">`,
    )
    expect(EXPORT_CSP).toBe(
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'",
    )
    expect(html).not.toMatch(/<script\b/i)
    expect(html).not.toMatch(/\son[a-z]+\s*=/i)
    expect(html).not.toMatch(/javascript:/i)
  })

  it('R3-18：屏幕态版心规则随 structural 样式表进 <style>（@media screen .md-document 版心），打印片段仍带 max-width:none', async () => {
    // 真实渲染层装配：base.css + widgets.css + print.css 按序拼成 structural（apps/desktop/src/services/export-html.ts）。
    // vitest 下 `?raw` 走 CSS 处理链得空串（见 assets.test.ts / katex-css.test.ts），这里用 node:fs 读原文同一份源。
    const themesDir = new URL('../../../themes/', import.meta.url)
    const structural = ['base.css', 'widgets.css', 'print.css']
      .map((file) => readFileSync(new URL(file, themesDir), 'utf8'))
      .join('\n\n')
    const ast = parseDocument('# 标题\n\n正文\n').ast
    const doc = await renderDocument(ast, baseOptions({ styleSheets: { structural } }))
    const html = composeHtml(doc, 'light')

    // 屏幕态版心规则进了导出 <style>：取 --editor-measure、居中、padding
    expect(html).toContain('@media screen')
    expect(html).toMatch(/\.md-document\s*\{[^}]*max-width:\s*var\(--editor-measure\s*,\s*40em\)/)
    expect(html).toMatch(/\.md-document\s*\{[^}]*margin-inline:\s*auto/)
    // 打印段仍在、max-width:none 未被覆盖（print.css 结构规则在 base 之后拼入）
    expect(html).toMatch(/@media print\s*\{[\s\S]*\.md-document\s*\{[^}]*max-width:\s*none/)
    // 用带 `{` 的实际规则位置比（注释里提到的 `@media print` 不算）；屏幕版心在 print 段之前
    expect(html.indexOf('@media screen {')).toBeLessThan(html.indexOf('@media print {'))
    // 打印变体：仍挂 md-export--print、仍内联 PRINT_CSS（作用域钉不回归）
    const printHtml = composeHtml(doc, 'light', { print: true })
    expect(printHtml).toContain('<body class="md-export md-export--print">')
    expect(printHtml).toContain('print-color-adjust: exact')
  })

  it('没有 h1 时标题取文件名；print 走打印版式类名', async () => {
    const ast = parseDocument('## 只有二级\n')
    const doc = await renderDocument(ast.ast, baseOptions({ docPath: 'D:\\notes\\周报.md' }))
    const html = composeHtml(doc, 'light', { print: true })

    expect(doc.meta.title).toBe('周报')
    expect(html).toContain('<body class="md-export md-export--print">')
  })
})

describe('front matter 与 <title>（M0-19 导出侧）', () => {
  it('front matter 的 title 优先于首个 h1，正文与标题都不带 front matter 文本', async () => {
    const markdown = '---\ntitle: My Doc\nsubtitle: x\n---\n\n# H1 Title\n\nbody text\n'
    const result = await exportHtml({
      markdown,
      theme: lightTheme,
      docPath: 'C:\\docs\\demo.md',
    })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('导出失败：' + result.code)
    expect(result.value.title).toBe('My Doc')
    expect(result.value.html).toContain('<title>My Doc</title>')
    expect(result.value.html).not.toContain('H1 Title</title>')
    // 等长遮蔽：AST 里没有 frontmatter 块，导出侧没有「跳过 yaml」的分支
    expect(result.value.html).not.toContain('title:')
    expect(result.value.html).not.toContain('subtitle')
    expect(result.value.warnings).toHaveLength(0)
  })

  it('title 不是字符串（数组/映射）时回退到首个 h1', async () => {
    const markdown = '---\ntitle: [a, b]\n---\n\n# H1 Title\n'
    const { title, html } = await renderHtml(markdown)

    expect(title).toBe('H1 Title')
    expect(html).toContain('<title>H1 Title</title>')
  })

  it('title 只有空白时回退到首个 h1', async () => {
    const markdown = "---\ntitle: '   '\n---\n\n# H1 Title\n"
    const { title } = await renderHtml(markdown)

    expect(title).toBe('H1 Title')
  })

  it('YAML 非法：data 缺席，导出不抛，回退到文件名', async () => {
    const markdown = '---\ntitle: [unclosed\n---\n\n## 只有二级标题\n'
    const result = await exportHtml({
      markdown,
      theme: lightTheme,
      docPath: 'C:\\docs\\broken-frontmatter.md',
    })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('导出失败：' + result.code)
    expect(result.value.title).toBe('broken-frontmatter')
  })

  it('renderDocument 允许调用方直接传 FrontMatter（AST 复用处）', async () => {
    const parsed = parseDocument('---\ntitle: From Data\n---\n\n# H1 Title\n')
    const doc = await renderDocument(parsed.ast, baseOptions(), parsed.frontMatter)

    expect(doc.meta.title).toBe('From Data')
  })
})

describe('标题锚点与大纲同源', () => {
  it('空标题、纯标点标题都占位，导出 id 序列与 headingIds(ast) 完全相等', async () => {
    // 票面 fixture：`# ???` / 空标题 / `# !!!` —— 大纲不出树，但 id 必须占位
    const markdown = '# ???\n\n#\n\n# !!!\n\n## 正常标题\n\n### 再来一个\n'
    const ast = parseDocument(markdown).ast
    const ids = headingIds(ast)
    const outline = buildOutline(ast)

    const doc = await renderDocument(ast, baseOptions())
    const exported = [...doc.bodyHtml.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1] ?? '')

    expect(exported).toEqual([...ids.values()])
    expect(exported.length).toBe(5)
    // 大纲只出非空标题，但它的 id 必须被导出物包含（点侧栏能跳）
    for (const node of outline) expect(exported).toContain(node.id)
    expect(doc.meta.headingIds).toEqual(exported)
  })

  it('导出的标题 id 不按顺序自己生成：有重复 slug 时序号与大纲一致', async () => {
    const markdown = '# 重复\n\n# 重复\n\n# 重复-1\n'
    const ast = parseDocument(markdown).ast
    const doc = await renderDocument(ast, baseOptions())
    const exported = [...doc.bodyHtml.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1] ?? '')

    expect(exported).toEqual([...headingIds(ast).values()])
  })
})

describe('GFM 与公式/代码', () => {
  it('表格、任务列表、删除线、自动链接', async () => {
    const { html } = await renderHtml(
      [
        '| 左 | 中 | 右 |',
        '| :- | :-: | -: |',
        '| 1 | 2 | 3 |',
        '',
        '- [x] 完成',
        '- [ ] 未完成',
        '',
        '~~删除~~ 与 https://example.com',
        '',
      ].join('\n'),
    )

    expect(html).toContain('<div class="md-table md-table--scroll">')
    expect(html).toContain('<table class="md-table__grid">')
    expect(html).toContain('md-table__cell--left')
    expect(html).toContain('md-table__cell--center')
    expect(html).toContain('md-table__cell--right')
    expect(html).toContain('class="md-list md-task-list"')
    expect(html).toMatch(/<input type="checkbox" class="md-task-checkbox" disabled checked>/)
    expect(html).toMatch(/<input type="checkbox" class="md-task-checkbox" disabled>/)
    expect(html).toContain('<del>删除</del>')
    expect(html).toContain('href="https://example.com"')
  })

  it('行内与块公式都进 K 档结构（注入 renderer 的字符串原样内插）', async () => {
    const { html } = await renderHtml('行内 $a^2$\n\n$$\n\\int_0^1 x\\,dx\n$$\n')

    expect(html).toContain('<span class="md-math md-math--inline"><span class="fake-katex">a^2</span></span>')
    expect(html).toContain('<div class="md-math md-math--block"><span class="fake-katex fake-katex--display">')
  })

  it('公式语法错误降级为错误面板，不中断整篇（M1-28 协同面导出形态）', async () => {
    const brokenMath: MathRenderer = {
      renderToString: () => {
        throw new Error('KaTeX parse error')
      },
    }
    const { html } = await renderHtml('前 $\\frac{1}{$ 后\n\n正文还在\n', { math: brokenMath })

    expect(html).toContain(
      '<span class="md-math md-math--inline md-math--error" data-md-state="error" role="alert">',
    )
    expect(html).toContain('<span class="md-math-error__summary">渲染失败</span>')
    expect(html).toContain('\\frac{1}{')
    expect(html).toContain('正文还在')
  })

  it('真实适配器的错误面板导出形态固定（M1-28 硬要求①）：摘要用 rawMessage、源码保留、位置标记在出错字符上', async () => {
    const { html } = await renderHtml('$\\foo$ 后文', { math: createKatexMathRenderer() })

    expect(html).toContain(
      '<span class="md-math md-math--inline md-math--error" data-md-state="error" role="alert">',
    )
    expect(html).toContain('<span class="md-math-error__summary">Undefined control sequence: \\foo</span>')
    expect(html).toContain('<span class="md-math-error__token">\\</span>')
    expect(html).toContain('md-math-error__source')
    expect(html).toContain('后文')
  })

  it('代码块走注入的 Shiki 高亮器，失败降级转义源码 + warning', async () => {
    const code: CodeHighlighter = {
      highlight: (source, { lang }) => `<pre class="shiki" data-lang="${lang}"><code>${source}</code></pre>`,
    }
    const ok = await renderHtml('```ts\nconst a: number = 1\n```\n', { code })
    expect(ok.html).toContain('<pre class="shiki" data-lang="ts">')

    const failing: CodeHighlighter = {
      highlight: () => {
        throw new Error('shiki boom')
      },
    }
    const bad = await renderHtml('```py\nprint(1)\n```\n', { code: failing })
    expect(bad.html).toContain('<pre class="md-code"><code class="language-py">print(1)</code></pre>')
    expect(warningCodes(bad.warnings)).toContain('CODE_HIGHLIGHT_FAILED')
  })

  it('真实 KaTeX 适配器能跑（依赖可用性），输出含 MathML', async () => {
    const { html } = await renderHtml('$E=mc^2$\n', { math: createKatexMathRenderer() })

    expect(html).toContain('class="katex"')
    expect(html).toContain('<math')
  })
})

describe('图片：默认内联，失败落占位', () => {
  it('相对图片读成 data URI；同一 URL 只读一次', async () => {
    const load = vi.fn(async (src: string) => ({
      dataUri: `data:image/png;base64,${src}`,
      bytes: 10,
    }))
    const { html } = await renderHtml('![图](a.png)\n\n![又一张](a.png)\n\n![b](b.png)\n', {
      assetLoader: { load },
    })

    expect(html).toContain('src="data:image/png;base64,a.png"')
    expect(html).toContain('src="data:image/png;base64,b.png"')
    expect(load).toHaveBeenCalledTimes(2)
  })

  // 期望订正（2026-11-16，Chief M1-52 验收①）：读不到/超限/异常不许再「保留原 URL 静默缺图」，
  // 产物必须落可见占位。旧断言 `src="missing.png"` 是旧契约，随需求改——不是实现让步、不放宽。
  it('读不到 / 超限 / 异常都记 warning 且产物落占位，不中断', async () => {
    const missing = await renderHtml('![x](missing.png)\n\n后文\n', {
      assetLoader: loaderOf({}),
    })
    expect(missing.html).not.toContain('src="missing.png"')
    expect(missing.html).toContain('data-md-state="unresolved"')
    expect(missing.html).toContain('<span class="md-image-alt">x</span>')
    expect(warningCodes(missing.warnings)).toContain('IMAGE_NOT_EMBEDDED')
    expect(missing.html).toContain('后文')

    const big = await renderHtml('![x](big.png)\n', {
      assetLoader: loaderOf({ 'big.png': 'data:image/png;base64,AAAA' }),
      maxImageBytes: 3,
    })
    expect(warningCodes(big.warnings)).toContain('IMAGE_TOO_LARGE')
    expect(big.html).toContain('data-md-state="unresolved"')

    const throwing: AssetLoader = {
      load: async () => {
        throw new Error('io error')
      },
    }
    const bad = await renderHtml('![x](a.png)\n', { assetLoader: throwing })
    expect(warningCodes(bad.warnings)).toContain('IMAGE_NOT_EMBEDDED')
    expect(bad.html).toContain('data-md-state="unresolved"')
  })

  it('loader 缺席：一条文档级 warning + 每图占位，不逐图刷屏', async () => {
    const { html, warnings } = await renderHtml('![一](a.png)\n\n![二](b.png)\n', {})

    const missing = warnings.filter((warning) => warning.code === 'IMAGE_NOT_EMBEDDED')
    expect(missing).toHaveLength(1)
    expect(html).not.toContain('src="a.png"')
    expect(html).not.toContain('src="b.png"')
    expect(html.match(/data-md-state="unresolved"/g)).toHaveLength(2)
  })

  it('loader 缺席 + data 图：不告警（data 已内联，无缺失）', async () => {
    const { html, warnings } = await renderHtml(
      '![x](data:image/png;base64,AAAA)\n',
      {},
    )

    expect(warnings).toHaveLength(0)
    expect(html).toContain('src="data:image/png;base64,AAAA"')
  })

  // copy-as-html 的 `imageMode: 'link'` 是剪贴板临时通道的有意设计（Chief 令不许顺手改）：
  // 静默保留原 URL、零 warning，与本票的导出失败可见化无关。
  it('imageMode: link + loader 缺席：照旧静默保留原 URL，零 warning', async () => {
    const { html, warnings } = await renderHtml('![x](a.png)\n', { imageMode: 'link' })

    expect(warnings).toHaveLength(0)
    expect(html).toContain('src="a.png"')
  })

  it('imageMode: link 时不读资源', async () => {
    const load = vi.fn(async () => ({ dataUri: 'data:image/png;base64,X', bytes: 1 }))
    const { html } = await renderHtml('![x](a.png)\n', {
      assetLoader: { load },
      imageMode: 'link',
    })

    expect(load).not.toHaveBeenCalled()
    expect(html).toContain('src="a.png"')
  })

  it('远程图：loader 读到即内联 data URI，产物零回连（Chief M1-52 验收②）', async () => {
    const { html, warnings } = await renderHtml('![远](https://e.com/a.png)\n', {
      assetLoader: loaderOf({ 'https://e.com/a.png': 'data:image/png;base64,REM' }),
    })

    expect(html).toContain('src="data:image/png;base64,REM"')
    expect(html).not.toContain('src="https://e.com/a.png"')
    expect(warnings).toHaveLength(0)
  })

  it('远程图读失败：占位 + warning，与相对图同口径', async () => {
    const { html, warnings } = await renderHtml('![远](https://e.com/a.png)\n', {
      assetLoader: loaderOf({}),
    })

    expect(html).toContain('data-md-state="unresolved"')
    expect(html).not.toContain('src="https://e.com/a.png"')
    expect(warningCodes(warnings)).toContain('IMAGE_NOT_EMBEDDED')
  })
})

describe('Mermaid：导出侧主动预渲染', () => {
  const five = [
    '```mermaid',
    'graph TD; A-->B',
    '```',
    '',
    '```mermaid',
    'graph TD; B-->C',
    '```',
    '',
    '```mermaid',
    'graph TD; C-->D',
    '```',
    '',
    '```mermaid',
    'graph TD; D-->E',
    '```',
    '',
    '```mermaid',
    'graph TD; E-->F',
    '```',
    '',
  ].join('\n')

  it('5 张图全部内联成 SVG（不依赖编辑器实例/可见性门控）', async () => {
    const diagram = diagramOf()
    const { html, warnings } = await renderHtml(five, { diagram })

    expect(diagram.render).toHaveBeenCalledTimes(5)
    expect(html.match(/<div class="md-diagram" data-md-state="ready"/g)).toHaveLength(5)
    expect(html.match(/<svg data-key="mermaid:light:/g)).toHaveLength(5)
    expect(html).not.toContain('md-diagram__skeleton')
    expect(warnings).toHaveLength(0)
  })

  it('渲染器抛错：该块错误态 + warning，其余图继续', async () => {
    const render = vi.fn(async (code: string) => {
      if (code.includes('B-->C')) throw new Error('mermaid parse error')
      return `<svg>${code}</svg>`
    })
    const { html, warnings } = await renderHtml(five, { diagram: { render } })

    expect(render).toHaveBeenCalledTimes(5)
    expect(html).toContain('md-diagram md-diagram--error')
    expect(html.match(/<div class="md-diagram" data-md-state="ready"/g)).toHaveLength(4)
    expect(warningCodes(warnings)).toContain('DIAGRAM_FAILED')
    expect(html).toContain('graph TD; B--&gt;C')
  })

  it('没有注入渲染器：降级源码 + warning，不抛', async () => {
    const { html, warnings } = await renderHtml(five, { diagram: undefined })

    expect(html).toContain('md-diagram--error')
    expect(warningCodes(warnings)).toContain('DIAGRAM_FAILED')
    // 错误态文案钉（M1-199）：报「未注入」，旧载体说法已废（ADR-0003 文末修订节）。
    expect(html).toContain('本次导出未注入图表渲染器')
  })
})

describe('HTML 块与错误路径', () => {
  it('没有净化器时 HTML 块丢弃并降级源码文本（零脚本）', async () => {
    const { html, warnings } = await renderHtml('<div onclick="evil()">hi</div>\n')

    expect(warnings.map((w) => w.code)).toContain('HTML_BLOCK_DROPPED')
    expect(html).not.toMatch(/<div onclick/)
    expect(html).toContain('class="md-html-source"')
    expect(html).toContain('&lt;div onclick=')
  })

  it('注入净化器后：块级仍丢弃（HTML_BLOCK_DROPPED＋md-html-source）、行内按净化结果输出', async () => {
    // M1-286「行内 A」：注入的净化器只负责行内 HTML；块级决定权收进 walk.ts 的 `case 'html'`
    // 且显式 DROP——有了净化器也不许把块级渲染成 `md-html`（交付行为与未注入时一字不差）。
    const sanitize: Sanitizer = (value) => value.replace(/onclick="[^"]*"/g, '')
    const { html, warnings } = await renderHtml(
      '<div onclick="evil()">hi</div>\n\n甲<span onclick="evil()">里</span>乙\n',
      { sanitize },
    )

    // 块级：仍降级源码，绝不出 `md-html`。
    expect(warningCodes(warnings)).toEqual(['HTML_BLOCK_DROPPED'])
    expect(html).toContain('class="md-html-source"')
    expect(html).not.toContain('<div class="md-html">')
    // 行内：按净化结果输出（onclick 被注入的净化器剥掉，留下一个空格——净化器不负责美化）。
    expect(html).toContain('<p>甲<span >里</span>乙</p>')
    // 块级源码文本里 `onclick` 是转义后的字面量（`&lt;div onclick=&quot;…`）——只钉
    // 「没有任何活属性」，不钉字面量不出现。
    expect(html).not.toMatch(/<[^>]*\sonclick/)
  })

  it('取消信号：exportHtml 返回 EXPORT_ABORTED，不产出半成品', async () => {
    const controller = new AbortController()
    controller.abort()
    const result = await exportHtml({
      markdown: '# t\n',
      docPath: 'a.md',
      theme: lightTheme,
      signal: controller.signal,
    })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('EXPORT_ABORTED')
  })
})

describe('与预览的块集合一致', () => {
  it('同一份 fixture：每种块在导出物里都有对应元素', async () => {
    const markdown = [
      '# 一级',
      '',
      '段落',
      '',
      '> 引用',
      '',
      '- 无序',
      '1. 有序',
      '',
      '---',
      '',
      '```js',
      'const a = 1',
      '```',
      '',
      '| a |',
      '| - |',
      '| 1 |',
      '',
      '$$',
      'x^2',
      '$$',
      '',
      '![i](a.png)',
      '',
      '```mermaid',
      'graph TD; A-->B',
      '```',
      '',
    ].join('\n')

    const { html } = await renderHtml(markdown, {
      diagram: diagramOf(),
      assetLoader: { load: async () => null },
      code: { highlight: () => '<pre class="shiki">js</pre>' },
    })

    expect(html).toContain('<h1 id=')
    expect(html).toContain('<p>段落</p>')
    expect(html).toContain('<blockquote class="md-blockquote">')
    expect(html).toContain('class="md-list"')
    expect(html).toContain('<hr class="md-hr">')
    expect(html).toContain('<pre class="shiki">')
    expect(html).toContain('<table class="md-table__grid">')
    expect(html).toContain('md-math--block')
    expect(html).toContain('class="md-image')
    expect(html).toContain('data-md-state="ready"')
  })
})

// —— M1-17 CB-8（Chief 2026-11-15 裁定）：导出侧松紧判据与编辑期同源——
// `loose = list.spread || items.some(i => i.spread === true)`，逐层独立、不外溢。
// remark 在「项内两块夹空行」时只翻 item 级 spread（list.spread 仍 false），只读
// list 级会把这类列表判成紧；宽松 ⇔ 项被 `<p>` 包裹（micromark 参照）。六个 fixture
// 与 editor-core `decorations.test.ts` 的 M1-17 六形状逐字同文——跨侧一致性用例
// （QA e2e：编辑期类名 ↔ 导出 `<p>`）以这批文本为共同 fixture。
describe('M1-17 列表松紧：导出与编辑期同判', () => {
  it('项间空行 → 整表宽松，项包 <p>（list.spread=true，既有行为对照）', async () => {
    const { html } = await renderHtml('- 甲\n\n- 乙\n')
    expect(html).toContain('<li class="md-list-item"><p>甲</p></li>')
    expect(html).toContain('<li class="md-list-item"><p>乙</p></li>')
  })

  it('项内两块夹空行 → 宽松（remark 只翻 item.spread、list.spread 仍 false——本票第二条件）', async () => {
    const { html } = await renderHtml('- 甲\n\n  续段\n- 乙\n')
    expect(html).toContain('<li class="md-list-item"><p>甲')
    expect(html).toContain('<li class="md-list-item"><p>乙</p></li>')
  })

  it('项间与项内兼有 → 宽松（两条件同权）', async () => {
    const { html } = await renderHtml('- 甲\n\n  续段\n\n- 乙\n')
    expect(html).toContain('<li class="md-list-item"><p>甲')
    expect(html).toContain('<li class="md-list-item"><p>乙</p></li>')
  })

  it('对照：无任何空行 → 整表紧凑，项不包 <p>', async () => {
    const { html } = await renderHtml('- 甲\n- 乙\n')
    expect(html).toContain('<li class="md-list-item">甲</li>')
    expect(html).toContain('<li class="md-list-item">乙</li>')
    expect(html).not.toContain('<p>甲</p>')
  })

  it('C 形状：项内空行后接子列表 → 外层宽松；子列表自身无空行保持紧凑（逐层独立）', async () => {
    const { html } = await renderHtml('- 甲\n\n  - 子\n')
    expect(html).toContain(
      '<li class="md-list-item"><p>甲</p><ul class="md-list"><li class="md-list-item">子</li></ul></li>',
    )
  })

  it('D 形状：嵌套层内空行不外溢——外层保持紧凑、内层宽松', async () => {
    const { html } = await renderHtml('- - 甲\n\n    - 乙\n- 丙\n')
    expect(html).toContain('<li class="md-list-item"><p>甲</p><ul class="md-list">') // 内层松：甲包 <p>
    expect(html).toContain('<li class="md-list-item">丙</li>') // 外层紧：丙不包 <p>
    expect(html).not.toContain('<p>乙</p>') // 乙所在子列表无空行：不包 <p>
  })
})

describe('默认适配器', () => {
  it('真实 Shiki 能高亮，且配色取自主题 token（不是 GitHub 内置色）', async () => {
    const { html, warnings } = await renderHtml('```ts\nconst a: number = 1\n```\n', {
      code: createShikiHighlighter(),
    })

    expect(warnings).toHaveLength(0)
    expect(html).toContain('class="shiki')
    // `const` / `number` 走 --md-syn-keyword|type，颜色逐字来自亮色 token
    // （Shiki 会把 hex 统一成大写，所以比大小写不敏感）
    expect(html.toLowerCase()).toContain(tokensFor('light')['--md-syn-keyword'].toLowerCase())
    // 单主题内联样式：M0 不出双主题变量（留 M1 与 PDF 一起做）
    expect(html).not.toContain('--shiki-light')
  })

  it('Shiki 按文档主题取暗色 token；显式传主题名仍可覆盖', async () => {
    const keyword = tokensFor('dark')['--md-syn-keyword']
    const dark = createShikiHighlighter({ mode: 'dark' })
    const html = await dark.highlight('const a = 1', { lang: 'ts' })
    expect(html.toLowerCase()).toContain(keyword.toLowerCase())

    const overridden = await createShikiHighlighter({ theme: 'github-light' }).highlight(
      'const a = 1',
      { lang: 'ts' },
    )
    expect(overridden).toContain('class="shiki')
    expect(overridden.toLowerCase()).not.toContain(keyword.toLowerCase())
  })

  it('缺省不注入高亮器也走高亮：导出忘了接线不会悄悄丢色', async () => {
    const { html, warnings } = await renderHtml('```js\nconst a = 1\n```\n')
    expect(warnings).toHaveLength(0)
    expect(html).toContain('class="shiki')
  })
})

describe('M1-65 导出对照守卫：盖标不漏进导出物', () => {
  // M1-65 盖标只落编辑期 instance DOM 层（registry/instance.ts），不落 render/html.ts 字符串层；
  // renderToHtml 被导出管线共用（walk.ts），此守卫钉住「盖标不改变导出物」（两条均守卫现状绿，M1-21）。
  it('默认管线（未注入 sanitizer）：html 块按现状降级源码，导出物无盖标属性（守卫——现状绿）', async () => {
    // 生产现状：copy-as-html 调 renderDocument 不传 sanitize → DROP_HTML_BLOCK
    //（render-document.ts:244）→ HTML_BLOCK_DROPPED，块降级 <pre class="md-html-source">。
    // 本守卫如实钉这个现状形状：降级源码里同样不许出现盖标属性。
    const { html, warnings } = await renderHtml(
      '<div class="wrap"><details><summary>展开</summary><p>正文</p><a href="https://e.com/x">链</a></div>\n',
    )
    expect(warningCodes(warnings)).toEqual(['HTML_BLOCK_DROPPED'])
    expect(html).toContain('md-html-source')
    expect(html).not.toContain('data-md-action')
    expect(html).not.toContain('data-href')
  })

  it('注入 identity sanitizer：行内载体若盖标必然漏出——钉渲染字符串层干净（守卫——现状绿）', async () => {
    // 生产 DOMPurify 的 ALLOW_DATA_ATTR=false 会在净化层再剥一次 data-*；本守卫用 identity
    // 净化器钉「字符串层本身不盖标」：谁把盖标写进行内渲染字符串层（M0-9 破线），这里必红。
    // M1-286：载体从块级换成行内——块级已由 walk.ts 显式 DROP、不再经过净化器；守卫意图不变
    //（元素原样出得去＋一个盖标属性都不出现），不是弱化成只断 no-data-attr。
    const { html } = await renderHtml('甲<kbd class="wrap">乙</kbd>丙\n', {
      sanitize: (raw: string) => raw,
    })
    expect(html).toContain('<kbd class="wrap">乙</kbd>')
    expect(html).not.toContain('data-md-action')
    expect(html).not.toContain('data-href')
  })

  it('安全门：注入 identity 净化器时块级仍 HTML_BLOCK_DROPPED ＋ md-html-source（导出注入净化器打不开块级）', async () => {
    // M1-286 硬口径：块级处置权在 walk.ts 的 `case 'html'`，显式 DROP；注入净化器只影响行内。
    const { html, warnings } = await renderHtml('<div class="wrap">甲</div>\n', {
      sanitize: (raw: string) => raw,
    })
    expect(warningCodes(warnings)).toEqual(['HTML_BLOCK_DROPPED'])
    expect(html).toContain('class="md-html-source"')
    expect(html).not.toContain('<div class="md-html">')
  })

  it('对照：正文链接导出物保留 open-link（M0-9 基线「与编辑期同构」，守卫——现状绿）', async () => {
    const { html } = await renderHtml('[文](https://e.com/x)\n')
    expect(html).toContain('data-md-action="open-link"')
  })
})

// —— M1-73：块图导出壳——独占段图与编辑期块 tile 间距对齐 ——
// 编辑期升格判据＝editor-core decorations.ts:1142（paragraph 恰一图、块内前后全空白；
// link 包图整链当单位＝最外层 Link 覆盖、引用式不进 images 天然不升、多图不升、
// heading 内独占不升）。导出侧本地同构判定（不引 editor-core：M1-73 票面「否决备选」
// 裁 soleImage 不下沉 markdown-core，纯 export 侧最小修复）；壳类独立 .md-image-block，
// 不复用编辑期 .md-widget--block（后者带 M1-23 CM6 高度图语义）。
describe('M1-73 块图导出壳：独占段图升格同判', () => {
  it('独占段图 → <p class="md-image-block"> 壳，img 类契约不变', async () => {
    // 喂 loader 让图 resolve 成 <img>（embed 模式缺省查 assets map，缺图落 unresolved 占位
    // span——那是 M1-52 的降级契约，不是本票断言对象）。
    const { html } = await renderHtml('before\n\n![alt text](a.png)\n', {
      assetLoader: loaderOf({ 'a.png': 'data:image/png;base64,AAAA' }),
    })
    expect(html).toContain('<p class="md-image-block"><img class="md-image"')
  })

  it('行内图零变化：图与文本同段 → 纯 <p> 无壳（对照组）', async () => {
    // 期望写错订正（M1-34 纪律，2026-11-16）：初版误写 '<p><img'（要求 img 紧贴段首），
    // 行内段 HTML 本是 '<p>before <img…'——改的是错误期望，不是放宽断言。
    // loader 同主用例：钉的是 img 本体契约，不是占位降级形状。
    const { html } = await renderHtml('before ![alt](a.png) tail\n', {
      assetLoader: loaderOf({ 'a.png': 'data:image/png;base64,AAAA' }),
    })
    expect(html).toContain('<p>before <img class="md-image"')
    expect(html).not.toContain('md-image-block')
  })

  it('link 包图整链当单位（M1-69 单位语义：最外层 Link 覆盖）→ 升格', async () => {
    const { html } = await renderHtml('[![alt](a.png)](https://e.com/x)\n')
    expect(html).toContain('<p class="md-image-block">')
  })

  it('多图段不升', async () => {
    const { html } = await renderHtml('![a](x.png) ![b](y.png)\n')
    expect(html).not.toContain('md-image-block')
  })

  it('块内图片前后全空白（trim 后空）不阻断升格', async () => {
    const { html } = await renderHtml('![a](x.png)   \n')
    expect(html).toContain('<p class="md-image-block">')
  })

  it('引用式图片不升（imageReference ≠ image，编辑期同判）', async () => {
    const { html } = await renderHtml('![alt][log]\n\n[log]: https://i.example/x.png\n')
    expect(html).not.toContain('md-image-block')
  })
})

// —— m1-283：格内 Shift+Enter 的字面 `<br>` 必须出真换行，不许转义成 `&lt;br&gt;` ——
// 缺陷来由：源文档写的是字面 `<br>`（不是 mdast `break`）。编辑期表格 cell 走真 sanitizer
// （白名单含 br）→ 真 `<br>`；导出面 `exportHtml` 不传 sanitize → DROP_HTML_BLOCK →
// 净化结果空 → 回落 escapeHtml，导出物出 `&lt;br&gt;`，PDF 同一份装配同样受影响。
// 裁定（Chief #W518）：只给**零属性** `<br>` 开窄口子，其余行内 html 一字不改。
describe('m1-283 零属性 <br> 窄口子（行内 html）', () => {
  it('默认管线（不传 sanitize）：表格 cell 出真 <br>，不含 &lt;br', async () => {
    const { html } = await renderHtml('| 果 | 数 |\n| --- | --- |\n| 苹果<br>派 | 3 |\n')
    expect(html).toContain('<td class="md-table__cell">苹果<br>派</td>')
    expect(html).not.toContain('&lt;br')
  })

  it('变体 <BR> / <br/> / <br /> 都归一到 <br>', async () => {
    for (const variant of ['<BR>', '<br/>', '<br />']) {
      const { html } = await renderHtml(`| 果 | 数 |\n| --- | --- |\n| 苹果${variant}派 | 3 |\n`)
      expect(html, `变体 ${variant}`).toContain('<td class="md-table__cell">苹果<br>派</td>')
      expect(html, `变体 ${variant}`).not.toContain('&lt;br')
    }
  })

  it('属性形态 <br class="x"> 不放开：仍转义', async () => {
    const { html } = await renderHtml('| 果 | 数 |\n| --- | --- |\n| 苹果<br class="x">派 | 3 |\n')
    expect(html).toContain('&lt;br class=')
    expect(html).not.toContain('<br class="x"')
  })

  it('段落面同样出真 <br>（有意的扩展，非表格专属）', async () => {
    const { html } = await renderHtml('甲<br>乙\n')
    expect(html).toContain('<p>甲<br>乙</p>')
    expect(html).not.toContain('&lt;br')
  })

  it('脚本零变化：<script> 仍转义（窄口子不碰净化面）', async () => {
    const { html } = await renderHtml('甲<script>x</script>乙\n')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
  })

  it('块级 html 零变化：仍落 md-html-source ＋ HTML_BLOCK_DROPPED', async () => {
    const { html, warnings } = await renderHtml('<div>甲<br>乙</div>\n')
    expect(warningCodes(warnings)).toEqual(['HTML_BLOCK_DROPPED'])
    expect(html).toContain('md-html-source')
  })
})

// —— m1-285：纯注释保留字面注释（Chief #W528 定稿：整串匹配、不走 DOMPurify）——
// 判定标准：trim 后**整串就是一个完整注释**（`<!--` 开头、`-->` 收尾、中间不再出现 `-->`）。
// 只在这条上开口子：注释后还挂标签、未闭合、两条注释夹正文，一律照旧 DROP。
// 为什么保留：Typora 用 HTML 注释存表格列宽等隐藏标记（typora-parity G3），导出即丢会让
// 「别人的稿子导出后再改就坏」。浏览器不显示注释，源码可回读——不是可见文字。
describe('m1-285 纯注释块：字面注释原样输出（整串匹配窄口子）', () => {
  it('块级整串注释原样输出：不记 HTML_BLOCK_DROPPED、不落 md-html-source / <pre>', async () => {
    const { html, warnings } = await renderHtml('<!-- 甲 -->\n')

    expect(html).toContain('<!-- 甲 -->')
    expect(warningCodes(warnings)).toEqual([])
    expect(html).not.toContain('md-html-source')
    expect(html).not.toContain('<pre')
  })

  it('注释里包标签仍算注释：<!-- <div>x</div> --> 原样输出，不被当块级 HTML 丢弃', async () => {
    const { html, warnings } = await renderHtml('<!-- <div>x</div> -->\n')

    expect(html).toContain('<!-- <div>x</div> -->')
    expect(warningCodes(warnings)).toEqual([])
  })

  it('多行注释原样输出、保留换行，不落 <pre>', async () => {
    const { html } = await renderHtml('<!--\n甲\n乙\n-->\n')

    expect(html).toContain('<!--\n甲\n乙\n-->')
    expect(html).not.toContain('<pre')
  })

  it('注释夹在两段之间：字面注释不吞后面段落（C5）', async () => {
    const { html } = await renderHtml('前段\n\n<!-- 藏 -->\n\n后段\n')

    expect(html).toContain('<p>前段</p>')
    expect(html).toContain('<p>后段</p>')
    expect(html).toContain('<!-- 藏 -->')
  })

  it('注入净化器时块级注释仍原样输出（净化器不参与块级）', async () => {
    const { html, warnings } = await renderHtml('<!-- 甲 -->\n', { sanitize: (raw: string) => raw })

    expect(html).toContain('<!-- 甲 -->')
    expect(warningCodes(warnings)).toEqual([])
  })

  it('负例：注释后还挂标签 → 仍 HTML_BLOCK_DROPPED ＋ md-html-source，零脚本', async () => {
    const { html, warnings } = await renderHtml('<!-- x --><script>alert(1)</script>\n')

    expect(warningCodes(warnings)).toEqual(['HTML_BLOCK_DROPPED'])
    expect(html).toContain('md-html-source')
    expect(html).not.toContain('<script>')
  })

  it('负例：未闭合 → 仍 HTML_BLOCK_DROPPED，不因「以 <!-- 开头」放行', async () => {
    const { html, warnings } = await renderHtml('<!-- 没关\n')

    expect(warningCodes(warnings)).toEqual(['HTML_BLOCK_DROPPED'])
    expect(html).toContain('md-html-source')
  })

  it('负例：两条注释夹正文不算「整串一个注释」→ 仍丢弃', async () => {
    const { html, warnings } = await renderHtml('<!-- a --> 中间 <!-- b -->\n')

    expect(warningCodes(warnings)).toEqual(['HTML_BLOCK_DROPPED'])
    expect(html).toContain('md-html-source')
  })

  it('行内注释：甲<!-- 乙 -->丙 出字面注释，不转义成可见文字', async () => {
    const { html } = await renderHtml('甲<!-- 乙 -->丙\n')

    expect(html).toContain('<p>甲<!-- 乙 -->丙</p>')
    expect(html).not.toContain('&lt;!--')
  })

  it('行内注释不经过净化器：注入恒空净化器仍原样输出（防把注释塞进净化器）', async () => {
    const { html } = await renderHtml('甲<!-- 乙 -->丙\n', { sanitize: () => '' })

    expect(html).toContain('<p>甲<!-- 乙 -->丙</p>')
  })
})

// —— m1-287：上标 `^x^`／下标 `~x~` 导出成原生 `<sup>`／`<sub>` ——
// 1.8.0 起 AST 已发（`superscript`／`subscript`，`data.hName` 为 sup/sub），本笔只消费节点；
// 三个容器（标题／表格格／列表项）都走同一个 `renderInlineNodes`，不在 walk 里另写一份。
// 契约：原生元素、无内联 style（大小与位移交给浏览器默认＋主题），类名 md-sup／md-sub。
describe('m1-287 上标/下标：导出原生 <sup>／<sub>，产物里不留定界符', () => {
  it('段落：a^2^ → <sup class="md-sup">，产物里没有 ^ 字符', async () => {
    const { html, warnings } = await renderHtml('a^2^\n')

    expect(html).toContain('<p>a<sup class="md-sup">2</sup></p>')
    expect(html).not.toContain('^')
    expect(warningCodes(warnings)).toEqual([])
  })

  it('段落：H~2~O → <sub class="md-sub">，产物里没有 ~ 字符', async () => {
    const { html } = await renderHtml('H~2~O\n')

    expect(html).toContain('<p>H<sub class="md-sub">2</sub>O</p>')
    expect(html).not.toContain('~')
  })

  it('容器·标题：x^2^ 出真 <sup>', async () => {
    const { html } = await renderHtml('# 标题 x^2^\n')

    expect(html).toContain('标题 x<sup class="md-sup">2</sup>')
    expect(html).not.toContain('^')
  })

  it('容器·表格格：H~2~O 出真 <sub>', async () => {
    const { html } = await renderHtml('| 式 |\n| --- |\n| H~2~O |\n')

    expect(html).toContain('<td class="md-table__cell">H<sub class="md-sub">2</sub>O</td>')
    expect(html).not.toContain('~')
  })

  it('容器·列表项：a^2^ 出真 <sup>', async () => {
    const { html } = await renderHtml('- a^2^\n')

    expect(html).toContain('<li class="md-list-item">a<sup class="md-sup">2</sup></li>')
    expect(html).not.toContain('^')
  })

  it('嵌套：加粗里的上标出 <strong> ⊃ <sup>', async () => {
    const { html } = await renderHtml('**加粗 ^2^**\n')

    expect(html).toContain('<strong>加粗 <sup class="md-sup">2</sup></strong>')
  })

  it('上下标里的内容仍走既有转义：a^<b^ → &lt;b，a^\\&b^ → &amp;b', async () => {
    const lt = await renderHtml('a^<b^\n')
    expect(lt.html).toContain('<sup class="md-sup">&lt;b</sup>')
    expect(lt.html).not.toContain('<b>')

    const amp = await renderHtml('a^\\&b^\n')
    expect(amp.html).toContain('<sup class="md-sup">&amp;b</sup>')
  })

  it('与删除线不串味：~~划掉~~ 仍是 <del>，H~2~O 是 <sub>', async () => {
    const { html } = await renderHtml('~~划掉~~ 与 H~2~O\n')

    expect(html).toContain('<del>划掉</del>')
    expect(html).toContain('<sub class="md-sub">2</sub>')
  })

  it('注释并列：a^2^<!-- c -->b → 上下标与字面注释各就位、零丢字', async () => {
    const { html } = await renderHtml('a^2^<!-- c -->b\n')

    expect(html).toContain('<p>a<sup class="md-sup">2</sup><!-- c -->b</p>')
  })

  it('注释套在外层：<!-- a^2^ --> 整块是注释 → 字面注释，不渲染成上标', async () => {
    const { html, warnings } = await renderHtml('<!-- a^2^ -->\n')

    expect(html).toContain('<!-- a^2^ -->')
    expect(html).not.toContain('<sup')
    expect(warningCodes(warnings)).toEqual([])
  })

  it('注释套在内层（读数）：^<!-- x -->^ 不构成上标——注释打断定界符，两枚 ^ 落成文字', async () => {
    // 这是 1.8.0 AST 的既有读数（remark 侧同源），不是本笔裁定：注释与 `^` 之间没有
    // 语法交互，零丢字、注释仍不可见。要让它「仍成上标」得改 markdown-core（Core 写区）。
    const { html } = await renderHtml('^<!-- x -->^\n')

    expect(html).toContain('<p>^<!-- x -->^</p>')
    expect(html).not.toContain('<sup')
  })
})
