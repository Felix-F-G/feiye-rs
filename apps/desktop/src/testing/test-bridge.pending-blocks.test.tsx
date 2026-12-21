// @vitest-environment jsdom
/**
 * M1-125 在途块读口桥（`getPendingBlocks`）单测。
 *
 * 背景（QA 判据 v1.4 §1 第 4 条「在途面覆盖闭合」）：新门要求
 * `pending ∪ 已建 == [0, blockStarts.length)` 且互不相交，而 `pendingBlocks` 原先
 * 只经 `PreviewOptions.testHooks` 暴露、apps 侧没接——探针机读不到，三轮全 invalid。
 * 本票补的读口链路有三段，本文件逐段锁：
 * ① `MarkdownEditor` 把 `testHooks` 塞进 `PreviewOptions`（挂载即回调，能拿到
 *    `pendingBlocksOf`）；
 * ② 桥工厂吃「最新那份 hook」＋`getView`，返回展开成普通对象的数组；
 * ③ 任何一环缺失都返回 **null**，不顶替空数组——null 是装置信号，探针判 invalid。
 *
 * 数据面的真值不在这里：`pendingBlocksOf` 的语义归 editor-core（`state.field(...)
 * ?.pendingBlocks`）。本文件只钉「透传形状与空态」，不假装测排空时机。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from '@renderer/editor/MarkdownEditor'
import type { PreviewOptions } from '@md-studio/editor-core'
import {
  createPendingBlocksBridge,
  isE2E,
  type MdStudioTestBridge,
} from './test-bridge'

// jsdom 无布局：CM6 建 view 需要（viewport 桥测试同款 stub）
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

type OneWayAssignable<A, B> = [A] extends [B] ? true : false

const DOC = '# 标题\n\n第一段。\n\n第二段更长的文本。\n'

type TestHooks = NonNullable<PreviewOptions['testHooks']>
type PendingBlocksOf = Parameters<TestHooks>[0]['pendingBlocksOf']

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  container?.remove()
  root = null
  container = null
  history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

async function mountEditor(
  testHooks?: PreviewOptions['testHooks'],
): Promise<MarkdownEditorHandle> {
  if (!container) {
    container = document.createElement('div')
    document.body.appendChild(container)
  }
  root ??= createRoot(container)
  const handle: { current: MarkdownEditorHandle | null } = { current: null }
  await act(async () => {
    root?.render(
      <MarkdownEditor
        ref={handle}
        docKey="m1-125-pending"
        value={DOC}
        onChange={() => {}}
        testHooks={testHooks}
      />,
    )
  })
  if (!handle.current) throw new Error('编辑器未挂载（handle 为 null）')
  return handle.current
}

describe('在途块桥结构钉', () => {
  it('工厂返回值单向可赋值给桥面（只新增，不碰既有方法）', () => {
    const pin: OneWayAssignable<
      ReturnType<typeof createPendingBlocksBridge>,
      Pick<MdStudioTestBridge, 'getPendingBlocks'>
    > = true
    expect(pin).toBe(true)
  })
})

describe('testHooks 透传（MarkdownEditor → PreviewOptions）', () => {
  it('挂载即回调一次，且能拿到 pendingBlocksOf；桥据此返回普通对象数组', async () => {
    let captured: PendingBlocksOf | null = null
    const handle = await mountEditor((hooks) => {
      captured = hooks.pendingBlocksOf
    })
    // 经函数边界读一次：TS 的控制流分析不跨回调，直接读会把 captured 收窄成初始值 null
    const readCaptured = (): PendingBlocksOf | null => captured
    const pendingBlocksOf = readCaptured()
    expect(pendingBlocksOf).not.toBeNull()
    if (pendingBlocksOf === null) {
      throw new Error('testHooks 未在挂载时回调，或未提供 pendingBlocksOf')
    }

    const view = handle.getView()
    expect(view).not.toBeNull()
    if (!view) throw new Error('view 未挂载')
    const bridge = createPendingBlocksBridge({
      getView: () => handle.getView(),
      getPendingBlocksOf: readCaptured,
    })
    const pending = bridge.getPendingBlocks()
    // 有 hook、有 view ⇒ 必须是数组（空数组也算有效读数；null 只留给「没装上缝」）
    expect(Array.isArray(pending)).toBe(true)

    // 桥不派生：读数必须与直接调 hook 的结果逐项相等
    const direct = pendingBlocksOf(view.state)
    const expected = direct === null ? null : direct.map(({ from, to }) => ({ from, to }))
    expect(pending).toEqual(expected)
  })

  it('不传 testHooks（产品路径）时桥返回 null，不顶替空数组', async () => {
    const handle = await mountEditor(undefined)
    const bridge = createPendingBlocksBridge({
      getView: () => handle.getView(),
      getPendingBlocksOf: () => null,
    })
    expect(bridge.getPendingBlocks()).toBeNull()
  })
})

describe('空态与只读', () => {
  it('编辑器未就绪（getView 为 null）返回 null', () => {
    const bridge = createPendingBlocksBridge({
      getView: () => null,
      getPendingBlocksOf: () => (() => []),
    })
    expect(bridge.getPendingBlocks()).toBeNull()
  })

  it('读数可 JSON 往返（探针经 Playwright 序列化带走），且不改 editor state', async () => {
    let captured: PendingBlocksOf | null = null
    const handle = await mountEditor((hooks) => {
      captured = hooks.pendingBlocksOf
    })
    const view = handle.getView()
    if (!view) throw new Error('view 未挂载')
    const beforeDoc = view.state.doc.toString()
    const dispatchSpy = vi.spyOn(view, 'dispatch')
    const measureSpy = vi.spyOn(view, 'requestMeasure')

    const bridge = createPendingBlocksBridge({
      getView: () => handle.getView(),
      getPendingBlocksOf: () => captured,
    })
    const first = bridge.getPendingBlocks()
    const second = bridge.getPendingBlocks()

    expect(dispatchSpy).not.toHaveBeenCalled()
    expect(measureSpy).not.toHaveBeenCalled()
    expect(view.state.doc.toString()).toBe(beforeDoc)
    // 每次给新数组：探针改它不污染产品侧 pending 集合
    expect(first).not.toBe(second)
    expect(JSON.parse(JSON.stringify(first))).toEqual(first)
  })
})

describe('挂载门（仅 ?e2e=1）', () => {
  it('默认无 ?e2e=1 时 isE2E() 为 false', () => {
    expect(isE2E()).toBe(false)
  })
})
