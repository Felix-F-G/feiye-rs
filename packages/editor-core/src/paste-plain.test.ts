// @vitest-environment jsdom
/**
 * m1-288：粘贴为纯文本（Ctrl-Shift-V）单测。
 *
 * 两条世界都必须「只落一次字」：
 * - 事件腿：`paste` 事件带 `text/plain` 原文到达 → plain handler 插入并 preventDefault，
 *   250ms 兜底定时器被消费掉，reader 一次都不许读（防双插）。
 * - 兜底腿：事件没到（真实世界里的原生 paste 没触发）→ 250ms 到点走 reader，插一次。
 *
 * 造事件沿用 paste-html.test.ts 先例（`new Event('paste')` + 挂最小 clipboardData 替身）；
 * 兜底用假定时器（`vi.useFakeTimers()`，Date 同假，正好覆盖 1500ms 有效期判定）。
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorState, Extension, TransactionSpec } from '@codemirror/state'
import { EditorState as EditorStateCtor } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { commandByName, commandRegistry, DEFAULT_COMMANDS } from './commands'
import { htmlPasteHandler, preloadHtmlToMarkdown } from './paste-html'
import {
  insertPlainText,
  isPlainTextPastePending,
  pastePlainText,
  plainPasteHandler,
  plainTextPaste,
  setPlainTextClipboardReader,
} from './paste-plain'

// jsdom 没有布局：CM6 measure 走 Range.getClientRects，补空实现（find.test 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

interface ClipboardStub {
  files?: { type: string }[]
  getData(type: string): string
}

function pasteEvent(clipboard: ClipboardStub): ClipboardEvent {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      files: clipboard.files ?? [],
      getData: (type: string) => clipboard.getData(type),
    },
  })
  return event as ClipboardEvent
}

/** 直测用 fake view：真 EditorState，dispatch 滚动 state（paste-html.test 同款）。 */
function fakeView(doc = ''): {
  view: EditorView
  dispatched: TransactionSpec[]
  getState: () => EditorState
} {
  let state: EditorState = EditorStateCtor.create({ doc })
  const dispatched: TransactionSpec[] = []
  const view = {
    get state() {
      return state
    },
    dispatch: (tr: TransactionSpec) => {
      dispatched.push(tr)
      state = state.update(tr).state
    },
  } as unknown as EditorView
  return { view, dispatched, getState: () => state }
}

/** 集成用真 view（含 plain 与 html 两条 DOM 腿）。 */
function mountView(extensions: Extension[], doc = ''): { view: EditorView; host: HTMLDivElement } {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const view = new EditorView({
    state: EditorStateCtor.create({ doc, extensions }),
    parent: host,
  })
  return { view, host }
}

const textOnly = (plain: string): ClipboardStub => ({
  getData: (t) => (t === 'text/plain' ? plain : ''),
})

const withHtml = (html: string, plain = ''): ClipboardStub => ({
  getData: (t) => (t === 'text/html' ? html : t === 'text/plain' ? plain : ''),
})

beforeAll(async () => {
  // converter 预热：才能证明「pending 时 html 腿真的让路」（而不是因为没就绪才 false）。
  await expect(preloadHtmlToMarkdown()).resolves.toBe(true)
})

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  setPlainTextClipboardReader(null)
  vi.useRealTimers()
})

describe('m1-288 命令表登记', () => {
  it('在册：id／label 逐字／键位只有 Typora 那一个，且全表只此一条', () => {
    const command = commandByName('edit.pastePlainText')
    expect(command?.label).toBe('粘贴为纯文本')
    expect(command?.key).toBe('Ctrl-Shift-v')
    expect(DEFAULT_COMMANDS.filter((c) => c.name === 'edit.pastePlainText')).toHaveLength(1)
  })
})

describe('insertPlainText（唯一插入实现）', () => {
  it('多行带缩进原文原样落盘（`a\\n\\n    b` 不被合成一段）', () => {
    const { view, getState } = fakeView('')
    expect(insertPlainText(view, 'a\n\n    b')).toBe(true)
    expect(getState().doc.toString()).toBe('a\n\n    b')
  })

  it('有选区时替换选区，不做任何 Markdown 识别', () => {
    let state = EditorStateCtor.create({ doc: '旧文字', selection: { anchor: 0, head: 3 } })
    const view = {
      get state() {
        return state
      },
      dispatch: (tr: TransactionSpec) => {
        state = state.update(tr).state
      },
    } as unknown as EditorView
    insertPlainText(view, '**x** [y](z)')
    expect(state.doc.toString()).toBe('**x** [y](z)')
  })

  it('只读文档不插：返回 false、零 dispatch', () => {
    let state = EditorStateCtor.create({ doc: 'x', extensions: EditorStateCtor.readOnly.of(true) })
    const dispatched: TransactionSpec[] = []
    const view = {
      get state() {
        return state
      },
      dispatch: (tr: TransactionSpec) => {
        dispatched.push(tr)
        state = state.update(tr).state
      },
    } as unknown as EditorView
    expect(insertPlainText(view, 'y')).toBe(false)
    expect(dispatched).toHaveLength(0)
  })
})

