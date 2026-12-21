// @vitest-environment jsdom
/**
 * #W527 / #W530 取证件单测：一条 Ctrl+Shift+0 记录要能回答
 * 「到没到渲染层／CM6 动没动／哪道门挡的／这一行本来是不是标题」。
 *
 * 装置说明：jsdom 无布局，CM6 measure 会走 `Range.getClientRects`，补空实现（M1-236 同款）。
 * 这里用**真实 KeyboardEvent → contentDOM** 的路径（不手造事务），因为探针的价值就在
 * 「真实事件到底走到哪」；`keyCode` 是旧属性、合成器不认，用 defineProperty 钉成 48。
 *
 * 落盘两路都用 stub 桥接住：`report`（renderer.log）与 `reportMain`（main.log）。条目形状
 * 用生产同一份 `sanitizeDiagEntry` 校验，防「日志行里字段被白名单吃掉」这类假绿。
 */
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sanitizeDiagEntry, type HostDiagEntry } from '../shared/diag'
import { startKeyProbe } from './key-probe'

Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const HEADING_DOC = '## 标题\n\n正文\n'
const PLAIN_DOC = '普通一行\n'

interface Harness {
  view: EditorView
  entries: HostDiagEntry[]
  mainEntries: HostDiagEntry[]
  dispose: () => void
}

function mount(
  doc: string,
  options: { lookup?: (name: string) => { run(view: EditorView): boolean } | undefined } = {},
): Harness {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const view = new EditorView({ doc, parent: container })
  const entries: HostDiagEntry[] = []
  const mainEntries: HostDiagEntry[] = []
  ;(window as unknown as { host: unknown }).host = {
    diag: {
      report: (entry: HostDiagEntry) => entries.push(entry),
      reportMain: (entry: HostDiagEntry) => mainEntries.push(entry),
      openLogsDir: () => Promise.resolve(true),
      logsPath: () => Promise.resolve('/tmp/logs'),
    },
  }
  const dispose = startKeyProbe({ force: true, ...options })
  return { view, entries, mainEntries, dispose }
}

/** 真键盘口径：Shift+0 打出来的是 `)`，`event.code` 仍是物理键 Digit0。 */
function fireCtrlShiftDigit(
  view: EditorView,
  options: { key?: string; code?: string } = {},
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    key: options.key ?? ')',
    code: options.code ?? 'Digit0',
    ctrlKey: true,
    shiftKey: true,
  })
  Object.defineProperty(event, 'keyCode', { value: 48 })
  view.contentDOM.dispatchEvent(event)
  return event
}

function fireOtherCtrlShift(view: EditorView): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    key: 'A',
    code: 'KeyA',
    ctrlKey: true,
    shiftKey: true,
  })
  Object.defineProperty(event, 'keyCode', { value: 65 })
  view.contentDOM.dispatchEvent(event)
  return event
}

function lineOf(entry: HostDiagEntry | undefined): string {
  return entry?.message ?? ''
}

function overlayLines(): string {
  return document.getElementById('key-probe-overlay-lines')?.textContent ?? ''
}

