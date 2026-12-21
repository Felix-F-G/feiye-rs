/**
 * M1-287 editor-core 侧：Lezer 树里的 `Superscript`／`Subscript`（`scan.ts` 的解析器配置）。
 *
 * 与 markdown-core `supersub.test.ts` 的 AST 断言逐条同源：
 * - `~~` 由 GFM Strikethrough 先接管，本扩展不拆 run；
 * - `^` 前是 `[`（脚注引用）或落在 `$…$` 行内公式内时不开节点；
 * - 行内代码／围栏／转义里的定界符由既有解析器先吞，本扩展不越界；
 * - 内容整段消费、不做嵌套，跨行不配对。
 */
import { describe, expect, test } from 'vitest'
import { parseMarkdownTree, type SyntaxTree } from './scan'

interface Found {
  name: string
  from: number
  to: number
}

function collect(tree: SyntaxTree, name?: string): Found[] {
  const out: Found[] = []
  tree.iterate({
    enter(node) {
      if (!name || node.name === name) out.push({ name: node.name, from: node.from, to: node.to })
    },
  })
  return out
}

function ranges(tree: SyntaxTree, name: string): number[][] {
  return collect(tree, name).map((node) => [node.from, node.to])
}

const hasSubDelineation = (tree: SyntaxTree): boolean =>
  collect(tree, 'Subscript').length > 0 || collect(tree, 'SubscriptMark').length > 0

describe('m1-287 Lezer：判据 1／2 基本配对', () => {
  test('甲^乙^丙 → Superscript[1,4] 与两枚 SuperscriptMark', () => {
    const tree = parseMarkdownTree('甲^乙^丙')
    expect(ranges(tree, 'Superscript')).toEqual([[1, 4]])
    expect(ranges(tree, 'SuperscriptMark')).toEqual([
      [1, 2],
      [3, 4],
    ])
  })

  test('甲~乙~丙 → Subscript[1,4] 与两枚 SubscriptMark', () => {
    const tree = parseMarkdownTree('甲~乙~丙')
    expect(ranges(tree, 'Subscript')).toEqual([[1, 4]])
    expect(ranges(tree, 'SubscriptMark')).toEqual([
      [1, 2],
      [3, 4],
    ])
  })

  test('a^b^c 只取第一对；^a^b^ 同理', () => {
    expect(ranges(parseMarkdownTree('a^b^c'), 'Superscript')).toEqual([[1, 4]])
    expect(ranges(parseMarkdownTree('^a^b^'), 'Superscript')).toEqual([[0, 3]])
  })
})

describe('m1-287 Lezer：判据 3 与 GFM 删除线消歧', () => {
  test('甲~~乙~~丙 仍是 Strikethrough[1,6]，零下标', () => {
    const tree = parseMarkdownTree('甲~~乙~~丙')
    expect(ranges(tree, 'Strikethrough')).toEqual([[1, 6]])
    expect(hasSubDelineation(tree)).toBe(false)
  })

  test('~a~~b~~c~ 钉死：删除线 [2,7]，下标零个（~~ 绝不被拆）', () => {
    const tree = parseMarkdownTree('~a~~b~~c~')
    expect(ranges(tree, 'Strikethrough')).toEqual([[2, 7]])
    expect(ranges(tree, 'Subscript')).toEqual([])
    expect(ranges(tree, 'SubscriptMark')).toEqual([])
  })

  test('~~a~~ b~c~：删除线与下标并存', () => {
    const tree = parseMarkdownTree('~~a~~ b~c~')
    expect(ranges(tree, 'Strikethrough')).toEqual([[0, 5]])
    expect(ranges(tree, 'Subscript')).toEqual([[7, 10]])
  })
})

describe('m1-287 Lezer：判据 4 不误伤（一律字面）', () => {
  test.each(['~/路径', 'a ~ b', '5~10', 'a ^ b', 'x^2', '^abc', '~abc', '^ a^', '^a ^', '^^'])(
    '%s 不产 Superscript／Subscript',
    (md) => {
      const tree = parseMarkdownTree(md)
      expect(collect(tree, 'Superscript')).toEqual([])
      expect(hasSubDelineation(tree)).toBe(false)
    },
  )
})

