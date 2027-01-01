// @vitest-environment jsdom
/**
 * R7-5 诊断探针（2.1.3）：正文 Backspace 删除后 scrollTop 跳动 ≥ 4px 时记一条
 * `r7-5-jump`（renderer.log 的 host.diag.report + main.log 的 host.diag.reportMain），
 * 不跳不记；探针不挡编辑、不抛。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { scrollJumpProbeExtension } from './scroll-jump-probe'

type DiagHost = {
  diag: { report: (entry: unknown) => void; reportMain?: (entry: unknown) => void }
}

let view: EditorView | null = null

function makeView(): EditorView {
  view = new EditorView({
    state: EditorState.create({
      doc: '第一段普通文本，用来验证逐字删除。\n\n第二段普通文本。\n',
      extensions: [scrollJumpProbeExtension()],
    }),
    parent: document.body,
  })
  return view
}

async function pressBackspace(target: EditorView, jumpPx: number): Promise<void> {
  target.contentDOM.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }),
  )
  if (jumpPx !== 0) target.scrollDOM.scrollTop = jumpPx
  await new Promise((resolve) => setTimeout(resolve, 260))
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  ;(window as unknown as { host?: DiagHost }).host = {
    diag: { report: vi.fn(), reportMain: vi.fn() },
  }
})

afterEach(() => {
  view?.destroy()
  view = null
  delete (window as unknown as { host?: DiagHost }).host
  vi.restoreAllMocks()
})

describe('R7-5 诊断探针（r7-5-jump）', () => {
  it('Backspace 后 scrollTop 跳 ≥4px → renderer.log 与 main.log 各记一条 r7-5-jump（带行号/块/行高/折行/Δ）', async () => {
    const target = makeView()
    const host = (window as unknown as { host?: DiagHost }).host
    await pressBackspace(target, 80)
    const report = host?.diag.report as unknown as ReturnType<typeof vi.fn>
    const reportMain = host?.diag.reportMain as unknown as ReturnType<typeof vi.fn>
    expect(report).toHaveBeenCalledTimes(1)
    expect(reportMain).toHaveBeenCalledTimes(1)
    const entry = report.mock.calls[0]![0] as { event: string; message: string; extra: Record<string, unknown> }
    expect(entry.event).toBe('r7-5-jump')
    const body = JSON.parse(entry.message) as Record<string, unknown>
    expect(body['marker']).toBe('R7_5_JUMP_PROBE_V1')
    expect(body['key']).toBe('Backspace')
    expect(body['delta150']).toBe(80)
    expect(body['lineNo']).toBe(1)
    expect(body['block']).toBe('paragraph')
    expect(typeof body['rowsBefore']).toBe('number')
    expect(typeof body['snippet']).toBe('string')
    expect(entry.extra['line']).toBe(1)
    expect(entry.extra['delta']).toBe(80)
    // 只带光标附近片段，不带全文（全文 30 字，snippet ≤32 字）。
    expect(String(body['snippet']).length).toBeLessThanOrEqual(32)
  })

  it('不跳（scrollTop 不变）→ 不记（零日志）', async () => {
    const target = makeView()
    const host = (window as unknown as { host?: DiagHost }).host
    await pressBackspace(target, 0)
    expect(host?.diag.report as unknown as ReturnType<typeof vi.fn>).not.toHaveBeenCalled()
    expect(host?.diag.reportMain as unknown as ReturnType<typeof vi.fn>).not.toHaveBeenCalled()
  })
})
