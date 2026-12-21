// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { describe, expect, test } from 'vitest'
import { editingKeymap } from './edit'
import { shortcuts } from './shortcuts'

// jsdom 没有布局：CM6 在 rAF 里 measure 时会调 getClientRects。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/**
 * #W511（锋哥真机 1.7.0）：Shift＋数字/符号的产品键真机不可达（当时的正文键同格中招）；
 * 键位串写的是无修饰字符（`5`），真机按出来是 `%`，CM6 只有 `base[keyCode]` 回落才找得到
 * 同名绑定，键名/键码一旦对不上整条链就断。物理键 `event.code` 两头都不受影响，是这批键
 * 的可靠锚点。
 *
 * m1-282：正文键回 Typora 原键 Ctrl-0——无 Shift，键名路径直达，退出本批兜底；页面侧对
 * 旧 Shift 形态一律不处理、不吞键（真机由主进程兜底接住，见 m1-282 票面）。
 *
 * 本文件钉三件事：①输入法帧本批五键仍可达、旧正文键不复活；②非输入法帧但键名认不出时
 * 兜底接管、旧正文键同样不触发；③正常帧不回退、不多跑一次（键名字符串路径先跑，跑中即吞）。
 */
function view(doc: string, anchor: number, head = anchor): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor, head },
      extensions: [markdown({ addKeymap: false }), editingKeymap(), shortcuts()],
    }),
    parent: document.body,
  })
}

interface KeySpec {
  readonly key: string
  readonly code: string
  readonly keyCode: number
  readonly ctrlKey?: boolean
  readonly shiftKey?: boolean
  readonly altKey?: boolean
}

/** 派发一个真机 keydown；jsdom 的 KeyboardEvent 构造器不吃 keyCode，补 defineProperty。 */
function press(target: EditorView, spec: KeySpec): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: spec.key,
    code: spec.code,
    ctrlKey: !!spec.ctrlKey,
    shiftKey: !!spec.shiftKey,
    altKey: !!spec.altKey,
    bubbles: true,
    cancelable: true,
  })
  Object.defineProperty(event, 'keyCode', { get: () => spec.keyCode })
  target.contentDOM.dispatchEvent(event)
  return event
}

describe('① 输入法帧（key=Process/keyCode=229）Shift＋数字/符号键仍可达', () => {
  test('旧正文键 Shift+0（m1-282 回 Ctrl-0）：输入法帧页面不再处理、不吞键', () => {
    const editor = view('### 三级标题', 5)
    const event = press(editor, {
      key: 'Process',
      code: 'Digit0',
      keyCode: 229,
      ctrlKey: true,
      shiftKey: true,
    })
    expect(editor.state.doc.toString()).toBe('### 三级标题')
    expect(event.defaultPrevented).toBe(false)
    editor.destroy()
  })

  test('Alt+Shift+5（删除线）：选中 `a` → `~~a~~`（按锋哥撤回口径只验不回归）', () => {
    const editor = view('a', 0, 1)
    const event = press(editor, {
      key: 'Process',
      code: 'Digit5',
      keyCode: 229,
      altKey: true,
      shiftKey: true,
    })
    expect(editor.state.doc.toString()).toBe('~~a~~')
    expect(event.defaultPrevented).toBe(true)
    editor.destroy()
  })

  test('Ctrl+Shift+`（行内代码）：选中 `a` → `` `a` ``', () => {
    const editor = view('a', 0, 1)
    press(editor, { key: 'Process', code: 'Backquote', keyCode: 229, ctrlKey: true, shiftKey: true })
    expect(editor.state.doc.toString()).toBe('`a`')
    editor.destroy()
  })

  // m1-294 判据 4：清除格式回 Typora 原键 `Ctrl-\`（无 Shift）。无 Shift ⇒ 不进本批
  // 物理键兜底（`commands.ts` 的 `parseKeyName` 要求 `shift` 为真），所以这里验正常帧的
  // 键名直达；输入法帧下该键不可达是已知限制，见票面风险条，不在本文件冒充可达。
  test('Ctrl+\\（清除格式，正常帧）：`**a**` → `a`', () => {
    const editor = view('**a**', 3)
    press(editor, { key: '\\', code: 'Backslash', keyCode: 220, ctrlKey: true })
    expect(editor.state.doc.toString()).toBe('a')
    editor.destroy()
  })

  test('旧形态 Ctrl+Shift+\\ 不再清格式（键已让给 Typora 原键）', () => {
    const editor = view('**a**', 3)
    press(editor, { key: 'Process', code: 'Backslash', keyCode: 229, ctrlKey: true, shiftKey: true })
    expect(editor.state.doc.toString()).toBe('**a**')
    editor.destroy()
  })

  test('Ctrl+Shift+]（无序列表）：`a` → `- a`', () => {
    const editor = view('a', 1)
    press(editor, {
      key: 'Process',
      code: 'BracketRight',
      keyCode: 229,
      ctrlKey: true,
      shiftKey: true,
    })
    expect(editor.state.doc.toString()).toBe('- a')
    editor.destroy()
  })

  test('Ctrl+Shift+[（有序列表）：`1. a` → `a`', () => {
    const editor = view('1. a', 3)
    press(editor, { key: 'Process', code: 'BracketLeft', keyCode: 229, ctrlKey: true, shiftKey: true })
    expect(editor.state.doc.toString()).toBe('a')
    editor.destroy()
  })
})

