// @vitest-environment jsdom
/**
 * M1-181：视口空白点击兜底的门与动作（jsdom 无布局，钳制等价性走 Playwright 探针，
 * 这里钉的是纯逻辑面：四道门 + 转发 + 动作三件 + Shift 扩选两路）。
 *
 * 事件用 MouseEvent 构造：jsdom 无 PointerEvent 构造器；pointerdown 的 button/
 * modifier 字段是 DOM 标准事件面（MouseEvent 与 PointerEvent 共享），非虚构契约值。
 *
 * 真 EditorView 装配腿（destroy 摘监听）：jsdom 全 rect 为 0，不 stub posAtCoords
 * 会走 pos==null early return、断言成「永远没接管」的假绿（QA 2026-11-24 技术点）；
 * stub 固定 pos 后被测面＝「门＋dispatch＋destroy 后不再接管」，坐标映射本身由
 * 探针 leg 验，不是这里自证。
 */
import { EditorSelection, EditorState, type SelectionRange } from '@codemirror/state'
import { expect, test } from 'vitest'
import { EditorView } from '@codemirror/view'
import { blankClickFocus, handleBlankPointerDown } from './blank-click'

// jsdom 没有布局：CM6 在 rAF 里 measure 时会调 getClientRects
// （scroll-restore.test.ts / typewriter-mode 同款防线）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

interface Dispatched {
  // EditorSelection.cursor(pos) / range(anchor, head) 都返回 SelectionRange；
  // TransactionSpec.selection 对 EditorSelection 与 SelectionRange 都合法，产品码
  // 派发的是 range。
  selection: SelectionRange
  scrollIntoView: boolean | undefined
}

interface Fake {
  dispatched: Dispatched[]
  focused: number
  coords: { x: number; y: number; precise: boolean } | null
  pos: number | null
  composing: boolean
  main: { anchor: number; head: number }
}

function fakeView(fake: Fake): EditorView {
  const contentDOM = document.createElement('div')
  return {
    composing: fake.composing,
    contentDOM,
    // Shift 扩选分支要读现有选区；判定面只需要 main 的 anchor/head 两个字段。
    state: { selection: { main: fake.main } },
    posAtCoords(coords: { x: number; y: number }, precise: boolean) {
      fake.coords = { ...coords, precise }
      return fake.pos
    },
    dispatch(tr: { selection: EditorSelection | SelectionRange; scrollIntoView?: boolean }) {
      fake.dispatched.push({ selection: tr.selection as SelectionRange, scrollIntoView: tr.scrollIntoView })
    },
    focus() {
      fake.focused += 1
    },
  } as unknown as EditorView
}

function downEvent(init: {
  button?: number
  target?: Node
  shiftKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  metaKey?: boolean
}): PointerEvent {
  const target = init.target ?? document.createElement('div') // 默认挂在 content 外
  const event = new MouseEvent('pointerdown', {
    button: init.button ?? 0,
    shiftKey: init.shiftKey ?? false,
    ctrlKey: init.ctrlKey ?? false,
    altKey: init.altKey ?? false,
    metaKey: init.metaKey ?? false,
    clientX: 100,
    clientY: 200,
    bubbles: true,
  })
  Object.defineProperty(event, 'target', { value: target })
  return event as unknown as PointerEvent
}

function blankFake(
  pos: number | null = 42,
  main: { anchor: number; head: number } = { anchor: 0, head: 0 },
): Fake {
  return { dispatched: [], focused: 0, coords: null, pos, composing: false, main }
}

test('content 外空白点击：接管——按 event 坐标转发 posAtCoords(precise=false)，光标落返回 pos，focus 一次', () => {
  const fake = blankFake(42)
  const view = fakeView(fake)
  const handled = handleBlankPointerDown(view, downEvent({}))
  expect(handled).toBe(true)
  expect(fake.coords).toEqual({ x: 100, y: 200, precise: false })
  expect(fake.dispatched).toHaveLength(1)
  const tr = fake.dispatched[0]!
  expect(tr.selection.eq(EditorSelection.cursor(42))).toBe(true)
  expect(tr.scrollIntoView).toBe(false)
  expect(fake.focused).toBe(1)
})

test('右键（button 2）不接：不转发、不派发、不聚焦', () => {
  const fake = blankFake()
  expect(handleBlankPointerDown(fakeView(fake), downEvent({ button: 2 }))).toBe(false)
  expect(fake.dispatched).toHaveLength(0)
  expect(fake.focused).toBe(0)
})

