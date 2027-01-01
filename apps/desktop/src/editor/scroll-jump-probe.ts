/**
 * R7-5 诊断探针（2.1.3 诊断版）：正文逐字删除时「个别行」仍跳（2.1.2 真机）。
 *
 * 只在检测到跳动/折行变化/跨行合并时记一条，事件名 `r7-5-jump`，同时落
 * `renderer.log`（`host.diag.report`）与 `main.log`（`host.diag.reportMain`，真机以
 * main.log 为准）。**不记全文**：只带光标前后 ≤40 字的片段（定位哪一行用）＋行号、
 * 列、行高、折行数、块类型、光标行/可见首末行、scrollTop/scrollHeight/clientHeight、
 * 三个时点的 scrollTop 位移（微任务后 / 双 rAF 后 / 180ms 后）。
 *
 * 判据：|ΔscrollTop| ≥ 4px（任一读点），或折行数变化，或行号变化（删换行合并）→ 记。
 * 平时零日志、零开销（只在 Backspace/Delete 时采三拍快照）。
 */
import type { Extension } from '@codemirror/state'
import { ViewPlugin } from '@codemirror/view'
import type { EditorView } from '@codemirror/view'
import { parseDocument } from '@md-studio/markdown-core'
import type { HostDiagEntry } from '../shared/diag'
import { reportRendererDiagnostic } from '../services/diagnostics'

/** 产物里唯一标记串（诊断版用；常规版不引入）。 */
export const R7_5_JUMP_PROBE_MARKER = 'R7_5_JUMP_PROBE_V1'

const DELTA_PX = 4
const SNIPPET_RADIUS = 16
const SETTLE_MS = 180

type WindowWithHost = Window & {
  readonly host?: {
    readonly diag?: {
      report(entry: HostDiagEntry): void
      reportMain?(entry: HostDiagEntry): void
    }
  }
}

interface Snap {
  readonly scrollTop: number
  readonly scrollHeight: number
  readonly clientHeight: number
  readonly docLen: number
  readonly lineNo: number
  readonly col: number
  readonly lineLen: number
  readonly lineH: number
  readonly rows: number
  readonly cursorTop: number
  readonly firstLine: number
  readonly lastLine: number
  readonly block: string
  readonly snippet: string
}

function lineElementAt(view: EditorView, pos: number): HTMLElement | null {
  try {
    const at = view.domAtPos(Math.max(0, Math.min(pos, view.state.doc.length)))
    const node = at.node
    const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement | null)
    return el?.closest<HTMLElement>('.cm-line') ?? null
  } catch {
    return null
  }
}

function blockKindAt(_view: EditorView, doc: string, pos: number): string {
  try {
    let kind = 'none'
    let bestSpan = Number.POSITIVE_INFINITY
    for (const block of parseDocument(doc).blocks) {
      if (block.from <= pos && block.to >= pos) {
        const span = block.to - block.from
        if (span < bestSpan) {
          bestSpan = span
          kind = block.kind
        }
      }
    }
    return kind
  } catch {
    return 'err'
  }
}

/** 采一拍读数；任何 DOM/布局 API 不可用（jsdom/异常）返回 null，绝不抛。 */
export function snapshotScrollState(view: EditorView): Snap | null {
  try {
    const scroller = view.scrollDOM
    const doc = view.state.doc
    const head = view.state.selection.main.head
    const line = doc.lineAt(head)
    const lineEl = lineElementAt(view, head)
    const rect = lineEl?.getBoundingClientRect() ?? null
    const style = lineEl ? getComputedStyle(lineEl) : null
    const lineH = style ? Number.parseFloat(style.lineHeight) || rect?.height || 0 : 0
    const rows = rect && lineH > 0 ? Math.max(1, Math.round(rect.height / lineH)) : 0
    let cursorTop = -1
    try {
      const coords = view.coordsAtPos(head)
      if (coords) {
        const scrollerRect = scroller.getBoundingClientRect()
        cursorTop = Math.round((coords.top - scrollerRect.top) * 10) / 10
      }
    } catch {
      // 无布局（jsdom）时不带光标视口位置
    }
    const ranges = view.visibleRanges
    const firstLine = ranges.length > 0 ? doc.lineAt(ranges[0]!.from).number : 0
    const lastLine = ranges.length > 0 ? doc.lineAt(ranges[ranges.length - 1]!.to).number : 0
    const col = head - line.from
    const text = line.text
    const snippet = text.slice(Math.max(0, col - SNIPPET_RADIUS), Math.min(text.length, col + SNIPPET_RADIUS))
    return {
      scrollTop: scroller.scrollTop,
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
      docLen: doc.length,
      lineNo: line.number,
      col,
      lineLen: text.length,
      lineH: Math.round(lineH * 10) / 10,
      rows,
      cursorTop,
      firstLine,
      lastLine,
      block: blockKindAt(view, doc.toString(), head),
      snippet,
    }
  } catch {
    return null
  }
}

