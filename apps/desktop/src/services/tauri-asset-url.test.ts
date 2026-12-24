// @vitest-environment node
/**
 * R4-8（F6 图片无法打开）：Tauri 本地图 URL 归一 + index.html CSP 白名单断言。
 * 纯函数测：Windows → http://md-asset.localhost/...；mac 保持 md-asset://；http(s)/data 透传；
 * 越界/无基准 null。CSP：img-src/connect-src 放行 md-asset: 与 http://md-asset.localhost，不加 `*`。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { tauriAssetUrl } from './tauri-asset-url'

const DOC = 'C:\\docs\\本地图.md'

describe('R4-8：tauriAssetUrl（Windows 归一 http://md-asset.localhost；mac 保持 md-asset://）', () => {
  it('Windows：相对本地图 → http://md-asset.localhost/c:/...（保留编码/目录段）', () => {
    expect(tauriAssetUrl('win32', 'assets/demo.png', DOC)).toBe(
      'http://md-asset.localhost/c:/docs/assets/demo.png',
    )
    // 中文/空格段保持 resolveLocalAssetUrl 的百分号编码
    expect(tauriAssetUrl('win32', 'assets/图 1.png', DOC)).toBe(
      'http://md-asset.localhost/c:/docs/assets/%E5%9B%BE%201.png',
    )
  })

  it('macOS：保持 md-asset://（WKWebView 自定义 scheme）', () => {
    expect(tauriAssetUrl('darwin', 'assets/demo.png', DOC)).toBe(
      'md-asset:///c:/docs/assets/demo.png',
    )
  })

  it('远程/data 原样透传；越界/无基准/UNC 返回 null（不偷偷读本地文件）', () => {
    expect(tauriAssetUrl('win32', 'https://example.com/a.png', DOC)).toBe('https://example.com/a.png')
    expect(tauriAssetUrl('win32', 'data:image/png;base64,AA==', DOC)).toBe('data:image/png;base64,AA==')
    expect(tauriAssetUrl('win32', '../outside.png', DOC)).toBeNull()
    expect(tauriAssetUrl('win32', 'assets/demo.png', null)).toBeNull()
    expect(tauriAssetUrl('win32', '\\\\server\\share\\a.png', DOC)).toBeNull()
  })
})

describe('R4-8：apps/desktop/index.html CSP 放行本地图两种形态（不加 *）', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
  const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1] ?? ''

  it('img-src：self/data/https/md-asset:/http://md-asset.localhost；无 * 通配', () => {
    const img = /img-src ([^;]+);/.exec(csp)?.[1] ?? ''
    expect(img).toBe("'self' data: https: md-asset: http://md-asset.localhost")
    expect(img).not.toContain('*')
  })

  it('connect-src：self/md-asset:/http://md-asset.localhost（导出本地图页面 fetch 直取）；无 * 通配', () => {
    const connect = /connect-src ([^;]+);/.exec(csp)?.[1] ?? ''
    expect(connect).toBe("'self' md-asset: http://md-asset.localhost")
    expect(connect).not.toContain('*')
    // 其它安全令牌保持（不放开脚本/对象/frame）
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("frame-src 'none'")
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'")
  })
})
