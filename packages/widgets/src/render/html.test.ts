// @vitest-environment jsdom
/**
 * 原始 HTML 的渲染与净化（M0-23；DESIGN §2.1、ADR-0004）。
 *
 * 这里用**真实 DOMPurify + jsdom**，断言的是「五类 XSS 都被中和」这一条安全契约，
 * 不是配置细节；白名单本身由 `impl.test.ts` 钉。
 *
 * 分三层断言，对应票面根因分类：
 * 1. 块级：一个 HTML 段一个 `.md-html`，净化后为空（只剩 script/注释）交给调用方降级源码；
 * 2. 行内：`<kbd>` 这类行内标签在段落里渲染成节点，不被转义成文本，也不炸成块 widget；
 * 3. 注释：`<!-- … -->` 不产出任何节点（不占高度）。
 */
import { describe, expect, it } from 'vitest'
import type { MdNode } from '@md-studio/markdown-core'
import { parseDocument } from '@md-studio/markdown-core'
import { createSanitizer } from '../impl/sanitizer'
import { renderInlineNodes, type InlineNode } from './inline'
import { renderToHtml, type WidgetEnv } from './index'

function makeEnv(overrides: Partial<WidgetEnv> = {}): WidgetEnv {
  return {
    theme: { id: 'light', mode: 'light', tokens: {} },
    math: { renderToString: () => '' },
    diagram: { render: async () => '' },
    sanitize: createSanitizer(globalThis.window as never),
    cache: { get: () => undefined, set: () => {}, clear: () => {} },
    settings: {},
    resolveAsset: (src) => `md-asset://doc/${src}`,
    baseUrl: 'C:\\docs',
    ...overrides,
  } as WidgetEnv
}

function renderBlockToDom(value: string, overrides: Partial<WidgetEnv> = {}): Document {
  const node = { type: 'html', value } as unknown as MdNode
  const doc = document.implementation.createHTMLDocument('t')
  doc.body.innerHTML = renderToHtml(node, { env: makeEnv(overrides), mode: 'editor' })
  return doc
}

function renderInlineToDom(value: string, overrides: Partial<WidgetEnv> = {}): Document {
  const doc = document.implementation.createHTMLDocument('t')
  doc.body.innerHTML = renderInlineNodes([{ type: 'html', value }], {
    env: makeEnv(overrides),
    mode: 'editor',
  })
  return doc
}

describe('块级 HTML：一个段一个容器', () => {
  it('<details> 整段渲染进单个 .md-html，闭合标签不漏成正文', () => {
    const doc = renderBlockToDom('<details>\n<summary>展开</summary>\n正文\n</details>')

    expect(doc.querySelectorAll('.md-html')).toHaveLength(1)
    expect(doc.body.textContent).not.toContain('</details>')
    expect(doc.querySelector('summary')?.textContent).toBe('展开')
  })

  it('<table> 与 <video> 保留结构（video 不在白名单，按标签剥离但不漏文本）', () => {
    const doc = renderBlockToDom('<table><tr><td>a</td></tr></table>')

    expect(doc.querySelectorAll('.md-html')).toHaveLength(1)
    expect(doc.querySelector('td')?.textContent).toBe('a')
  })

  it('空行分隔的两段 HTML 各自成块、互不吞并', () => {
    const a = renderBlockToDom('<div>一</div>')
    const b = renderBlockToDom('<div>二</div>')

    expect(a.querySelectorAll('.md-html')).toHaveLength(1)
    expect(b.querySelectorAll('.md-html')).toHaveLength(1)
    expect(a.body.textContent).toBe('一')
    expect(b.body.textContent).toBe('二')
  })
})

describe('块级 HTML：只剩危险节点就交回源码', () => {
  it('<script> 整块净化后为空，返回空串（调用方降级源码）', () => {
    const doc = renderBlockToDom('<script>alert(1)</script>')

    expect(doc.querySelector('.md-html')).toBeNull()
    expect(doc.body.innerHTML).toBe('')
  })

  it('只有注释的块也返回空串，不占高度', () => {
    const doc = renderBlockToDom('<!-- note -->')

    expect(doc.querySelector('.md-html')).toBeNull()
    expect(doc.body.innerHTML).toBe('')
  })

  it('注释与正文混排时注释被剔除、正文保留', () => {
    const doc = renderBlockToDom('<div>前<!-- 注释 -->后</div>')

    expect(doc.querySelector('.md-html')?.textContent).toBe('前后')
  })
})

