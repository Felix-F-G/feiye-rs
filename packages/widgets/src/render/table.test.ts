// @vitest-environment jsdom
/**
 * `table` 渲染器的 seam 测试（DESIGN §1.9、M0-15）。
 *
 * 渲染器是纯函数（table → HTML 字符串），编辑期 widget 与 M0-9 导出共用同一份，
 * 所以这里只断言输出的 DOM 结构、class 契约与降级路径，不碰 CM6、不访问网络。
 * 样式（对齐、横向滚动）在 `themes/`，本包只出 class（DESIGN §3.1）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseDocument, type MdNode } from '@md-studio/markdown-core'
import { renderTable, renderToHtml, type RenderView, type WidgetEnv } from './index'

/** 表格样式的唯一实现；widgets 包内不放 CSS（DESIGN §3.1），所以这里直接读文件断言。 */
const widgetsCss = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../../../themes/widgets.css'),
  'utf8',
)

function makeEnv(overrides: Partial<WidgetEnv> = {}): WidgetEnv {
  return {
    theme: { id: 'light', mode: 'light', tokens: {} },
    math: { renderToString: () => '<span class="katex">x</span>' },
    diagram: { render: async () => '' },
    sanitize: (html) => html,
    cache: { get: () => undefined, set: () => {}, clear: () => {} },
    settings: {},
    resolveAsset: (src) => `md-asset://doc/${src}`,
    baseUrl: 'C:\\docs',
    ...overrides,
  } as WidgetEnv
}

function renderHtml(
  node: MdNode,
  overrides: Partial<WidgetEnv> = {},
  mode: RenderView['mode'] = 'editor',
): Document {
  const doc = document.implementation.createHTMLDocument('t')
  doc.body.innerHTML = renderToHtml(node, { env: makeEnv(overrides), mode })
  return doc
}

interface Inline {
  type: string
  value?: string
  children?: Inline[]
  url?: string
  alt?: string | null
  title?: string | null
}

const text = (value: string): Inline => ({ type: 'text', value })
const strong = (value: string): Inline => ({ type: 'strong', children: [text(value)] })
const emphasis = (value: string): Inline => ({ type: 'emphasis', children: [text(value)] })
const del = (value: string): Inline => ({ type: 'delete', children: [text(value)] })
const code = (value: string): Inline => ({ type: 'inlineCode', value })
const link = (url: string, label: string): Inline => ({
  type: 'link',
  url,
  children: [text(label)],
})
const image = (url: string, alt = ''): Inline => ({ type: 'image', url, alt })
const inlineMath = (value: string): Inline => ({ type: 'inlineMath', value })

type Align = 'left' | 'center' | 'right' | null
type Rows = Inline[][][]

/** 按 mdast 形状造 table 节点：children 是 tableRow[] → tableCell[] → 行内节点。 */
function tableNode(align: Align[] | null, rows: Rows): MdNode {
  return {
    type: 'table',
    align,
    children: rows.map((cells) => ({
      type: 'tableRow',
      children: cells.map((children) => ({ type: 'tableCell', children })),
    })),
  } as MdNode
}

/** 表头（GFM 首行）+ 给出的数据行；行内内容都在数据行，表头只放占位。 */
function body(cells: Inline[][]): Rows {
  return [[...cells.map((_, index) => [text(`h${index + 1}`)])], cells]
}

const SIMPLE = tableNode(
  ['left', 'center', 'right'],
  [
    [[text('列一')], [text('列二')], [text('列三')]],
    [[text('a')], [text('b')], [text('c')]],
  ],
)