describe('m1-287 Lezer：判据 5 代码区不透明', () => {
  test('行内代码 `^x^`／`~x~` 只有 InlineCode', () => {
    const sup = parseMarkdownTree('`^x^`')
    expect(ranges(sup, 'InlineCode')).toEqual([[0, 5]])
    expect(collect(sup, 'Superscript')).toEqual([])
    const sub = parseMarkdownTree('`~x~`')
    expect(ranges(sub, 'InlineCode')).toEqual([[0, 5]])
    expect(hasSubDelineation(sub)).toBe(false)
  })

  test('围栏代码块内不产节点', () => {
    const tree = parseMarkdownTree('```\n^x^ ~x~\n```')
    expect(collect(tree, 'Superscript')).toEqual([])
    expect(hasSubDelineation(tree)).toBe(false)
  })
})

describe('m1-287 Lezer：判据 6 转义', () => {
  test('\\^x\\^ 与 x\\~y\\~ 只有 Escape，不产节点', () => {
    const sup = parseMarkdownTree('\\^x\\^')
    expect(ranges(sup, 'Escape')).toEqual([
      [0, 2],
      [3, 5],
    ])
    expect(collect(sup, 'Superscript')).toEqual([])
    const sub = parseMarkdownTree('x\\~y\\~')
    expect(ranges(sub, 'Escape')).toEqual([
      [1, 3],
      [4, 6],
    ])
    expect(hasSubDelineation(sub)).toBe(false)
  })

  test('内容里的转义定界符不闭合：~a\\~b~ → Subscript[0,6] 内含 Escape[2,4]', () => {
    const tree = parseMarkdownTree('~a\\~b~')
    expect(ranges(tree, 'Subscript')).toEqual([[0, 6]])
    expect(ranges(tree, 'Escape')).toEqual([[2, 4]])
  })
})

describe('m1-287 Lezer：判据 7 跨行与相邻', () => {
  test('^甲\\n乙^ 跨行不配对', () => {
    expect(collect(parseMarkdownTree('^甲\n乙^'), 'Superscript')).toEqual([])
  })

  test('~^x^~ 只有 Subscript[0,5]，不嵌套 Superscript', () => {
    const tree = parseMarkdownTree('~^x^~')
    expect(ranges(tree, 'Subscript')).toEqual([[0, 5]])
    expect(collect(tree, 'Superscript')).toEqual([])
  })

  test('**^x^** 正常嵌套；^**x**^ 内容整段字面（不产 StrongEmphasis）', () => {
    const outer = parseMarkdownTree('**^x^**')
    expect(ranges(outer, 'Superscript')).toEqual([[2, 5]])
    const inner = parseMarkdownTree('^**x**^')
    expect(ranges(inner, 'Superscript')).toEqual([[0, 7]])
    expect(ranges(inner, 'StrongEmphasis')).toEqual([])
  })
})

describe('m1-287 Lezer：数学 `$…$` 与脚注 `[^1]` 内的 `^`', () => {
  test('$a^b^c$ 内不产 Superscript（与 remark-math 的 AST 口径一致）', () => {
    expect(collect(parseMarkdownTree('$a^b^c$'), 'Superscript')).toEqual([])
  })

  test('$a^b^c$ 后的 x^2^ 照常成节点（公式守卫不越界）', () => {
    const tree = parseMarkdownTree('$a^b^c$ 与 x^2^')
    expect(ranges(tree, 'Superscript')).toEqual([[11, 14]])
  })

  test('[^1]x^2^：脚注引用的 ^ 不开节点，只认 ^2^', () => {
    expect(ranges(parseMarkdownTree('[^1]x^2^'), 'Superscript')).toEqual([[5, 8]])
  })

  test('未闭合 $a^b^c 的 ^b^ 仍按普通上标（与 AST 同口径）', () => {
    expect(ranges(parseMarkdownTree('$a^b^c'), 'Superscript')).toEqual([[2, 5]])
  })
})

