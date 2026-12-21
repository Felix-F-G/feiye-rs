/**
 * M1-287：上标 `^x^`／下标 `~x~` 的 remark AST 侧（语法 → AST 这一半）。
 *
 * 语义口径（与 editor-core 的 Lezer 扩展逐条同源）：
 * - 单字符定界符、内容不得含空白/换行，空内容不算；
 * - 不做嵌套：定界符内的 `**`、`^`、`~` 一律按字面收进内容；
 * - `~~` 永远是 GFM 删除线，绝不拆成两个下标（`~a~~b~~c~` 钉死为
 *   `~a` 字面 + 删除线 `b` + `c~` 字面）；
 * - `[^1]` 脚注引用里的 `^` 不开上标；`$…$` 行内公式里的 `^` 不开上标（remark-math 先吞）；
 * - 行内代码、围栏代码块、转义后的 `^`／`~` 一律字面。
 */
import { describe, expect, test } from 'vitest'
import type { PhrasingContent, RootContent } from 'mdast'
import { parseDocument } from './index'

function paragraphOf(md: string): PhrasingContent[] {
  const first: RootContent | undefined = parseDocument(md).ast.children[0]
  if (!first || first.type !== 'paragraph') throw new Error(`首块不是段落：${md}`)
  return first.children
}

function textOf(node: PhrasingContent): string {
  if ('value' in node && typeof node.value === 'string') return node.value
  if ('children' in node) return node.children.map(textOf).join('')
  return ''
}

const types = (md: string): string[] => paragraphOf(md).map((node) => node.type)
const flatText = (md: string): string => paragraphOf(md).map(textOf).join('')

function inlineNode(md: string, type: 'superscript' | 'subscript'): PhrasingContent {
  const node = paragraphOf(md).find((child) => child.type === type)
  if (!node) throw new Error(`没有 ${type} 节点：${md}`)
  return node
}

function hNameOf(md: string, type: 'superscript' | 'subscript'): unknown {
  return (inlineNode(md, type) as { data?: { hName?: unknown } }).data?.hName
}

describe('m1-287 AST：判据 1／2 基本配对与 hName', () => {
  test('甲^乙^丙 → superscript，内容恰「乙」，hName=sup', () => {
    expect(types('甲^乙^丙')).toEqual(['text', 'superscript', 'text'])
    expect(textOf(paragraphOf('甲^乙^丙')[0]!)).toBe('甲')
    expect(textOf(inlineNode('甲^乙^丙', 'superscript'))).toBe('乙')
    expect(hNameOf('甲^乙^丙', 'superscript')).toBe('sup')
    expect(textOf(paragraphOf('甲^乙^丙')[2]!)).toBe('丙')
  })

  test('甲~乙~丙 → subscript，内容恰「乙」，hName=sub', () => {
    expect(types('甲~乙~丙')).toEqual(['text', 'subscript', 'text'])
    expect(textOf(inlineNode('甲~乙~丙', 'subscript'))).toBe('乙')
    expect(hNameOf('甲~乙~丙', 'subscript')).toBe('sub')
  })

  test('内容可含标点与中文，`a^b^c` 只取第一对', () => {
    expect(textOf(inlineNode('a^b^c', 'superscript'))).toBe('b')
    expect(types('a^b^c')).toEqual(['text', 'superscript', 'text'])
  })
})

describe('m1-287 AST：判据 3 与 GFM 删除线消歧（~~ 不被拆成两个下标）', () => {
  test('甲~~乙~~丙 仍是 delete，没有 superscript／subscript', () => {
    expect(types('甲~~乙~~丙')).toEqual(['text', 'delete', 'text'])
    expect(textOf(paragraphOf('甲~~乙~~丙')[1]!)).toBe('乙')
  })

  test('~a~~b~~c~ 钉死：字面 ~a + 删除线 b + 字面 c~，下标零个', () => {
    const nodes = paragraphOf('~a~~b~~c~')
    expect(nodes.map((node) => node.type)).toEqual(['text', 'delete', 'text'])
    expect(nodes.map(textOf)).toEqual(['~a', 'b', 'c~'])
    expect(nodes.some((node) => node.type === 'subscript')).toBe(false)
  })

  test('~~a~~ b~c~：删除线与下标并存，互不抢食', () => {
    const nodes = paragraphOf('~~a~~ b~c~')
    expect(nodes.map((node) => node.type)).toEqual(['delete', 'text', 'subscript'])
    expect(textOf(inlineNode('~~a~~ b~c~', 'subscript'))).toBe('c')
  })
})

