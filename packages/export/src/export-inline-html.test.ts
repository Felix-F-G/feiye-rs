// @vitest-environment jsdom
/**
 * M1-286「行内 A」同构门：同一段行内 HTML，编辑期渲染与导出行内渲染必须同形。
 *
 * 为什么单独一个文件：这里要用**真实 DOMPurify + jsdom** 复现编辑期的净化器 profile
 * （编辑期单源＝`apps/desktop/src/renderer/src/editor/widget-registry.ts:37` 的
 * `createSanitizer(window, { allowInlineStyle: true })`），而 `export.test.ts` 其余用例
 * 是 node 环境、不碰 DOM。导出侧不得自造第二套 profile——本门用编辑期同参构造的净化器
 * 喂导出，逐字比对两边产物。
 */
import { parseDocument } from '@md-studio/markdown-core'
import type { MdNode } from '@md-studio/markdown-core'
import { tokensFor } from '@md-studio/themes'
import { createSanitizer } from '@md-studio/widgets/impl'
import { renderToHtml, type WidgetEnv } from '@md-studio/widgets/render'
import { describe, expect, it } from 'vitest'
import {
  composeHtml,
  renderDocument,
  type ExportRenderOptions,
  type ResolvedTheme,
} from './index'

const lightTheme: ResolvedTheme = {
  id: 'light',
  mode: 'light',
  tokens: tokensFor('light'),
}

/** 编辑期渲染环境：字段与 `widget-registry.ts` 的注册表同形，只替换注入的净化器。 */
function makeEnv(sanitize: WidgetEnv['sanitize']): WidgetEnv {
  return {
    theme: lightTheme,
    math: { renderToString: () => '' },
    diagram: { render: async () => '' },
    sanitize,
    cache: { get: () => undefined, set: () => {}, clear: () => {} },
    settings: {},
    resolveAsset: (src) => `md-asset://doc/${src}`,
    baseUrl: 'C:\\docs',
  } as WidgetEnv
}

const INLINE_FRAGMENT = '<span style="color:red">红</span><br class="x">'

describe('M1-286 行内 A 同构门：编辑期与导出行内同一 profile、同一产物', () => {
  it('含 style="color:red" 与带属性 <br class="x"> 的行内 HTML：编辑期与导出行内同形', async () => {
    // 编辑期 profile 单源（widget-registry.ts:37）同参构造：allowInlineStyle 必须开，
    // 否则 style 被剥、导出与编辑期就是 1.7.1 那种「假同构」。
    const sanitize = createSanitizer(window as never, { allowInlineStyle: true })

    // 编辑期：行内 html 节点走 placement:inline 的字符串渲染（instance.ts 的 innerHTML 前一步）。
    const editorHtml = renderToHtml(
      { type: 'html', value: INLINE_FRAGMENT } as unknown as MdNode,
      { env: makeEnv(sanitize), mode: 'editor', placement: 'inline' },
    )
    const editorInner = editorHtml
      .replace(/^<span class="md-html md-html--inline">/, '')
      .replace(/<\/span>$/, '')

    // 导出：同一段行内 HTML 夹在段落里走 exportHtml 的默认装配（注入编辑期同一份净化器）。
    const doc = await renderDocument(parseDocument(`甲${INLINE_FRAGMENT}乙\n`).ast, {
      theme: lightTheme,
      docPath: 'C:\\docs\\demo.md',
      math: { renderToString: () => '' },
      sanitize,
    } as ExportRenderOptions)
    const html = composeHtml(doc, 'light')

    const paragraph = /<p>甲([\s\S]*?)乙<\/p>/.exec(html)
    expect(paragraph).not.toBeNull()
    // 逐字同形：style 保留、带属性 <br class="x"> 保留，且不出现任何转义尖括号。
    expect(paragraph?.[1]).toBe(editorInner)
    expect(editorInner).toContain('<span style="color:red">红</span>')
    expect(editorInner).toContain('<br class="x">')
    expect(editorInner).not.toContain('&lt;')
  })
})
