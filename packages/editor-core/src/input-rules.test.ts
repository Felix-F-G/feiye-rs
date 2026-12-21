import { EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
import { describe, expect, test } from 'vitest'
import { autoPairInput } from './input-rules'

/** 应用一条输入规则；`null` 表示这条输入不该被我们接管。 */
function type(
  doc: string,
  pos: number,
  text: string,
  extensions: readonly Extension[] = [markdown()],
): { doc: string; cursor: number } | null {
  const state = EditorState.create({ doc, selection: { anchor: pos }, extensions })
  const result = autoPairInput(state, pos, pos, text)
  if (!result) return null
  const next = state.update({
    changes: result.changes,
    selection: { anchor: result.cursor },
  }).state
  return { doc: next.doc.toString(), cursor: next.selection.main.head }
}

describe('autoPairInput：成对插入', () => {
  test('`(` → 插一对，光标居中', () => {
    expect(type('', 0, '(')).toEqual({ doc: '()', cursor: 1 })
    expect(type('ab', 1, '(')).toEqual({ doc: 'a()b', cursor: 2 })
  })

  test('`[` → 插一对', () => {
    expect(type('', 0, '[')).toEqual({ doc: '[]', cursor: 1 })
  })

  test('反引号 → 插一对（行内代码的起手）', () => {
    expect(type('', 0, '`')).toEqual({ doc: '``', cursor: 1 })
  })

  test('句中 `*` 连打两次得到一对：第二次是跳过闭合符号', () => {
    const first = type('ab', 1, '*')
    expect(first).toEqual({ doc: 'a**b', cursor: 2 })
    expect(type(first!.doc, first!.cursor, '*')).toEqual({ doc: 'a**b', cursor: 3 })
  })

  test('句中 `_` 同样成对', () => {
    expect(type('ab', 1, '_')).toEqual({ doc: 'a__b', cursor: 2 })
  })
})

describe('autoPairInput：行首不吞列表入口（QA 在 M0-12 指出的真问题）', () => {
  test('空段落行首打 `*` 不闭合，`* ` 才开得出无序列表', () => {
    expect(type('', 0, '*')).toBeNull()
    expect(type('*', 1, ' ')).toBeNull()
  })

  test('缩进后（光标前只有空白）同样不闭合', () => {
    expect(type('  ', 2, '*')).toBeNull()
  })

  test('`_` 与 `*` 同口径：行首不闭合，句中成对', () => {
    expect(type('', 0, '_')).toBeNull()
    expect(type('ab', 1, '_')).not.toBeNull()
  })

  test('行首不是 `*`/`_` 的成对符号照旧生效', () => {
    expect(type('', 0, '(')).toEqual({ doc: '()', cursor: 1 })
    expect(type('', 0, '`')).toEqual({ doc: '``', cursor: 1 })
  })
})

describe('autoPairInput：闭合符跳过', () => {
  test('光标后就是 `)` 时按 `)` 直接跳过，不插第二个', () => {
    expect(type('()', 1, ')')).toEqual({ doc: '()', cursor: 2 })
  })

  test('光标后是 `]` 时同理', () => {
    expect(type('[]', 1, ']')).toEqual({ doc: '[]', cursor: 2 })
  })
})

describe('autoPairInput：不该接管的情况', () => {
  test('非成对字符原样放过（交给默认输入）', () => {
    expect(type('', 0, 'a')).toBeNull()
    expect(type('', 0, '"')).toBeNull()
  })

  test('有选区时不接管（替换选区的语义不该被包成对）', () => {
    const state = EditorState.create({
      doc: 'abc',
      selection: { anchor: 0, head: 3 },
      extensions: [markdown()],
    })
    expect(autoPairInput(state, 0, 3, '(')).toBeNull()
  })

  test('围栏代码块内不生效', () => {
    const doc = ['```', 'x', '```'].join('\n')
    expect(type(doc, doc.indexOf('x') + 1, '(')).toBeNull()
  })

  test('行内代码内不生效', () => {
    expect(type('`code`', 2, '(')).toBeNull()
  })

  test('正文里生效（与上面两条对照）', () => {
    expect(type('plain text', 3, '(')).toEqual({ doc: 'pla()in text', cursor: 4 })
  })
})

describe('autoPairInput：不触发无限循环', () => {
  test('连续两次 `(` 只各插一对，文档长度稳定增长 2', () => {
    const first = type('', 0, '(')
    const second = type(first!.doc, first!.cursor, '(')
    expect(first).toEqual({ doc: '()', cursor: 1 })
    expect(second).toEqual({ doc: '(())', cursor: 2 })

    const third = type(second!.doc, second!.cursor, '(')
    expect(third).toEqual({ doc: '((()))', cursor: 3 })
  })

  test('跳过闭合符不产生事务循环：一次输入只推进一步', () => {
    const once = type('()', 1, ')')
    expect(once!.cursor).toBe(2)
  })
})