describe('m1-287 AST：判据 4 不误伤（一律字面）', () => {
  test.each(['~/路径', 'a ~ b', '5~10', 'a ^ b', 'x^2', '^abc', '~abc', '^ a^', '^a ^'])(
    '%s 不产上标／下标节点且全文按字面',
    (md) => {
      expect(types(md)).toEqual(['text'])
      expect(flatText(md)).toBe(md)
    },
  )

  test('空内容 `^^`／`~~` 不算：`^^` 字面，`~~` 是删除线', () => {
    expect(types('^^')).toEqual(['text'])
    expect(flatText('^^')).toBe('^^')
    expect(types('~~')).toEqual(['text'])
  })
})

describe('m1-287 AST：判据 5 行内代码与围栏代码块内一律字面', () => {
  test('行内代码 `^x^`／`~x~` 不产节点', () => {
    expect(types('`^x^`')).toEqual(['inlineCode'])
    expect(types('`~x~`')).toEqual(['inlineCode'])
    expect(flatText('`^x^`')).toBe('^x^')
  })

  test('围栏代码块内 `^x^`／`~x~` 不产节点', () => {
    const root = parseDocument('```\n^x^ ~x~\n```').ast
    const first = root.children[0]
    expect(first?.type).toBe('code')
    expect(first && 'value' in first ? first.value : '').toBe('^x^ ~x~')
  })
})

describe('m1-287 AST：判据 6 转义出字面', () => {
  test('\\^x\\^ 与 x\\~y\\~ 不产节点，反斜杠被吃掉', () => {
    expect(types('\\^x\\^')).toEqual(['text'])
    expect(flatText('\\^x\\^')).toBe('^x^')
    expect(types('x\\~y\\~')).toEqual(['text'])
    expect(flatText('x\\~y\\~')).toBe('x~y~')
  })

  test('内容里的转义定界符不闭合：`~a\\~b~` 内容为 a~b', () => {
    expect(textOf(inlineNode('~a\\~b~', 'subscript'))).toBe('a~b')
  })
})

describe('m1-287 AST：判据 7 跨行与相邻不崩', () => {
  test('`^甲\\n乙^` 跨行不配对，按字面', () => {
    expect(types('^甲\n乙^')).toEqual(['text'])
    expect(flatText('^甲\n乙^')).toBe('^甲\n乙^')
  })

  test('`~^x^~` 只有下标，内容按字面 `^x^`，不嵌套上标', () => {
    expect(types('~^x^~')).toEqual(['subscript'])
    expect(textOf(inlineNode('~^x^~', 'subscript'))).toBe('^x^')
  })

  test('`^**x**^` 内容按字面，不嵌套 strong；`**^x^**` 外层 strong 正常', () => {
    expect(types('^**x**^')).toEqual(['superscript'])
    expect(textOf(inlineNode('^**x**^', 'superscript'))).toBe('**x**')
    const nodes = paragraphOf('**^x^**')
    expect(nodes.map((node) => node.type)).toEqual(['strong'])
    const strong = nodes[0]!
    expect(textOf(strong)).toBe('x')
  })
})

describe('m1-287 AST：数学 `$…$` 与脚注 `[^1]` 内的 `^`', () => {
  test('$a^b^c$ 是 inlineMath，math 里不产 superscript', () => {
    expect(types('$a^b^c$')).toEqual(['inlineMath'])
    expect((paragraphOf('$a^b^c$')[0] as { value?: string }).value).toBe('a^b^c')
  })

  test('[^1]x^2^：脚注引用的 `^` 不开上标，只有 `^2^` 成节点', () => {
    const nodes = paragraphOf('[^1]x^2^')
    expect(nodes.some((node) => node.type === 'superscript')).toBe(true)
    const sup = inlineNode('[^1]x^2^', 'superscript')
    expect(textOf(sup)).toBe('2')
    expect(flatText('[^1]x^2^').startsWith('[^1]x')).toBe(true)
  })

  test('未闭合 `$a^b^c`：`$` 不成立，`^b^` 按普通上标处理（与 Lezer 同口径）', () => {
    expect(types('$a^b^c')).toEqual(['text', 'superscript', 'text'])
    expect(textOf(inlineNode('$a^b^c', 'superscript'))).toBe('b')
  })
})

