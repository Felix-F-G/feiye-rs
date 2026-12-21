/**
 * M0-26 导出侧：脚注区与双向链接（票面「导出」四条逐条对应）。
 *
 * 索引与编号来自 markdown-core（`buildFootnotes`），本包只负责把索引接进导出管线；
 * 结构、class、零脚本、CSP 五项都不允许漂移。
 */
import { tokensFor } from '@md-studio/themes'
import type { MathRenderer } from '@md-studio/widgets/render'
import { describe, expect, it } from 'vitest'
import {
  EXPORT_CSP,
  composeHtml,
  exportHtml,
  renderDocument,
  type ExportRenderOptions,
  type ExportWarning,
  type ResolvedTheme,
} from './index'
import { parseDocument } from '@md-studio/markdown-core'

const lightTheme: ResolvedTheme = { id: 'light', mode: 'light', tokens: tokensFor('light') }

const fakeMath: MathRenderer = {
  renderToString: (tex) => `<span class="fake-katex">${tex}</span>`,
}

const options = (overrides: Partial<ExportRenderOptions> = {}): ExportRenderOptions => ({
  theme: lightTheme,
  docPath: 'C:\\docs\\demo.md',
  math: fakeMath,
  ...overrides,
})

async function render(
  markdown: string,
  overrides: Partial<ExportRenderOptions> = {},
): Promise<{ html: string; warnings: readonly ExportWarning[] }> {
  const { ast } = parseDocument(markdown)
  const doc = await renderDocument(ast, options({ source: markdown, ...overrides }))
  return { html: composeHtml(doc, lightTheme.mode), warnings: doc.warnings }
}

describe('导出脚注：引用上标', () => {
  it('编号上标带 id 与定义跳转，不再是 `[label]` 占位', async () => {
    const { html } = await render('正文有引用[^1]。\n\n[^1]: 脚注正文\n')

    expect(html).toContain('<sup class="md-footnote-ref" id="fnref-1"><a href="#fn-1">1</a></sup>')
    expect(html).not.toContain('[^1]')
  })

  it('同一脚注引用两次：第二个起 fnref-1-2，仍指向 fn-1', async () => {
    const { html } = await render('甲[^a] 乙[^a]\n\n[^a]: 内容\n')

    expect(html).toContain('id="fnref-1"')
    expect(html).toContain('id="fnref-1-2"')
    expect(html.match(/href="#fn-1"/g)).toHaveLength(2)
  })

  it('编号按首次引用顺序，与定义书写顺序无关', async () => {
    const { html } = await render('先引 b[^b]，再引 a[^a]。\n\n[^a]: A\n[^b]: B\n')
    const body = html.slice(html.indexOf('<main'), html.indexOf('</main>'))

    expect(body.indexOf('id="fnref-1"')).toBeLessThan(body.indexOf('id="fnref-2"'))
    expect(body).toContain('<li id="fn-1"><p>B</p>')
    expect(body).toContain('<li id="fn-2"><p>A</p>')
  })
})

describe('导出脚注：文末定义区', () => {
  it('section / hr / ol / li 结构，定义正文与返回链接到位', async () => {
    const { html } = await render('引用[^1]\n\n[^1]: 脚注**正文**\n')

    expect(html).toContain('<section class="md-footnotes"><hr><ol>')
    expect(html).toContain('<li id="fn-1"><p>脚注<strong>正文</strong></p>')
    expect(html).toContain('<a class="md-footnote-back" href="#fnref-1">↩</a>')
  })

  it('定义行本身不出现在正文里（只剩文末区那一份）', async () => {
    const { html } = await render('引用[^1]\n\n[^1]: 只该出现一次\n')

    const occurrences = html.split('只该出现一次').length - 1
    expect(occurrences).toBe(1)
    expect(html).not.toContain('[^1]:')
  })

  it('多段定义完整显示', async () => {
    const { html } = await render('引用[^1]\n\n[^1]: 第一段\n\n    第二段\n')

    expect(html).toContain('第一段')
    expect(html).toContain('第二段')
  })

  it('未被引用的定义不进文末区', async () => {
    const { html } = await render('只有正文。\n\n[^unused]: 没人引用\n')

    expect(html).not.toContain('md-footnotes')
    expect(html).not.toContain('没人引用')
  })

  it('引用无定义：不吞文本、不出空区，编号仍按首次引用顺序（与编辑期一致）', async () => {
    const { html, warnings } = await render('甲[^nope] 乙[^a]\n\n[^a]: A\n')

    // remark 把无定义的引用降级成纯文本：源码原样保留，不静默吞字
    expect(html).toContain('[^nope]')
    expect(html).not.toContain('<li id="fn-1">')
    // 编辑期把 nope 编为 1、a 编为 2；导出必须一致，否则两处对不上
    expect(html).toContain('<a href="#fn-2">2</a>')
    expect(html).toContain('<li id="fn-2">')
    expect(warnings.map((warning) => warning.code)).toContain('FOOTNOTE_MISSING')
  })

  it('重复定义：首个胜，后一个不进文末区', async () => {
    const { html, warnings } = await render('引用[^a]\n\n[^a]: 先写的\n\n[^a]: 后写的\n')

    expect(html).toContain('先写的')
    expect(html).not.toContain('后写的')
    expect(warnings.map((warning) => warning.code)).toContain('FOOTNOTE_DUPLICATE')
  })
})

describe('导出脚注：DOM 契约防漂移钉（M0-45）', () => {
  // M0-45 修下划线走的是 CSS 特异性路线（sup.md-footnote-ref a 恒压 base a）。
  // 这条钉锁死「内层 <a> 无类」的 DOM 形状：谁想给内层加类改样式，先红在这里。
  it('ref 内层 <a> 无类——修样式只许升 CSS 特异性，不许走 DOM 改动路线', async () => {
    const { html } = await render('引用[^1]。\n\n[^1]: 脚注正文\n')

    expect(html).toContain('<sup class="md-footnote-ref" id="fnref-1"><a href="#fn-1">1</a></sup>')
  })

  // .md-footnotes a.md-footnote-back (0,2,1) 的升位规则依赖这个结构：
  // back 必须带 class 且在 .md-footnotes 包裹内，形状一漂规则就落空。
  it('back 全串形状不变——升位规则依赖 class 与 .md-footnotes 包裹', async () => {
    const { html } = await render('引用[^1]。\n\n[^1]: 脚注正文\n')

    expect(html).toContain('<a class="md-footnote-back" href="#fnref-1">↩</a>')
  })
})

describe('导出脚注：零脚本与 CSP 不漂移', () => {
  it('脚注区不带脚本，CSP 五项逐字不变', async () => {
    const { html } = await render('引用[^1]\n\n[^1]: 正文\n')

    expect(html).not.toContain('<script')
    expect(html).toContain(EXPORT_CSP.replace(/"/g, '&quot;'))
  })

  it('exportHtml 一站式路径同样带脚注区', async () => {
    const result = await exportHtml({
      markdown: '引用[^1]\n\n[^1]: 正文\n',
      docPath: 'C:\\docs\\demo.md',
      theme: lightTheme,
      math: fakeMath,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.html).toContain('<section class="md-footnotes">')
  })
})
