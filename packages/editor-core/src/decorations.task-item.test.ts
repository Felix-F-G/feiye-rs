import { describe, expect, test } from 'vitest'
import type { WidgetDescriptor, WidgetKind, WidgetRegistry } from './widget-api'
import { buildDecorations, type DecorationSpec } from './decorations'
import { parseDocument, parseMarkdownTree, scanBlocks } from './scan'

/**
 * M1-136：任务项行内 markdown 源码外露。
 *
 * 根因：GFM TaskList 下 `- [ ] …` 的内容在 lezer 树里挂在 `Task` 节点（不是
 * `Paragraph`），scanBlocks 的 `classify` 不认 `Task` → 任务项只有 listItem 块、
 * 没有 paragraph 子块 → `collectBlockInline` 的门（heading/paragraph/table）
 * 整块跳过行内扫描，粗体/行内代码/链接/实体全裸（非活动行也是源码）。
 *
 * 修复口径（A 案，与 remark 对齐）：`classify('Task')` 改判 paragraph 块——
 * remark 路线里任务项内容本来就是 listItem > paragraph，两块模型自此同构；
 * 行内公式/HTML 的文本扫描按「段落区间」走，decorations 侧给「根不是 Paragraph
 * 名的 paragraph 块」用块根补一段种子（Task 子树里没有 Paragraph 名节点，不重复）。
 */

const TASK_DOC = '- [ ] **粗体** 尾巴\n\n普通段落'
const TASK_CODE_DOC = '- [ ] 带 `code` 尾巴\n\n普通段落'
const PLAIN_DOC = '- **粗体** 尾巴\n\n普通段落'
const TASK_MATH_DOC = '- [ ] $x^2$ 与 <b>粗</b> 尾巴\n\n普通段落'

/** 行内公式/HTML 的 spec 要注册表里有对应 widget 才发射（decorations.ts math/html 分支）。 */
function fakeRegistry(kinds: readonly WidgetKind[]): WidgetRegistry {
  const map = new Map<string, WidgetDescriptor>()
  for (const kind of kinds) {
    map.set(kind, {
      kind,
      placement: 'inline',
      create: () => ({ dom: {} as HTMLElement, destroy: () => {} }),
    })
  }
  return map
}

function specsOf(doc: string, at: number, widgets: WidgetRegistry = new Map()): DecorationSpec[] {
  const parsed = parseDocument(doc)
  return buildDecorations({
    doc,
    blocks: parsed.blocks,
    selection: [{ anchor: at, head: at }],
    widgets,
    tree: parsed.tree,
    references: parsed.links.references,
    definitions: parsed.links.definitions,
    footnotes: parsed.footnotes,
  })
}

const hides = (specs: DecorationSpec[]) => specs.filter((s) => s.type === 'hide')
const marks = (specs: DecorationSpec[]) => specs.filter((s) => s.type === 'mark')
type WidgetSpec = Extract<DecorationSpec, { type: 'widget' }>
const inlineWidgets = (specs: DecorationSpec[]): WidgetSpec[] =>
  specs.filter((s): s is WidgetSpec => s.type === 'widget' && !s.block)
const hasHide = (specs: DecorationSpec[], from: number, to: number): boolean =>
  hides(specs).some((s) => s.from === from && s.to === to)

describe('M1-136：任务项行内扫描不整块跳过', () => {
  test('非活动任务项：粗体渲染（mark + 两侧 `**` 隐藏）', () => {
    const specs = specsOf(TASK_DOC, TASK_DOC.length)
    const strongFrom = TASK_DOC.indexOf('**粗体**')
    expect(hasHide(specs, strongFrom, strongFrom + 2)).toBe(true)
    expect(hasHide(specs, strongFrom + 4, strongFrom + 6)).toBe(true)
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from: strongFrom,
      to: strongFrom + 6,
      className: 'cm-md-strong',
    })
  })

  test('非活动任务项：行内代码渲染（mark + 两侧反引号隐藏）', () => {
    const specs = specsOf(TASK_CODE_DOC, TASK_CODE_DOC.length)
    const codeFrom = TASK_CODE_DOC.indexOf('`code`')
    expect(hasHide(specs, codeFrom, codeFrom + 1)).toBe(true)
    expect(hasHide(specs, codeFrom + 5, codeFrom + 6)).toBe(true)
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from: codeFrom,
      to: codeFrom + 6,
      className: 'cm-md-code-inline',
    })
  })

  test('活动任务项：mark 照常产出（当前行源码展开语义不变）', () => {
    const doc = '- [ ] **粗体** 尾巴'
    const specs = specsOf(doc, 0)
    const strongFrom = doc.indexOf('**粗体**')
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from: strongFrom,
      to: strongFrom + 6,
      className: 'cm-md-strong',
    })
  })

  test('对照组：普通列表项（paragraph 子块）不回归', () => {
    const specs = specsOf(PLAIN_DOC, PLAIN_DOC.length)
    const strongFrom = PLAIN_DOC.indexOf('**粗体**')
    expect(hasHide(specs, strongFrom, strongFrom + 2)).toBe(true)
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from: strongFrom,
      to: strongFrom + 6,
      className: 'cm-md-strong',
    })
  })

  test('块模型：任务项内容成 paragraph 块，与 remark（listItem > paragraph）同构', () => {
    const doc = '- [ ] **粗体** 尾巴'
    const blocks = scanBlocks(parseMarkdownTree(doc), doc)
    expect(blocks.map((b) => [b.kind, b.from, b.to])).toEqual([
      ['list', 0, 15],
      ['listItem', 0, 15],
      ['paragraph', 2, 15],
    ])
    const item = blocks.find((b) => b.kind === 'listItem')
    expect(item?.attrs.task).toBe(true)
    expect(item?.attrs.checked).toBe(false)
  })

  test('任务项里的行内公式与行内 HTML 同样接上', () => {
    const specs = specsOf(TASK_MATH_DOC, TASK_MATH_DOC.length, fakeRegistry(['math-inline', 'html']))
    const mathFrom = TASK_MATH_DOC.indexOf('$x^2$')
    const htmlFrom = TASK_MATH_DOC.indexOf('<b>粗</b>')
    expect(
      inlineWidgets(specs).some(
        (w) => w.kind === 'math-inline' && w.from === mathFrom && w.to === mathFrom + 5,
      ),
    ).toBe(true)
    expect(
      inlineWidgets(specs).some((w) => w.kind === 'html' && w.from === htmlFrom),
    ).toBe(true)
  })
})