describe('m1-287 AST：容器内（标题／列表／表格单元格）同样生效', () => {
  test('ATX 标题内 H~2~O', () => {
    const first = parseDocument('## H~2~O').ast.children[0]
    if (!first || first.type !== 'heading') throw new Error('首块不是标题')
    const sub = first.children.find((node) => node.type === 'subscript')
    expect(sub && textOf(sub)).toBe('2')
  })

  test('无序列表项内 x^2^', () => {
    const first = parseDocument('- x^2^').ast.children[0]
    if (!first || first.type !== 'list') throw new Error('首块不是列表')
    const item = first.children[0]
    if (!item || item.type !== 'listItem') throw new Error('列表项缺失')
    const para = item.children[0]
    if (!para || para.type !== 'paragraph') throw new Error('列表项段落缺失')
    const sup = para.children.find((node) => node.type === 'superscript')
    expect(sup && textOf(sup)).toBe('2')
  })

  test('表格单元格内 a^b^ 与 H~2~O', () => {
    const first = parseDocument('| a^b^ | H~2~O |\n| --- | --- |').ast.children[0]
    if (!first || first.type !== 'table') throw new Error('首块不是表格')
    const row = first.children[0]
    if (!row || row.type !== 'tableRow') throw new Error('表格行缺失')
    const cells = row.children
    const has = (cellIndex: number, type: 'superscript' | 'subscript'): boolean =>
      cells[cellIndex]!.children.some((node) => node.type === type)
    expect(has(0, 'superscript')).toBe(true)
    expect(has(1, 'subscript')).toBe(true)
  })
})

/** 深搜第一个指定类型节点：腿 b 的下标嵌在 `delete` 里，不是段落的直接子节点。 */
interface AnyNode {
  type: string
  value?: unknown
  data?: { hName?: unknown }
  children?: readonly AnyNode[]
}

function findDeep(nodes: readonly AnyNode[], type: string): AnyNode | undefined {
  for (const node of nodes) {
    if (node.type === type) return node
    const hit = node.children ? findDeep(node.children, type) : undefined
    if (hit) return hit
  }
  return undefined
}

function flatten(node: AnyNode): string {
  if (typeof node.value === 'string') return node.value
  return (node.children ?? []).map(flatten).join('')
}

/**
 * m1-304 腿 b：删除线内嵌下标（A 案「内层优先」）的 remark AST 侧。
 *
 * 缺口本体在实码上**本来就已经成立**，本组只钉形态、产品码零改动：外层 `~~` 由 GFM 删除线
 * 接管成 `delete`，内层 `~2~` 照走下标解析器出 `subscript`（`hName=sub`）。原因同
 * `editor-core/src/supersub.test.ts` 的同名组：run 守卫只挡「紧邻同符」，内层 `~` 左边是 `H`。
 *
 * 实测（2026-12-09 北京，HEAD `5d84f4f7`）：
 * - `~~H~2~O~~`：`delete[0,9] > text"H"[2,3] + subscript(hName=sub)[3,6] > text"2"[4,5] + text"O"[6,7]`；
 * - `~~划掉~~`：`delete[0,6] > text"划掉"[2,4]`，零 `subscript`；
 * - 行首 `~~~x~~~`：整块是 `code`（围栏），不是删除线、也不是下标。
 */
describe('m1-304 腿 b AST：删除线内嵌下标（内层优先）', () => {
  test('缺口本体：~~H~2~O~~ 是 delete，内含 subscript(hName=sub)「2」', () => {
    const first = paragraphOf('~~H~2~O~~')[0]
    if (!first || first.type !== 'delete') throw new Error('首块不是删除线')
    expect(first.children.map((node) => node.type)).toEqual(['text', 'subscript', 'text'])
    expect(flatten(first)).toBe('H2O')

    const sub = findDeep(first.children, 'subscript')
    expect(sub?.data?.hName).toBe('sub')
    expect(sub && flatten(sub)).toBe('2')
    // `~` 一枚不剩：定界符全被解析器吃掉，产物里不留手写波浪号。
    expect(flatten(first)).not.toContain('~')
  })

  test('正对照 1：~~划掉~~ 仍是 delete，零 subscript（双波浪没被拆给下标）', () => {
    const first = paragraphOf('~~划掉~~')[0]
    if (!first || first.type !== 'delete') throw new Error('首块不是删除线')
    expect(flatten(first)).toBe('划掉')
    expect(findDeep(first.children, 'subscript')).toBeUndefined()
  })

  test('正对照 2：行首 ~~~x~~~ 仍是围栏代码块，零 subscript、零 delete', () => {
    const first = parseDocument('~~~x~~~\n').ast.children[0]
    if (!first || first.type !== 'code') throw new Error('首块不是代码块')
    expect(findDeep([first], 'subscript')).toBeUndefined()
    expect(findDeep([first], 'delete')).toBeUndefined()
  })

  test('内层优先不越界：H~2~O 单独成 subscript，与删除线内嵌互不影响', () => {
    expect(types('H~2~O')).toEqual(['text', 'subscript', 'text'])
    expect(hNameOf('H~2~O', 'subscript')).toBe('sub')
    expect(textOf(inlineNode('H~2~O', 'subscript'))).toBe('2')
  })
})
