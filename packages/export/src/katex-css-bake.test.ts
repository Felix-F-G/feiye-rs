/**
 * M0-44：缺省 KaTeX 表烤入的**决策逻辑**（`buildCss` 三态）。
 *
 * vi.mock 掉 `./katex-css`：vitest 下真 `defaultKatexSheet()` 恒为空串（`css?raw` 空转，
 * 通道事实见 katex-css.test.ts 与票尾），「烤没烤」只能用哨兵字符串断言。表内容本身的
 * 正确性钉在构建产物（`scripts/check-export-css.mjs` 加段，归 Host，M0-42 先例）。
 */
import { parseDocument } from '@md-studio/markdown-core'
import { tokensFor } from '@md-studio/themes'
import type { MathRenderer, ResolvedTheme } from '@md-studio/widgets/render'
import { describe, expect, it, vi } from 'vitest'
import { renderDocument, type ExportRenderOptions } from './index'

vi.mock('./katex-css', () => ({
  defaultKatexSheet: () => '/*KATEX-DEFAULT-SENTINEL*/',
}))

const SENTINEL = '/*KATEX-DEFAULT-SENTINEL*/'

const lightTheme: ResolvedTheme = {
  id: 'light',
  mode: 'light',
  tokens: tokensFor('light'),
}

const injectedMath: MathRenderer = {
  renderToString: (tex, { displayMode }) =>
    `<span class="fake-katex${displayMode ? ' fake-katex--display' : ''}">${tex}</span>`,
}

async function cssOf(
  markdown: string,
  overrides: Partial<ExportRenderOptions> = {},
): Promise<string> {
  const ast = parseDocument(markdown).ast
  const doc = await renderDocument(ast, {
    theme: lightTheme,
    docPath: 'C:\\docs\\demo.md',
    ...overrides,
  })
  return doc.css
}

describe('缺省 KaTeX 表烤入决策（M0-44）', () => {
  it('缺省 math 渲染器 + 文档确有公式 → 烤', async () => {
    const css = await cssOf('行内 $a^2$ 与块公式都算\n\n$$\nE=mc^2\n$$\n', { math: undefined })
    expect(css).toContain(SENTINEL)
  })

  it('显式 styleSheets.katex → 不烤、覆盖优先；显式空串视为显式不要', async () => {
    const explicit = await cssOf('含 $a^2$ 公式\n', {
      math: undefined,
      styleSheets: { katex: '.explicit-katex{}' },
    })
    expect(explicit).toContain('.explicit-katex{}')
    expect(explicit).not.toContain(SENTINEL)

    const empty = await cssOf('含 $a^2$ 公式\n', {
      math: undefined,
      styleSheets: { katex: '' },
    })
    expect(empty).not.toContain(SENTINEL)
  })

  it('自注入 math 渲染器 → 不烤（CSS 归调用方的渲染器管）', async () => {
    const css = await cssOf('含 $a^2$ 公式\n', { math: injectedMath })
    expect(css).not.toContain(SENTINEL)
  })

  it('无公式 → 不烤（产物 0 增量）', async () => {
    const css = await cssOf('正文没有任何公式\n', { math: undefined })
    expect(css).not.toContain(SENTINEL)
  })
})