afterEach(() => {
  delete (window as unknown as { host?: unknown }).host
  delete (navigator as unknown as { clipboard?: unknown }).clipboard
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('#W527 按键取证件', () => {
  it('未开强制门且构建变量未设时一条都不记（正式构建零行为）', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const view = new EditorView({ doc: PLAIN_DOC, parent: container })
    const report = vi.fn()
    ;(window as unknown as { host: unknown }).host = { diag: { report } }
    const dispose = startKeyProbe()
    fireCtrlShiftDigit(view)
    expect(report).not.toHaveBeenCalled()
    expect(document.getElementById('key-probe-overlay')).toBeNull()
    dispose()
    view.destroy()
  })

  it('挂载即显示读数条（有绿框＝探针装上了，不等按键）', () => {
    const harness = mount(PLAIN_DOC)
    const overlay = document.getElementById('key-probe-overlay')
    expect(overlay).not.toBeNull()
    expect(overlay?.textContent).toContain('KEY_PROBE_V1 诊断版已就绪')
    expect(overlayLines()).toContain('按一次 Ctrl+Shift+0')
    expect(overlay?.style.userSelect).toBe('text')
    harness.dispose()
    harness.view.destroy()
  })

  it('CM6 没接（未 preventDefault、doc 未变）时走窗口兜底并记 handledBy=window', () => {
    const harness = mount(HEADING_DOC)
    const before = harness.view.state.doc.length
    const event = fireCtrlShiftDigit(harness.view)
    const entry = harness.entries[0]
    expect(entry?.event).toBe('key-probe')
    expect(entry?.level).toBe('info')
    const line = lineOf(entry)
    expect(line.startsWith('KEY_PROBE_V1 ')).toBe(true)
    expect(line).toContain('kind=probe')
    expect(line).toContain('code=Digit0')
    expect(line).toContain('keyCode=48')
    expect(line).toContain('ctrl=1')
    expect(line).toContain('shift=1')
    expect(line).toContain('preventedAtCapture=0')
    expect(line).toContain('preventedAfterBubble=0')
    expect(line).toContain('wouldMatchCtrlShift0=1')
    expect(line).toContain('wouldMatchCtrlShiftParen=1')
    expect(line).toContain('handledBy=window')
    // 光标在 ATX 标题行上：lineIsAtx=1，兜底真跑正文命令、返回 true
    expect(line).toContain('lineIsAtx=1')
    expect(line).toContain('bodyReturn=true')
    // 兜底真跑了正文命令：`## 标题` 由标题降为正文，doc 长度变了、事件被 preventDefault
    expect(harness.view.state.doc.length).not.toBe(before)
    expect(event.defaultPrevented).toBe(true)
    expect(line).toContain(`docLen=${before}->${harness.view.state.doc.length}`)
    // 两路同一条目：renderer.log 与 main.log
    expect(harness.mainEntries).toEqual(harness.entries)
    // 生产白名单必须整条收下（extra 上限 10 键）
    const clean = sanitizeDiagEntry(entry)
    expect(clean).not.toBeNull()
    expect(Object.keys(clean?.extra ?? {})).toHaveLength(10)
    expect(clean?.extra?.['handledBy']).toBe('window')
    expect(clean?.extra?.['lineIsAtx']).toBe(true)
    expect(clean?.extra?.['bodyReturn']).toBe('true')
    harness.dispose()
    harness.view.destroy()
  })

  it('CM6 已处理（preventDefault 已发生）时一律不碰、记 handledBy=cm6', () => {
    const harness = mount(PLAIN_DOC)
    // 模拟 CM6 在 contentDOM 上命中绑定：冒泡到 window 前就 preventDefault
    harness.view.contentDOM.addEventListener(
      'keydown',
      (event) => {
        event.preventDefault()
      },
      { once: true },
    )
    const before = harness.view.state.doc.length
    fireCtrlShiftDigit(harness.view)
    expect(harness.view.state.doc.length).toBe(before)
    expect(lineOf(harness.entries[0])).toContain('preventedAfterBubble=1')
    expect(lineOf(harness.entries[0])).toContain('handledBy=cm6')
    // 没跑兜底 → bodyReturn=na（不是 true/false，也不是 missing）
    expect(lineOf(harness.entries[0])).toContain('bodyReturn=na')
    harness.dispose()
    harness.view.destroy()
  })

  it('非标题行上兜底跑了但命令不改文，记 handledBy=none（不是 cm6）', () => {
    const harness = mount(PLAIN_DOC)
    const before = harness.view.state.doc.length
    fireCtrlShiftDigit(harness.view)
    expect(harness.view.state.doc.length).toBe(before)
    expect(lineOf(harness.entries[0])).toContain('lineIsAtx=0')
    expect(lineOf(harness.entries[0])).toContain('bodyReturn=false')
    expect(lineOf(harness.entries[0])).toContain(`docLen=${before}->${before}`)
    expect(lineOf(harness.entries[0])).toContain('handledBy=none')
    harness.dispose()
    harness.view.destroy()
  })

  it('命令取不到时记 bodyReturn=missing，绝不静默', () => {
    const harness = mount(HEADING_DOC, { lookup: () => undefined })
    const before = harness.view.state.doc.length
    fireCtrlShiftDigit(harness.view)
    expect(harness.view.state.doc.length).toBe(before)
    expect(lineOf(harness.entries[0])).toContain('bodyReturn=missing')
    expect(lineOf(harness.entries[0])).toContain('handledBy=none')
    harness.dispose()
    harness.view.destroy()
  })

  it('Ctrl+Shift+非数字键记 kind=other：不跑兜底、不 preventDefault', () => {
    const harness = mount(PLAIN_DOC)
    const before = harness.view.state.doc.length
    const event = fireOtherCtrlShift(harness.view)
    const entry = harness.entries[0]
    expect(entry?.event).toBe('key-probe')
    const line = lineOf(entry)
    expect(line.startsWith('KEY_PROBE_V1 ')).toBe(true)
    expect(line).toContain('kind=other')
    expect(line).toContain('code=KeyA')
    expect(line).toContain('handledBy=none')
    expect(line).toContain('bodyReturn=na')
    expect(event.defaultPrevented).toBe(false)
    expect(harness.view.state.doc.length).toBe(before)
    // Ctrl+0（无 Shift）不是对照行，一条都不记
    harness.view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, key: '0', code: 'Digit0', ctrlKey: true }),
    )
    expect(harness.entries).toHaveLength(1)
    harness.dispose()
    harness.view.destroy()
  })

  it('Digit1–9 记 probe 行但不跑兜底（拿 Ctrl+Shift+5 做对照不许改文）', () => {
    const harness = mount(HEADING_DOC)
    const before = harness.view.state.doc.length
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: '%',
      code: 'Digit5',
      ctrlKey: true,
      shiftKey: true,
    })
    Object.defineProperty(event, 'keyCode', { value: 53 })
    harness.view.contentDOM.dispatchEvent(event)
    const line = lineOf(harness.entries[0])
    expect(line).toContain('kind=probe')
    expect(line).toContain('code=Digit5')
    expect(line).toContain('wouldMatchCtrlShift0=0')
    expect(line).toContain('bodyReturn=na')
    expect(line).toContain('handledBy=none')
    expect(harness.view.state.doc.length).toBe(before)
    expect(event.defaultPrevented).toBe(false)
    harness.dispose()
    harness.view.destroy()
  })

  it('读数条保留最近三条（新的在上），复制按钮写剪贴板', async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    const harness = mount(HEADING_DOC)
    fireCtrlShiftDigit(harness.view)
    fireCtrlShiftDigit(harness.view)
    fireOtherCtrlShift(harness.view)
    fireCtrlShiftDigit(harness.view)
    expect(harness.entries).toHaveLength(4)
    const shown = overlayLines().split('\n')
    expect(shown).toHaveLength(3)
    // 新的在上：第一条是最新一次（entries[3]）
    expect(shown[0]).toBe(lineOf(harness.entries[3]))
    expect(shown[2]).toBe(lineOf(harness.entries[1]))
    const button = document.getElementById('key-probe-copy')
    expect(button?.textContent).toBe('复制读数')
    ;(button as HTMLButtonElement).click()
    expect(writeText).toHaveBeenCalledTimes(1)
    const copied = writeText.mock.calls[0]?.[0] as string
    expect(copied).toBe(shown.join('\n'))
    expect(copied).toContain('KEY_PROBE_V1')
    harness.dispose()
    harness.view.destroy()
  })

  it('jsdom 无剪贴板（clipboard 缺失）时点复制不抛', () => {
    const harness = mount(PLAIN_DOC)
    fireCtrlShiftDigit(harness.view)
    const button = document.getElementById('key-probe-copy') as HTMLButtonElement | null
    expect(button).not.toBeNull()
    expect(() => button?.click()).not.toThrow()
    // 没有读数时复制的是就绪行，也不抛
    harness.dispose()
    harness.view.destroy()
    const again = mount(PLAIN_DOC)
    const emptyButton = document.getElementById('key-probe-copy') as HTMLButtonElement | null
    expect(() => emptyButton?.click()).not.toThrow()
    again.dispose()
    again.view.destroy()
  })

  it('页面上留可选中复制的读数（不翻目录也能回传）', () => {
    const harness = mount(PLAIN_DOC)
    fireCtrlShiftDigit(harness.view)
    const overlay = document.getElementById('key-probe-overlay')
    expect(overlay).not.toBeNull()
    expect(overlay?.textContent).toContain('KEY_PROBE_V1')
    expect(overlay?.style.userSelect).toBe('text')
    harness.dispose()
    expect(document.getElementById('key-probe-overlay')).toBeNull()
    harness.view.destroy()
  })
})
