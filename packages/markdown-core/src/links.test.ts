import { describe, expect, test } from 'vitest'
import { parseDocument } from './parse'
import { buildLinkReferences, linkReferenceSignature, normalizeLinkLabel, unescapeMarkdownText } from './links'
import type { LinkReference } from './links'

const indexOf = (md: string, options?: Parameters<typeof buildLinkReferences>[1]) =>
  buildLinkReferences(parseDocument(md).ast, options)

describe('normalizeLinkLabel：与 CommonMark / remark 同一套归一化', () => {
  test('首尾空白去掉、内部空白折叠成一个', () => {
    expect(normalizeLinkLabel('  Foo \t  Bar  ')).toBe(normalizeLinkLabel('foo bar'))
  })

  test('大小写不同命中同一个 key', () => {
    expect(normalizeLinkLabel('Foo Bar')).toBe(normalizeLinkLabel('fOO bAR'))
  })

  test('Unicode 兼容等价（NFC）命中同一个 key', () => {
    expect(normalizeLinkLabel('e\u0301')).toBe(normalizeLinkLabel('\u00e9'))
  })

  test('空 label 归一化成空串（调用方自行决定是否收录）', () => {
    expect(normalizeLinkLabel('   ')).toBe('')
  })
})

describe('buildLinkReferences：remark AST → 定义索引', () => {
  test('URL / title / 定义区间都取自 definition 节点', () => {
    const md = '[ref]: https://x.example "T"\n\n[text][ref]\n'
    const ref = indexOf(md).get(normalizeLinkLabel('ref'))
    expect(ref).toEqual({
      url: 'https://x.example',
      title: 'T',
      from: 0,
      to: md.indexOf('\n'),
    })
  })

  test('没有 title 的定义不带 title 字段（不是空串）', () => {
    const ref = indexOf('[a]: https://x.example\n').get(normalizeLinkLabel('a'))
    expect(ref?.url).toBe('https://x.example')
    expect(ref && 'title' in ref).toBe(false)
  })

  test('只有引用没有定义：索引为空，不生成空链接', () => {
    expect(indexOf('[a][nope] and [nope]\n').size).toBe(0)
  })

  test('重复定义首个胜，后续定义通过 onDuplicate 报告（不删源码）', () => {
    const warned: string[] = []
    const refs = indexOf('[a]: https://one\n[a]: https://two\n', {
      onDuplicate: (dropped, kept) => warned.push(`${dropped.url} -> ${kept.url}`),
    })
    expect(refs.get(normalizeLinkLabel('a'))?.url).toBe('https://one')
    expect(warned).toEqual(['https://two -> https://one'])
  })

  test('定义藏在引用块 / 列表里也能收进文档级索引', () => {
    const refs = indexOf('> [a]: https://quote\n\n- [b]: https://list\n\n[a] [b]\n')
    expect(refs.get(normalizeLinkLabel('a'))?.url).toBe('https://quote')
    expect(refs.get(normalizeLinkLabel('b'))?.url).toBe('https://list')
  })

  test('空目标 `<>` 是合法定义，url 为空串', () => {
    const ref = indexOf('[a]: <>\n').get(normalizeLinkLabel('a'))
    expect(ref?.url).toBe('')
  })
})

describe('unescapeMarkdownText：CommonMark 反转义（lezer 路线对齐 remark 用）', () => {
  test('反斜杠只转义 ASCII 标点：`\\*` → `*`，`\\b` 原样（字母不转义）', () => {
    expect(unescapeMarkdownText('a\\*b')).toBe('a*b')
    expect(unescapeMarkdownText('a\\b')).toBe('a\\b')
    expect(unescapeMarkdownText('\\[\\]')).toBe('[]')
  })

  test('命名实体与数字实体都解码：`&amp;` → `&`、`&#65;` → `A`、`&#x41;` → `A`', () => {
    expect(unescapeMarkdownText('a&amp;b')).toBe('a&b')
    expect(unescapeMarkdownText('a&#65;b')).toBe('aAb')
    expect(unescapeMarkdownText('a&#x41;b')).toBe('aAb')
  })

  test('认不出的引用原样保留：`&nope;`、孤立的 `&`、行尾单个 `\\`', () => {
    expect(unescapeMarkdownText('a&nope;b')).toBe('a&nope;b')
    expect(unescapeMarkdownText('a & b')).toBe('a & b')
    expect(unescapeMarkdownText('tail\\')).toBe('tail\\')
  })

  test('没有转义/实体时原样返回（快速路径不重建字符串）', () => {
    expect(unescapeMarkdownText('plain text')).toBe('plain text')
  })
})

describe('M0-30：linkReferenceSignature（投影缓存的内容键）', () => {
  const ref = (url: string, title?: string, from = 0): LinkReference => ({
    url,
    ...(title != null ? { title } : {}),
    from,
    to: from + 10,
  })

  test('签名只由内容决定：同 url/title、不同 from/to → 同签名', () => {
    const a = new Map([['A', ref('https://x.example', 't', 0)]])
    const b = new Map([['A', ref('https://x.example', 't', 500)]])
    expect(linkReferenceSignature(a)).toBe(linkReferenceSignature(b))
  })

  test('排序拼接：插入顺序不同 → 同签名', () => {
    const a = new Map([
      ['A', ref('https://a.example')],
      ['B', ref('https://b.example')],
    ])
    const b = new Map([
      ['B', ref('https://b.example')],
      ['A', ref('https://a.example')],
    ])
    expect(linkReferenceSignature(a)).toBe(linkReferenceSignature(b))
  })

  test('key / url / title 任一不同 → 签名不同', () => {
    const base = new Map([['A', ref('https://x.example', 't')]])
    const urlChanged = new Map([['A', ref('https://y.example', 't')]])
    const titleChanged = new Map([['A', ref('https://x.example')]])
    const keyChanged = new Map([['B', ref('https://x.example', 't')]])
    const signature = linkReferenceSignature(base)
    expect(linkReferenceSignature(urlChanged)).not.toBe(signature)
    expect(linkReferenceSignature(titleChanged)).not.toBe(signature)
    expect(linkReferenceSignature(keyChanged)).not.toBe(signature)
  })

  test('空索引 → 空串（缺省路径可判空）', () => {
    expect(linkReferenceSignature(new Map())).toBe('')
  })
})
