/**
 * M0-43 导出 `[TOC]` 块渲染：端到端单测（TDD 红→绿，票面红测八项逐条对应）。
 *
 * 数据源 = markdown-core `buildOutline`（与大纲/锚点同源）；识别口径对齐编辑期
 * `decorations.ts:582`（顶层段落、trim 后大小写不敏感严格等于 `[toc]`）；DOM 契约
 * 照 ADR-0001（十四）2 /（十五）2、3：`nav.md-toc[data-md-toc]` > `ul.md-toc__list`
 * （按 level 嵌套）> `li[data-level]` > `a.md-toc__link`。
 *
 * 锚点期望值用 `headingIds(ast)` 独立计算，不从被测实现抄（非同义反复）。
 */
import { buildOutline, headingIds, parseDocument } from '@md-studio/markdown-core'
import { tokensFor } from '@md-studio/themes'
import type { ResolvedTheme } from '@md-studio/widgets/render'
import { describe, expect, it } from 'vitest'
import { renderDocument, type ExportRenderOptions } from './index'

const lightTheme: ResolvedTheme = {
  id: 'light',
  mode: 'light',
  tokens: tokensFor('light'),
}

const baseOptions = (overrides: Partial<ExportRenderOptions> = {}): ExportRenderOptions => ({
  theme: lightTheme,
  docPath: 'C:\\docs\\demo.md',
  ...overrides,
})

/** 与 export.test.ts 同构，但只要 bodyHtml；`source` 必给（`exportHtml` 路径恒填）。 */
async function renderBody(
  markdown: string,
  overrides: Partial<ExportRenderOptions> = {},
): Promise<string> {
  const ast = parseDocument(markdown).ast
  const doc = await renderDocument(ast, baseOptions({ source: markdown, ...overrides }))
  return doc.bodyHtml
}

const navOf = (html: string): string[] => html.match(/<nav class="md-toc"[^>]*>[\s\S]*?<\/nav>/g) ?? []

