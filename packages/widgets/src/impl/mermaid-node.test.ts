// @vitest-environment node
/**
 * 没有 DOM 时的默认净化必须是**抛错**，不是原样放行（QA M0-4 顺手项 3）。
 *
 * 这条单独一个文件，因为它需要真的没有 `window`：jsdom 环境里全局对象一直在，
 * 用 stub 抹掉会污染同文件其它用例。fail-open 的后果是「忘了在渲染层调用」
 * 变成静默不净化，而 mermaid SVG 是唯一被直接塞进 DOM 的产物。
 */
import { describe, expect, it } from 'vitest'
import { createMermaidRenderer } from './mermaid'

describe('impl: Mermaid 适配器（无 DOM）', () => {
  it('没有 window 时拒绝渲染，而不是返回未净化的 svg', async () => {
    const renderer = createMermaidRenderer({
      loader: async () => ({
        initialize: () => {},
        render: async () => ({ svg: '<svg onload="alert(1)"/>' }),
      }),
    })

    await expect(renderer.render('a', 'k')).rejects.toThrow(/需要 window/)
  })
})
