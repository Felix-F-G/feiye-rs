// @vitest-environment jsdom
/**
 * #W346 红测装置：格内编辑态（textarea 持焦）下整扩展重配到 source 模式。
 *
 * 真机事实（Chief 2026-12-02 转锋哥读数）：光标在表格格子里按 Ctrl+/ 必卡死
 * （CPU≈8%、窗口可关、正文无响应）；空白文档不卡。Ctrl+/ 不走 CM6 keymap——
 * App.tsx window 级 keydown → setSourceMode → MarkdownEditor 重配 effect
 * （单一 dispatch：`compartment.reconfigure(previewExtension())`）。
 *
 * 本装置复刻该序列并全程计数：真实手势链进格编辑态 → textarea 持焦 → 整扩展
 * 重配（mode:'source'）→ 定时泵收异步尾巴。断的是「切换契约」：
 * ① 重配同步段有界（dispatch/focus/update 计数封顶）；
 * ② 泵后计数收敛（两次窗口零增长＝无自续环）；
 * ③ 编辑面拆净（textarea 不残留）＋ widget destroy 恰一次；
 * ④ 切完 view 可用（再派发一笔事务不抛、无表格 tile 残留）。
 *
 * jsdom 局限（已知、不装懂）：无布局/真焦点语义（hasFocus 的
 * `activeElement == contentDOM` 严格判在真 Chromium 才完整）、无原生
 * selectionchange 派发。复现不了卡死本身时，本装置仍钉住拆卸契约，卡死机理
 * 的最终读数以真机/DevTools 为准（票面记录缺口）。
 */
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { history } from '@codemirror/commands'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import { resolveTableEditField, TABLE_CELL_EDITOR_CLASS } from './table-edit'
import type { WidgetDescriptor, WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（table-edit.test 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = ['一行字。', '', '| 甲 | 乙 |', '| --- | --- |', '| 丙 | 丁 |', ''].join('\n')
const T_FROM = 6
const T_TO = 39

const ignoreLikeWidgets = (event: Event): boolean =>
  !(event.target instanceof Element && event.target.closest('[data-md-action]'))

interface Counters {
  creates: number
  destroys: number
  dispatches: number
  updates: number
  focusEvents: number
  syncError: unknown
}

/** DOM 结构照 widgets render/table.ts；create/destroy 挂计数。 */
function countedRegistry(c: Counters): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'table',
    placement: 'block',
    create: () => {
      c.creates++
      const table = document.createElement('table')
      table.className = 'md-table__grid'
      const thead = document.createElement('thead')
      const headerRow = document.createElement('tr')
      for (const text of ['甲', '乙']) {
        const th = document.createElement('th')
        th.textContent = text
        headerRow.appendChild(th)
      }
      thead.appendChild(headerRow)
      table.appendChild(thead)
      const tbody = document.createElement('tbody')
      for (const cells of [['丙', '丁']]) {
        const tr = document.createElement('tr')
        for (const text of cells) {
          const td = document.createElement('td')
          td.textContent = text
          tr.appendChild(td)
        }
        tbody.appendChild(tr)
      }
      table.appendChild(tbody)
      return {
        dom: table,
        destroy: () => {
          c.destroys++
        },
        ignoreEvent: ignoreLikeWidgets,
      }
    },
  }
  return new Map([['table', descriptor]])
}

function makeView(widgets: WidgetRegistry, counters: Counters): { view: EditorView; compartment: Compartment } {
  const compartment = new Compartment()
  const view = new EditorView({
    state: EditorState.create({
      doc: DOC,
      extensions: [
        markdown(),
        history(),
        EditorView.updateListener.of(() => {
          counters.updates++
        }),
        compartment.of(createPreviewExtension({ widgets })),
      ],
    }),
    parent: document.body,
  })
  // 计数 dispatch（真机路径只此一口）；封顶防同步死环挂死测试进程。
  const original = view.dispatch.bind(view)
  const guard = (input: Parameters<EditorView['dispatch']>[0]): void => {
    if (++counters.dispatches > 50) {
      throw new Error(`#W346 dispatch 失控：累计 ${counters.dispatches} 笔（同步段自续环）`)
    }
    original(input)
  }
  view.dispatch = guard as typeof view.dispatch
  view.focus()
  return { view, compartment }
}

function cellsOf(view: EditorView): HTMLElement[] {
  const grid = view.contentDOM.querySelector('table.md-table__grid')
  return grid ? Array.from(grid.querySelectorAll('th,td')) : []
}

