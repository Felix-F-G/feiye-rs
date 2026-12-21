import { history, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { createDocumentSessions, type StateHost } from './document-sessions'

/** 假的 view：只提供切换标签真正用到的那两个成员。 */
function fakeHost(initial: EditorState): StateHost & { state: EditorState } {
  return {
    state: initial,
    setState(next: EditorState): void {
      this.state = next
    },
  } as StateHost & { state: EditorState }
}

const sessions = (): ReturnType<typeof createDocumentSessions> =>
  createDocumentSessions(() => [history()])

/** 模拟用户输入：返回替换全文后的事务结果 state。 */
function type(state: EditorState, text: string): EditorState {
  const update = state.update({
    changes: { from: 0, to: state.doc.length, insert: text },
    userEvent: 'input.type',
  })
  return update.state
}

/**
 * CM6 的 undo 是 view command，但它只碰 `state` / `dispatch` 两个成员，
 * 所以可以给个鸭子类型的 target 在纯 state 层测撤销（不需要 DOM）。
 */
function undoState(state: EditorState): EditorState | null {
  const sink: { next: EditorState | null } = { next: null }
  const applied = undo({
    state,
    dispatch(transaction: { state: EditorState }): void {
      sink.next = transaction.state
    },
  } as unknown as EditorView)
  return applied ? sink.next : null
}

describe('createDocumentSessions', () => {
  it('每个标签一个独立 EditorState，同一 key 返回同一个对象', () => {
    const docs = sessions()
    const a = docs.stateOf('a', 'AAA')
    const b = docs.stateOf('b', 'BBB')

    expect(a).not.toBe(b)
    expect(a.doc.toString()).toBe('AAA')
    expect(b.doc.toString()).toBe('BBB')
    expect(docs.stateOf('a', 'ignored')).toBe(a)
  })

  it('两个标签各自 undo，只影响自己', () => {
    const docs = sessions()
    const a = type(docs.stateOf('a', 'AAA'), 'AA-edited')
    const b = type(docs.stateOf('b', 'BBB'), 'BB-edited')

    const aUndone = undoState(a)
    expect(aUndone?.doc.toString()).toBe('AAA')

    // B 一点没动
    expect(b.doc.toString()).toBe('BB-edited')
    expect(undoState(b)?.doc.toString()).toBe('BBB')
  })

  it('B 的撤销栈是空的，不会吞掉 A 的编辑', () => {
    const docs = sessions()
    const a = type(docs.stateOf('a', 'A0'), 'A1')
    const b = docs.stateOf('b', 'B0')

    expect(undoState(b)).toBeNull()
    expect(a.doc.toString()).toBe('A1')
    expect(undoState(a)?.doc.toString()).toBe('A0')
  })

  it('切换标签保留各自的光标与撤销栈，切回不丢历史', () => {
    const docs = sessions()
    const host = fakeHost(docs.stateOf('a', 'AAA'))
    docs.switchTo(host, 'a', 'AAA')

    // A：改一次，光标放到 1
    host.state = type(host.state, 'AAA-edited')
    host.state = host.state.update({ selection: { anchor: 1 } }).state

    docs.switchTo(host, 'b', 'BBB')
    expect(host.state.doc.toString()).toBe('BBB')
    expect(docs.activeKey()).toBe('b')
    host.state = host.state.update({ selection: { anchor: 3 } }).state

    // 切回 A：文本、光标、撤销栈都在
    docs.switchTo(host, 'a', 'ignored')
    expect(docs.activeKey()).toBe('a')
    expect(host.state.doc.toString()).toBe('AAA-edited')
    expect(host.state.selection.main.anchor).toBe(1)

    const back = undoState(host.state)
    expect(back?.doc.toString()).toBe('AAA')

    // 再切到 B，B 的光标也保留
    docs.switchTo(host, 'b', 'ignored')
    expect(host.state.doc.toString()).toBe('BBB')
    expect(host.state.selection.main.anchor).toBe(3)
  })

  it('切换前把当前 state 归位，不丢刚输入的编辑', () => {
    const docs = sessions()
    const host = fakeHost(docs.stateOf('a', 'AAA'))
    // 真实流程：编辑器挂载时就激活了当前标签，之后 view.state 会被输入事务换掉
    docs.switchTo(host, 'a', 'AAA')

    host.state = type(host.state, 'A-typed')
    docs.switchTo(host, 'b', 'BBB')
    docs.switchTo(host, 'a', 'ignored')

    expect(host.state.doc.toString()).toBe('A-typed')
    expect(undoState(host.state)?.doc.toString()).toBe('AAA')
  })

  it('关闭标签后 dispose，重开同名文件不捡旧撤销栈', () => {
    const docs = sessions()
    const host = fakeHost(docs.stateOf('a', 'AAA'))
    host.state = type(host.state, 'A-typed')

    docs.dispose('a')
    expect(docs.stateOf('a', 'AAA').doc.toString()).toBe('AAA')
    expect(undoState(docs.stateOf('a', 'AAA'))).toBeNull()
  })

  it('has 只报缓存实况（M1-108 切标签前分新建腿/命中腿）', () => {
    const docs = sessions()
    expect(docs.has('a')).toBe(false)

    // stateOf 建好即入缓存。
    docs.stateOf('a', 'AAA')
    expect(docs.has('a')).toBe(true)
    expect(docs.has('b')).toBe(false)

    // switchTo 到未缓存的 key 会新建（调用方在它**之前**取 has 才拿得到新建腿）。
    const host = fakeHost(docs.stateOf('a', 'AAA'))
    docs.switchTo(host, 'b', 'BBB')
    expect(docs.has('b')).toBe(true)

    // dispose 丢掉缓存：重开同名文件回到新建腿。
    docs.dispose('a')
    expect(docs.has('a')).toBe(false)
    // 别的标签不受影响。
    expect(docs.has('b')).toBe(true)
  })

  it('重载语义（M1-7）：dispose 后 switchTo 重建，撤销栈与光标归零', () => {
    const docs = sessions()
    const host = fakeHost(docs.stateOf('a', 'AAA'))
    docs.switchTo(host, 'a', 'AAA')

    host.state = type(host.state, 'A-typed')
    // MarkdownEditor.reloadDocument 的原语序列：dispose 丢弃 state，再用磁盘文本重建。
    // undo 一步回到被丢弃的编辑是错的，所以重建出的 state 必须没有历史。
    docs.dispose('a')
    docs.switchTo(host, 'a', 'AAA-on-disk')

    expect(host.state.doc.toString()).toBe('AAA-on-disk')
    expect(undoState(host.state)).toBeNull()
    expect(host.state.selection.main.anchor).toBe(0)
  })

  it('dispose 当前标签后 activeKey 归空', () => {
    const docs = sessions()
    const host = fakeHost(docs.stateOf('a', 'AAA'))
    docs.switchTo(host, 'a', 'AAA')

    docs.dispose('a')

    expect(docs.activeKey()).toBeNull()
  })

  it('clear 清掉全部标签', () => {
    const docs = sessions()
    docs.stateOf('a', 'AAA')
    docs.stateOf('b', 'BBB')

    docs.clear()

    expect(docs.stateOf('a', 'AAA').doc.toString()).toBe('AAA')
    expect(docs.activeKey()).toBeNull()
  })
})

// M1-134：滚动不随 EditorState 缓存走（scrollDOM 是跨 state 共享的同一个 DOM）。
// Chief 2026-11-21 裁定落点：sessions 只管**纯数字记账**（rememberScroll/scrollOf，
// dispose/clear 一并清账，重开同名文件不捡旧位）；DOM 的读与写全部留在
// MarkdownEditor 的切换 effect，浏览器面的恢复时机由 e2e 守（QA 红跑先行 `5b5b789`）。
describe('M1-134 滚动记账（rememberScroll/scrollOf）', () => {
  it('remember 后 scrollOf 原样返回，重复记以最后一次为准；未记过的 key 返回 null', () => {
    const docs = sessions()
    docs.rememberScroll('a', { top: 120, left: 8 })
    expect(docs.scrollOf('a')).toEqual({ top: 120, left: 8 })

    docs.rememberScroll('a', { top: 55, left: 0 })
    expect(docs.scrollOf('a')).toEqual({ top: 55, left: 0 })

    expect(docs.scrollOf('never-seen')).toBeNull()
  })

  it('dispose 清账：重开同名文件不捡旧滚动', () => {
    const docs = sessions()
    docs.stateOf('a', 'AAA')
    docs.rememberScroll('a', { top: 120, left: 8 })

    docs.dispose('a')
    expect(docs.scrollOf('a')).toBeNull()
    // state 重建（重开同名文件）也不复活旧滚动位。
    docs.stateOf('a', 'AAA')
    expect(docs.scrollOf('a')).toBeNull()
  })

  it('clear 清账', () => {
    const docs = sessions()
    docs.rememberScroll('a', { top: 120, left: 8 })

    docs.clear()
    expect(docs.scrollOf('a')).toBeNull()
  })

  it('scrollOf 返回副本：改返回值不串账本', () => {
    const docs = sessions()
    docs.rememberScroll('a', { top: 120, left: 8 })
    const got = docs.scrollOf('a')
    if (got === null) throw new Error('已记得的 key 必须能取回快照')
    got.top = 0
    expect(docs.scrollOf('a')).toEqual({ top: 120, left: 8 })
  })
})

// M1-143（ADR-0021 路 A）：锚点账本与像素账本并列存、同生共死。恢复侧只用锚点，
// 像素位只服务回退分支；两者**互不覆盖**——这是「删掉 rAF 夹取后像素账本仍能被
// 回退读到」的前提。
describe('M1-143 锚点记账（rememberAnchor/anchorOf）', () => {
  const ANCHOR = { anchorFrom: 128827, yMargin: 12, docLength: 627417 }

  it('remember 后 anchorOf 原样返回；未记过的 key 返回 null', () => {
    const docs = sessions()
    docs.rememberAnchor('a', ANCHOR)
    expect(docs.anchorOf('a')).toEqual(ANCHOR)
    expect(docs.anchorOf('never-seen')).toBeNull()
  })

  it('capture 失败记 null：与「从未记过」同义，都返 null（账本不做三态）', () => {
    const docs = sessions()
    docs.rememberAnchor('a', null)
    expect(docs.anchorOf('a')).toBeNull()
    // 覆写：失败之后再有成功的一发，以最后一次为准。
    docs.rememberAnchor('a', ANCHOR)
    expect(docs.anchorOf('a')).toEqual(ANCHOR)
  })

  it('锚点账本与像素账本互不干扰', () => {
    const docs = sessions()
    docs.rememberScroll('a', { top: 232012, left: 0 })
    docs.rememberAnchor('a', ANCHOR)
    expect(docs.scrollOf('a')).toEqual({ top: 232012, left: 0 })
    expect(docs.anchorOf('a')).toEqual(ANCHOR)
  })

  it('dispose／clear 一并清锚点：重开同名文件不捡旧锚', () => {
    const docs = sessions()
    docs.stateOf('a', 'AAA')
    docs.rememberAnchor('a', ANCHOR)
    docs.dispose('a')
    expect(docs.anchorOf('a')).toBeNull()
    docs.rememberAnchor('a', ANCHOR)
    docs.clear()
    expect(docs.anchorOf('a')).toBeNull()
  })
})
