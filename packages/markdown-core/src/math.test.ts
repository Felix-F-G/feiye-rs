import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkMath from 'remark-math'
import { describe, expect, it } from 'vitest'
import { isMathBlockSource, mathBlockTex, scanInlineMath, splitMathSegments } from './math'
import { parseDocument } from './parse'

const processor = unified().use(remarkParse).use(remarkMath)
const parser = processor as unknown as { parse: (text: string) => { children: unknown[] } }

interface MdNode {
  type: string
  value?: string
  children?: MdNode[]
  position?: { start: { offset?: number }; end: { offset?: number } }
}

function ast(markdown: string): MdNode {
  return parser.parse(markdown) as MdNode
}

/** remark 侧的 `math` 节点（递归，含引用/列表里的）：`{ from, to, value }`。 */
function remarkMathBlocks(markdown: string): { from: number; to: number; value: string }[] {
  const out: { from: number; to: number; value: string }[] = []
  const walk = (node: MdNode): void => {
    if (node.type === 'math') {
      out.push({
        from: node.position?.start.offset ?? -1,
        to: node.position?.end.offset ?? -1,
        value: node.value ?? '',
      })
      return
    }
    for (const child of node.children ?? []) walk(child)
  }
  walk(ast(markdown))
  return out
}

/** remark 侧的 `inlineMath` 节点（递归，含链接内）。 */
function remarkInlineMath(markdown: string): { from: number; to: number; value: string }[] {
  const out: { from: number; to: number; value: string }[] = []
  const walk = (node: MdNode): void => {
    if (node.type === 'inlineMath') {
      out.push({
        from: node.position?.start.offset ?? -1,
        to: node.position?.end.offset ?? -1,
        value: node.value ?? '',
      })
      return
    }
    for (const child of node.children ?? []) walk(child)
  }
  walk(ast(markdown))
  return out
}

describe('isMathBlockSource', () => {
  it('识别围栏块，单行 `$$x$$` 不算块', () => {
    expect(isMathBlockSource('$$\nx+1\n$$')).toBe(true)
    expect(isMathBlockSource('$$\n$$')).toBe(true)
    expect(isMathBlockSource('$$x$$')).toBe(false)
    expect(isMathBlockSource('$$$ \n x \n $$$')).toBe(true)
    expect(isMathBlockSource('  $$\nx\n$$')).toBe(true)
  })

  it('开围栏带 meta、闭围栏短于开围栏时不成立', () => {
    expect(isMathBlockSource('$$asciimath\nx\n$$')).toBe(true)
    expect(isMathBlockSource('$$$\nx\n$$')).toBe(false)
    expect(isMathBlockSource('$$')).toBe(false)
  })

  it('缺闭围栏按段落处理（有意比 remark 少吞，方向是「少渲染」）', () => {
    expect(isMathBlockSource('$$\nx+1')).toBe(false)
  })
})

describe('mathBlockTex', () => {
  it('与 remark 的 `math.value` 逐条一致', () => {
    const cases = [
      '$$\nx+1\n$$',
      '$$\n$$',
      '$$\n\nx\n\n$$',
      '$$\n  \\frac{1}{2}\n$$',
      '$$asciimath\nx\n$$',
      '$$\r\na\r\n$$',
      '$$\n\n\nx\n\n\n$$',
    ]
    for (const markdown of cases) {
      const [node] = remarkMathBlocks(markdown)
      expect(node, markdown).toBeDefined()
      expect(mathBlockTex(markdown), JSON.stringify(markdown)).toBe(node.value)
    }
  })

  it('非块级原文返回空串', () => {
    expect(mathBlockTex('$$x$$')).toBe('')
  })
})

