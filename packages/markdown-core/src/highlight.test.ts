import { describe, expect, test } from 'vitest'
import { parseDocument } from './parse'
import { remarkHighlight } from './highlight'
import type { Highlight } from './highlight'
import type { Paragraph, Text, Nodes } from 'mdast'

/** M1-9 / ADR-0010：`==x==` 行内高亮全链。seam = parseDocument（公开接口）。 */

/** 递归收集 AST 里的 highlight 节点。 */
function collectHighlights(node: Nodes): Highlight[] {
  const out: Highlight[] = []
  if (node.type === 'highlight') out.push(node as Highlight)
  const children = (node as { children?: Nodes[] }).children
  if (children) for (const child of children) out.push(...collectHighlights(child))
  return out
}

/** 段落内可见文本（含行内 code 的原值），用于断言「未高亮=纯文本」。 */
function inlineText(node: Nodes): string {
  if (node.type === 'text') return (node as Text).value
  if (node.type === 'inlineCode') return (node as { value: string }).value
  const children = (node as { children?: Nodes[] }).children ?? []
  return children.map(inlineText).join('')
}

const highlightsOf = (doc: string): Highlight[] => {
  const { ast } = parseDocument(doc)
  return collectHighlights(ast)
}

describe('highlight 扩展（remark 侧）', () => {
  test('片1：==x== 解析为 highlight 节点，hName=mark，内层是原文', () => {
    const { ast } = parseDocument('==x==\n')
    const para = ast.children[0] as Paragraph
    expect(para.type).toBe('paragraph')
    const node = para.children[0] as Highlight
    expect(node.type).toBe('highlight')
    expect(node.data?.hName).toBe('mark')
    const inner = node.children[0] as Text
    expect(inner.type).toBe('text')
    expect(inner.value).toBe('x')
  })

  test('片2：不成对不染——开头 ==x 与结尾 x== 都是纯文本', () => {
    expect(highlightsOf('==x 没有闭合\n')).toHaveLength(0)
    expect(highlightsOf('没有开头 x==\n')).toHaveLength(0)
  })

  test('片3：==== 四连不成节点、不误染', () => {
    const hs = highlightsOf('====\n')
    expect(hs).toHaveLength(0)
    const { ast } = parseDocument('====\n')
    const para = ast.children[0] as Paragraph
    expect(inlineText(para)).toBe('====')
  })

  test('片4：转义 \\== 不开节点', () => {
    expect(highlightsOf('\\==x==\n')).toHaveLength(0)
    const { ast } = parseDocument('\\==x==\n')
    const para = ast.children[0] as Paragraph
    expect(inlineText(para)).toBe('==x==')
  })

  test('片5：行内代码内不产 highlight（ADR 裁定 1）', () => {
    const hs = highlightsOf('`==x==`\n')
    expect(hs).toHaveLength(0)
    const { ast } = parseDocument('`==x==`\n')
    const para = ast.children[0] as Paragraph
    expect(inlineText(para)).toBe('==x==')
  })

  test('片6：围栏代码块内不产 highlight（ADR 裁定 1）', () => {
    const doc = '```\n==x==\n```\n'
    expect(highlightsOf(doc)).toHaveLength(0)
  })

  test('片7：表格单元格内同形（ADR 裁定 2）', () => {
    const doc = '| a | b |\n| --- | --- |\n| ==x== | y |\n'
    const hs = highlightsOf(doc)
    expect(hs).toHaveLength(1)
    expect(hs[0]!.data?.hName).toBe('mark')
    expect(inlineText(hs[0]!)).toBe('x')
  })

  test('片8：跨行与删除线对齐——soft break 内仍成节点', () => {
    const hs = highlightsOf('==x\ny==\n')
    expect(hs).toHaveLength(1)
    expect(hs[0]!.position?.start.line).toBe(1)
    expect(hs[0]!.position?.end.line).toBe(2)
  })

  test('片9：嵌套——强调内、链接文本内仍成节点，hName 恒在', () => {
    const hs = highlightsOf('**bold ==x== more**\n')
    expect(hs).toHaveLength(1)
    expect(hs[0]!.data?.hName).toBe('mark')
    expect(highlightsOf('[l ==y== t](https://a.b)\n')).toHaveLength(1)
  })

  test('片10：与删除线共存——同一行 ==x== 与 ~~y~~ 互不干扰', () => {
    const doc = '==x== ~~y~~\n'
    const { ast } = parseDocument(doc)
    expect(collectHighlights(ast)).toHaveLength(1)
    const types: string[] = []
    const walk = (n: Nodes): void => {
      types.push(n.type)
      const children = (n as { children?: Nodes[] }).children
      if (children) for (const c of children) walk(c)
    }
    walk(ast)
    expect(types).toContain('delete')
    expect(types).toContain('highlight')
  })
})