describe('renderToHtml: table 结构', () => {
  it('renders a header row in thead and the rest in tbody', () => {
    const doc = renderHtml(SIMPLE)

    const table = doc.querySelector('table')
    expect(table).not.toBeNull()
    expect(doc.querySelectorAll('thead th')).toHaveLength(3)
    expect(doc.querySelectorAll('tbody tr')).toHaveLength(1)
    expect(doc.querySelectorAll('tbody td')).toHaveLength(3)
    expect(doc.querySelector('thead th')?.textContent).toBe('列一')
  })

  it('wraps the table in a scroll container and adds no inline styles', () => {
    const doc = renderHtml(SIMPLE)

    const wrapper = doc.querySelector('.md-table')
    expect(wrapper?.tagName).toBe('DIV')
    expect(wrapper?.querySelector('table')).not.toBeNull()
    // 样式全在 themes/：输出里不能出现 style 属性（导出 sanitizer 默认剥离）
    expect(doc.querySelector('[style]')).toBeNull()
  })

  it('exposes alignment as class modifiers, defaulting to none for null', () => {
    const doc = renderHtml(
      tableNode(
        ['left', null, 'right'],
        [
          [[text('a')], [text('b')], [text('c')]],
          [[text('d')], [text('e')], [text('f')]],
        ],
      ),
    )

    const head = [...doc.querySelectorAll('thead th')]
    const body = [...doc.querySelectorAll('tbody td')]
    expect(head[0]?.classList.contains('md-table__cell--left')).toBe(true)
    expect(head[1]?.classList.contains('md-table__cell--center')).toBe(false)
    expect(head[1]?.classList.contains('md-table__cell--right')).toBe(false)
    expect(head[2]?.classList.contains('md-table__cell--right')).toBe(true)
    // 数据行与表头同列同对齐（GFM 语义）
    expect(body[0]?.classList.contains('md-table__cell--left')).toBe(true)
    expect(body[2]?.classList.contains('md-table__cell--right')).toBe(true)
  })

  it('keeps a header-only table without crashing', () => {
    const doc = renderHtml(tableNode(['left'], [[[text('只有表头')]]]))

    expect(doc.querySelectorAll('thead th')).toHaveLength(1)
    expect(doc.querySelectorAll('tbody tr')).toHaveLength(0)
  })
})

describe('renderToHtml: table 单元格行内内容', () => {
  it('renders emphasis, strong, delete, inline code and links', () => {
    const doc = renderHtml(
      tableNode(
        ['left', 'left', 'left', 'left', 'left'],
        body([
          [strong('粗')],
          [emphasis('斜')],
          [del('删')],
          [code('a|b')],
          [link('https://e.com/x', '链接')],
        ]),
      ),
    )

    const cells = [...doc.querySelectorAll('tbody td')]
    expect(cells[0]?.querySelector('strong')?.textContent).toBe('粗')
    expect(cells[1]?.querySelector('em')?.textContent).toBe('斜')
    expect(cells[2]?.querySelector('del')?.textContent).toBe('删')
    // 单元格内的 `|` 属于行内代码内容，不当分隔符（GFM）
    expect(cells[3]?.querySelector('code')?.textContent).toBe('a|b')
    const anchor = cells[4]?.querySelector('a')
    expect(anchor?.getAttribute('href')).toBe('https://e.com/x')
    // 链接不自行打开，交给 Core → Host
    expect(anchor?.getAttribute('data-md-action')).toBe('open-link')
  })

  it('renders inline math inside a cell through the injected math renderer', () => {
    const seen: string[] = []
    const doc = renderHtml(tableNode(['left'], body([[text('值 '), inlineMath('x^2')]])), {
      math: {
        renderToString: (tex) => {
          seen.push(tex)
          return `<span class="katex">${tex}</span>`
        },
      },
    })

    expect(seen).toEqual(['x^2'])
    expect(doc.querySelector('td .md-math--inline')).not.toBeNull()
  })

  it('escapes text so cell content cannot inject markup', () => {
    const doc = renderHtml(
      tableNode(['left', 'left'], body([[text('<img src=x onerror="alert(1)">')], [text('&')]])),
    )

    expect(doc.querySelector('td img')).toBeNull()
    expect(doc.querySelectorAll('tbody td')[0]?.textContent).toBe('<img src=x onerror="alert(1)">')
    expect(doc.querySelectorAll('tbody td')[1]?.textContent).toBe('&')
  })

  it('drops unsafe link schemes instead of emitting href', () => {
    const doc = renderHtml(tableNode(['left'], body([[link('javascript:alert(1)', '点我')]])))

    expect(doc.querySelector('td a')).toBeNull()
    expect(doc.querySelector('td')?.textContent).toContain('点我')
  })
})