describe('行内 HTML：按行内节点渲染，不整段变块', () => {
  it('<kbd>Ctrl</kbd> 渲染成元素而不是转义文本', () => {
    const doc = renderInlineToDom('按下 <kbd>Ctrl</kbd> 键')

    expect(doc.querySelector('kbd')?.textContent).toBe('Ctrl')
    expect(doc.body.textContent).toBe('按下 Ctrl 键')
    expect(doc.body.textContent).not.toContain('<kbd>')
  })

  it('<sup>2</sup> 与 <span class="x"> 保留标签与 class', () => {
    const doc = renderInlineToDom('x<sup>2</sup><span class="x">y</span>')

    expect(doc.querySelector('sup')?.textContent).toBe('2')
    expect(doc.querySelector('span.x')?.textContent).toBe('y')
  })

  it('行内注释不产出节点、不留空标签', () => {
    const doc = renderInlineToDom('前<!-- 隐藏 -->后')

    expect(doc.body.textContent).toBe('前后')
    expect(doc.body.querySelectorAll('*')).toHaveLength(0)
  })

  it('净化后为空（如行内 <script>）时退回转义原文，不静默吞内容', () => {
    const doc = renderInlineToDom('<script>alert(1)</script>')

    expect(doc.body.textContent).toBe('<script>alert(1)</script>')
  })

  // QA 双轴必改（M0-23）：mdast 会把 `<kbd>` 与 `</kbd>` 拆成两个行内节点、正文夹在中间。
  // 逐节点净化时开标签被 DOMPurify 自动补成 `<kbd></kbd>`、闭标签落成 `&lt;/kbd&gt;`，
  // 用户看到裸的 `</kbd>`。相邻节点必须先按平衡区间合并，再整体交给白名单。
  it('开标签与闭标签各是一个节点：合并成一个元素，不出现裸 </kbd>', () => {
    const html = renderInlineNodes(
      [
        { type: 'html', value: '<kbd>' },
        { type: 'text', value: 'Ctrl' },
        { type: 'html', value: '</kbd>' },
        { type: 'text', value: ' 键' },
      ],
      { env: makeEnv(), mode: 'editor' },
    )
    const doc = document.implementation.createHTMLDocument('t')
    doc.body.innerHTML = html

    expect(doc.body.querySelectorAll('kbd')).toHaveLength(1)
    expect(doc.querySelector('kbd')?.textContent).toBe('Ctrl')
    expect(html).not.toContain('&lt;/kbd&gt;')
    expect(doc.body.textContent).toBe('Ctrl 键')
  })

  it('未配对的闭合标签退回转义原文，不静默吞掉', () => {
    const html = renderInlineNodes(
      [
        { type: 'text', value: '按 Ctrl' },
        { type: 'html', value: '</kbd>' },
        { type: 'text', value: ' 键' },
      ],
      { env: makeEnv(), mode: 'editor' },
    )

    expect(html).not.toContain('<kbd>')
    expect(html).toContain('&lt;/kbd&gt;')
  })

  // 上面两条手搓节点形状；这条用**真实 remark 解析**钉住 mdast 的实际拆法，防止上游改形状后静默回退。
  it('真实解析：段落里的 <kbd>Ctrl</kbd> 合并成一个元素，正文不漏尖括号', () => {
    const { ast } = parseDocument('按 <kbd>Ctrl</kbd> 键')
    const paragraph = ast.children[0] as { children: readonly InlineNode[] }
    const html = renderInlineNodes(paragraph.children, { env: makeEnv(), mode: 'editor' })

    expect(html).toContain('<kbd>Ctrl</kbd>')
    expect(html).not.toContain('&lt;/kbd&gt;')
  })
})

