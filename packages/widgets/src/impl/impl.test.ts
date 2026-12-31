// @vitest-environment jsdom
/**
 * `/impl` 适配器的 seam 测试（DESIGN §6 S2）。
 *
 * 断言的是「真实 KaTeX / 真实 DOMPurify + jsdom」的输出契约：
 * 抛错语义、`displayMode`、URL 白名单、脚本剥离。配置细节不重复断。
 */
import { describe, expect, it } from 'vitest'
import { createKatexMathRenderer } from './katex'
import { createSanitizer, createSvgSanitizer } from './sanitizer'

describe('impl: KaTeX 适配器', () => {
  const math = createKatexMathRenderer()

  it('renders inline markup with MathML for a11y', () => {
    const html = math.renderToString('x^2', { displayMode: false })

    expect(html).toContain('class="katex"')
    expect(html).toContain('<math')
    expect(html).not.toContain('katex-display')
  })

  it('renders block markup with the display wrapper', () => {
    expect(math.renderToString('\\int_0^1 x dx', { displayMode: true })).toContain('katex-display')
  })

  it('throws on a syntax error so renderMath can fall back to the error panel', () => {
    expect(() => math.renderToString('\\frac{1}{', { displayMode: false })).toThrow(
      /KaTeX parse error/,
    )
  })

  it('classify：ParseError → kind syntax + rawMessage 干净摘要 + 0 基 position（实测契约，M1-28）', () => {
    let caught: unknown
    try {
      math.renderToString('\\foo', { displayMode: false })
    } catch (error) {
      caught = error
    }

    expect(math.classify?.(caught)).toEqual({
      kind: 'syntax',
      message: 'Undefined control sequence: \\foo',
      position: 0,
    })
  })

  it('classify：源码末尾出错 → position 等于源码长度（面板画 end 标记）', () => {
    let caught: unknown
    try {
      math.renderToString('\\frac{1}{', { displayMode: false })
    } catch (error) {
      caught = error
    }

    expect(math.classify?.(caught)).toEqual({
      kind: 'syntax',
      message: "Unexpected end of input in a macro argument, expected '}'",
      position: 9,
    })
  })

  it('classify：非 ParseError → null（层3 通用文案，不外泄内部异常）', () => {
    expect(math.classify?.(new Error('boom'))).toBeNull()
    expect(math.classify?.(undefined)).toBeNull()
  })

  it('does not turn an untrusted \\href into a real link', () => {
    const html = math.renderToString('\\href{javascript:alert(1)}{x}', { displayMode: false })
    // 源码会出现在 MathML 的 annotation 文本里（惰性文本），所以只断言「没有可点的链接」。
    const doc = document.implementation.createHTMLDocument('t')
    doc.body.innerHTML = html

    expect(doc.querySelectorAll('a')).toHaveLength(0)
    expect(doc.querySelector('[href]')).toBeNull()
  })
})