function fireMouse(target: Element, type: string, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

/** 桩坐标：jsdom 无几何（table-edit.test 同款）。 */
function spyCoords(view: EditorView, x: number, pos: number): void {
  vi.spyOn(view, 'posAtCoords').mockImplementation((coords: { x: number }) => {
    if (coords.x !== x) throw new Error(`posAtCoords 未建模的坐标 x=${coords.x}`)
    return pos
  })
  vi.spyOn(view, 'posAndSideAtCoords').mockImplementation((coords: { x: number }) => {
    if (coords.x !== x) throw new Error(`posAndSideAtCoords 未建模的坐标 x=${coords.x}`)
    return { pos, assoc: 1 }
  })
}

async function pump(rounds: number): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    if (typeof requestAnimationFrame === 'function') {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    }
  }
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('#W346：格内编辑态 → 切源码模式的拆卸契约', () => {
  test('编辑态下整扩展重配到 source：有界、拆净、view 可用', async () => {
    const counters: Counters = {
      creates: 0,
      destroys: 0,
      dispatches: 0,
      updates: 0,
      focusEvents: 0,
      syncError: null,
    }
    const { view, compartment } = makeView(countedRegistry(counters), counters)
    view.contentDOM.addEventListener('focus', () => counters.focusEvents++, true)

    // ① 真实手势链进格编辑态（单击 body cell，M1-259 路径）。
    const cells = cellsOf(view)
    expect(cells.length).toBeGreaterThan(2)
    spyCoords(view, 21, T_FROM)
    fireMouse(cells[2]!, 'mousedown', { detail: 1, buttons: 1, clientX: 21, clientY: 1 })
    const upTarget = cellsOf(view)[2] ?? cells[2]!
    fireMouse(upTarget, 'mouseup', { detail: 1, buttons: 0, clientX: 21, clientY: 1 })

    const edit = view.state.field(resolveTableEditField(view.state), false)
    expect(edit).not.toBeNull()
    expect(edit!.from).toBe(T_FROM)
    expect(edit!.to).toBe(T_TO)
    // 编辑面物化且持焦（真机卡死前提）。
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
    expect(editor).not.toBeNull()
    expect(document.activeElement).toBe(editor)
    // doc 选区落在表格块内（真机状态前提）。
    const head = view.state.selection.main.head
    expect(head).toBeGreaterThanOrEqual(T_FROM)
    expect(head).toBeLessThanOrEqual(T_TO)

    const afterEnter = { ...counters }

    // ② 复刻 App.tsx 切换路径：整扩展重配到 source（同一条 dispatch）。
    try {
      view.dispatch({
        effects: compartment.reconfigure(createPreviewExtension({ widgets: countedRegistry(counters), mode: 'source' })),
      })
    } catch (error) {
      counters.syncError = error
    }
    expect(counters.syncError).toBeNull()

    // 同步段封顶：重配 1 笔＋容错余量；focus 事件不得自续。
    const syncDispatches = counters.dispatches - afterEnter.dispatches
    expect(syncDispatches).toBeLessThanOrEqual(3)
    const syncFocus = counters.focusEvents
    expect(syncFocus).toBeLessThan(50)

    // ③ 泵尽异步尾巴，两次窗口零增长＝收敛（rAF/timer 自续环在此现形）。
    await pump(30)
    const settled = { ...counters }
    await pump(30)
    expect(counters.dispatches).toBe(settled.dispatches)
    expect(counters.updates).toBe(settled.updates)
    expect(counters.focusEvents).toBe(settled.focusEvents)

    // ④ 拆卸契约：编辑面不残留；widget destroy 恰一次；无表格 tile。
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
    expect(counters.destroys).toBe(counters.creates)
    expect(view.contentDOM.querySelector('table.md-table__grid')).toBeNull()

    // ⑤ 切完可用：再派发一笔选区事务不抛；view 状态自洽。
    expect(() => view.dispatch({ selection: { anchor: 0 } })).not.toThrow()
    expect(view.state.selection.main.head).toBe(0)
  })

  test('#W346 往返：source 再切回 hybrid，格子编辑态不得复活', async () => {
    const counters: Counters = {
      creates: 0,
      destroys: 0,
      dispatches: 0,
      updates: 0,
      focusEvents: 0,
      syncError: null,
    }
    const { view, compartment } = makeView(countedRegistry(counters), counters)
    view.contentDOM.addEventListener('focus', () => counters.focusEvents++, true)

    // 进格编辑态 → 切 source（拆净已由上一条钉住）→ 切回 hybrid。
    const cells = cellsOf(view)
    spyCoords(view, 21, T_FROM)
    fireMouse(cells[2]!, 'mousedown', { detail: 1, buttons: 1, clientX: 21, clientY: 1 })
    fireMouse(cells[2]!, 'mouseup', { detail: 1, buttons: 0, clientX: 21, clientY: 1 })
    expect(view.state.field(resolveTableEditField(view.state), false)).not.toBeNull()

    // B1 契约（#W396 批B）：光标在表内时切回 hybrid 会微任务主动恢复格编辑态
    // （enterTableCellEdit 语义、现场重算新 ref，非残留值复活）。本测判别面是
    // 「不得用残留 field 值复活」，与 B1 正交：切走前把光标移出表格，恢复触发面
    // 不成立，「不复活」本意原样可判。
    view.dispatch({ selection: { anchor: 0 } })

    view.dispatch({
      effects: compartment.reconfigure(createPreviewExtension({ widgets: countedRegistry(counters), mode: 'source' })),
    })
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()

    // 切回 hybrid：编辑会话应已随拆卸终结——不得用残留 field 值复活格编辑面、抢焦点。
    view.dispatch({
      effects: compartment.reconfigure(createPreviewExtension({ widgets: countedRegistry(counters) })),
    })
    await pump(20)

    const editorBack = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
    expect(editorBack).toBeNull()
    expect(view.state.field(resolveTableEditField(view.state), false)).toBeNull()
    expect(document.activeElement).not.toBe(editorBack)
  })
})
