/**
 * M0-44：KaTeX 缺省样式表的构建期内联。
 *
 * 通道事实（spike 实证，结论在票尾）：vitest 下 `*.css?raw` / `?inline` 走 CSS 处理链得
 * **空串**，`*.woff2?inline` 给**真实 base64** data URI。由此本文件的分工：
 * - `replaceFontUrls`（纯函数）与 `fontDataUris`（?inline 真身）可直接单测；
 * - `defaultKatexSheet()` 在 vitest 下空转返回空串（0/0 替换不触发守门）——它的正确性
 *   钉在构建产物（`scripts/check-export-css.mjs`，M0-42 先例），这里只钉「通道事实下
 *   不抛、返回空串」这个环境锚；vitest 若哪天修好 css?raw，此测试会红，届时换成真断言。
 */
import { describe, expect, it } from 'vitest'
import { defaultKatexSheet, fontDataUris, replaceFontUrls } from './katex-css'

const fakeUris = new Map([
  ['fonts/KaTeX_Main-Regular.woff2', 'data:font/woff2;base64,AAA'],
  ['fonts/KaTeX_Math-Italic.woff2', 'data:font/woff2;base64,BBB'],
])

describe('replaceFontUrls', () => {
  it('fonts/ 的 url() 换成 data URI，非 fonts 的 url() 不动', () => {
    const css = [
      '@font-face{src:url(fonts/KaTeX_Main-Regular.woff2) format("woff2")}',
      '@font-face{src:url(fonts/KaTeX_Math-Italic.woff2) format("woff2")}',
      '.x{background:url(images/bg.png)}',
    ].join('\n')
    const out = replaceFontUrls(css, fakeUris)
    expect(out).not.toContain('url(fonts/')
    expect(out).toContain('url("data:font/woff2;base64,AAA")')
    expect(out).toContain('url("data:font/woff2;base64,BBB")')
    expect(out).toContain('url(images/bg.png)')
  })

  it('容忍引号与空白：url( "fonts/…" ) 也替换', () => {
    const css = '@font-face{src:url( "fonts/KaTeX_Main-Regular.woff2" ) format("woff2")}'
    expect(replaceFontUrls(css, fakeUris)).toContain('url("data:font/woff2;base64,AAA")')
  })

  it('同一 src 出现多次全部替换', () => {
    const css =
      '.a{src:url(fonts/KaTeX_Main-Regular.woff2)}.b{src:url(fonts/KaTeX_Main-Regular.woff2)}'
    expect(replaceFontUrls(css, fakeUris).match(/base64,AAA/g)).toHaveLength(2)
  })

  it('非空 css 替换后仍有 fonts/ 残留：抛错并点名缺失字体（防 katex 升级静默出坏产物）', () => {
    const css = '@font-face{src:url(fonts/KaTeX_NewFont-Regular.woff2) format("woff2")}'
    expect(() => replaceFontUrls(css, fakeUris)).toThrow(/KaTeX_NewFont-Regular\.woff2/)
  })

  it('空 css：原样返回不抛（vitest 下 ?raw 空串的空转路径）', () => {
    expect(replaceFontUrls('', fakeUris)).toBe('')
    expect(replaceFontUrls('   \n  ', fakeUris)).toBe('   \n  ')
  })
})

describe('fontDataUris（?inline 真身，vitest 下即真实 base64）', () => {
  it('20 个键、键形 fonts/KaTeX_*.woff2、值全为非空 woff2 data URI', () => {
    expect(fontDataUris.size).toBe(20)
    for (const [name, dataUri] of fontDataUris) {
      expect(name).toMatch(/^fonts\/KaTeX_[A-Za-z0-9-]+\.woff2$/)
      expect(dataUri).toMatch(/^data:font\/woff2;base64,[A-Za-z0-9+/=]+$/)
      expect(dataUri.length).toBeGreaterThan(1000)
    }
    expect(fontDataUris.has('fonts/KaTeX_Main-Regular.woff2')).toBe(true)
  })
})

describe('defaultKatexSheet（组合真身）', () => {
  it('vitest 通道事实：?raw 空串 → 返回空串且不抛', () => {
    expect(defaultKatexSheet()).toBe('')
  })
})
