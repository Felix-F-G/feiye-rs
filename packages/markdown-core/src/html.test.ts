import { describe, expect, test } from 'vitest'
import {
  htmlUnclosedTags,
  isHtmlCommentOnly,
  scanInlineHtml,
  type InlineHtmlSpan,
} from './html'
import { scanHtmlBlockRegions } from './regions'

const raws = (text: string): string[] => scanInlineHtml(text).map((span) => span.raw)
const kinds = (text: string): InlineHtmlSpan['kind'][] =>
  scanInlineHtml(text).map((span) => span.kind)

describe('scanInlineHtml', () => {
  test('成对元素连内容一起成一个 span', () => {
    const text = '按 <kbd>Ctrl</kbd>+<kbd>B</kbd> 是快捷键'
    const spans = scanInlineHtml(text)
    expect(spans.map((span) => span.raw)).toEqual(['<kbd>Ctrl</kbd>', '<kbd>B</kbd>'])
    expect(spans.map((span) => text.slice(span.from, span.to))).toEqual([
      '<kbd>Ctrl</kbd>',
      '<kbd>B</kbd>',
    ])
    expect(spans.every((span) => span.kind === 'element')).toBe(true)
  })

  test('嵌套元素只出最外层一个 span（由净化器整体渲染）', () => {
    expect(raws('<span class="x"><b>a</b></span>')).toEqual(['<span class="x"><b>a</b></span>'])
  })

  test('void 元素与自闭合元素单独成 span', () => {
    expect(raws('a<br>b')).toEqual(['<br>'])
    expect(raws('a<img src="x.png" alt="图">b')).toEqual(['<img src="x.png" alt="图">'])
    expect(raws('a<x />b')).toEqual(['<x />'])
  })

  test('属性里的 `>` 不影响标签边界', () => {
    expect(raws('<span title="a>b">t</span>')).toEqual(['<span title="a>b">t</span>'])
  })

  test('注释单独成 kind=comment 的 span', () => {
    const text = '两端<!-- inline: 夹在句中 -->文本'
    const spans = scanInlineHtml(text)
    expect(spans).toHaveLength(1)
    expect(spans[0]?.kind).toBe('comment')
    expect(text.slice(spans[0]!.from, spans[0]!.to)).toBe('<!-- inline: 夹在句中 -->')
  })

  test('没有闭合标签的半成品不产出 span（源码可见，不吞内容）', () => {
    expect(scanInlineHtml('<kbd>Ctrl 后面没有闭合')).toEqual([])
    expect(scanInlineHtml('<!-- 没收尾的注释')).toEqual([])
  })

  test('转义掉的尖括号不认（`\\<kbd>` 是字面量）', () => {
    expect(scanInlineHtml('\\<kbd>a</kbd>')).toEqual([])
  })

  test('行内代码里的标签不认', () => {
    expect(scanInlineHtml('写 ``<kbd>a</kbd>`` 这种')).toEqual([])
  })

  test('自动链接不是标签', () => {
    expect(scanInlineHtml('<https://example.com>')).toEqual([])
  })

  test('同名嵌套按深度配对', () => {
    expect(raws('<span><span>a</span></span>')).toEqual(['<span><span>a</span></span>'])
  })

  test('CRLF 文本里偏移按 UTF-16 code unit 计', () => {
    const text = 'a\r\n<kbd>Ctrl</kbd>\r\nb'
    const spans = scanInlineHtml(text)
    expect(spans).toHaveLength(1)
    expect(spans[0]!.from).toBe(3)
    expect(spans[0]!.to).toBe(18)
    expect(kinds(text)).toEqual(['element'])
  })
})