function sendRecord(record: Readonly<Record<string, string | number | boolean | null>>, win: Window): void {
  const entry: HostDiagEntry = {
    level: 'info',
    event: 'r7-5-jump',
    message: JSON.stringify({ marker: R7_5_JUMP_PROBE_MARKER, ...record }),
    extra: {
      marker: R7_5_JUMP_PROBE_MARKER,
      line: typeof record['lineNo'] === 'number' ? record['lineNo'] : 0,
      delta: typeof record['delta150'] === 'number' ? record['delta150'] : 0,
      rows: `${String(record['rowsBefore'] ?? '')}->${String(record['rowsAfter'] ?? '')}`,
      block: String(record['block'] ?? ''),
      key: String(record['key'] ?? ''),
    },
  }
  try {
    reportRendererDiagnostic(entry, win)
  } catch {
    // 落盘失败不挡编辑
  }
  try {
    ;(win as WindowWithHost).host?.diag?.reportMain?.(entry)
  } catch {
    // 落盘失败不挡编辑
  }
}

/**
 * 探针扩展：挂在 `view.dom` 的 keydown capture（CM6 处理前采 before），
 * 之后微任务 / 双 rAF / 180ms 三拍采 after；命中判据才记。
 */
export function scrollJumpProbeExtension(): Extension {
  return ViewPlugin.fromClass(
    class {
      private readonly detach: () => void
      private readonly timers: number[] = []
      private readonly view: EditorView

      constructor(view: EditorView) {
        this.view = view
        const doc = view.dom.ownerDocument
        const win = doc.defaultView ?? window
        const onKeyDown = (event: KeyboardEvent): void => {
          try {
            if (event.key !== 'Backspace' && event.key !== 'Delete') return
            if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
            const target = event.target
            if (
              target instanceof HTMLElement &&
              (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')
            ) {
              return
            }
            const before = snapshotScrollState(view)
            if (!before) return
            let micro: Snap | null = null
            let raf2: Snap | null = null
            const key = event.key
            const viewRef = view
            queueMicrotask(() => {
              micro = snapshotScrollState(viewRef)
            })
            const raf = typeof win.requestAnimationFrame === 'function' ? win.requestAnimationFrame.bind(win) : null
            if (raf) {
              raf(() => {
                raf(() => {
                  raf2 = snapshotScrollState(viewRef)
                })
              })
            }
            const timer = win.setTimeout(() => {
              const after = snapshotScrollState(viewRef)
              if (!after) return
              const d = (snap: Snap | null): number =>
                snap ? Math.round((snap.scrollTop - before.scrollTop) * 10) / 10 : 0
              const deltaMicro = d(micro)
              const deltaRaf = d(raf2)
              const delta150 = d(after)
              const jumped = Math.max(Math.abs(deltaMicro), Math.abs(deltaRaf), Math.abs(delta150)) >= DELTA_PX
              const rowsChanged = after.rows !== before.rows
              const lineChanged = after.lineNo !== before.lineNo
              if (!jumped && !rowsChanged && !lineChanged) return
              sendRecord(
                {
                  key,
                  lineNo: before.lineNo,
                  col: before.col,
                  lineLen: before.lineLen,
                  lineH: before.lineH,
                  rowsBefore: before.rows,
                  rowsAfter: after.rows,
                  block: before.block,
                  snippet: before.snippet,
                  deltaMicro,
                  deltaRaf,
                  delta150,
                  scrollTopBefore: before.scrollTop,
                  scrollTopAfter: after.scrollTop,
                  scrollHeightBefore: before.scrollHeight,
                  scrollHeightAfter: after.scrollHeight,
                  clientHeight: before.clientHeight,
                  cursorTopBefore: before.cursorTop,
                  cursorTopAfter: after.cursorTop,
                  firstLineBefore: before.firstLine,
                  lastLineBefore: before.lastLine,
                  firstLineAfter: after.firstLine,
                  lastLineAfter: after.lastLine,
                  lineNoAfter: after.lineNo,
                  colAfter: after.col,
                  docLenBefore: before.docLen,
                  docLenAfter: after.docLen,
                },
                win,
              )
            }, SETTLE_MS)
            this.timers.push(timer)
          } catch {
            // 探针永不挡编辑
          }
        }
        view.dom.addEventListener('keydown', onKeyDown, true)
        this.detach = () => view.dom.removeEventListener('keydown', onKeyDown, true)
      }

      destroy(): void {
        this.detach()
        const win = this.view.dom.ownerDocument.defaultView ?? window
        for (const timer of this.timers) win.clearTimeout(timer)
      }
    },
  )
}
