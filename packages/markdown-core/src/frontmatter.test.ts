import { describe, expect, test } from 'vitest'
import { maskFrontMatter, parseFrontMatter } from './frontmatter'
import { parseDocument } from './index'

const fmOf = (md: string) => parseFrontMatter(md)

describe('parseFrontMatter：歧义裁定（位置判，不猜内容）', () => {
  test('标准 front matter：块界含开行与闭合行，value 是两行之间的原文', () => {
    const md = '---\ntitle: x\n---\n# H1\n'
    expect(fmOf(md)).toEqual({
      from: 0,
      to: 16,
      value: 'title: x\n',
      close: '---',
      valid: true,
      data: { title: 'x' },
    })
  })

  test('`...` 也是闭合行（YAML 文档结束符）', () => {
    const md = '---\ntitle: x\n...\nbody\n'
    expect(fmOf(md)).toMatchObject({ from: 0, to: 16, value: 'title: x\n', close: '...' })
  })

  test('闭合行允许行尾空格与制表符', () => {
    const md = '---  \ntitle: x\n---\t \nbody\n'
    expect(fmOf(md)).toMatchObject({ from: 0, value: 'title: x\n', close: '---' })
  })

  test('空 front matter（`---\\n---`）合法，value 为空串', () => {
    const md = '---\n---\n'
    expect(fmOf(md)).toEqual({ from: 0, to: 7, value: '', close: '---', valid: true })
  })

  test('缺闭合行 → 不是 front matter（回退 hr / Setext）', () => {
    const md = '---\ntitle: x\n'
    expect(fmOf(md)).toBeNull()
    expect(parseDocument(md).blocks.map((b) => b.kind)).toEqual(['thematicBreak', 'paragraph'])
  })

  test('单个 `---`（无后续行）→ 不是 front matter', () => {
    expect(fmOf('---')).toBeNull()
    expect(fmOf('---\n')).toBeNull()
  })

  test('文首 hr（`---` 后只隔空行）→ 不是 front matter', () => {
    const md = '---\n\n# H1\n'
    expect(fmOf(md)).toBeNull()
    expect(parseDocument(md).blocks.map((b) => b.kind)).toEqual(['thematicBreak', 'heading'])
  })

  test('文首 Setext 标题（`Title\\n---`）→ 不是 front matter', () => {
    const md = 'Title\n---\n'
    expect(fmOf(md)).toBeNull()
    expect(parseDocument(md).blocks.map((b) => b.kind)).toEqual(['heading'])
    expect(parseDocument(md).blocks[0]!.attrs.level).toBe(2)
  })

  test('不在第 0 偏移：前面有空行也不认（ADR-0001）', () => {
    const md = '\n---\ntitle: x\n---\n'
    expect(fmOf(md)).toBeNull()
  })

  test('不在第 0 偏移：前面有正文当然不认', () => {
    const md = 'para\n\n---\ntitle: x\n---\n'
    expect(fmOf(md)).toBeNull()
  })

  test('UTF-8 BOM 开头仍认，BOM 归块内（from 恒为 0）', () => {
    const md = '\uFEFF---\ntitle: x\n---\n# H1\n'
    expect(fmOf(md)).toEqual({
      from: 0,
      to: 17,
      value: 'title: x\n',
      close: '---',
      valid: true,
      data: { title: 'x' },
    })
  })

  test('CRLF：块界不含闭合行的换行，value 保留原换行符', () => {
    const md = '---\r\ntitle: x\r\n---\r\n# H1\r\n'
    const fm = fmOf(md)
    expect(fm).toEqual({
      from: 0,
      to: 18,
      value: 'title: x\r\n',
      close: '---',
      valid: true,
      data: { title: 'x' },
    })
    expect(md.slice(fm!.from, fm!.to)).toBe('---\r\ntitle: x\r\n---')
  })

  test('YAML 长得再怪也不影响块界判定（`title: [unclosed`）', () => {
    const md = '---\ntitle: [unclosed\n---\nbody\n'
    expect(fmOf(md)).toMatchObject({ from: 0, to: 24, value: 'title: [unclosed\n' })
  })
})