describe('impl: 净化器', () => {
  const sanitize = createSanitizer(window)

  it('drops scripts, iframes and event handlers', () => {
    const out = sanitize(
      '<p onclick="alert(1)">a</p><script>alert(1)</script><iframe src="x"></iframe>',
    )

    expect(out).toContain('<p>a</p>')
    expect(out).not.toContain('script')
    expect(out).not.toContain('iframe')
    expect(out).not.toContain('onclick')
  })

  it('keeps http(s) / mailto / data:image and kills javascript: urls', () => {
    expect(sanitize('<a href="https://example.com">l</a>')).toContain('href="https://example.com"')
    expect(sanitize('<a href="mailto:a@b.c">m</a>')).toContain('href="mailto:a@b.c"')
    expect(sanitize('<img src="data:image/png;base64,AAAA" alt="p">')).toContain('data:image/png')
    expect(sanitize('<a href="javascript:alert(1)">x</a>')).not.toContain('javascript:')
    expect(sanitize('<img src="data:text/html,<script>x</script>">')).not.toContain(
      'data:text/html',
    )
  })

  it('strips relative img src (HTML blocks do not go through resolveAsset)', () => {
    // QA M0-4 必改 2：这是**有意**的降级，不是漏配。[^a-z] 分支一旦加回来，
    // 相对地址会落到打包后的 index.html 目录去读应用文件，比不显示更糟。
    // M1 承接：HTML 块内的相对图片要么走 resolveAsset，要么显式占位。
    for (const src of ['imgs/a.png', './imgs/a.png', '/imgs/a.png', '../imgs/a.png']) {
      expect(sanitize(`<img src="${src}" alt="x">`)).toBe('<img alt="x">')
    }
    // 绝对地址与 data: 图片不受影响
    expect(sanitize('<img src="https://e.com/a.png" alt="x">')).toContain('https://e.com/a.png')
  })

  it('rejects svg/math in user HTML (dedicated widgets own them)', () => {
    const out = sanitize('<svg><circle r="1"/></svg><span>ok</span>')

    expect(out).not.toContain('<svg')
    expect(out).toContain('<span>ok</span>')
  })

  it('strips inline style by default', () => {
    expect(sanitize('<p style="color:red">x</p>')).toBe('<p>x</p>')
  })

  it('keeps only whitelisted declarations when allowInlineStyle is on', () => {
    const styled = createSanitizer(window, { allowInlineStyle: true })
    const out = styled(
      '<p style="color:red; position:fixed; background-image:url(https://x/y.png)">x</p>',
    )

    expect(out).toContain('color:red')
    expect(out).not.toContain('position')
    expect(out).not.toContain('url(')
  })

  it('R7-6 2.1.1：选区字体 span 的 font-family 在白名单内；危险值仍被剥', () => {
    const styled = createSanitizer(window, { allowInlineStyle: true })
    const kept = styled(`<span style="font-family: 'Microsoft YaHei'">第一段</span>`)
    expect(kept).toContain('font-family')
    expect(kept).toContain('Microsoft YaHei')
    expect(kept).toContain('第一段')
    // 危险声明（url/expression）整条丢；font-family 里的值也过 FORBIDDEN_STYLE_VALUE。
    const dropped = styled(`<span style="font-family: url(https://x/y.woff); color: red">x</span>`)
    expect(dropped).not.toContain('url(')
    expect(dropped).not.toContain('font-family')
    expect(dropped).toContain('color')
  })
})

/**
 * mermaid SVG 的二次净化（DESIGN §2.2）：与用户 HTML 的白名单方向相反——
 * 只收 svg profile，并且必须保留 mermaid 写在 `<style>` 里的主题色。
 */
describe('impl: SVG 净化器（M0-4）', () => {
  const sanitizeSvg = createSvgSanitizer(window)
  const svg = [
    '<svg id="md-mermaid-x" xmlns="http://www.w3.org/2000/svg">',
    '<style>#md-mermaid-x{fill:#112233}</style>',
    '<g><text>图</text></g>',
    '<script>alert(1)</script>',
    '<foreignObject><body onload="alert(1)"/></foreignObject>',
    '</svg>',
  ].join('')

  it('keeps the svg and the inline <style> that carries the theme colors', () => {
    const out = sanitizeSvg(svg)

    expect(out.startsWith('<svg')).toBe(true)
    expect(out).toContain('<style')
    expect(out).toContain('#112233')
    expect(out).toContain('图')
  })

  it('drops scripts and foreignObject (no script execution surface)', () => {
    const out = sanitizeSvg(svg)

    expect(out).not.toContain('<script')
    expect(out).not.toContain('foreignObject')
    expect(out).not.toContain('onload')
  })

  it('does not turn into a second HTML whitelist (markup is dropped, text may survive)', () => {
    const out = sanitizeSvg('<div onclick="alert(1)">x</div>')

    expect(out).not.toContain('<div')
    expect(out).not.toContain('onclick')
  })
})