describe('highlight：to-handler 契约（round-trip 钉，handler 级）', () => {
  // Chief 裁定（2026-11-14 群内）：不为一条测试引入 stringify 依赖。mdast-util-to-markdown
  // @2.2.3 虽在 .pnpm 树内（mdast-util-math 传递），但 pnpm 隔离下 markdown-core 解析不到，
  // 深路径 import 锁死版本目录不可取——全链 round-trip 行为钉等出现 stringify 消费方再补。
  // 本节钉 handler 对真编译器许诺的契约面：marker 还原、flanking 上下文、unsafe 转义声明。

  /** 夹具 state 与 ext 的最小结构面（与 highlight.ts 本地接口同形）。 */
  interface FixtureState {
    createTracker(info: unknown): { move(text: string): string; current(): { before: string; after: string } }
    enter(type: string): () => void
    containerPhrasing(node: Highlight, context: { before: string; after: string }): string
    stack: string[]
  }
  interface Ext {
    handlers?: Record<string, (node: Highlight, parent: unknown, state: FixtureState, info: unknown) => string> | undefined
    unsafe?: { character: string; inConstruct: string | string[]; notInConstruct?: string | string[] | undefined }[] | undefined
  }

  // 经插件本体取扩展：顺带钉住 data().toMarkdownExtensions 的 push 通路（remark-gfm 同款机制）。
  const data: Record<string, unknown[]> = {}
  remarkHighlight.call({ data: () => data })
  const ext = data.toMarkdownExtensions![0] as unknown as Ext
  const handler = ext.handlers!.highlight!

  /** 夹具 state：只实现 handleHighlight 实际触碰的契约（真编译器的子集），children 逐字返回。 */
  function fixtureState(childrenText: string) {
    const contexts: { before: string; after: string }[] = []
    let buffer = ''
    const state: FixtureState = {
      createTracker(_info: unknown) {
        return {
          move(text: string) {
            buffer += text
            return text
          },
          current() {
            return { before: buffer, after: '' }
          },
        }
      },
      enter(_type: string) {
        return () => {}
      },
      containerPhrasing(_node: Highlight, context: { before: string; after: string }) {
        contexts.push({ ...context })
        return childrenText
      },
      stack: [],
    }
    return { state, contexts }
  }

  test('基本形：highlight 还原 ==…==，containerPhrasing 拿到 flanking 上下文（before=双符、after=单符）', () => {
    const node = highlightsOf('==x==\n')[0]!
    const { state, contexts } = fixtureState('x')
    expect(handler(node, undefined, state, undefined)).toBe('==x==')
    expect(contexts[0]).toEqual({ before: '==', after: '=' })
  })

  test('内容里的字面 = 原样穿过 handler（数据面不被吞；真编译器据 unsafe 声明出 \\=）', () => {
    const node = highlightsOf('==a=b==\n')[0]!
    const { state } = fixtureState('a=b')
    expect(handler(node, undefined, state, undefined)).toBe('==a=b==')
  })

  test('unsafe 声明钉：= 在 phrasing 内转义、链接/标题 construct 豁免（mdast-util-gfm-strikethrough 同款清单）', () => {
    const entry = ext.unsafe?.find((u) => u.character === '=' && u.inConstruct === 'phrasing')
    expect(entry).toBeTruthy()
    expect(entry!.notInConstruct).toEqual([
      'autolink',
      'destinationLiteral',
      'destinationRaw',
      'reference',
      'titleQuote',
      'titleApostrophe',
    ])
  })
})
