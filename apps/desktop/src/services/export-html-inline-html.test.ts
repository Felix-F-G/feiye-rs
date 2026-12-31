// @vitest-environment jsdom
/**
 * m1-286 第三条腿：导出真链路把行内 HTML 交给**编辑期同一份**净化器（#W537）。
 *
 * 守的是 1.7.1 那类「编辑期真、导出期转义」的假同构：Core/Widgets 侧已把行内 HTML 改走
 * `env.sanitize`，生产侧却一直没注入净化器 → 缺省 `DROP_HTML_BLOCK` 把 `<u>乙</u>` 转义成
 * `&lt;u&gt;`。这里**不手搓 options**，经 `createHtmlExporter`（生产装配）跑真 `exportHtml`，
 * 钉三件事：
 * ① 行内 `甲<u>乙</u>丙` 出真 `<u>乙</u>`、产物里没有 `&lt;u&gt;`；
 * ② 同一份加块级 `<div>` 仍落 `md-html-source` ＋**恰一条** `HTML_BLOCK_DROPPED`，产物里
 *    没有 `onclick`／`data-md-action` 之类活属性（注入净化器打不开块级，这是票面口径）；
 * ③ `editorSanitize()` 两次调用全等 `===`（导出拿的就是编辑期那一份，不是同参又建一份）。
 */
import { describe, expect, it } from 'vitest'

import { editorSanitize } from '../editor/widget-registry'
import { createHtmlExporter } from './export-html'

/** 块级 DROP 的那条 warning 原文（packages/export/src/walk.ts 的 message）。 */
const HTML_BLOCK_DROPPED = 'HTML 块不参与导出渲染（只做行内 HTML），已降级为源码文本'

/** 真链路：生产装配 `createHtmlExporter` → 动态 import → `exportHtml`，捞出落盘 HTML。 */
async function exportThroughProducer(markdown: string): Promise<{
  readonly html: string
  readonly warnings: readonly string[]
}> {
  let landed = ''
  const exporter = createHtmlExporter({
    sink: async (name, html) => {
      landed = html
      return { name, mode: 'saved' }
    },
  })
  const outcome = await exporter({ markdown, docName: '笔记.md', theme: 'light' })
  if (outcome.kind !== 'saved') throw new Error(`导出没走到 saved：${JSON.stringify(outcome)}`)
  return { html: landed, warnings: outcome.warnings }
}

describe('m1-286 行内 HTML：导出与编辑期同一份净化器（真链路）', () => {
  it('① 行内 <u> 出真 <u>乙</u>，不再是 &lt;u&gt;', async () => {
    const { html, warnings } = await exportThroughProducer('甲<u>乙</u>丙')

    expect(html).toContain('<u>乙</u>')
    expect(html).not.toContain('&lt;u&gt;')
    expect(warnings).toEqual([])
  })

  it('R7-6 2.1.1：选区字体 span 的 font-family 经同一净化器保留在导出 HTML 里', async () => {
    const { html, warnings } = await exportThroughProducer(
      `前<span style="font-family: 'Microsoft YaHei'">选中文字</span>后`,
    )
    expect(html).toContain(`<span style="font-family: 'Microsoft YaHei'">选中文字</span>`)
    expect(warnings).toEqual([])
    // 危险值仍被剥：font-family: url(...) 整条丢，不留 url(。
    const evil = await exportThroughProducer(
      `前<span style="font-family: url(https://x/y.woff)">x</span>后`,
    )
    expect(evil.html).not.toContain('url(')
  })

  it('② 同一份的块级 <div>：md-html-source ＋ 恰一条 HTML_BLOCK_DROPPED，无活属性', async () => {
    const { html, warnings } = await exportThroughProducer(
      '甲<u>乙</u>丙\n\n<div onclick="alert(1)" data-md-action="evil()">x</div>',
    )

    // 行内那一半照旧是真 HTML（块级 DROP 不许把行内一起带下水）。
    expect(html).toContain('<u>乙</u>')
    // 块级：降级成源码文本块，且只报一条。
    expect(html).toContain('md-html-source')
    expect(warnings).toEqual([HTML_BLOCK_DROPPED])
    // 没有活属性漏进产物：按 DOM 判，不按字符串判——块级源码降级后正文里当然还有
    // `onclick="alert(1)"` 这些**字面文字**（在 `<pre class="md-html-source">` 里，已转义）。
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect([...doc.querySelectorAll('[onclick], [data-md-action]')]).toEqual([])
    expect(doc.querySelector('u')?.textContent).toBe('乙')
    expect(doc.querySelector('.md-html-source')?.textContent).toContain('onclick="alert(1)"')
  })

  it('③ 同一实例：editorSanitize() 两次全等（导出不是同参再建一份）', () => {
    const first = editorSanitize()

    expect(editorSanitize()).toBe(first)
    expect(typeof first).toBe('function')
  })
})
