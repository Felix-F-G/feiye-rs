// @vitest-environment jsdom
/**
 * M1-143 验收项：**`reloadDocument` 后视口回到顶部（`scrollTop≈0`）**。
 *
 * 背景（Chief 2026-11-21 UTC 裁定）：M1-143 把「切回标签恢复落点」改成锚点＋收敛循环，
 * 恢复路径挂在 `docKey` effect 上；`reloadDocument` 是命令式同步入口、不经 effect，
 * 语义**保持回顶部**——reload 是新内容，旧位置没有意义。
 *
 * 这条回归的必要性：`setState` 复用同一个 `scrollDOM`，不显式写就会**继承重载前的
 * 位置**。jsdom 没有布局（`scrollHeight`/`clientHeight` 恒 0），所以像素回退分支算出来
 * 也是 0——用「先手工置非零、再看 reload 后是否为 0」才能把「显式写了 0」与
 * 「根本没写、继承旧值」区分开（后者会留在 5000）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（同 multiselect / 专注模式测试）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = '# 标题\n\n第一段。\n\n第二段。\n'
const RELOADED = '# 新标题\n\n重载后的正文。\n'

describe('M1-143 验收：reloadDocument 后视口回顶部', () => {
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

  async function render(docKey = 'm1-143-reload', value = DOC): Promise<void> {
    container ??= document.createElement('div')
    if (!container.isConnected) document.body.appendChild(container)
    root ??= createRoot(container)
    handle ??= { current: null }
    await act(async () => {
      root.render(
        <MarkdownEditor ref={handle} docKey={docKey} value={value} onChange={() => {}} />,
      )
    })
    const current = handle.current?.getView()
    if (!current) throw new Error('产品 view 未挂载（getView() 为 null）')
    view = current
  }

  function scroller(): HTMLElement {
    return view.scrollDOM
  }

  /** 模拟「用户在文档深处」：手工写一个远离顶部的位置（jsdom 里就是普通属性）。 */
  function scrollDeep(): void {
    scroller().scrollTop = 5000
    scroller().scrollLeft = 12
  }

  it('reload 把 scrollTop 与 scrollLeft 一起归零（不继承重载前位置）', async () => {
    await render()
    scrollDeep()
    expect(scroller().scrollTop).toBe(5000) // 前置：装置真的置上了

    await act(async () => {
      handle.current?.reloadDocument('m1-143-reload', RELOADED)
    })

    expect(scroller().scrollTop).toBe(0)
    expect(scroller().scrollLeft).toBe(0)
  })

  it('reload 真的换了内容（state 重建，读回新文本）', async () => {
    await render()
    scrollDeep()

    await act(async () => {
      handle.current?.reloadDocument('m1-143-reload', RELOADED)
    })

    expect(handle.current?.getText()).toContain('重载后的正文。')
    expect(handle.current?.getText()).not.toContain('第二段。')
    expect(view.state.doc.length).toBe(RELOADED.length)
  })

  it('连续 reload 仍回顶部（第二次不捡第一次之后的残留位置）', async () => {
    await render()
    scrollDeep()
    await act(async () => {
      handle.current?.reloadDocument('m1-143-reload', RELOADED)
    })
    // 第二次之前再挪走一次，确认归零不是「本来就在 0」
    scroller().scrollTop = 320
    expect(scroller().scrollTop).toBe(320)

    await act(async () => {
      handle.current?.reloadDocument('m1-143-reload', '# 又一份\n\n内容。\n')
    })

    expect(scroller().scrollTop).toBe(0)
    expect(handle.current?.getText()).toContain('又一份')
  })
})