test('Shift+点空白＝扩选：有选区（anchor 3→head 10）扩到 pos，anchor 不动、head 落 pos', () => {
  const fake = blankFake(42, { anchor: 3, head: 10 })
  expect(handleBlankPointerDown(fakeView(fake), downEvent({ shiftKey: true }))).toBe(true)
  expect(fake.coords).toEqual({ x: 100, y: 200, precise: false })
  expect(fake.dispatched).toHaveLength(1)
  const tr = fake.dispatched[0]!
  expect(tr.selection.eq(EditorSelection.range(3, 42))).toBe(true)
  expect(tr.scrollIntoView).toBe(false)
  expect(fake.focused).toBe(1)
})

test('Shift+点空白＝扩选：无选区（纯光标 head=5）从光标起选（anchor 取 main.head，Chief 2026-11-24 定）', () => {
  const fake = blankFake(42, { anchor: 5, head: 5 })
  expect(handleBlankPointerDown(fakeView(fake), downEvent({ shiftKey: true }))).toBe(true)
  const tr = fake.dispatched[0]!
  expect(tr.selection.eq(EditorSelection.range(5, 42))).toBe(true)
  expect(tr.scrollIntoView).toBe(false)
  expect(fake.focused).toBe(1)
})

test('Ctrl 不接（与既有 Ctrl+单击通道互斥）', () => {
  const fake = blankFake()
  expect(handleBlankPointerDown(fakeView(fake), downEvent({ ctrlKey: true }))).toBe(false)
  expect(fake.dispatched).toHaveLength(0)
})

test('Alt 不接（modifier 门）', () => {
  const fake = blankFake()
  expect(handleBlankPointerDown(fakeView(fake), downEvent({ altKey: true }))).toBe(false)
  expect(fake.dispatched).toHaveLength(0)
})

test('Meta 不接（modifier 门）', () => {
  const fake = blankFake()
  expect(handleBlankPointerDown(fakeView(fake), downEvent({ metaKey: true }))).toBe(false)
  expect(fake.dispatched).toHaveLength(0)
})

test('IME 组合中不接', () => {
  const fake = blankFake()
  fake.composing = true
  expect(handleBlankPointerDown(fakeView(fake), downEvent({}))).toBe(false)
  expect(fake.dispatched).toHaveLength(0)
})

test('target 在 contentDOM 内（含 widget 子树）不接：内建与既有 mousedown 通道一字不动', () => {
  const fake = blankFake()
  const view = fakeView(fake)
  const inside = document.createElement('span')
  view.contentDOM!.appendChild(inside)
  expect(handleBlankPointerDown(view, downEvent({ target: inside }))).toBe(false)
  expect(fake.coords).toBeNull()
  expect(fake.dispatched).toHaveLength(0)
})

test('posAtCoords 返回 null 不派发（防御：无位可落时不动光标）', () => {
  const fake = blankFake(null)
  expect(handleBlankPointerDown(fakeView(fake), downEvent({}))).toBe(false)
  expect(fake.dispatched).toHaveLength(0)
  expect(fake.focused).toBe(0)
})

test('真 EditorView 装配：scrollDOM pointerdown 接管、selection 真变；destroy 后再点不再接管', () => {
  // extensions 必须进 EditorState.create：EditorView 构造器是
  // `config.state || EditorState.create(config)`（@codemirror/view dist :7982），
  // 传了 state 时 config.extensions 被静默忽略、插件不挂——首版装置红因。
  const view = new EditorView({
    state: EditorState.create({ doc: '第一行\n第二行', extensions: [blankClickFocus()] }),
    parent: document.body,
  })
  // jsdom 全 rect 为 0：不 stub 会走 pos==null early return（假绿），见文件头注。
  view.posAtCoords = () => 7
  expect(view.state.selection.main.head).toBe(0)

  const blankDown = (): MouseEvent =>
    new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true, clientX: 100, clientY: 300 })
  // target＝scrollDOM 自己：scroller 是 content 的父级，「在 contentDOM 外」门应放行。
  view.scrollDOM.dispatchEvent(blankDown())
  expect(view.state.selection.main.head).toBe(7)
  expect(view.state.selection.main.anchor).toBe(7)

  view.destroy()
  view.scrollDOM.dispatchEvent(blankDown())
  expect(view.state.selection.main.head).toBe(7) // 监听已摘：destroy 后 selection 不再被改写
})
