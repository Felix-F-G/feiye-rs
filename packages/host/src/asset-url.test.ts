import { describe, expect, it } from 'vitest'
import { assetBaseUrl, assetRootKey, assetUrlToPath, resolveLocalAssetUrl } from './asset-url'

describe('assetBaseUrl', () => {
  it('盘符小写、反斜杠转正斜杠、保留尾斜杠', () => {
    expect(assetBaseUrl('C:\\Users\\x')).toBe('md-asset:///c:/Users/x/')
    expect(assetBaseUrl('C:\\Users\\x\\')).toBe('md-asset:///c:/Users/x/')
    expect(assetBaseUrl('d:/work/docs/')).toBe('md-asset:///d:/work/docs/')
  })

  it('盘根不吞掉分隔符', () => {
    expect(assetBaseUrl('C:\\')).toBe('md-asset:///c:/')
    expect(assetUrlToPath(assetBaseUrl('C:\\'))).toBe('C:\\')
  })

  it('空格、中文逐段编码，不是整串编码', () => {
    const url = assetBaseUrl('C:\\Users\\x\\我的 文档')
    expect(url).toBe('md-asset:///c:/Users/x/%E6%88%91%E7%9A%84%20%E6%96%87%E6%A1%A3/')
    // 分隔符没有被编码成 `%2F`
    expect(url?.includes('%2F')).toBe(false)
  })

  it('目录名里的 `#`、`?` 也被编码（否则 URL 会被截断）', () => {
    const url = assetBaseUrl('C:\\a#1\\b?2')
    expect(url).toBe('md-asset:///c:/a%231/b%3F2/')
    expect(assetUrlToPath(url)).toBe('C:\\a#1\\b?2\\')
  })

  it('UNC、设备路径、相对路径一律返回 null', () => {
    expect(assetBaseUrl('\\\\server\\share\\docs')).toBeNull()
    expect(assetBaseUrl('//server/share/docs')).toBeNull()
    expect(assetBaseUrl('\\\\?\\C:\\docs')).toBeNull()
    expect(assetBaseUrl('docs\\imgs')).toBeNull()
    expect(assetBaseUrl('')).toBeNull()
    expect(assetBaseUrl(null)).toBeNull()
  })

  it('尾斜杠缺失与多余斜杠折叠成同一形态', () => {
    expect(assetBaseUrl('C:\\a\\\\b')).toBe(assetBaseUrl('C:\\a\\b\\'))
  })
})

describe('assetUrlToPath', () => {
  it('往返保真（中文 / 空格 / 尾反斜杠 / 盘符大写）', () => {
    const directory = 'C:\\Users\\x\\我的 文档\\'
    const url = assetBaseUrl(directory)
    expect(assetUrlToPath(url)).toBe(directory)
  })

  it('文件路径（无尾斜杠）也能反解', () => {
    expect(assetUrlToPath('md-asset:///c:/docs/img/a%20b.png')).toBe('C:\\docs\\img\\a b.png')
  })

  it('query / fragment 不影响路径', () => {
    expect(assetUrlToPath('md-asset:///c:/docs/a.png?v=1#x')).toBe('C:\\docs\\a.png')
  })

  it('编码后的分隔符与 `..` 一律拒绝（防穿越）', () => {
    expect(assetUrlToPath('md-asset:///c:/docs/%2F%2E%2E%2Fsecret.png')).toBeNull()
    expect(assetUrlToPath('md-asset:///c:/docs/%2e%2e/secret.png')).toBeNull()
    expect(assetUrlToPath('md-asset:///c:/docs/%5c..%5csecret.png')).toBeNull()
    expect(assetUrlToPath('md-asset:///c:/docs/a//b.png')).toBeNull()
  })

  it('别的协议、空串、缺盘符都返回 null', () => {
    expect(assetUrlToPath('file:///C:/docs/a.png')).toBeNull()
    expect(assetUrlToPath('md-asset://server/share/a.png')).toBeNull()
    expect(assetUrlToPath('md-asset:///docs/a.png')).toBeNull()
    expect(assetUrlToPath('')).toBeNull()
    expect(assetUrlToPath(null)).toBeNull()
    expect(assetUrlToPath('md-asset:///c:/docs/%ZZ.png')).toBeNull()
  })
})

describe('resolveLocalAssetUrl', () => {
  const doc = 'C:\\Users\\x\\文档\\a.md'

  it('远程 / data: / blob: 原样透传', () => {
    expect(resolveLocalAssetUrl('https://example.com/a.png', doc)).toBe('https://example.com/a.png')
    expect(resolveLocalAssetUrl('data:image/png;base64,AAA', doc)).toBe('data:image/png;base64,AAA')
    expect(resolveLocalAssetUrl('blob:http://x/y', null)).toBe('blob:http://x/y')
  })

  it('相对地址解析到文档目录的 md-asset URL', () => {
    expect(resolveLocalAssetUrl('img/a.png', doc)).toBe(
      'md-asset:///c:/Users/x/%E6%96%87%E6%A1%A3/img/a.png',
    )
    // Markdown 里手写反斜杠也接受
    expect(resolveLocalAssetUrl('img\\a.png', doc)).toBe(
      'md-asset:///c:/Users/x/%E6%96%87%E6%A1%A3/img/a.png',
    )
  })

  it('未保存文档（没有 docPath）返回 null，而不是回退原文', () => {
    expect(resolveLocalAssetUrl('img/a.png', null)).toBeNull()
  })

  it('越界（`../` 跑出文档目录）返回 null', () => {
    expect(resolveLocalAssetUrl('../../secret.png', doc)).toBeNull()
    expect(resolveLocalAssetUrl('/c:/Windows/a.png', doc)).toBeNull()
  })

  it('file: 与其他协议返回 null（Electron 侧不放开 file://）', () => {
    expect(resolveLocalAssetUrl('file:///C:/docs/a.png', doc)).toBeNull()
    expect(resolveLocalAssetUrl('javascript:alert(1)', doc)).toBeNull()
  })

  it('空地址返回 null', () => {
    expect(resolveLocalAssetUrl('   ', doc)).toBeNull()
  })
})

describe('assetRootKey', () => {
  it('目录比较键大小写与分隔符不敏感', () => {
    expect(assetRootKey('C:\\Users\\X\\a.md')).toBe(assetRootKey('c:/users/x/b.md'))
  })

  it('没有路径或不是盘符绝对路径时返回 null', () => {
    expect(assetRootKey(null)).toBeNull()
    expect(assetRootKey('\\\\server\\share\\a.md')).toBeNull()
  })
})