/**
 * m1-304 腿 b：删除线内嵌下标（A 案「内层优先」）。
 *
 * 缺口本体在解析层**本来就已经成立**，不需要重写 `~` 的匹配优先级：外层 `~~` 仍由 GFM
 * Strikethrough 接管，内层的 `~x~` 照走 `SUBSCRIPT_SPEC`；run 守卫只挡「紧邻同符」
 * （`supersub.ts` 的 `previous === marker`），`~~H~2~O~~` 里内层 `~` 左边是 `H`，本就不触发守卫。
 * 因此本组是**钉死正对照与缺口形态**，产品码零改动。
 *
 * 三条正对照的实测（2026-12-09 北京，HEAD `5d84f4f7`）：
 * - `~~划掉~~` 仍是 `Strikethrough[0,6]`，零下标；
 * - 行首 `~~~` 仍是 `FencedCode`（`~~~\nx\n~~~` 与单行 `~~~x~~~` 两种形态）；
 * - `x ~~~a~~~ y` 行内不成围栏、不产下标。它的删除线口径与 remark 侧不一致（remark 侧走纯字面、
 *   本树走 `Strikethrough[3,9]`），本组只钉「不成围栏＋不产下标」这两条两解析器共认的不变式，
 *   不钉删除线区间——区间口径待票面订正，见 `m1-304` Notes。
 */
describe('m1-304 腿 b Lezer：删除线内嵌下标（内层优先）', () => {
  test('缺口本体：~~H~2~O~~ 外层 Strikethrough[0,9] ＋ 内层 Subscript[3,6]', () => {
    const tree = parseMarkdownTree('~~H~2~O~~')
    expect(ranges(tree, 'Strikethrough')).toEqual([[0, 9]])
    expect(ranges(tree, 'StrikethroughMark')).toEqual([
      [0, 2],
      [7, 9],
    ])
    expect(ranges(tree, 'Subscript')).toEqual([[3, 6]])
    expect(ranges(tree, 'SubscriptMark')).toEqual([
      [3, 4],
      [5, 6],
    ])
  })

  test('正对照 1：~~划掉~~ 仍是删除线[0,6]，零下标（双波浪没被拆给下标）', () => {
    const tree = parseMarkdownTree('~~划掉~~')
    expect(ranges(tree, 'Strikethrough')).toEqual([[0, 6]])
    expect(ranges(tree, 'StrikethroughMark')).toEqual([
      [0, 2],
      [4, 6],
    ])
    expect(hasSubDelineation(tree)).toBe(false)
  })

  test('正对照 2：行首 `~~~` 仍是围栏代码块，零下标（两行与单行两种形态）', () => {
    const fenced = parseMarkdownTree('~~~\nx\n~~~')
    expect(ranges(fenced, 'FencedCode')).toEqual([[0, 9]])
    expect(hasSubDelineation(fenced)).toBe(false)

    const singleLine = parseMarkdownTree('~~~x~~~')
    expect(ranges(singleLine, 'FencedCode')).toEqual([[0, 7]])
    expect(hasSubDelineation(singleLine)).toBe(false)
  })

  test('正对照 3：x ~~~a~~~ y 行内不成围栏、不产下标', () => {
    const tree = parseMarkdownTree('x ~~~a~~~ y')
    expect(ranges(tree, 'FencedCode')).toEqual([])
    expect(ranges(tree, 'CodeMark')).toEqual([])
    expect(hasSubDelineation(tree)).toBe(false)
  })

  test('内层优先不越界：H~2~O 单独成下标，与删除线内嵌互不影响', () => {
    expect(ranges(parseMarkdownTree('H~2~O'), 'Subscript')).toEqual([[1, 4]])
    const mixed = parseMarkdownTree('~~H~2~O~~ 与 H^2^O')
    expect(ranges(mixed, 'Strikethrough')).toEqual([[0, 9]])
    expect(ranges(mixed, 'Subscript')).toEqual([[3, 6]])
    expect(ranges(mixed, 'Superscript')).toEqual([[13, 16]])
  })

  test('m1-287 的钉子不回归：~a~~b~~c~ 仍是删除线[2,7]、零下标', () => {
    const tree = parseMarkdownTree('~a~~b~~c~')
    expect(ranges(tree, 'Strikethrough')).toEqual([[2, 7]])
    expect(ranges(tree, 'Subscript')).toEqual([])
    expect(ranges(tree, 'SubscriptMark')).toEqual([])
  })
})
