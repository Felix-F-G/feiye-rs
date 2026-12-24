import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * M1-18：renderer CSP meta 收紧的文本断言（裁决单源 ADR-0011 §2）。
 *
 * 量的是源码 `index.html`（prod 真相必须能在此一眼读到，ADR Alternatives 口径），
 * 不是打包产物。每条断言对应 ADR 的一条裁决，注理由写在断言旁——后来者不许当
 * 「看起来像漏洞」修掉（ADR-0011 Consequences 第 2 条）。
 */
const html = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'index.html'), 'utf8')

const meta = /<meta[\s\S]*?Content-Security-Policy[\s\S]*?content="([^"]*)"/.exec(html)?.[1]
const directive = (name: string): string[] => {
  const raw = new RegExp(`(?:^|;)\\s*${name}\\s+([^;]*)`).exec(meta ?? '')?.[1]
  return raw ? raw.trim().split(/\s+/) : []
}

describe('M1-18: renderer CSP meta（ADR-0011 裁决落面）', () => {
  it('CSP meta 存在且 default-src 保持 self', () => {
    expect(meta).toBeTruthy()
    expect(directive('default-src')).toEqual(["'self'"])
  })

  it('connect-src 收到 self + 本地图协议（R4-8：md-asset:// 与 Windows http://md-asset.localhost 的导出 fetch；prod 消除 ws:，ADR-0011 §2-1）', () => {
    expect(directive('connect-src')).toEqual(["'self'", 'md-asset:', 'http://md-asset.localhost'])
  })

  it('script-src 保留 self + wasm-unsafe-eval（Shiki oniguruma，ADR-0011 §2-2）', () => {
    const script = directive('script-src')
    expect(script).toContain("'self'")
    expect(script).toContain("'wasm-unsafe-eval'")
    expect(script).not.toContain("'unsafe-eval'")
  })

  it('反例断言：unsafe-inline 只许出现在 style-src，永不出现在 script-src（ADR-0011 §2-3 硬边界）', () => {
    expect(directive('script-src')).not.toContain("'unsafe-inline'")
    expect(directive('style-src')).toContain("'unsafe-inline'")
    expect(directive('style-src')).toContain("'self'")
  })

  // 期望写错订正（M1-34 红测纪律）：初版 token 字面量多带了前导引号（'data:），
  // CSP token 实际是 data:（无引号）。修的是期望值本身，不是放宽断言。
  it('img-src 四源并存保留（外链图＝用户内容，体验优先，ADR-0011 §2-4）', () => {
    const img = directive('img-src')
    // R4-8：Windows WebView2 自定义 scheme 实际走 http://md-asset.localhost/…；放行该源（不放宽 *）。
    for (const token of ["'self'", 'data:', 'https:', 'md-asset:', 'http://md-asset.localhost']) {
      expect(img).toContain(token)
    }
    expect(img).not.toContain('*')
  })

  it('font-src 保持 self + data:', () => {
    expect(directive('font-src')).toEqual(["'self'", 'data:'])
  })

  it('继承面显式写死四条 none（ADR-0011 §2 继承面裁决组）', () => {
    expect(directive('object-src')).toEqual(["'none'"])
    expect(directive('base-uri')).toEqual(["'none'"])
    expect(directive('frame-src')).toEqual(["'none'"])
    expect(directive('form-action')).toEqual(["'none'"])
  })

  it('worker-src 不写（搜索 worker 在主进程 worker_threads，CSP 管不到；ADR-0011 §2）', () => {
    expect(/(?:^|;)\s*worker-src\b/.test(meta ?? '')).toBe(false)
  })
})