describe('scanInlineMath', () => {
  const spans = (text: string) => scanInlineMath(text).map((span) => [span.from, span.to, span.tex])

  it('基本配对与偏移', () => {
    expect(spans('a $x$ b')).toEqual([[2, 5, 'x']])
    expect(spans('$x$y$z$')).toEqual([
      [0, 3, 'x'],
      [4, 7, 'z'],
    ])
  })

  it('开闭序列长度必须相等，`$$` 行内合法', () => {
    expect(spans('$$x$$')).toEqual([[0, 5, 'x']])
    expect(spans('$$$a$$$')).toEqual([[0, 7, 'a']])
    expect(spans('$a$$')).toEqual([])
  })

  it('padding 规则与 remark 一致', () => {
    expect(spans('$ b $')).toEqual([[0, 5, 'b']])
    expect(spans('$  b  $')).toEqual([[0, 7, ' b ']])
    expect(spans('$ x$')).toEqual([[0, 4, ' x']])
    expect(spans('$ $')).toEqual([[0, 3, ' ']])
    expect(spans('a $ \n b $ c')).toEqual([[2, 9, '\n b']])
  })

  it('转义不当公式；金额按 remark 的真实行为（无数字特例）', () => {
    expect(spans('\\$x$')).toEqual([])
    // micromark-extension-math 没有「闭 `$` 后不能是数字」的规则，remark 就是这么配的，
    // 编辑期不能比它更聪明，否则两边对不上。
    expect(spans('价格 $5 和 $6')).toEqual([[3, 9, '5 和 ']])
  })

  it('与 remark 的 inlineMath 范围逐条一致', () => {
    const cases = [
      'a $x$ b',
      '$$x$$',
      '$$$a$$$',
      '$x$y$z$',
      '$ b $',
      '$  b  $',
      '$ x$',
      '$ $',
      'a $ \n b $ c',
      '$a\nb$',
      '\\$x$',
      '$a$$',
      '$20,000 and $30,000',
      '$a$ `$b$`',
      '[a$b$c](u)',
      'a$b$c',
      '$\\frac{1}{2}$',
      '$$a$$ and $$b$$',
    ]
    for (const markdown of cases) {
      const expected = remarkInlineMath(markdown).map((node) => [node.from, node.to, node.value])
      // 行内代码在编辑期是不透明范围，由调用方剔除；这里对齐的是纯文本片段。
      const actual = scanInlineMath(markdown).map((span) => [span.from, span.to, span.tex])
      if (markdown.includes('`')) {
        // 含代码跨度：只要求 remark 的代码内节点不被我们当成公式。
        expect(actual, markdown).not.toContainEqual([6, 9, 'b'])
        continue
      }
      expect(actual, JSON.stringify(markdown)).toEqual(expected)
    }
  })
})

describe('parseDocument 的数学块', () => {
  it('块级公式进块模型，kind = mathBlock，范围与 remark 一致', () => {
    const markdown = '# t\n\n$$\nx+1\n$$\n\n尾段\n'
    const parsed = parseDocument(markdown)
    const math = parsed.blocks.filter((block) => block.kind === 'mathBlock')
    expect(math).toHaveLength(1)
    expect(math[0]).toMatchObject({ from: 5, to: 14, depth: 0, attrs: {} })
    expect(remarkMathBlocks(markdown).map((node) => [node.from, node.to])).toEqual([
      [math[0].from, math[0].to],
    ])
  })

  it('行内公式不进块模型（仍是段落）', () => {
    const parsed = parseDocument('设 $x$ 为实数')
    expect(parsed.blocks.map((block) => block.kind)).toEqual(['paragraph'])
    expect(remarkInlineMath('设 $x$ 为实数')).toHaveLength(1)
  })

  it('引用与列表里的块级公式，depth 与 remark 位置对齐', () => {
    const markdown = '> $$\n> a\n> $$\n\n- $$\n  b\n  $$\n'
    const parsed = parseDocument(markdown)
    const math = parsed.blocks.filter((block) => block.kind === 'mathBlock')
    expect(math).toHaveLength(2)
    expect(math.map((block) => [block.depth, block.from, block.to])).toEqual([
      [1, 2, 13],
      [2, 17, 28],
    ])
    expect(remarkMathBlocks(markdown).map((node) => [node.from, node.to])).toEqual([
      [2, 13],
      [17, 28],
    ])
  })
})