describe('isHtmlCommentOnly', () => {
  test('单段注释、多段注释、带缩进都算', () => {
    expect(isHtmlCommentOnly('<!-- note -->')).toBe(true)
    expect(isHtmlCommentOnly('  <!-- a -->\n\n<!-- b -->  ')).toBe(true)
  })

  test('掺了正文或标签就不算', () => {
    expect(isHtmlCommentOnly('<!-- a -->\n<p>x</p>')).toBe(false)
    expect(isHtmlCommentOnly('<div>a</div>')).toBe(false)
    expect(isHtmlCommentOnly('')).toBe(false)
    expect(isHtmlCommentOnly('<!-- 没闭合')).toBe(false)
  })
})

describe('htmlUnclosedTags', () => {
  test('details 里夹空行仍欠 details', () => {
    expect(htmlUnclosedTags('<details>\n<summary>点我</summary>\n\n段落\n')).toEqual(['details'])
  })

  test('闭合后为空', () => {
    expect(htmlUnclosedTags('<details>\n\n段落\n</details>')).toEqual([])
  })

  test('void 与自闭合不进栈，注释内容不参与', () => {
    expect(htmlUnclosedTags('<div><br><img src="x"><!-- <span> --></div>')).toEqual([])
  })

  test('嵌套容器按出现顺序返回', () => {
    expect(htmlUnclosedTags('<div>\n<details>\n\n段落')).toEqual(['div', 'details'])
  })

  test('多出来的闭合标签不会把栈清空出错', () => {
    expect(htmlUnclosedTags('</p>\n<div>a')).toEqual(['div'])
  })
})

describe('scanHtmlBlockRegions（M0-31）', () => {
  const spans = (text: string): string[] =>
    scanHtmlBlockRegions(text, [])
      .filter(({ kind }) => kind === 'html')
      .map(({ from, to }) => text.slice(from, to))

  test('type 6：从开始行到空行前（不含空行）', () => {
    const md = '<div>\nabc [^d]\n</div>\n\n正文\n'
    expect(spans(md)).toEqual(['<div>\nabc [^d]\n</div>'])
  })

  test('type 1：到含闭合标签的行（含）', () => {
    const md = '<script>\n[^x]\n</script>\n\n正文\n'
    expect(spans(md)).toEqual(['<script>\n[^x]\n</script>'])
  })

  test('type 2：行首注释吞到 `-->` 所在行行尾；行中注释不成块', () => {
    const md = '<!-- c --> 完\n\n正文\n'
    expect(spans(md)).toEqual(['<!-- c --> 完'])
    expect(spans('看 <!-- c --> 完\n')).toEqual([])
  })

  test('type 7：完整标签独行（后只空白）且不打断段落才成块；标签后有内容是段落（remark 实测，`[^x]` 照常计号）', () => {
    expect(spans('text\n<span>x</span>\n')).toEqual([])
    expect(spans('text\n\n<span>x</span>\n\n正文\n')).toEqual([])
  })

  test('type 7 成块正例：开标签独行，未闭合合并吞到闭合标签（与 mergeUnclosedHtml 同口径）', () => {
    const md = '<span>\n\nx\n\n</span>\n\n正文\n'
    expect(spans(md)).toEqual(['<span>\n\nx\n\n</span>'])
  })

  test('merge：未闭合块级 HTML 跨空行延伸到闭合标签（与 mergeUnclosedHtml 同口径）', () => {
    const md = '<div>\n\n[^x]\n\n</div>\n\n正文\n'
    expect(spans(md)).toEqual(['<div>\n\n[^x]\n\n</div>'])
  })

  test('未闭合且后文无闭合标签：不延伸，保持 CommonMark 边界', () => {
    const md = '<div>[^z]\n\n正文\n'
    expect(spans(md)).toEqual(['<div>[^z]'])
  })

  test('代码区不透明：围栏与行内代码里的标签不参与块判定与合并', () => {
    const md = '<div>\n\n```\n</div>\n```\n\n正文\n'
    expect(spans(md)).toEqual(['<div>'])
    const inline = 'x `</div>` y\n\n正文\n'
    expect(spans(inline)).toEqual([])
  })
})