describe('② 非输入法帧、但键名/keyCode 认不出：物理键兜底接管', () => {
  test("key='Unidentified' keyCode=48：旧正文键不触发（doc 原样）", () => {
    const editor = view('### 三级标题', 5)
    const event = press(editor, {
      key: 'Unidentified',
      code: 'Digit0',
      keyCode: 48,
      ctrlKey: true,
      shiftKey: true,
    })
    expect(editor.state.doc.toString()).toBe('### 三级标题')
    expect(event.defaultPrevented).toBe(false)
    editor.destroy()
  })

  test("key='' keyCode=0：旧正文键不触发（doc 原样）", () => {
    const editor = view('### 三级标题', 5)
    const event = press(editor, { key: '', code: 'Digit0', keyCode: 0, ctrlKey: true, shiftKey: true })
    expect(editor.state.doc.toString()).toBe('### 三级标题')
    expect(event.defaultPrevented).toBe(false)
    editor.destroy()
  })

  test("key='Unidentified' keyCode=0（Alt+Shift+5）：选中 `a` → `~~a~~`", () => {
    const editor = view('a', 0, 1)
    press(editor, {
      key: 'Unidentified',
      code: 'Digit5',
      keyCode: 0,
      altKey: true,
      shiftKey: true,
    })
    expect(editor.state.doc.toString()).toBe('~~a~~')
    editor.destroy()
  })
})

describe('③ 正常帧不回退、不多跑一次（键名字符串路径先跑，跑中即吞）', () => {
  test("旧正文键 Shift+0（key=')' keyCode=48）→ 页面不触发、零事务", () => {
    let transactions = 0
    const editor = new EditorView({
      state: EditorState.create({
        doc: '### 三级标题',
        selection: { anchor: 5 },
        extensions: [
          markdown({ addKeymap: false }),
          editingKeymap(),
          shortcuts(),
          EditorView.updateListener.of(() => {
            transactions += 1
          }),
        ],
      }),
      parent: document.body,
    })
    const event = press(editor, {
      key: ')',
      code: 'Digit0',
      keyCode: 48,
      ctrlKey: true,
      shiftKey: true,
    })
    expect(editor.state.doc.toString()).toBe('### 三级标题')
    expect(event.defaultPrevented).toBe(false)
    expect(transactions).toBe(0)
    editor.destroy()
  })

  test('code 对但修饰位不对：不跑（Alt+Shift+5 的 code 配 Ctrl+Shift 不触发删除线）', () => {
    const editor = view('a', 0, 1)
    press(editor, { key: 'Process', code: 'Digit5', keyCode: 229, ctrlKey: true, shiftKey: true })
    expect(editor.state.doc.toString()).toBe('a')
    editor.destroy()
  })
})