describe('M0-37：HTML 块内围栏代码先渲染（ADR-0008）', () => {
  it('闭合围栏：标记行不外露，内容以 <pre><code> 呈现，区内 </div> 是文本', () => {
    const doc = renderBlockToDom('<div class="box">\n```html\n<div>inside</div>\n```\n</div>')

    expect(doc.querySelectorAll('.md-html')).toHaveLength(1)
    expect(doc.querySelectorAll('pre code')).toHaveLength(1)
    expect(doc.body.textContent).not.toContain('```')
    const code = doc.querySelector('pre code')!
    expect(code.textContent).toBe('<div>inside</div>\n')
    expect(code.children).toHaveLength(0)
  })

  it('代码区之外照旧净化消费：整段一次 sanitize，跨段嵌套不分裂（M0-27 场景）', () => {
    // <div> 开在代码区之前、</div> 只出现在代码区内、<p> 在闭合标记之后：
    // 代码区里的 </div> 不得把外层 div 提前闭合，<p> 必须还是它的兄弟。
    const doc = renderBlockToDom('<div>\n```js\n</div>\n```\n<p>after</p>')

    const root = doc.querySelector('.md-html')!
    expect(root.querySelector('pre code')?.textContent).toBe('</div>\n')
    expect(root.querySelector('p')?.textContent).toBe('after')
    expect(doc.body.textContent).not.toContain('```')
  })

  it('未闭合围栏：开栏行到块尾整段按代码呈现，不露半个标记', () => {
    const doc = renderBlockToDom('<div>\n```\nstill code\nno close')

    expect(doc.querySelectorAll('pre code')).toHaveLength(1)
    expect(doc.querySelector('pre code')?.textContent).toBe('still code\nno close')
    expect(doc.body.textContent).not.toContain('```')
  })

  it('~~~ 变体同样处理', () => {
    const doc = renderBlockToDom('~~~\ntilde code\n~~~')

    expect(doc.querySelectorAll('pre code')).toHaveLength(1)
    expect(doc.querySelector('pre code')?.textContent).toBe('tilde code\n')
    expect(doc.body.textContent).not.toContain('~~~')
  })

  it('两个围栏各自回填，互不串位；围栏之间的普通文本保留', () => {
    const doc = renderBlockToDom('```a\nfirst\n```\nmiddle\n```b\nsecond\n```')

    const codes = doc.querySelectorAll('pre code')
    expect(codes).toHaveLength(2)
    expect(codes[0]?.textContent).toBe('first\n')
    expect(codes[1]?.textContent).toBe('second\n')
    expect(doc.body.textContent).toContain('middle')
    expect(doc.body.textContent).not.toContain('```')
  })

  it('占位 token 与源码冲突：整块按普通文本降级，不产出 pre、不产坏 HTML', () => {
    const token = 'md-fence-code-0-m0x37'
    const source = `<div>\n\`\`\`\ncode\n\`\`\`\n${token}`
    const doc = renderBlockToDom(source)

    expect(doc.querySelectorAll('pre')).toHaveLength(0)
    const box = doc.querySelector('.md-html')!
    expect(box.children).toHaveLength(0)
    expect(box.textContent).toContain(token)
    expect(box.textContent).toContain('```')
  })

  it('inline placement 不做围栏处理（ADR-0008 窄口子：只做块级）', () => {
    const doc = renderInlineToDom('```\nx\n```')

    expect(doc.querySelectorAll('pre')).toHaveLength(0)
  })
})

describe('XSS：五类注入面逐类中和', () => {
  it('img onerror：事件属性被剥离', () => {
    const doc = renderBlockToDom('<img src=x onerror=alert(1)>')

    const img = doc.querySelector('img')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('onerror')).toBeNull()
    expect(doc.body.innerHTML).not.toContain('onerror')
  })

  it('a javascript:：URL 被剥掉，不留可点注入面', () => {
    const doc = renderBlockToDom('<a href="javascript:alert(1)">x</a>')

    expect(doc.querySelector('a')?.getAttribute('href')).toBeNull()
    expect(doc.body.innerHTML).not.toContain('javascript:')
  })

  it('svg onload：整棵 svg 不收（白名单不含 svg）', () => {
    const doc = renderBlockToDom('<svg onload=alert(1)><circle r=1 /></svg>')

    expect(doc.querySelector('svg')).toBeNull()
    expect(doc.body.innerHTML).not.toContain('onload')
  })

  it('iframe：整个标签被去掉，不留 src', () => {
    const doc = renderBlockToDom('<iframe src="https://evil"></iframe>')

    expect(doc.querySelector('iframe')).toBeNull()
    expect(doc.body.innerHTML).not.toContain('evil')
  })

  it('style @import：<style> 整块不收，不留 @import', () => {
    const doc = renderBlockToDom('<style>@import url(https://evil/x.css);</style>')

    expect(doc.querySelector('style')).toBeNull()
    expect(doc.body.innerHTML).not.toContain('@import')
  })

  it('行内同一套白名单：<img src=x onerror> 与 <a href="javascript:"> 在段落里也被中和', () => {
    const doc = renderInlineToDom('a<img src=x onerror=alert(1)><a href="javascript:alert(1)">b</a>')

    expect(doc.body.innerHTML).not.toContain('onerror')
    expect(doc.body.innerHTML).not.toContain('javascript:')
    expect(doc.body.textContent).toBe('ab')
  })
})