describe('renderToHtml: table 边界与降级', () => {
  it('pads missing cells and truncates extra ones to the header width', () => {
    const doc = renderHtml(
      tableNode(
        ['left', 'left'],
        [
          [[text('h1')], [text('h2')]],
          [[text('只有一格')]],
          [[text('a')], [text('b')], [text('多余')]],
        ],
      ),
    )

    const rows = [...doc.querySelectorAll('tbody tr')]
    expect(rows[0]?.querySelectorAll('td')).toHaveLength(2)
    expect(rows[0]?.querySelectorAll('td')[1]?.textContent).toBe('')
    // 多出的列被截断，不撑破表格
    expect(rows[1]?.querySelectorAll('td')).toHaveLength(2)
    expect(rows[1]?.textContent).not.toContain('多余')
  })

  it('renders an image cell through resolveAsset and degrades to the placeholder', () => {
    const resolved = renderHtml(tableNode(['left'], body([[image('./pics/a.png', '图 A')]])))
    expect(resolved.querySelector('td img')?.getAttribute('src')).toBe(
      'md-asset://doc/./pics/a.png',
    )

    const unresolved = renderHtml(tableNode(['left'], body([[image('./pics/a.png', '图 A')]])), {
      resolveAsset: () => null,
    })
    expect(unresolved.querySelector('td img')).toBeNull()
    const placeholder = unresolved.querySelector('td [data-md-state="unresolved"]')
    expect(placeholder?.textContent).toContain('图 A')
    expect(unresolved.querySelector('td a.md-image-src')?.getAttribute('href')).toBe('./pics/a.png')
  })

  it('returns empty output for a structurally illegal table so the caller degrades to source', () => {
    expect(
      renderToHtml({ type: 'table', align: [], children: [] } as MdNode, {
        env: makeEnv(),
        mode: 'editor',
      }),
    ).toBe('')
    // 投影在 M0-2 落地前会给出没有 children 的节点：直接走渲染器，不构造非法 MdNode
    expect(renderTable({ align: [] }, { env: makeEnv(), mode: 'editor' })).toBe('')
  })

  it('produces byte-identical HTML in editor and export modes (ADR-0003: no table-specific difference)', () => {
    const editor = renderToHtml(SIMPLE, { env: makeEnv(), mode: 'editor' })
    const exported = renderToHtml(SIMPLE, { env: makeEnv(), mode: 'export' })

    expect(editor).toBe(exported)
  })
})

