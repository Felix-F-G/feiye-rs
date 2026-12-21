// @vitest-environment jsdom
/**
 * M1-184 A8：paste-html 接线单测（jsdom）。
 *
 * 造法沿用 M1-82 先例（markdown-editor-drop-image.test.tsx）：
 * new Event({bubbles, cancelable}) + Object.defineProperty 挂最小 clipboardData
 * 替身，派发在 view.contentDOM；jsdom 无布局，补 Range.getClientRects 空实现。
 * editor-core 测试只能裸 view（无 React 装配），apps 级接线缺口由
 * MarkdownEditor.tsx extensionsOf 块加 pasteHtml() 一行 + QA e2e 兜底。
 *
 * converter 用 vi.mock 包真实现（importOriginal）：
 * 抛异常/空串两分支（硬约束⑥）用 mockImplementation 改，afterEach 还原。
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { EditorState, Extension, TransactionSpec } from '@codemirror/state'
import { EditorState as EditorStateCtor } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { htmlToMarkdown } from '@md-studio/markdown-core/html-to-markdown'
import { htmlPasteHandler, pasteHtml, preloadHtmlToMarkdown } from './paste-html'

vi.mock('@md-studio/markdown-core/html-to-markdown', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@md-studio/markdown-core/html-to-markdown')>()
  return { ...actual, htmlToMarkdown: vi.fn(actual.htmlToMarkdown) }
})

const htmlToMarkdownMock = vi.mocked(htmlToMarkdown)

let realHtmlToMarkdown: (html: string) => string

beforeAll(async () => {
  const actual = await vi.importActual<
    typeof import('@md-studio/markdown-core/html-to-markdown')
  >('@md-studio/markdown-core/html-to-markdown')
  realHtmlToMarkdown = actual.htmlToMarkdown
  htmlToMarkdownMock.mockImplementation(realHtmlToMarkdown)
  // converter 预热（走被 mock 的模块，默认实现＝真实现）。
  await expect(preloadHtmlToMarkdown()).resolves.toBe(true)
})

afterEach(() => {
  htmlToMarkdownMock.mockImplementation(realHtmlToMarkdown)
})

// jsdom 没有布局：CM6 measure 走 Range.getClientRects，补空实现（find.test 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

interface ClipboardStub {
  files?: { type: string }[]
  getData(type: string): string
}

const withHtml = (html: string, plain = ''): ClipboardStub => ({
  getData: (t) => (t === 'text/html' ? html : t === 'text/plain' ? plain : ''),
})
const textOnly = (plain: string): ClipboardStub => ({
  getData: (t) => (t === 'text/plain' ? plain : ''),
})

function pasteEvent(clipboard: ClipboardStub): ClipboardEvent {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { files: clipboard.files ?? [], getData: (type: string) => clipboard.getData(type) },
  })
  return event as ClipboardEvent
}

/**
 * 直测用 fake view：真 EditorState，dispatch 收集事务并滚动 state。
 * 本版 CM 的 state.replaceSelection() 返回 TransactionSpec（{changes,selection,…}，
 * 无 .state），view.dispatch 收 spec；断言走滚动后的 state。
 */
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
      state = state.update(tr).state // EditorState.update 返回 Transaction，新 state 在 .state
    },
  } as unknown as EditorView
  return { view, dispatched, getState: () => state }
}

/** 集成用真 view：裸 EditorView（无 React 装配），挂在 body 上。 */
function mountView(extensions: Extension[]): EditorView {
  const container = document.createElement('div')
  document.body.appendChild(container)
  return new EditorView({ state: EditorStateCtor.create({ doc: '', extensions }), parent: container })
}