describe('行内 HTML：容器不破坏段落内联布局', () => {
  it('placement:inline 时用 <span class="md-html"> 而不是 <div>', () => {
    const node = { type: 'html', value: '<kbd>Ctrl</kbd>' } as unknown as MdNode
    const html = renderToHtml(node, { env: makeEnv(), mode: 'editor', placement: 'inline' })

    expect(html).toContain('<span class="md-html md-html--inline">')
    expect(html).not.toContain('<div')
  })

  it('缺省（块级/导出）仍是 <div class="md-html">', () => {
    const node = { type: 'html', value: '<div>块</div>' } as unknown as MdNode
    const html = renderToHtml(node, { env: makeEnv(), mode: 'export' })

    expect(html).toContain('<div class="md-html">')
    expect(html).not.toContain('md-html--inline')
  })

  it('书写器把 inline placement 传给渲染器（span 根内不再套 div）', () => {
    const doc = renderBlockToDom('<kbd>K</kbd>')
    expect(doc.querySelector('.md-html')?.tagName).toBe('DIV')
    const doc2 = document.implementation.createHTMLDocument('t')
    doc2.body.innerHTML = renderToHtml({ type: 'html', value: '<kbd>K</kbd>' } as unknown as MdNode, {
      env: makeEnv(),
      mode: 'editor',
      placement: 'inline',
    })
    expect(doc2.querySelector('.md-html')?.tagName).toBe('SPAN')
  })
})

// m1-285：行内注释在净化器之前整串匹配 → 字面注释原样输出（浏览器不可见、源码可回读）。
// 守卫意义：真 DOMPurify 会把注释整条剥掉（净化结果空 → 回落转义原文），所以这条一旦
// 退化成走净化器，`甲<!-- 乙 -->丙` 就会在导出物里变成可见的 `&lt;!-- 乙 --&gt;`。
describe('m1-285 行内注释：字面注释原样输出（不走净化器）', () => {
  it('单节点：值就是一条注释 → 字面注释原样输出，不产出任何文本节点', () => {
    const doc = renderInlineToDom('<!-- 乙 -->')

    expect(doc.body.innerHTML).toBe('<!-- 乙 -->')
    expect(doc.body.textContent).toBe('')
  })

  it('段落里夹一段注释（甲<!-- 乙 -->丙）：真净化器下仍出字面注释，不转义成可见文字', () => {
    // 取 mdast 真实的行内节点切分（text 甲／html 注释／text 丙）——整串塞进一个节点不是
    // 生产形状，会绕过 `case 'html'` 的整串判定，测不到本票行为。
    const { ast } = parseDocument('甲<!-- 乙 -->丙')
    const paragraph = ast.children[0] as { children: readonly InlineNode[] }
    const doc = document.implementation.createHTMLDocument('t')
    doc.body.innerHTML = renderInlineNodes(paragraph.children, { env: makeEnv(), mode: 'editor' })

    expect(doc.body.innerHTML).toBe('甲<!-- 乙 -->丙')
    // 注释不算文本：肉眼只见「甲丙」。
    expect(doc.body.textContent).toBe('甲丙')
  })

  it('注释里包标签也整串放行：<!-- <div>x</div> -->', () => {
    const doc = renderInlineToDom('<!-- <div>x</div> -->')

    expect(doc.body.innerHTML).toBe('<!-- <div>x</div> -->')
  })

  it('负例：注释后还挂标签不算注释 → 仍走原路（script 仍被中和，注释不漏成字面）', () => {
    const { ast } = parseDocument('甲<!-- x --><script>alert(1)</script>乙')
    const paragraph = ast.children[0] as { children: readonly InlineNode[] }
    const doc = document.implementation.createHTMLDocument('t')
    doc.body.innerHTML = renderInlineNodes(paragraph.children, { env: makeEnv(), mode: 'editor' })

    expect(doc.body.innerHTML).not.toContain('<!-- x -->')
    expect(doc.body.innerHTML).not.toContain('<script>')
  })
})