describe('maskFrontMatter：等长遮蔽，偏移不漂移', () => {
  test('长度不变、换行数不变，块外字符原样保留', () => {
    const md = '---\ntitle: x\n---\n# H1\ntail\n'
    const fm = parseFrontMatter(md)!
    const masked = maskFrontMatter(md, fm)
    expect(masked.length).toBe(md.length)
    expect(masked.split('\n').length).toBe(md.split('\n').length)
    expect(masked.slice(fm.to)).toBe(md.slice(fm.to))
    expect(masked.slice(fm.from, fm.to)).not.toMatch(/[^\s]/)
  })

  test('CRLF 的 `\\r` 原样保留，不能被换成空格', () => {
    const md = '---\r\ntitle: x\r\n---\r\nbody\r\n'
    const fm = parseFrontMatter(md)!
    const masked = maskFrontMatter(md, fm)
    expect(masked.length).toBe(md.length)
    expect(masked.slice(fm.to)).toBe(md.slice(fm.to))
    expect(masked.startsWith('   \r\n')).toBe(true)
  })
})

describe('parseDocument：frontmatter 是独立块（M0-19）', () => {
  test('只产出 1 个 frontmatter 块 + 后续正文块，偏移逐字匹配', () => {
    const md = '---\ntitle: x\ntags: [a, b]\n---\n\n# H1\n\npara\n'
    const { blocks, text } = parseDocument(md)
    expect(blocks[0]).toEqual({ kind: 'frontmatter', from: 0, to: 29, depth: 0, attrs: {} })
    expect(text.slice(blocks[0]!.from, blocks[0]!.to)).toBe('---\ntitle: x\ntags: [a, b]\n---')
    expect(blocks.map((b) => b.kind)).toEqual(['frontmatter', 'heading', 'paragraph'])
    expect(text.slice(blocks[1]!.from, blocks[1]!.to)).toBe('# H1')
  })

  test('`title: x` 不再被当 Setext H2：front matter 后面没有多出来的 heading', () => {
    const md = '---\ntitle: x\n---\nbody\n'
    expect(parseDocument(md).blocks.map((b) => b.kind)).toEqual(['frontmatter', 'paragraph'])
  })

  test('文首 `---` 不再画线：blocks 里只有一个 frontmatter，没有 thematicBreak', () => {
    const md = '---\ntitle: x\n---\n'
    expect(parseDocument(md).blocks.map((b) => b.kind)).toEqual(['frontmatter'])
  })

  test('front matter 里的 `# 假标题` 不进 AST 大纲', () => {
    const md = '---\n# not a heading\n---\n# real\n'
    const headings = parseDocument(md)
      .ast.children.filter((node) => node.type === 'heading')
      .map((node) => (node as { depth: number }).depth)
    expect(headings).toEqual([1])
  })

  test('YAML 非法仍按 front matter 处理，整段只占一个块（不回落成正文）', () => {
    const md = '---\ntitle: [unclosed\n---\nbody\n'
    expect(parseDocument(md).blocks.map((b) => b.kind)).toEqual(['frontmatter', 'paragraph'])
  })

  test('无 front matter 的文档行为完全不变（回归）', () => {
    const md = '# H1\n\npara\n'
    expect(parseDocument(md).blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph'])
  })
})

describe('YAML 校验：非法不抛错，warning 可进状态栏（M0-19）', () => {
  test('合法 YAML：valid=true，error 不出现', () => {
    const fm = fmOf('---\ntitle: x\ntags: [a, b]\n---\nbody\n')!
    expect(fm.valid).toBe(true)
    expect(fm.error).toBeUndefined()
  })

  test('空 front matter 合法（空串是合法的空文档）', () => {
    expect(fmOf('---\n---\n')!.valid).toBe(true)
  })

  test('非法 YAML：valid=false，error 带 1 基文件行号，且不抛错', () => {
    const md = '---\ntitle: [unclosed\n---\nbody\n'
    const fm = fmOf(md)
    expect(fm).not.toBeNull()
    expect(fm!.valid).toBe(false)
    // value 的第 1 行是文件第 2 行（开头 `---` 占第 1 行）。
    expect(fm!.error).toContain('第 2 行')
    expect(fm!.to).toBe(24)
  })

  test('CRLF 文档里的非法 YAML 同样带行号、不抛错', () => {
    const md = '---\r\ntitle: [x\r\n---\r\nbody\r\n'
    const fm = fmOf(md)!
    expect(fm.valid).toBe(false)
    expect(fm.error).toContain('第 2 行')
    expect(fm.to).toBe(19)
  })

  test('重复键也算非法（YAML 唯一键），但块界照旧', () => {
    const md = '---\ntitle: a\ntitle: b\n---\nbody\n'
    const fm = fmOf(md)!
    expect(fm.valid).toBe(false)
    expect(fm.error).toContain('第 3 行')
    expect(fm.to).toBe(25)
  })

  test('坏 YAML 不影响块界：parseDocument 仍只出一个 frontmatter 块，正文照常', () => {
    const md = '---\ntitle: [unclosed\n---\n\n# H1\n\npara\n'
    const doc = parseDocument(md)
    expect(doc.blocks.map((b) => b.kind)).toEqual(['frontmatter', 'heading', 'paragraph'])
    expect(doc.frontMatter).toMatchObject({ valid: false })
    expect(doc.frontMatter!.error).toContain('第 2 行')
  })

  test('合法 YAML 的 parseDocument 也带 frontMatter（valid=true）', () => {
    const doc = parseDocument('---\ntitle: x\n---\n# H1\n')
    expect(doc.frontMatter).toMatchObject({ valid: true, close: '---' })
    expect(doc.frontMatter!.value).toBe('title: x\n')
  })

  test('没有 front matter 时 frontMatter 为 null', () => {
    expect(parseDocument('# H1\n').frontMatter).toBeNull()
  })

  test('round-trip：parseDocument 的 text 与入参逐字节相同（遮蔽只发生在内部副本上）', () => {
    const md = '\uFEFF---\r\ntitle: x\r\ntags: [a, b]\r\n---\r\n\r\n# H1\r\n\r\npara\r\n'
    expect(parseDocument(md).text).toBe(md)
  })

  test('遮蔽不变量：区间外逐字符相等，区间内只有非换行字符变空格，BOM 与换行位不变', () => {
    const md = '\uFEFF---\r\ntitle: x\r\n---\r\n# H1\r\n'
    const fm = fmOf(md)!
    const masked = maskFrontMatter(md, fm)
    expect(masked.length).toBe(md.length)
    for (let i = 0; i < md.length; i += 1) {
      const inside = i >= fm.from && i < fm.to
      const ch = md[i]!
      const out = masked[i]!
      if (ch === '\r' || ch === '\n') expect(out).toBe(ch)
      else if (!inside) expect(out).toBe(ch)
      else expect(out).toBe(' ')
    }
  })
})

describe('FrontMatter.data：YAML 只解析一次，取值按语义（M0-19，Architect 裁定 B）', () => {
  test('顶层映射原样给到：字符串/数字/数组都按 YAML 语义还原', () => {
    const fm = fmOf('---\ntitle: My Doc\ncount: 3\ntags: [a, b]\n---\n# H1\n')!
    expect(fm.valid).toBe(true)
    expect(fm.data).toEqual({ title: 'My Doc', count: 3, tags: ['a', 'b'] })
  })

  test('带引号/带冒号的 title 靠 YAML 解析，正则切不出来', () => {
    expect(fmOf('---\ntitle: "My: Doc"\n---\n')!.data?.title).toBe('My: Doc')
    expect(fmOf('---\ntitle: |-\n  My Doc\n---\n')!.data?.title).toBe('My Doc')
  })

  test('非法 YAML 没有 data（坏 title 不许冒充值），块界照旧', () => {
    const fm = fmOf('---\ntitle: [unclosed\n---\nbody\n')!
    expect(fm.valid).toBe(false)
    expect(fm.data).toBeUndefined()
    expect(fm.to).toBe('---\ntitle: [unclosed\n---'.length)
  })

  test('空 front matter 与顶层非映射（标量/数组）都不出 data', () => {
    expect(fmOf('---\n---\n')!.data).toBeUndefined()
    expect(fmOf('---\n- a\n- b\n---\n')!.data).toBeUndefined()
    expect(fmOf('---\njust a string\n---\n')!.data).toBeUndefined()
  })

  test('同一份 value 重扫复用缓存：data 引用不变', () => {
    const md = '---\ntitle: x\n---\n'
    expect(fmOf(md)!.data).toBe(fmOf(md)!.data)
  })
})