describe('renderToHtml: table 真实 GFM 解析（对齐 mdast-util-gfm-table）', () => {
  function renderMarkdown(markdown: string): Document {
    const { ast } = parseDocument(markdown)
    const node = ast.children[0]
    if (node?.type !== 'table') throw new Error('fixture 没解析出 table')
    const doc = document.implementation.createHTMLDocument('t')
    doc.body.innerHTML = renderToHtml(node, { env: makeEnv(), mode: 'editor' })
    return doc
  }

  it('keeps escaped pipes, inline code with pipes, alignment and empty cells', () => {
    const doc = renderMarkdown(
      [
        '| 左 | 中 | 右 |',
        '|:---|:---:|---:|',
        '| `a\\|b` | **粗** | [链接](https://e.com/x) |',
        '|  | 空 | x |',
        '',
      ].join('\n'),
    )

    const head = [...doc.querySelectorAll('thead th')]
    expect(head.map((cell) => cell.textContent)).toEqual(['左', '中', '右'])
    expect(head[0]?.classList.contains('md-table__cell--left')).toBe(true)
    expect(head[1]?.classList.contains('md-table__cell--center')).toBe(true)
    expect(head[2]?.classList.contains('md-table__cell--right')).toBe(true)

    const cells = [...doc.querySelectorAll('tbody td')]
    // 行内代码里的 `|` 不是分隔符，转义在解析层已还原
    expect(cells[0]?.querySelector('code')?.textContent).toBe('a|b')
    expect(cells[1]?.querySelector('strong')?.textContent).toBe('粗')
    expect(cells[2]?.querySelector('a')?.getAttribute('href')).toBe('https://e.com/x')
    // 空单元格保留成空 td，不补占位文本
    expect(cells[3]?.textContent).toBe('')
  })

  it('cell 内脚注引用渲染上标数字（M0-39 ②：编号来自投影期写入的 data.mdFootnoteIndex）', () => {
    const { ast } = parseDocument(
      ['| 列 |', '| --- |', '| x[^1] |', '', '[^1]: 脚注文本', ''].join('\n'),
    )
    const table = ast.children[0]
    if (table?.type !== 'table') throw new Error('fixture 没解析出 table')

    // 真实投影由 markdown-core 在片段解析期写 data（M0-39 ①，ADR-0007 修订（二））。
    // 本组按 Chief 边界构造节点喂渲染层（单元钉）；真投影集成钉在 footnotes.test.ts
    // 「renderTable × 真投影」组（激活笔 `2caf536` 后补），此处不冒充端到端。
    // M0-15 的 `[1]` 形态断言随 ② 改写：依据 = Lead 2026-11-14 裁定 + ADR-0007 修订（二），
    // 编号唯一来源 data.mdFootnoteIndex，不再是 `[label]` 方括号形态（改写不静默，记票尾）。
    const row = (table.children as { children?: unknown[] }[])[1] // children[0] 是表头行，`x[^1]` 在 body 行
    const cell = row?.children?.[0] as
      | { children?: { type: string; data?: Record<string, unknown> }[] }
      | undefined
    const ref = cell?.children?.find((child) => child.type === 'footnoteReference')
    if (!ref) throw new Error('fixture 没解析出 cell 内 footnoteReference')
    ref.data = { mdFootnoteIndex: 1 }

    const doc = renderHtml(table)
    const sup = doc.querySelector('td .md-footnote-ref')
    expect(sup?.tagName).toBe('SUP')
    expect(sup?.textContent).toBe('1')
  })

  it('cell 内无 data 时回落 [label] 方括号占位（M0-15 缺省回落钉，②后仍保）', () => {
    // mdast 的 footnoteReference 只有 label/identifier（没有 value）；读错字段会渲染成 `[]`
    const doc = renderMarkdown(
      ['| 列 |', '| --- |', '| x[^1] |', '', '[^1]: 脚注文本', ''].join('\n'),
    )

    const ref = doc.querySelector('td .md-footnote-ref')
    expect(ref).not.toBeNull()
    expect(ref?.textContent).toBe('[1]')
  })

  it('renders a 1000 × 8 table without choking (perf smoke)', () => {
    const header = `| ${Array.from({ length: 8 }, (_, i) => `c${i}`).join(' | ')} |`
    const divider = `| ${Array.from({ length: 8 }, () => '---').join(' | ')} |`
    const rows = Array.from(
      { length: 1000 },
      (_, row) =>
        `| ${Array.from({ length: 8 }, (_, column) => `r${row}c${column}`).join(' | ')} |`,
    )
    const markdown = [header, divider, ...rows, ''].join('\n')
    const { ast } = parseDocument(markdown)
    const node = ast.children[0]
    if (node?.type !== 'table') throw new Error('fixture 没解析出 table')

    const started = performance.now()
    const html = renderToHtml(node, { env: makeEnv(), mode: 'editor' })
    const elapsed = performance.now() - started

    expect(html.split('<tr').length - 1).toBe(1001)
    expect(html.split('<th ').length - 1).toBe(8)
    expect(html.split('<td ').length - 1).toBe(1000 * 8)
    // 一次拼接、不二次遍历；阈值宽松，只防 O(n²)（实测 ~30ms）
    expect(elapsed).toBeLessThan(1000)
  })
})

