// @vitest-environment jsdom
/**
 * D-063（Chief 2026-11-28 定向窗裁定）:显式锚点跳转必须压过 M1-143 的视口恢复收敛循环。
 *
 * 机理（同一窗的红②机读读数支撑）：切回「已开、非激活、不脏」的标签时
 * `applyScrollRestore` 先同步派发一次旧落点、随后按自持 rAF 每帧校验，`>1px` 就重派。
 * 带锚打开这一支的锚点跳转正好落在校验窗里——循环把这一跳判成「偏移」，下一帧按锚点快照
 * （切走时的旧落点）重派，视口被拉回文首。修法:显式跳转（`revealBlock`）派发前先
 * `cancel()` 在役的恢复 handle——用户点了「跳到这一节」，旧落点的恢复目标已不存在。
 *
 * jsdom 没有布局（`scrollHeight`/`clientHeight` 恒 0、`rect` 全零），滚动位不会真被写动，
 * 所以这里不用「视口最后在哪」当判据（那样在 jsdom 里恒绿），而是用 engine 自己回显的
 * 计数器（`writes` / `frames` / `stopReason`）证明「取消之后循环一帧都没再跑」。
 * rAF 用受控队列替身:手动 flush 才推进，读数可复现、不靠时序余量。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（同 reload-scroll / multiselect 测试）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC_A = '# A 文档顶部\n\n第一段。\n\n第二段。\n\n## 目标小节：终点\n\n第三段。\n'
const DOC_B = '# B 文档\n\n另一篇。\n'

/** 受控 rAF:CM6 的 requestMeasure 与恢复循环都排进同一个队列，flush 一次＝过一帧。 */
const pendingFrames: FrameRequestCallback[] = []

function flushFrame(): void {
  const batch = pendingFrames.splice(0, pendingFrames.length)
  for (const callback of batch) callback(performance.now())
}

describe('D-063:锚点跳转取消在役的恢复收敛循环', () => {
  let root: Root
  let container: HTMLDivElement
  let view: EditorView
  let handle: { current: MarkdownEditorHandle | null }

  beforeEach(() => {
    document.body.innerHTML = ''
    pendingFrames.length = 0
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback): number => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', (): void => {})
    root = undefined as unknown as Root
    container = undefined as unknown as HTMLDivElement
    handle = undefined as unknown as { current: MarkdownEditorHandle | null }
  })

  afterEach(async () => {
    await act(async () => {
      root?.unmount()
    })
    container?.remove()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  async function render(docKey: string, value: string): Promise<void> {
    container ??= document.createElement('div')
    if (!container.isConnected) document.body.appendChild(container)
    root ??= createRoot(container)
    handle ??= { current: null }
    await act(async () => {
      root.render(<MarkdownEditor ref={handle} docKey={docKey} value={value} onChange={() => {}} />)
    })
    const current = handle.current?.getView()
    if (!current) throw new Error('产品 view 未挂载（getView() 为 null）')
    view = current
  }

  /** 切到 B 再切回 A:A 变成「已开、非激活、不脏」的命中腿 → 起恢复收敛循环。 */
  async function switchAwayAndBack(): Promise<void> {
    await render('doc-a', DOC_A)
    // 切走那一刻视口在文档深处（jsdom 里 scrollTop 是普通可写属性）
    view.scrollDOM.scrollTop = 400
    await render('doc-b', DOC_B)
    await render('doc-a', DOC_A)
  }

  it('revealBlock 之后在役循环一帧都不再跑（counters 冻结，不发生重派）', async () => {
    await switchAwayAndBack()

    const counters = handle.current?.getScrollRestoreCounters()
    expect(counters, '命中腿必须起过恢复循环（否则本用例没测到抢写面）').not.toBeNull()
    // 前置：入口那笔同步派发已在册；还没 flush 过任何一帧。
    expect(counters?.writes, '恢复循环入口必须派发过一笔').toBeGreaterThan(0)
    expect(counters?.frames, '前置：还没过帧').toBe(0)

    await act(async () => {
      expect(handle.current?.revealBlock(0), '锚点跳转必须派发成功').toBe(true)
    })
    const writesAtJump = counters?.writes

    // 取消之后再过 5 帧：没有取消时循环每帧都会 `frames += 1`（误差 >1px 还会再派发）。
    await act(async () => {
      for (let index = 0; index < 5; index += 1) flushFrame()
    })

    expect(counters?.frames, '显式跳转之后循环不许再跑帧（旧落点的恢复目标已不存在）').toBe(0)
    expect(counters?.writes, '显式跳转之后不许再重派（重派即把视口拉回旧落点）').toBe(writesAtJump)
  })

  it('对照腿：没有在役恢复时 revealBlock 照常可用、不硬造循环', async () => {
    await render('doc-a', DOC_A)
    expect(handle.current?.getScrollRestoreCounters(), '新建腿不挂锚点恢复').toBeNull()

    await act(async () => {
      expect(handle.current?.revealBlock(0)).toBe(true)
    })
    await act(async () => {
      flushFrame()
    })
    expect(handle.current?.getScrollRestoreCounters(), '取消腿不许顺手起一个循环').toBeNull()
  })

  // m1-235（防御性收口）：`goToBlock` 与 `revealBlock` 同型——大纲点击也是用户点名要的落点，
  // 派发前同样要先弃权在役的恢复收敛循环。**这不是修一个已证实的缺陷**：真机从未复现
  // 「大纲点击被旧落点拉回」，这组用例钉的是「同型动作已在位」，防日后有人只删那两行。
  it('goToBlock 之后在役循环一帧都不再跑（同型取消动作在位）', async () => {
    await switchAwayAndBack()

    const counters = handle.current?.getScrollRestoreCounters()
    expect(counters, '命中腿必须起过恢复循环（否则本用例没测到抢写面）').not.toBeNull()
    expect(counters?.writes, '恢复循环入口必须派发过一笔').toBeGreaterThan(0)
    expect(counters?.frames, '前置：还没过帧').toBe(0)

    await act(async () => {
      expect(handle.current?.goToBlock(0), '大纲跳转必须派发成功').toBe(true)
    })
    const writesAtJump = counters?.writes

    await act(async () => {
      for (let index = 0; index < 5; index += 1) flushFrame()
    })

    expect(counters?.frames, 'goToBlock 之后循环不许再跑帧（旧落点的恢复目标已不存在）').toBe(0)
    expect(counters?.writes, 'goToBlock 之后不许再重派（重派即把视口拉回旧落点）').toBe(writesAtJump)
  })

  it('对照腿：没有在役恢复时 goToBlock 照常可用、不硬造循环', async () => {
    await render('doc-a', DOC_A)
    expect(handle.current?.getScrollRestoreCounters(), '新建腿不挂锚点恢复').toBeNull()

    await act(async () => {
      expect(handle.current?.goToBlock(0)).toBe(true)
    })
    await act(async () => {
      flushFrame()
    })
    expect(handle.current?.getScrollRestoreCounters(), '取消腿不许顺手起一个循环').toBeNull()
  })
})
