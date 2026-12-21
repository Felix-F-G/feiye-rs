import { describe, expect, it } from 'vitest'

import {
  DOCUMENT_DROP_OPEN,
  DOCUMENT_DROP_OPEN_EXTENSIONS,
  DOCUMENT_OPEN,
  DOCUMENT_OPEN_ACCEPT,
  DOCUMENT_OPEN_EXTENSIONS,
  DOCUMENT_OPEN_FILTER_EXTENSIONS,
  DOCUMENT_OPEN_PICKER_TYPES,
} from './documents'

const differenceOf = (a: readonly string[], b: readonly string[]): string[] =>
  a.filter((item) => !b.includes(item))

describe('文档扩展名单源（M1-84 常量切法）', () => {
  it('差集恰好是 txt：drop 分流的集合 = 打开集合减去 txt', () => {
    expect(differenceOf(DOCUMENT_OPEN_EXTENSIONS, DOCUMENT_DROP_OPEN_EXTENSIONS)).toEqual(['txt'])
    expect(differenceOf(DOCUMENT_DROP_OPEN_EXTENSIONS, DOCUMENT_OPEN_EXTENSIONS)).toEqual([])
  })

  it('DOCUMENT_OPEN 五项全命中（md 家族 + txt）', () => {
    for (const name of ['a.md', 'a.markdown', 'a.mdown', 'a.mdx', 'a.txt']) {
      expect(DOCUMENT_OPEN.test(name)).toBe(true)
    }
  })

  it('DOCUMENT_DROP_OPEN 四项全命中（md 家族，不含 txt）', () => {
    for (const name of ['a.md', 'a.markdown', 'a.mdown', 'a.mdx']) {
      expect(DOCUMENT_DROP_OPEN.test(name)).toBe(true)
    }
  })

  it('反例：txt 在 drop 分流里不认（拖 txt = 附件落盘，不是打开文档）', () => {
    expect(DOCUMENT_DROP_OPEN.test('a.txt')).toBe(false)
    expect(DOCUMENT_DROP_OPEN.test('a.TXT')).toBe(false)
  })

  it('反例：图片与非文档扩展名两份集合都不认', () => {
    for (const name of ['a.png', 'a.pdf', 'a.zip', 'a', 'a.md.png']) {
      expect(DOCUMENT_OPEN.test(name)).toBe(false)
      expect(DOCUMENT_DROP_OPEN.test(name)).toBe(false)
    }
  })

  it('大小写不敏感，且只认结尾（`a.md.bak` 不是文档）', () => {
    for (const name of ['A.MD', 'A.MarkDown', 'A.MDOWN', 'A.MDX', 'A.TXT']) {
      expect(DOCUMENT_OPEN.test(name)).toBe(true)
    }
    expect(DOCUMENT_OPEN.test('a.md.bak')).toBe(false)
    expect(DOCUMENT_OPEN.test('a.md')).toBe(true)
  })

  it('派生值都从同一份扩展名表来：accept 串、对话框数组、picker types', () => {
    expect(DOCUMENT_OPEN_ACCEPT).toBe(
      '.md,.markdown,.mdown,.mdx,.txt,text/markdown,text/plain',
    )
    expect([...DOCUMENT_OPEN_FILTER_EXTENSIONS]).toEqual([...DOCUMENT_OPEN_EXTENSIONS])
    const accept = DOCUMENT_OPEN_PICKER_TYPES[0]?.accept
    expect(accept?.['text/markdown']).toEqual(['.md', '.markdown', '.mdown', '.mdx'])
    expect(accept?.['text/plain']).toEqual(['.txt'])
  })

  it('派生值可用性：accept 串里每个扩展名都被 DOCUMENT_OPEN 认', () => {
    const extensions = DOCUMENT_OPEN_ACCEPT.split(',')
      .filter((part) => part.startsWith('.'))
      .map((part) => `x${part}`)
    expect(extensions.length).toBe(DOCUMENT_OPEN_EXTENSIONS.length)
    for (const name of extensions) expect(DOCUMENT_OPEN.test(name)).toBe(true)
  })
})