describe('table: class 契约与 themes/widgets.css（M0-15 验收第 5 条）', () => {
  it('emits every frozen class on the rendered DOM', () => {
    const doc = renderHtml(SIMPLE)

    const wrapper = doc.querySelector('.md-table')
    // 滚动容器与 .md-table 同节点（class 契约冻结）
    expect(wrapper?.classList.contains('md-table--scroll')).toBe(true)
    expect(wrapper?.querySelector('table')?.classList.contains('md-table__grid')).toBe(true)
    expect(doc.querySelectorAll('tr.md-table__row')).toHaveLength(2)
    expect(doc.querySelectorAll('th.md-table__cell.md-table__cell--head')).toHaveLength(3)
    expect(doc.querySelectorAll('td.md-table__cell')).toHaveLength(3)
    expect(doc.querySelector('thead th')?.classList.contains('md-table__cell--left')).toBe(true)
  })

  it('declares the scroll container, grid, cells and alignment only through tokens', () => {
    expect(widgetsCss).toMatch(/\.md-table--scroll\s*\{[^}]*overflow-x:\s*auto/)
    expect(widgetsCss).toMatch(/\.md-table__grid\s*\{[^}]*border-collapse:\s*collapse/)
    expect(widgetsCss).toMatch(/\.md-table__cell\s*\{[^}]*border-color:\s*var\(--md-divider/)
    expect(widgetsCss).toMatch(/\.md-table__cell--head\s*\{[^}]*background:\s*var\(--md-bg-subtle/)
    expect(widgetsCss).toMatch(/\.md-table__cell--left\s*\{\s*text-align:\s*left/)
    expect(widgetsCss).toMatch(/\.md-table__cell--center\s*\{\s*text-align:\s*center/)
    expect(widgetsCss).toMatch(/\.md-table__cell--right\s*\{\s*text-align:\s*right/)
  })

  it('keeps the stylesheet token-only: no literals, no token definitions, no !important', () => {
    const stripped = widgetsCss.replace(/\/\*[\s\S]*?\*\//g, '')

    // 不定义 token（单源是 themes/src/tokens.ts，ADR-0005）
    expect(stripped).not.toMatch(/--md-[a-z0-9-]+\s*:/)
    // 颜色不写字面量：亮暗切换只靠 token 覆盖
    expect(stripped).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(stripped).not.toMatch(/\b(?:rgb|rgba|hsl|hsla|oklch)\(/)
    expect(stripped).not.toMatch(/!\s*important/)
    // 主题切换由 M0-11 的 token 覆盖负责，widgets.css 不写主题选择器
    expect(stripped).not.toMatch(/\[data-theme/)

    // 颜色类声明必须由 token 给：值里至少一个 `var(--md-*)`。
    // 结构性声明（display / padding / 折行策略…）不受此限 —— M0-11 起这里是
    // 全部 widget class 的唯一实现，不再是一张十行的表格样式表。
    const colorProperties =
      /^(?:color|caret-color|fill|stroke|box-shadow|text-decoration-color|background|background-color|background-image|border|border-color|border-(?:block|inline|top|right|bottom|left)(?:-(?:start|end))?(?:-color)?|outline|outline-color)$/

    const declarations = [...stripped.matchAll(/([a-z-]+)\s*:\s*([^;{}]+);/g)]
    expect(declarations.length).toBeGreaterThanOrEqual(15)

    const colorDeclarations = declarations.filter(([, property]) => colorProperties.test(property))
    expect(colorDeclarations.length).toBeGreaterThanOrEqual(10)
    // 只允许「由 token 给」或「继承/透明」两类颜色值：兜底色一律不许影响主题
    const neutralColors = new Set(['transparent', 'currentColor', 'inherit', 'none'])
    for (const [, property, raw] of colorDeclarations) {
      const value = raw.trim()
      const ok = value.includes('var(--md-') || neutralColors.has(value)
      expect(ok, `${property}: ${value} 没走 token`).toBe(true)
    }
  })
})