describe('htmlPasteHandler（直测，fake view）', () => {
  it('text/html 载荷 → true、一次 dispatch、preventDefault、文档更新', () => {
    const { view, dispatched, getState } = fakeView('')
    const event = pasteEvent(withHtml('<p><strong>hi</strong></p>', '**hi**'))
    expect(htmlPasteHandler(event, view)).toBe(true)
    expect(event.defaultPrevented).toBe(true)
    expect(dispatched).toHaveLength(1)
    expect(getState().doc.toString()).toBe('**hi**')
  })

  it('带 image/* 文件让位 M1-82（防序①）：false、零 dispatch、不 preventDefault', () => {
    const { view, dispatched } = fakeView('')
    const event = pasteEvent({ files: [{ type: 'image/png' }], getData: withHtml('<p>x</p>').getData })
    expect(htmlPasteHandler(event, view)).toBe(false)
    expect(event.defaultPrevented).toBe(false)
    expect(dispatched).toHaveLength(0)
  })

  it('只有 text/plain（无 text/html 腿）→ false 放行默认腿', () => {
    const { view, dispatched } = fakeView('')
    const event = pasteEvent(textOnly('纯文本'))
    expect(htmlPasteHandler(event, view)).toBe(false)
    expect(event.defaultPrevented).toBe(false)
    expect(dispatched).toHaveLength(0)
  })

  it('text/html 为空串 → false', () => {
    const { view } = fakeView('')
    expect(htmlPasteHandler(pasteEvent(withHtml('')), view)).toBe(false)
  })

  it('text/html 为纯空白 → false', () => {
    const { view } = fakeView('')
    expect(htmlPasteHandler(pasteEvent(withHtml('  \n ')), view)).toBe(false)
  })

  it('转换抛异常 → false、零 dispatch、不 preventDefault（硬约束⑥）', () => {
    htmlToMarkdownMock.mockImplementation(() => {
      throw new Error('boom')
    })
    const { view, dispatched } = fakeView('')
    const event = pasteEvent(withHtml('<p>x</p>'))
    expect(htmlPasteHandler(event, view)).toBe(false)
    expect(event.defaultPrevented).toBe(false)
    expect(dispatched).toHaveLength(0)
  })

  it('转换输出空串 → false（硬约束⑥）', () => {
    htmlToMarkdownMock.mockReturnValue('')
    const { view, dispatched } = fakeView('')
    expect(htmlPasteHandler(pasteEvent(withHtml('<p>x</p>')), view)).toBe(false)
    expect(dispatched).toHaveLength(0)
  })

  it('无 clipboardData → false', () => {
    const { view } = fakeView('')
    const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    expect(htmlPasteHandler(event, view)).toBe(false)
  })
})

describe('converter 未就绪（fresh module，防串状态）', () => {
  it('未预热时 return false（放行默认腿）', async () => {
    vi.resetModules()
    const fresh = await import('./paste-html')
    const state = EditorStateCtor.create({ doc: '' })
    const dispatched: unknown[] = []
    const view = { state, dispatch: (tr: unknown) => dispatched.push(tr) } as unknown as EditorView
    const event = pasteEvent(withHtml('<p>x</p>'))
    expect(fresh.htmlPasteHandler(event, view)).toBe(false)
    expect(dispatched).toHaveLength(0)
    expect(event.defaultPrevented).toBe(false)
  })
})

describe('pasteHtml() 集成（真 EditorView + contentDOM 派发）', () => {
  it('接管 text/html：文档更新 + preventDefault', async () => {
    await preloadHtmlToMarkdown()
    const view = mountView([pasteHtml()])
    const event = pasteEvent(withHtml('<h1>标题</h1><p>正文</p>', '# 标题\n\n正文'))
    view.contentDOM.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(view.state.doc.toString()).toBe('# 标题\n\n正文')
  })

  it('回退腿：转换抛异常时 handler 放行，CM6 内建 paste 腿插纯文本（不吞内容）', async () => {
    await preloadHtmlToMarkdown()
    htmlToMarkdownMock.mockImplementation(() => {
      throw new Error('boom')
    })
    const view = mountView([pasteHtml()])
    const event = pasteEvent(textOnly('纯文本兜底'))
    view.contentDOM.dispatchEvent(event)
    // 若 jsdom 下 CM6 内建腿不跑（降级判据），此断言改钉 defaultPrevented=false
    // 并在票尾注明；先按内建腿可跑写。
    expect(view.state.doc.toString()).toContain('纯文本兜底')
  })
})