describe('plainPasteHandler（直测，fake view）', () => {
  it('开关未置：不动事件（false、零 dispatch、不 preventDefault）', () => {
    const { view, dispatched } = fakeView('')
    const event = pasteEvent(withHtml('<p><strong>x</strong></p>', 'x'))
    expect(plainPasteHandler(event, view)).toBe(false)
    expect(event.defaultPrevented).toBe(false)
    expect(dispatched).toHaveLength(0)
  })

  it('开关在置：只取 text/plain 原文，text/html 同时存在也不转 Markdown（P1）', () => {
    const { view, dispatched, getState } = fakeView('')
    expect(pastePlainText(view)).toBe(false) // 不吞键
    expect(isPlainTextPastePending(view)).toBe(true)
    const event = pasteEvent(
      withHtml('<p><strong>加粗</strong> <a href="https://e.com">链接</a></p>', '加粗 链接'),
    )
    expect(plainPasteHandler(event, view)).toBe(true)
    expect(event.defaultPrevented).toBe(true)
    expect(dispatched).toHaveLength(1)
    const out = getState().doc.toString()
    expect(out).toBe('加粗 链接')
    expect(out).not.toContain('**')
    expect(out).not.toContain('[](')
  })

  it('开关一次性：消费之后再来的同形事件回到普通粘贴（false、零 dispatch）', () => {
    const { view, dispatched } = fakeView('')
    pastePlainText(view)
    expect(plainPasteHandler(pasteEvent(textOnly('甲')), view)).toBe(true)
    expect(dispatched).toHaveLength(1)
    const second = pasteEvent(textOnly('乙'))
    expect(plainPasteHandler(second, view)).toBe(false)
    expect(second.defaultPrevented).toBe(false)
    expect(dispatched).toHaveLength(1)
  })

  it('P4 图片-only：消费开关后让路图片腿（false、零 dispatch、不 preventDefault）', () => {
    const { view, dispatched } = fakeView('')
    pastePlainText(view)
    const event = pasteEvent({
      files: [{ type: 'image/png' }],
      getData: () => '',
    })
    expect(plainPasteHandler(event, view)).toBe(false)
    expect(event.defaultPrevented).toBe(false)
    expect(dispatched).toHaveLength(0)
    // 开关已消费：随后的文本粘贴不再被本腿接管。
    expect(isPlainTextPastePending(view)).toBe(false)
  })

  it('text/plain 为空串：消费开关后放行默认腿（零 dispatch）', () => {
    const { view, dispatched } = fakeView('')
    pastePlainText(view)
    const event = pasteEvent(textOnly(''))
    expect(plainPasteHandler(event, view)).toBe(false)
    expect(event.defaultPrevented).toBe(false)
    expect(dispatched).toHaveLength(0)
  })
})

describe('兜底两态（两世界都只落一次字）', () => {
  it('世界一：事件到 → 只落一次，reader 一次都不读', async () => {
    const readClipboard = vi.fn(() => '兜底不该被读到')
    setPlainTextClipboardReader(readClipboard)
    const { view, dispatched, getState } = fakeView('')
    pastePlainText(view)
    expect(plainPasteHandler(pasteEvent(textOnly('事件腿')), view)).toBe(true)
    await vi.advanceTimersByTimeAsync(500)
    expect(readClipboard).not.toHaveBeenCalled()
    expect(dispatched).toHaveLength(1)
    expect(getState().doc.toString()).toBe('事件腿')
  })

  it('世界二：事件不到 → 250ms 后 reader 读一次、插一次', async () => {
    const readClipboard = vi.fn(() => '兜底腿')
    setPlainTextClipboardReader(readClipboard)
    const { view, dispatched, getState } = fakeView('')
    pastePlainText(view)
    await vi.advanceTimersByTimeAsync(249)
    expect(dispatched).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(readClipboard).toHaveBeenCalledTimes(1)
    expect(dispatched).toHaveLength(1)
    expect(getState().doc.toString()).toBe('兜底腿')
    // 再等也不插第二次。
    await vi.advanceTimersByTimeAsync(2000)
    expect(dispatched).toHaveLength(1)
  })

  it('世界二：reader 未接线 → 什么也不做、不抛（不插、不报错）', async () => {
    const { view, dispatched } = fakeView('')
    pastePlainText(view)
    await vi.advanceTimersByTimeAsync(500)
    expect(dispatched).toHaveLength(0)
  })

  it('世界二：reader 返回 null／抛错 → 静默不插', async () => {
    setPlainTextClipboardReader(() => null)
    const { view, dispatched } = fakeView('')
    pastePlainText(view)
    await vi.advanceTimersByTimeAsync(500)
    expect(dispatched).toHaveLength(0)
    setPlainTextClipboardReader(() => {
      throw new Error('ipc down')
    })
    pastePlainText(view)
    await vi.advanceTimersByTimeAsync(500)
    expect(dispatched).toHaveLength(0)
  })

  it('世界二：兜底落字后，迟到的事件不再插第二次', async () => {
    setPlainTextClipboardReader(() => '兜底')
    const { view, dispatched } = fakeView('')
    pastePlainText(view)
    await vi.advanceTimersByTimeAsync(250)
    expect(dispatched).toHaveLength(1)
    expect(plainPasteHandler(pasteEvent(textOnly('迟到')), view)).toBe(false)
    expect(dispatched).toHaveLength(1)
  })
})

