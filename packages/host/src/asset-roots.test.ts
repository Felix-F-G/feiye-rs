import { describe, expect, it } from 'vitest'
import { createAssetWhitelist, resolveAssetRequest } from './asset-roots'

describe('createAssetWhitelist', () => {
  it('按文档所在目录建白名单，同一目录只留一个', () => {
    const whitelist = createAssetWhitelist()
    whitelist.sync(['C:\\docs\\a.md', 'C:\\docs\\b.md', 'D:\\work\\c.md'])

    expect(whitelist.roots()).toEqual(['c:\\docs', 'd:\\work'])
    expect(whitelist.allows('C:\\docs\\img\\a.png')).toBe(true)
    expect(whitelist.allows('D:\\work\\pic.png')).toBe(true)
  })

  it('子目录放行，同前缀兄弟目录不放行（边界不是字符串前缀）', () => {
    const whitelist = createAssetWhitelist()
    whitelist.sync(['C:\\docs\\a.md'])

    expect(whitelist.allows('C:\\docs\\deep\\er\\a.png')).toBe(true)
    expect(whitelist.allows('C:\\docs2\\a.png')).toBe(false)
  })

  it('大小写与分隔符不敏感', () => {
    const whitelist = createAssetWhitelist()
    whitelist.sync(['C:\\Docs\\a.md'])

    expect(whitelist.allows('c:/docs/IMG/a.PNG')).toBe(true)
    expect(whitelist.allows('c:\\DOCS\\a.png')).toBe(true)
  })

  it('重新 sync 是整体替换，关掉的标签不再放行', () => {
    const whitelist = createAssetWhitelist()
    whitelist.sync(['C:\\docs\\a.md', 'D:\\work\\c.md'])
    whitelist.sync(['C:\\docs\\a.md'])

    expect(whitelist.allows('D:\\work\\pic.png')).toBe(false)
  })

  it('未保存标签（null）与 UNC 文档不产生根', () => {
    const whitelist = createAssetWhitelist()
    whitelist.sync([null, undefined, '\\\\server\\share\\a.md'])

    expect(whitelist.roots()).toEqual([])
    expect(whitelist.allows('C:\\docs\\a.png')).toBe(false)
  })

  it('盘根文档不把整盘以外的东西放进来（根是 `c:\\`，其余盘不放行）', () => {
    const whitelist = createAssetWhitelist()
    whitelist.sync(['C:\\a.md'])

    expect(whitelist.roots()).toEqual(['c:\\'])
    expect(whitelist.allows('C:\\Windows\\a.png')).toBe(true)
    expect(whitelist.allows('D:\\a.png')).toBe(false)
  })

  it('空列表 = 一切 404', () => {
    const whitelist = createAssetWhitelist()
    whitelist.sync([])
    expect(whitelist.allows('C:\\docs\\a.png')).toBe(false)
  })
})

describe('resolveAssetRequest', () => {
  it('白名单内解出绝对路径', () => {
    const whitelist = createAssetWhitelist()
    whitelist.sync(['C:\\docs\\a.md'])

    expect(resolveAssetRequest('md-asset:///c:/docs/img/a%20b.png', whitelist)).toBe(
      'C:\\docs\\img\\a b.png',
    )
  })

  it('越界、非法 URL、整盘都返回 null', () => {
    const whitelist = createAssetWhitelist()
    whitelist.sync(['C:\\docs\\a.md'])

    expect(resolveAssetRequest('md-asset:///c:/Windows/a.png', whitelist)).toBeNull()
    expect(resolveAssetRequest('md-asset:///c:/docs/../Windows/a.png', whitelist)).toBeNull()
    expect(resolveAssetRequest('file:///c:/docs/a.png', whitelist)).toBeNull()
    expect(resolveAssetRequest('md-asset:///c:/docs/%2e%2e/x.png', whitelist)).toBeNull()
  })

  it('没有任何根时全部 404（未保存文档是正常路径，不当错误）', () => {
    const whitelist = createAssetWhitelist()
    whitelist.sync([])
    expect(resolveAssetRequest('md-asset:///c:/docs/a.png', whitelist)).toBeNull()
  })
})