describe('splitMathSegments', () => {
  const spansOf = (source: string) =>
    splitMathSegments(source).map((segment) => [segment.kind, segment.from, segment.to])

  /**
   * 覆盖不变量（M1-28 helper 形态说明钉的契约）：保序、不重叠、非空，
   * 除段间分隔换行外全覆盖——未被任何段覆盖的字符必为 `\r`/`\n`。
   */
  function expectTiling(source: string): void {
    const shown = JSON.stringify(source)
    const segments = splitMathSegments(source)
    let cursor = 0
    for (const segment of segments) {
      expect(segment.to, shown).toBeGreaterThan(segment.from)
      expect(segment.from, shown).toBeGreaterThanOrEqual(cursor)
      for (let i = cursor; i < segment.from; i += 1) {
        expect(source[i], shown).toMatch(/[\r\n]/)
      }
      cursor = segment.to
    }
    for (let i = cursor; i < source.length; i += 1) {
      expect(source[i], shown).toMatch(/[\r\n]/)
    }
  }

  it('N=1 兼容锚：isMathBlockSource 输入里恰一对围栏 → 单 math 段 [0,len)，与今日改判 BlockInfo 逐位同', () => {
    const cases = [
      '$$\na^2\n$$',
      '$$\n$$',
      '$$asciimath\nx\n$$',
      '  $$\nx\n$$',
      '$$\r\na\r\n$$',
      '$$\n\nx\n\n$$',
    ]
    for (const source of cases) {
      expect(isMathBlockSource(source), source).toBe(true)
      expect(spansOf(source), JSON.stringify(source)).toEqual([['math', 0, source.length]])
    }
  })

  it('无空行相邻双块拆两段：块 to = 闭围栏行终点（不含换行），gap 恰 1 个换行（票面钉数 [0,9)+[10,19)）', () => {
    const segments = splitMathSegments('$$\na^2\n$$\n$$\nb^2\n$$')
    expect(segments.map((s) => [s.kind, s.from, s.to])).toEqual([
      ['math', 0, 9],
      ['math', 10, 19],
    ])
    expect(segments[1]!.from - segments[0]!.to).toBe(1)
    expect(segments[0]!.to).toBe(9)
  })

  it('remark 裁判：每个 math 段喂 remark 必产出 math 节点，value 与 mathBlockTex 逐字一致，自身过 isMathBlockSource', () => {
    const cases = [
      '$$\na^2\n$$',
      '$$\n$$',
      '$$\n\nx\n\n$$',
      '$$asciimath\nx\n$$',
      '$$\r\na\r\n$$',
      '$$\na^2\n$$\n$$\nb^2\n$$',
      '$$\n$$\n$$\n$$',
      '$$\n\nx\n\n$$\n$$\ny\n$$',
    ]
    for (const source of cases) {
      const math = splitMathSegments(source).filter((segment) => segment.kind === 'math')
      expect(math.length, source).toBeGreaterThan(0)
      for (const segment of math) {
        const slice = source.slice(segment.from, segment.to)
        expect(isMathBlockSource(slice), JSON.stringify(source)).toBe(true)
        const [node] = remarkMathBlocks(slice)
        expect(node, JSON.stringify(slice)).toBeDefined()
        expect(mathBlockTex(slice), JSON.stringify(slice)).toBe(node!.value)
        expect([node!.from, node!.to], JSON.stringify(slice)).toEqual([0, slice.length])
      }
    }
  })

  it('未闭合围栏不成 math 段（延续 math.ts 的「少渲染」收窄，比 remark 少吞）', () => {
    expect(spansOf('$$\nx+1')).toEqual([['text', 0, 6]])
    expect(spansOf('$$\na\n$$\n$$\nb')).toEqual([
      ['math', 0, 7],
      ['text', 8, 12],
    ])
    // 闭 run(2) < 开 run(3)：`$$$` 开围栏不成对、该行归 text（少渲染收窄钉在「这一行」）；
    // 但尾部 `$$\ny\n$$` 是完整一对，仍成 math 段——与上一条用例「未闭合尾巴不拖累合法头部」
    // 同一规则的两个方向。（期望写错修正：初版把整段钉成 text，漏了尾部合法对；
    // 不是实现让步，也不是放宽断言。）
    expect(spansOf('$$$\nx\n$$\ny\n$$')).toEqual([
      ['text', 0, 5],
      ['math', 6, 13],
    ])
  })

  it('混合段输出形状：text/math 保序；行内 `$…$` 与单行 `$$x$$` 不受块拆分影响', () => {
    expect(spansOf('text\n$$\na\n$$')).toEqual([
      ['text', 0, 4],
      ['math', 5, 12],
    ])
    expect(spansOf('$$\na\n$$\ntext')).toEqual([
      ['math', 0, 7],
      ['text', 8, 12],
    ])
    expect(spansOf('$$\na\n$$\nmid\n$$\nb\n$$')).toEqual([
      ['math', 0, 7],
      ['text', 8, 11],
      ['math', 12, 19],
    ])
    expect(spansOf('设 $x$ 为实数')).toEqual([['text', 0, 9]])
    expect(spansOf('$$x$$')).toEqual([['text', 0, 5]])
  })

  it('空行分隔两块：空行归段间分隔换行，不产空 text 段', () => {
    expect(splitMathSegments('')).toEqual([])
    expect(spansOf('$$\na\n$$\n\n$$\nb\n$$')).toEqual([
      ['math', 0, 7],
      ['math', 9, 16],
    ])
  })

  it('覆盖不变量：保序、不重叠、未覆盖字符必为换行', () => {
    const cases = [
      '',
      'plain text',
      'a\n\nb\n',
      '\n$$\na\n$$',
      '$$\na\n$$\n',
      'text\n\n$$\na\n$$\n\ntail',
      '$$\na\n$$\n$$$\nb\n$$',
      '$$\r\na\r\n$$\r\n尾\r\n',
    ]
    for (const source of cases) expectTiling(source)
  })
})
