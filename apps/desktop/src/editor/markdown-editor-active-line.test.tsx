// @vitest-environment jsdom
/**
 * M1-261 产品接线回归：**设置里的「光标所在行显示淡底色」真的接到了编辑器装饰上**。
 *
 * 装饰语义本身在 Core 的 `active-line-highlight.test.ts`（7 条，走真实 `view.dispatch`）；
 * 这里只钉 Host 的接线事实，装真装配组件（不复制 `extensionsOf`，复制品测不出「开关没接」）：
 * ① 不传＝开（设置默认值是 `true`，票面定案）——挂载即恰好 1 条 `.cm-activeLine`；
 * ② 传 `false`＝零类（关态 reconfigure 成 Core 的共享空常量，ViewPlugin 整个卸载）；
 * ③ 开态下切标签：新标签的 `EditorState` 也是开的（切回旧标签仍在）——`EditorState`
 *    每标签一份，只在挂载时按初值装一次会让切标签后静默丢装饰；
 * ④ M1-7 `reloadDocument` 重建 state 后仍按当前设置开/关；
 * ⑤ 运行中把 prop 从关切到开：只派发 effect，装饰立刻回来（不需要重建 state）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（同专注模式测试）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = '# 标题\n\n第一段。\n\n第二段。\n'

describe('M1-261 产品接线：光标行淡底色（settings → 编辑器装饰）', () => {
  let root: Root
  let container: HTMLDivElement
  let view: EditorView
  let handle: { current: MarkdownEditorHandle | null }

  beforeEach(() => {
    document.body.innerHTML = ''
    root = undefined as unknown as Root
    container = undefined as unknown as HTMLDivElement
    handle = undefined as unknown as { current: MarkdownEditorHandle | null }
  })

  afterEach(async () => {
    await act(async () => {
      root?.unmount()
    })
    container?.remove()
    vi.restoreAllMocks()
  })

  /** `undefined` ＝不传这个 prop（验「不传＝开」）。 */
  async function render(on: boolean | undefined, docKey = 'm1-261', value = DOC): Promise<void> {
    container ??= document.createElement('div')
    if (!container.isConnected) document.body.appendChild(container)
    root ??= createRoot(container)
    handle ??= { current: null }
    await act(async () => {
      root.render(
        <MarkdownEditor
          ref={handle}
          docKey={docKey}
          value={value}
          onChange={() => {}}
          activeLineHighlight={on}
        />,
      )
    })
    const current = handle.current?.getView()
    if (!current) throw new Error('产品 view 未挂载（getView() 为 null）')
    view = current
  }

  /** 当前带淡底色的行（顺序即文档顺序）。 */
  function activeLines(): string[] {
    return Array.from(view.dom.querySelectorAll('.cm-activeLine'), (line) => line.textContent ?? '')
  }

  it('不传 prop＝开：挂载即恰好 1 行带类，且是光标所在行', async () => {
    await render(undefined)
    const lines = activeLines()
    expect(lines).toHaveLength(1)
    // 光标初始在文档首行＝标题行（按 DOM 顺序第一行对位，不按文本找）。
    const first = view.dom.querySelector('.cm-line')
    expect(first?.classList.contains('cm-activeLine')).toBe(true)
  })

  it('显式传 true＝开，显式传 false＝零类（关态不残留）', async () => {
    await render(true)
    expect(activeLines()).toHaveLength(1)
    await render(false)
    expect(activeLines()).toEqual([])
  })

  it('关态挂载＝零类（不悄悄开）', async () => {
    await render(false)
    expect(activeLines()).toEqual([])
  })

  it('开态下切标签：新标签的 state 也带类，切回旧标签仍在', async () => {
    await render(true)
    await render(true, '另一个标签')
    expect(activeLines()).toHaveLength(1)
    await render(true)
    expect(activeLines()).toHaveLength(1)
  })

  it('开态下重载同一文档（M1-7）：重建 state 后仍带类', async () => {
    await render(true)
    await act(async () => {
      handle.current?.reloadDocument('m1-261', DOC)
    })
    expect(activeLines()).toHaveLength(1)
  })

  it('关态下重载同一文档：重建 state 后仍零类（补派发按当前设置，不回到初值）', async () => {
    await render(false)
    await act(async () => {
      handle.current?.reloadDocument('m1-261', DOC)
    })
    expect(activeLines()).toEqual([])
  })

  it('运行中把 prop 从关切到开：装饰立刻回来（只派发 effect）', async () => {
    await render(false)
    expect(activeLines()).toEqual([])
    await render(true)
    expect(activeLines()).toHaveLength(1)
  })
})