describe('htmlPasteHandler 让路（本票硬要求）', () => {
  it('开关在置时 return false：不转 Markdown、不 preventDefault、零 dispatch', () => {
    const { view, dispatched } = fakeView('')
    pastePlainText(view)
    const event = pasteEvent(withHtml('<p><strong>hi</strong></p>', 'hi'))
    expect(htmlPasteHandler(event, view)).toBe(false)
    expect(event.defaultPrevented).toBe(false)
    expect(dispatched).toHaveLength(0)
  })

  it('P2 正对照：开关未置时 text/html 照旧转 Markdown', () => {
    const { view, getState } = fakeView('')
    const event = pasteEvent(withHtml('<p><strong>hi</strong></p>'))
    expect(htmlPasteHandler(event, view)).toBe(true)
    expect(event.defaultPrevented).toBe(true)
    expect(getState().doc.toString()).toBe('**hi**')
  })
})

describe('键路（真 keydown × 命令表 keymap）', () => {
  it('Ctrl-Shift-V 置开关且不吞键（run 返回 false → 默认动作留给浏览器原生 paste）', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const view = new EditorView({
      state: EditorStateCtor.create({
        doc: '甲',
        selection: { anchor: 1 },
        extensions: [commandRegistry().keymap(), plainTextPaste()],
      }),
      parent: host,
    })
    try {
      // jsdom 不从 key 算 keyCode（探针实证 keyCode=0）：按 shortcuts.test 先例补真机值 86，
      // 否则 w3c-keyname 的 base[86]→'v' 回退走不到 'Ctrl-Shift-v'。
      const event = new KeyboardEvent('keydown', {
        key: 'V',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      })
      Object.defineProperty(event, 'keyCode', { get: () => 86 })
      view.contentDOM.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
      expect(view.state.doc.toString()).toBe('甲')
      expect(isPlainTextPastePending(view)).toBe(true)
      view.contentDOM.dispatchEvent(pasteEvent(textOnly('粘贴原文')))
      expect(view.state.doc.toString()).toBe('甲粘贴原文')
    } finally {
      view.destroy()
      host.remove()
    }
  })
})

describe('两条腿一起挂（真 EditorView，验 Prec 排序）', () => {
  it('plain 腿先跑：text/html 同存时 doc 只有纯文本，且事件被吞', () => {
    const { view, host } = mountView([plainTextPaste(), htmlLeg()])
    try {
      pastePlainText(view)
      const event = pasteEvent(
        withHtml('<p><strong>加粗</strong> <a href="https://e.com">链接</a></p>', '加粗 链接'),
      )
      view.contentDOM.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
      expect(view.state.doc.toString()).toBe('加粗 链接')
    } finally {
      view.destroy()
      host.remove()
    }
  })

  it('开关未置时仍走 html→Markdown（正对照在真 view 上也成立）', () => {
    const { view, host } = mountView([plainTextPaste(), htmlLeg()])
    try {
      const event = pasteEvent(withHtml('<p><strong>hi</strong></p>'))
      view.contentDOM.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
      expect(view.state.doc.toString()).toBe('**hi**')
    } finally {
      view.destroy()
      host.remove()
    }
  })
})

/** html 腿（等价于 `pasteHtml()` 里那条，只是不重复触发预热）。 */
function htmlLeg(): Extension {
  return EditorView.domEventHandlers({ paste: htmlPasteHandler })
}
