/**
 * M1-9 行内高亮 `==x==`：导出侧端到端断言（ADR-0010）。
 *
 * markdown-core 产出 `highlight` 节点（`7e5aa45`，remark 侧已钉语义）；这里钉导出
 * HTML 的形状：裸 `<mark>` 不加类、表格单元格同形、代码上下文（行内/围栏）不产
 * `<mark>`（ADR-0010 裁定 1/2 的导出侧一半，编辑态一半在 editor-core）。
 *
 * 不碰 DOM、不读文件：math 注入 fake；经 `exportHtml` 同一条真管线（零手拼 HTML）。
 */
import { parseDocument } from '@md-studio/markdown-core'
import { tokensFor } from '@md-studio/themes'
import type { MathRenderer } from '@md-studio/widgets/render'
import { describe, expect, it } from 'vitest'
import {
  composeHtml,
  renderDocument,
  type ExportRenderOptions,
  type ResolvedTheme,
} from './index'

const lightTheme: ResolvedTheme = { id: 'light', mode: 'light', tokens: tokensFor('light') }

const fakeMath: MathRenderer = {
  renderToString: (tex) => `<span class="fake-katex">${tex}</span>`,
}

const baseOptions = (overrides: Partial<ExportRenderOptions> = {}): ExportRenderOptions => ({
  theme: lightTheme,
  docPath: 'C:\\docs\\demo.md',
  math: fakeMath,
  ...overrides,
})

async function renderHtml(markdown: string): Promise<string> {
  const ast = parseDocument(markdown).ast
  const doc = await renderDocument(ast, baseOptions())
  return composeHtml(doc, lightTheme.mode)
}

describe('导出：==高亮==（M1-9，ADR-0010）', () => {
  it('段落内 ==x== 输出裸 <mark>，不加类', async () => {
    const html = await renderHtml('==高亮==\n')

    expect(html).toContain('<mark>高亮</mark>')
    // ADR-0010：导出不带类（编辑态类 cm-md-highlight 是 editor-core 的事）
    expect(html).not.toContain('<mark class')
  })

  it('strong 等行内嵌套继续渲染（highlight 有 children）', async () => {
    const html = await renderHtml('==**粗**高==\n')

    expect(html).toContain('<mark><strong>粗</strong>高</mark>')
  })

  it('表格单元格内 ==x== 同形（ADR-0010 裁定 2，导出侧）', async () => {
    const html = await renderHtml('| a | b |\n| --- | --- |\n| ==x== | y |\n')

    // 表格单元格与导出段落共用 renderInlineNode 单源（inline.ts），td 形状见 widgets/table.ts
    expect(html).toContain('<td class="md-table__cell"><mark>x</mark></td>')
  })

  it('行内代码内 ==x== 不产 <mark>（ADR-0010 裁定 1，导出侧）', async () => {
    const html = await renderHtml('`==x==`\n')

    expect(html).toContain('==x==') // 内容保留（转义后文本）
    expect(html).not.toContain('<mark')
  })

  it('围栏代码块内 ==x== 不产 <mark>（ADR-0010 裁定 1，导出侧）', async () => {
    const html = await renderHtml('```\n==x==\n```\n')

    expect(html).toContain('==x==')
    expect(html).not.toContain('<mark')
  })
})