describe('M0-43 导出 [TOC] 块渲染', () => {
  it('顶层 [TOC] 换成 nav.md-toc[data-md-toc]，段落占位消失', async () => {
    const html = await renderBody('# 简介\n\n[TOC]\n\n## 安装\n\n正文。\n')

    expect(html).toContain('<nav class="md-toc" data-md-toc="true">')
    expect(html).toContain('<ul class="md-toc__list">')
    expect(html).not.toContain('<p>[TOC]</p>')
    // 冻结契约：链接类名；无编辑期专有属性（验收 2）。
    expect(html).toContain('<a class="md-toc__link"')
    expect(html).not.toContain('data-md-heading-from')
    expect(html).not.toContain('data-md-toc-source')
    expect(html).not.toContain('md-toc__empty')
  })

  it('嵌套层级跟标题树一致，data-level 写源码真层级', async () => {
    const html = await renderBody('# 一\n\n## 1.1\n\n### 深\n\n## 1.2\n\n# 二\n\n[TOC]\n')

    const nav = navOf(html)[0] ?? ''
    expect(nav).toContain('<li data-level="1"><a class="md-toc__link"')
    expect(nav).toContain('<li data-level="2">')
    expect(nav).toContain('<li data-level="3">')
    // 嵌套 ul 在父 li 内：根 ul + 「一」下的 L2 层 + 「1.1」下的 L3 层 = 3 个。
    expect(nav.match(/<ul class="md-toc__list">/g)?.length).toBe(3)
  })

  it('跳级不补空层：H1 直接到 H3，DOM 里没有中间层，data-level 写真层级', async () => {
    const html = await renderBody('# 一\n\n### 跳\n\n# 二\n\n[TOC]\n')

    const nav = navOf(html)[0] ?? ''
    // 根 ul + 「一」下直接嵌 L3 层，中间没有 L2 的空 ul。
    expect(nav.match(/<ul class="md-toc__list">/g)?.length).toBe(2)
    expect(nav).toContain('<li data-level="1">')
    expect(nav).toContain('<li data-level="3">')
    expect(nav).not.toContain('<li data-level="2">')
  })

  it('href 取 ctx.ids 同源表（期望值用 headingIds 独立算）', async () => {
    const markdown = '# 重名\n\n## 重名\n\n## 重名\n\n[TOC]\n'
    const ids = headingIds(parseDocument(markdown).ast)

    const html = await renderBody(markdown)

    for (const id of ids.values()) {
      expect(html).toContain(`href="#${id}"`)
    }
    // 重复标题的 -1 / -2 序列也要在（同源不串号）。
    expect(html).toContain('href="#重名"')
    expect(html).toContain('href="#重名-1"')
  })

  it('容器内（引用/列表项）[TOC] 仍是普通段落，不产 nav', async () => {
    const html = await renderBody('# 有标题\n\n> [TOC]\n\n- [TOC]\n')

    expect(navOf(html)).toHaveLength(0)
    // 引用里走 renderParagraph（`<p>` 包裹）；tight 列表项按既有导出行为解包裹，
    // 段落直排进 `<li>`——两处 `[TOC]` 都以源码文本可见，nav 一个不产。
    expect(html).toContain('<blockquote class="md-blockquote"><p>[TOC]</p></blockquote>')
    expect(html).toContain('<li class="md-list-item">[TOC]</li>')
  })

  it('识别大小写不敏感；转义 \\[TOC\\] 不算（判据走原文，与编辑期一致）', async () => {
    const lower = await renderBody('# A\n\n[toc]\n')
    const mixed = await renderBody('# A\n\n[Toc]\n')
    const escaped = await renderBody('# A\n\n\\[TOC\\]\n')

    expect(navOf(lower)).toHaveLength(1)
    expect(navOf(mixed)).toHaveLength(1)
    expect(navOf(escaped)).toHaveLength(0)
    expect(escaped).toContain('<p>[TOC]</p>')
  })

  it('⑤ 空态：全文档无标题退普通段落，不产 nav 也不产 .md-toc__empty', async () => {
    const html = await renderBody('开头一段。\n\n[TOC]\n\n结尾一段。\n')

    expect(navOf(html)).toHaveLength(0)
    expect(html).toContain('<p>[TOC]</p>')
    expect(html).not.toContain('md-toc__empty')
  })

  it('多处 [TOC] 各产一份 nav，共用同一份 outline', async () => {
    const html = await renderBody('# 甲\n\n[TOC]\n\n## 乙\n\n[toc]\n')

    const navs = navOf(html)
    expect(navs).toHaveLength(2)
    for (const nav of navs) {
      expect(nav).toContain('甲')
      expect(nav).toContain('乙')
    }
  })

  it('①字符实体 remark 已解码；②图片取 alt，无 alt 空串保位不吞位', async () => {
    const html = await renderBody('# A &amp; B\n\n# ![看板](p.png)\n\n# 前 ![](q.png) 后\n\n[TOC]\n')

    const nav = navOf(html)[0] ?? ''
    // remark 解码后文本是 `A & B`，导出时再按 HTML 转义回 `&amp;`。
    expect(nav).toContain('>A &amp; B</a>')
    expect(nav).toContain('>看板</a>')
    // 无 alt 空串保位：图片节点不出局，条目文本是「前 后」（normalizeText 压空白）。
    expect(nav).toContain('>前 后</a>')
    // 纯无 alt 图标题 = 空标题：buildOutline 冻结语义「占 id 不进树」，条目只有三个。
    expect(nav.match(/<li data-level/g)?.length).toBe(3)
  })

  it('③行内公式剥纯文本（buildOutline 语义：TeX 原文）；④行内 HTML 剥标签', async () => {
    const html = await renderBody('# 公式 $x^2$ 题\n\n# <b>粗</b>体\n\n[TOC]\n')

    const nav = navOf(html)[0] ?? ''
    // 方向 A（导出契约）：条目文本 = TeX 原文 `x^2`，不是 `$x^2$` 源码形态，也不渲染公式。
    expect(nav).toContain('>公式 x^2 题</a>')
    expect(nav).not.toContain('$x^2$')
    // 行内 HTML 剥完不留标签。
    expect(nav).toContain('>粗体</a>')
    expect(nav).not.toContain('<b>')
  })

  it('buildOutline 树与导出 nav 条目一一对应（大纲数据源唯一）', async () => {
    const markdown = '# 一\n\n## 1.1\n\n# 二\n\n[TOC]\n'
    const outline = buildOutline(parseDocument(markdown).ast)

    const html = await renderBody(markdown)
    const links = navOf(html)[0]?.match(/<a class="md-toc__link"[^>]*>[^<]*<\/a>/g) ?? []

    const flat: string[] = []
    const walk = (nodes: typeof outline): void => {
      for (const node of nodes) {
        flat.push(node.text)
        walk(node.children)
      }
    }
    walk(outline)
    expect(links.map((link) => link.replace(/<[^>]*>/g, ''))).toEqual(flat)
  })
})

/** QA 双轴打回追加的三条防回改钉（建议①②③，2026-11-14）：行为均已存在，锁死防回改。 */
describe('M0-43 追加钉：脚注定义 / 无 source / 内部空格（QA 建议①②③）', () => {
  it('① 脚注定义里的 [TOC] 按容器深一层渲染：退普通段落，不产 nav', async () => {
    const html = await renderBody('# 有标题\n\n正文[^a]。\n\n[^a]: [TOC]\n')

    expect(navOf(html)).toHaveLength(0)
    // 定义内容在文末脚注区里仍按 depth 1 走普通段落（renderFootnoteSection 的 renderBlocks(…, 1)）。
    expect(html).toContain('<section class="md-footnotes">')
    expect(html).toContain('<p>[TOC]</p>')
  })

  it('② source 缺省「宁缺」：不识别，[TOC] 照普通段落', async () => {
    const ast = parseDocument('# 甲\n\n[TOC]\n').ast
    // 判据走原文（exportHtml 路径恒填 source）；没原文就不识别——同脚注「宁缺」口径。
    const doc = await renderDocument(ast, baseOptions())

    expect(navOf(doc.bodyHtml)).toHaveLength(0)
    expect(doc.bodyHtml).toContain('<p>[TOC]</p>')
  })

  it('③ [ toc ] 内部带空格不认：判据是 trim 后严格等于 [toc]', async () => {
    const html = await renderBody('# A\n\n[ toc ]\n')

    expect(navOf(html)).toHaveLength(0)
    expect(html).toContain('<p>[ toc ]</p>')
  })
})
