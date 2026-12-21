/**
 * M1-272：命令栏「查找替换」入口＝打开 FindPanel 并**直进替换档**。
 *
 * 用假 view（只记录 dispatch／focus）在 node 环境验：不给 view 时是 no-op，
 * 给了 view 时派发的效果必须是 `{ open: true, mode: 'replace' }`——这条就是
 * 票面写死的依据（替换框与两个替换钮只在 replace 档渲染）。真面板与 DOM 由
 * e2e 腿（`find.spec.ts` 同装置）覆盖，这里不碰 UI。
 */
import type { EditorView } from '@codemirror/view'
import { describe, expect, it, vi } from 'vitest'

import { openFindReplace } from './find-entry'

/** dispatch 的 `effects` 在 CM6 里允许「单个 effect」或「effect 数组」，统一成数组看。 */
function effectsOf(spec: { effects: unknown }): Array<{ value: unknown }> {
  return (Array.isArray(spec.effects) ? spec.effects : [spec.effects]) as Array<{
    value: unknown
  }>
}

function fakeView(): { view: EditorView; dispatch: ReturnType<typeof vi.fn> } {
  const dispatch = vi.fn()
  return { view: { dispatch } as unknown as EditorView, dispatch }
}

describe('M1-272 栏上「查找替换」入口', () => {
  it('无活动文档（view=null）→ no-op，不抛', () => {
    expect(() => openFindReplace(null)).not.toThrow()
  })

  it('点入口＝openFind(..., "replace")：派发 { open: true, mode: "replace" }', () => {
    const { view, dispatch } = fakeView()
    openFindReplace(view)
    expect(dispatch).toHaveBeenCalledTimes(1)
    const effects = effectsOf(dispatch.mock.calls[0]?.[0] as { effects: unknown })
    expect(effects).toHaveLength(1)
    expect(effects[0]?.value).toEqual({ open: true, mode: 'replace' })
  })

  it('不是 "find" 档：反向守卫，改回默认档即红（那样点了看不到替换框）', () => {
    const { view, dispatch } = fakeView()
    openFindReplace(view)
    const effects = effectsOf(dispatch.mock.calls[0]?.[0] as { effects: unknown })
    expect(effects[0]?.value).not.toEqual({ open: true, mode: 'find' })
  })
})
