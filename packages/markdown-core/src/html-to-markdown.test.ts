// @vitest-environment jsdom
/**
 * M1-184 A8：htmlToMarkdown 单测（jsdom 腿；生产 renderer 同为 DOM 环境）。
 *
 * 断言值全部实测钉定（M1-10 教训：契约值禁虚构）：
 * - 来源：2026-11-24 探针实跑读数（turndown 7.2.5 +
 *   @joplin/turndown-plugin-gfm 1.0.71，node 侧 DOM 解析腿；探针产物已按群规清档）；
 *   本文件 jsdom 腿自证跑对全部钉值复核。
 * - 与 ADR-0024 Decision 2 文字的两处出入按实测定（Joplin fork 1.0.71）：
 *   ① 无表头表产出「空表头行」，不是首行当表头；
 *   ② 单元格内 <br> 保留为字面 <br>（前置两空格），不是压成空格。
 * - 浏览器全局 document 腿（真实粘贴路径）的边界样张归真机验收（票面验收⑧）。
 */
import { describe, expect, it } from 'vitest'
import { htmlToMarkdown } from './html-to-markdown'

describe('htmlToMarkdown', () => {
  it('标题/强调/行内代码（probe head_para）', () => {
    expect(
      htmlToMarkdown('<h1>标题</h1><p>正文 <strong>加粗</strong> 和 <em>斜体</em> 与 <code>code</code>。</p>'),
    ).toBe('# 标题\n\n正文 **加粗** 和 _斜体_ 与 `code`。')
  })

  it('链接与嵌套列表；列表符 3 空格、嵌套 ol 缩进 4（probe link_list）', () => {
    expect(
      htmlToMarkdown('<p><a href="https://a.b">链接</a></p><ul><li>一</li><li>二<ol><li>nested</li></ol></li></ul>'),
    ).toBe('[链接](https://a.b)\n\n-   一\n-   二\n    1.  nested')
  })

  it('围栏代码带语言（probe fence_lang）', () => {
    expect(htmlToMarkdown('<pre><code class="language-js">const a = 1;\n</code></pre>')).toBe(
      '```js\nconst a = 1;\n```',
    )
  })

  it('标准表格（probe table_thead）', () => {
    expect(
      htmlToMarkdown(
        '<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
      ),
    ).toBe('| A   | B   |\n| --- | --- |\n| 1   | 2   |')
  })

  it('无表头表 → 空表头行（Joplin fork 实测；Decision 2 出入①）', () => {
    expect(
      htmlToMarkdown('<table><tbody><tr><td>h1</td><td>h2</td></tr><tr><td>a</td><td>b</td></tr></tbody></table>'),
    ).toBe('|     |     |\n| --- | --- |\n| h1  | h2  |\n| a   | b   |')
  })

  it('colspan 边界按实测原样出（Joplin fork 实测，不整形成规范 GFM）', () => {
    // 输入照抄 probe-gfm.mjs 的 table_colspan（th colspan 在 thead）。
    expect(
      htmlToMarkdown(
        '<table><thead><tr><th colspan="2">span</th></tr></thead><tbody><tr><td>x</td><td>y</td></tr></tbody></table>',
      ),
    ).toBe('| span |     |\n| --- |     | --- |\n| x   | y   |')
  })

  it('单元格内 <br> 保留字面（Decision 2 出入②）', () => {
    expect(
      htmlToMarkdown(
        '<table><thead><tr><th>C</th></tr></thead><tbody><tr><td>第一行<br>第二行</td></tr></tbody></table>',
      ),
    ).toBe('| C   |\n| --- |\n| 第一行  <br>第二行 |')
  })

  it('净化：script 内容/事件属性/注释/javascript: img 全剥（probe script_raw 对照）', () => {
    const md = htmlToMarkdown(
      '<p>前</p><script>alert(1)</script><p onclick="x()">后</p><!-- 注释 -->' +
        '<img src="javascript:alert(1)"><img src="/rel.png"><img src="data:image/png;base64,AA">',
    )
    expect(md).toBe('前\n\n后\n\n![](/rel.png)![](data:image/png;base64,AA)')
    expect(md).not.toContain('alert(1)')
    expect(md).not.toContain('javascript:')
    expect(md).not.toContain('<script')
    expect(md).not.toContain('onclick')
    expect(md).not.toContain('<!--')
  })

  it('净化：style 节点剥、无 src 的 img 剥', () => {
    expect(htmlToMarkdown('<style>p{color:red}</style><p>x</p><img>')).toBe('x')
  })

  it('空串/纯空白入参返回空串', () => {
    expect(htmlToMarkdown('')).toBe('')
    expect(htmlToMarkdown('   ')).toBe('')
    expect(htmlToMarkdown('<p>   </p>')).toBe('')
  })

  it('空白包裹不丢正文（probe ws_wrapped）', () => {
    expect(htmlToMarkdown('<p>alpha</p>  <p>beta</p>')).toBe('alpha\n\nbeta')
  })

  it('段落内 <br> → 两空格换行（probe br_para）', () => {
    expect(htmlToMarkdown('<p>line1<br>line2</p>')).toBe('line1  \nline2')
  })

  it('h2/h3 层级（probe h2h3）', () => {
    expect(htmlToMarkdown('<h2>二级</h2><h3>三级</h3>')).toBe('## 二级\n\n### 三级')
  })

  it('任务列表（probe tasklist）', () => {
    expect(
      htmlToMarkdown('<ul><li><input type="checkbox" checked>做完</li><li><input type="checkbox">没做</li></ul>'),
    ).toBe('-   [x] 做完\n-   [ ] 没做')
  })

  it('非字符串入参抛 TypeError', () => {
    expect(() => htmlToMarkdown(null as unknown as string)).toThrow(TypeError)
  })
})
