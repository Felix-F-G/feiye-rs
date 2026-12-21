// @vitest-environment jsdom
/**
 * #W382 / m1-267①② 红测：模式切换与格内编辑态的「同步拍」契约。
 *
 * 装置复用 #W346（preview.source-mode-cell-edit.test.ts）：editor-core 假 registry
 * 下编辑面能物化且持焦，进格走真实手势链。断言全走稳定公共口（isCellEditActive／
 * 编辑面 DOM 类名），不摸 field 身份——修法②把单例 field 改随装配实例后身份换新，
 * 公共口语义不变（绿笔不改本文件断言）。
 *
 * 两条各钉一个判别信号（headless 无真实焦点链，按 Chief #W382 令钉「拆卸时残留
 * ⇒ 同拍残留／二次物化」的可测面——M1-267 夺焦闭环的可判别信号）：
 * - A（m1-267① 判别面）：切源码的重配同拍，格内编辑态必须已终结。修前清空排微任务、
 *   赶不上同拍（preview.ts 终结插件注释自证「微任务不会插进进行中的 CM6 update」）
 *   ⇒ isCellEditActive 同拍残留 true ⇒ 红。本测判的是「重配-only 笔形状」（今日
 *   app 侧切换笔形状）下同拍残留；修法①（重配出生点同笔预清，契约钉见 test D）
 *   在 app 边界治它；②落地后残留结构性消失，本测在 editor-core 装置亦转绿——
 *   ①的定位＝同拍显式终结的保险（Chief 条件 6）。
 * - B（m1-267②/M1-268 判别面）：切回 hybrid 的同拍，装饰层不得借残留值二次物化格
 *   编辑面（M1-268 夺焦闭环的燃料）。修前单例 field 值跨重配存活 ⇒ 同拍 transient
 *   textarea 物化 ⇒ 红。本测由修法②治绿（field 随装配实例，残留不可跨重配存活）。
 * - C（冻结形状回归钉，锋哥真机日志判据）：真机两段会话 39 切只卡 2 次，全部落在
 *   1.5.1-acceptance.md 那张六列空格表（docLen 4056、cellEdit=true、Ctrl+/ 落点
 *   TEXTAREA）；同前提四列长文档表 4/4 不卡 ⇒ 格内编辑态必要不充分，表形状参与。
 *   本测用同形状六列表（「结果」「你看到什么」整列空格子＋超长备注）走 B 的同一
 *   判别面，覆盖空格列路径。修前红已验证（2026-12-02，b25b15ba 后补形状，红读数
 *   记票尾）；修后由②治绿。
 * - D（①契约钉）：同笔 [setTableEdit.of(null), 重配] → 同拍终结。修前即绿——
 *   语义本就成立，缺的是重配出生点没这么派；此钉锁住①依赖的 effect 序
 *   （预清排在重配之前、同笔事务），防止后人重排或摘除预清。
 */
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { history } from '@codemirror/commands'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import { isCellEditActive, setTableEdit, TABLE_CELL_EDITOR_CLASS } from './table-edit'
import type { WidgetDescriptor, WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（#W346 装置同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = ['一行字。', '', '| 甲 | 乙 |', '| --- | --- |', '| 丙 | 丁 |', ''].join('\n')
const T_FROM = 6

/** 表形状（假 registry 的 DOM 骨架；缺省＝#W346 两列小表）。 */
interface TableShape {
  header: string[]
  rows: string[][]
}

/**
 * 真机冻结同款六列表（tests/manual/1.5.1-acceptance.md「一、回填表」源文照抄）：
 * 「结果」「你看到什么」两列整列空格子，第 1 行备注超长句——锋哥日志里唯一卡死的
 * 表形状。docLen 全文 4056，判别面只在表块本身，夹具取表块＋所属标题。
 */
const DOC6 = [
  '## 一、回填表',
  '',
  '| 格 | 验什么 | 跟上次比 | 结果 | 你看到什么 | 备注（可以写一句原话） |',
  '|---|---|---|---|---|---|',
  '| 1 | 点进格子还是会跳（**已知问题**，本版不判） | 上版你提的，本版未修完 | 本格不判 | | 已知问题：刚滚过之后点表格里的格子，页面会往下窜一屏（不会到文末；根因已定位，1.5.2 修），本版不判 |',
  '| 2 | 格子里选中文字点右键，出的是字的那几项 | 本版新改（上版你问的） | | | |',
  '| 3 | 右键菜单能直接插入表格、代码块、引用等 | 本版新加 | | | |',
  '| 4 | 代码块里点右键只剩剪切那几项 | 本版新改 | | | |',
  '| 5 | 表格点格直打、Tab 跳格、收尾不丢字 | 照旧（回归核对） | | | |',
  '| 6 | 表格右键照样能用，插入行真加行 | 照旧（回归核对） | | | |',
  '| 7 | 打开文件记住上次那处 | 照旧（回归核对） | | | |',
  '| 8 | 光标停的那行有一层淡底色 | 照旧（回归核对） | | | |',
].join('\n')
const T_FROM6 = DOC6.indexOf('|')

const FREEZE_SHAPE: TableShape = {
  header: ['格', '验什么', '跟上次比', '结果', '你看到什么', '备注（可以写一句原话）'],
  rows: [
    ['1', '点进格子还是会跳（**已知问题**，本版不判）', '上版你提的，本版未修完', '本格不判', '', '已知问题：刚滚过之后点表格里的格子，页面会往下窜一屏（不会到文末；根因已定位，1.5.2 修），本版不判'],
    ['2', '格子里选中文字点右键，出的是字的那几项', '本版新改（上版你问的）', '', '', ''],
    ['3', '右键菜单能直接插入表格、代码块、引用等', '本版新加', '', '', ''],
    ['4', '代码块里点右键只剩剪切那几项', '本版新改', '', '', ''],
    ['5', '表格点格直打、Tab 跳格、收尾不丢字', '照旧（回归核对）', '', '', ''],
    ['6', '表格右键照样能用，插入行真加行', '照旧（回归核对）', '', '', ''],
    ['7', '打开文件记住上次那处', '照旧（回归核对）', '', '', ''],
    ['8', '光标停的那行有一层淡底色', '照旧（回归核对）', '', '', ''],
  ],
}

const ignoreLikeWidgets = (event: Event): boolean =>
  !(event.target instanceof Element && event.target.closest('[data-md-action]'))

interface Counters {
  creates: number
  destroys: number
  dispatches: number
  updates: number
  focusEvents: number
}

function freshCounters(): Counters {
  return { creates: 0, destroys: 0, dispatches: 0, updates: 0, focusEvents: 0 }
}

/** DOM 结构照 widgets render/table.ts；create/destroy 挂计数（#W346 装置同款）。 */
function countedRegistry(c: Counters, shape: TableShape = { header: ['甲', '乙'], rows: [['丙', '丁']] }): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'table',
    placement: 'block',
    create: () => {
      c.creates++
      const table = document.createElement('table')
      table.className = 'md-table__grid'
      const thead = document.createElement('thead')
      const headerRow = document.createElement('tr')
      for (const text of shape.header) {
        const th = document.createElement('th')
        th.textContent = text
        headerRow.appendChild(th)
      }
      thead.appendChild(headerRow)
      table.appendChild(thead)
      const tbody = document.createElement('tbody')
      for (const cells of shape.rows) {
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

function makeView(
  widgets: WidgetRegistry,
  counters: Counters,
  doc: string = DOC,
): { view: EditorView; compartment: Compartment } {
  const compartment = new Compartment()
  const view = new EditorView({
    state: EditorState.create({
      doc,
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
      throw new Error(`#W382 dispatch 失控：累计 ${counters.dispatches} 笔（同步段自续环）`)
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

/** 桩坐标：jsdom 无几何（#W346 装置同款）。 */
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

/** 真实手势链进格编辑态（单击 cell，#W346 同款），断言三前提全在。 */
function enterCellEdit(
  view: EditorView,
  cellIndex = 2,
  x = 21,
  pos = T_FROM,
): HTMLTextAreaElement {
  const cells = cellsOf(view)
  expect(cells.length, '装置前提：表格 tile 已物化').toBeGreaterThan(cellIndex)
  spyCoords(view, x, pos)
  fireMouse(cells[cellIndex]!, 'mousedown', { detail: 1, buttons: 1, clientX: x, clientY: 1 })
  const upTarget = cellsOf(view)[cellIndex] ?? cells[cellIndex]!
  fireMouse(upTarget, 'mouseup', { detail: 1, buttons: 0, clientX: x, clientY: 1 })
  const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
  expect(editor, '进格前提：编辑面物化').not.toBeNull()
  expect(document.activeElement, '进格前提：编辑面持焦（真机卡死前提）').toBe(editor)
  expect(isCellEditActive(view.state), '进格前提：编辑态置位').toBe(true)
  return editor as HTMLTextAreaElement
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('#W382：模式切换 × 格内编辑态同步契约（m1-267①②）', () => {
  test('A·切源码重配同拍：格内编辑态同步终结（修前微任务清空赶不上同拍 ⇒ 红）', () => {
    const counters = freshCounters()
    const { view, compartment } = makeView(countedRegistry(counters), counters)
    view.contentDOM.addEventListener('focus', () => counters.focusEvents++, true)
    enterCellEdit(view)
    const afterEnter = { ...counters }

    // 复刻 App.tsx 切换路径：整扩展重配到 source（同一条 dispatch）。
    view.dispatch({
      effects: compartment.reconfigure(
        createPreviewExtension({ widgets: countedRegistry(counters), mode: 'source' }),
      ),
    })

    // 同步段有界（重配 1 笔＋容错余量；focus 不得自续）。
    expect(counters.dispatches - afterEnter.dispatches).toBeLessThanOrEqual(3)
    expect(counters.focusEvents).toBeLessThan(50)

    // 同拍（未泵任何微任务）：编辑态必须已终结——修前单例残留 true ⇒ 本行红。
    expect(isCellEditActive(view.state)).toBe(false)
    // 源码装配无 tile：编辑面同拍拆净（拆卸本就同步，修前即绿，作护栏）。
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
  })

  test('B·切回 hybrid 同拍：不得借残留二次物化格编辑面（M1-268 夺焦闭环燃料 ⇒ 红）', async () => {
    const counters = freshCounters()
    const { view, compartment } = makeView(countedRegistry(counters), counters)
    view.contentDOM.addEventListener('focus', () => counters.focusEvents++, true)
    enterCellEdit(view)

    // B1 契约（#W396 批B）：光标在表内时切回 hybrid 会微任务恢复格编辑态——那本测
    // 判别的「不借残留」就混进了「主动恢复」。本测只判残留机制，与 B1 正交：切走前
    // 把光标移出表格（文首），恢复触发面不成立，「泵尽拆净」本意原样可判。
    view.dispatch({ selection: { anchor: 0 } })

    // 切 source（刻意不泵：修前微任务终结是唯一清空者，让它排在队里）→ 切回 hybrid。
    view.dispatch({
      effects: compartment.reconfigure(
        createPreviewExtension({ widgets: countedRegistry(counters), mode: 'source' }),
      ),
    })
    view.dispatch({
      effects: compartment.reconfigure(createPreviewExtension({ widgets: countedRegistry(counters) })),
    })

    // 同拍断言：不得借残留物化编辑面——修前单例残留 ⇒ transient textarea ⇒ 本行红。
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
    expect(isCellEditActive(view.state)).toBe(false)

    // 收敛：泵尽异步尾巴后仍拆净、计数无自续。
    await pump(30)
    const settled = { ...counters }
    await pump(30)
    expect(counters.dispatches).toBe(settled.dispatches)
    expect(counters.updates).toBe(settled.updates)
    expect(counters.focusEvents).toBe(settled.focusEvents)
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
    expect(isCellEditActive(view.state)).toBe(false)
  })

  test('C·冻结形状（六列空格表）切回 hybrid 同拍：不借残留二次物化（锋哥真机判据形状 ⇒ 修前红）', async () => {
    const counters = freshCounters()
    const { view, compartment } = makeView(countedRegistry(counters, FREEZE_SHAPE), counters, DOC6)
    view.contentDOM.addEventListener('focus', () => counters.focusEvents++, true)
    // 真机场景同落点：编辑落在「结果」列空格子（body 第 2 行 × col 3 ＝ cells[15]）。
    enterCellEdit(view, 15, 21, T_FROM6)
    expect(isCellEditActive(view.state)).toBe(true)

    // B1 契约（#W396 批B）：光标在表内时切回 hybrid 会微任务恢复格编辑态——同 B 的
    // 处置，切走前把光标移出表格，本测只判残留机制。
    view.dispatch({ selection: { anchor: 0 } })

    view.dispatch({
      effects: compartment.reconfigure(
        createPreviewExtension({ widgets: countedRegistry(counters, FREEZE_SHAPE), mode: 'source' }),
      ),
    })
    view.dispatch({
      effects: compartment.reconfigure(
        createPreviewExtension({ widgets: countedRegistry(counters, FREEZE_SHAPE) }),
      ),
    })

    // 同拍断言：与 B 同判别面，冻结形状（整列空格子）下照样不得复活编辑面。
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
    expect(isCellEditActive(view.state)).toBe(false)

    // 收敛：泵尽异步尾巴后仍拆净、计数无自续。
    await pump(30)
    const settled = { ...counters }
    await pump(30)
    expect(counters.dispatches).toBe(settled.dispatches)
    expect(counters.updates).toBe(settled.updates)
    expect(counters.focusEvents).toBe(settled.focusEvents)
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
    expect(isCellEditActive(view.state)).toBe(false)
  })

  test('D·①契约钉：同笔 [预清 effect, 重配] → 同拍终结（effect 序锁定；修前即绿——缺的是出生点没这么派）', () => {
    const counters = freshCounters()
    const { view, compartment } = makeView(countedRegistry(counters), counters)
    enterCellEdit(view)

    // 复刻修法①后的模式切换笔形状：预清 effect 排在 reconfigure 之前、同一笔事务。
    view.dispatch({
      effects: [
        setTableEdit.of(null),
        compartment.reconfigure(
          createPreviewExtension({ widgets: countedRegistry(counters), mode: 'source' }),
        ),
      ],
    })

    expect(isCellEditActive(view.state)).toBe(false)
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
  })
})

/**
 * #W395 批A红测（m1-267② 装置漏改回归）：真装配换格写回。
 *
 * 背景（真机 1.5.3 P0 丢字）：e982983f 把真装配从挂模块单例 tableEditField 换成
 * 实例＋slot，mouse-selection.ts 三处编辑态读口没跟着换——真机单例未挂，读口恒
 * undefined ⇒ sameCell 恒 false ⇒ 换格写回分支静默跳过 ⇒ 旧格 textarea 随 tile
 * 重建销毁，打的字从未落 doc。本测装置即真装配语义（makeView 只挂
 * createPreviewExtension，**不显式补挂单例**——装置补挂会掩盖本回归，这正是
 * e982983f 之后单测全绿仍漏网的原因）。
 */
describe('#W395 批A：真装配换格写回（不挂单例装置）', () => {
  test('A格打字→点B格：写回必须落 doc（真机 1.5.3 P0 丢字 ⇒ 修前红）', () => {
    const counters = freshCounters()
    const { view } = makeView(countedRegistry(counters), counters)

    // 点 A 格进编辑态（真实手势链，enterCellEdit 三前提全断）。
    const editorA = enterCellEdit(view, 2, 21, T_FROM)
    editorA.value = 'XYZ' // 模拟打字：只进 textarea，doc 未动（与真机一致）
    expect(view.state.doc.toString()).not.toContain('XYZ')

    // 换格点 B 格（tile 已随编辑态重建，重新取格；cellsOf 序 [th甲, th乙, td丙, td丁]）。
    // 坐标桩换成两落点兜底版（posAtDOM 是主路，坐标桩只兜底）：21→A 格 span、22→丁 span
    //（37＝『| 丙 | 丁 |』的丁，DOC 第 5 行 30 起）。
    vi.spyOn(view, 'posAtCoords').mockImplementation((c: { x: number }) =>
      c.x === 21 ? T_FROM : 37,
    )
    vi.spyOn(view, 'posAndSideAtCoords').mockImplementation((c: { x: number }) =>
      c.x === 21 ? { pos: T_FROM, assoc: 1 } : { pos: 37, assoc: 1 },
    )
    fireMouse(cellsOf(view)[3]!, 'mousedown', { detail: 1, buttons: 1, clientX: 22, clientY: 2 })

    // 换格前提：B 格编辑面物化（编辑态本身走 resolver 写面，真机仍好）。
    const editorB = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
    expect(editorB, '换格前提：B 格编辑面物化').not.toBeNull()
    // 1.5.2 语义：旧格先写回退态再进新格 ⇒ doc 变 `| XYZ | 丁 |`。
    // 修前：mouse-selection 读口 undefined ⇒ 写回静默跳过 ⇒ 本行红。
    expect(view.state.doc.toString()).toContain('| XYZ | 丁 |')
  })
})

/**
 * #W396 批B红测（B1 触发面，M1-268 残留第二机制）：source→hybrid 切回后，光标仍
 * 在表格块内且无格编辑态 ⇒ 装饰层 table 分支「isActive 且无编辑态 → 什么都不发」
 * 的真空态把整表留在源码（真机「表格还是无法切换回渲染模式，其他格式可以」）。
 * B1 契约（锋哥拍板，经 Chief #W396 转达）：切回 hybrid 后主动恢复光标所在格的
 * 编辑态（enterTableCellEdit 同款语义），整表回渲染 tile＋目标格编辑面，光标不丢。
 *
 * 装置同批A：makeView 真装配（**不显式挂单例**），切换笔同既有 A/B 测——
 * compartment.reconfigure(createPreviewExtension({mode}))，与真机 app 侧同型。
 */
describe('#W396 批B：B1 切回 hybrid 光标落回原格（不挂单例装置）', () => {
  /** 「甲」格内容位（DOC 第 3 行 `| 甲 | 乙 |` 从 5 起；cell 修剪区间口径不进断言）。 */
  const JIA = DOC.indexOf('甲')

  /** 场景装置：光标落表内甲格 → 切 source → 切回 hybrid（光标跨重配保留）。 */
  function switchBackWithCursorInTable(counters: Counters): { view: EditorView } {
    const { view, compartment } = makeView(countedRegistry(counters), counters)
    view.dispatch({ selection: { anchor: JIA } })
    expect(view.state.selection.main.head, '装置前提：光标在甲格内').toBe(JIA)
    view.dispatch({
      effects: compartment.reconfigure(
        createPreviewExtension({ widgets: countedRegistry(counters), mode: 'source' }),
      ),
    })
    view.dispatch({
      effects: compartment.reconfigure(createPreviewExtension({ widgets: countedRegistry(counters) })),
    })
    return { view }
  }

  test('①切回 hybrid：光标原在表内 → 恢复原格编辑态、tile 物化、编辑面持焦 ⇒ 修前红', async () => {
    const counters = freshCounters()
    const { view } = switchBackWithCursorInTable(counters)
    await pump(5)

    // B1 后：编辑态恢复、编辑面物化且持焦（光标落回原格的可见面）。
    expect(isCellEditActive(view.state), 'B1：应恢复原格编辑态（切回后光标在表内）').toBe(true)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
    expect(editor, 'B1：编辑面应物化').not.toBeNull()
    expect(document.activeElement, 'B1：光标应落回原格编辑面').toBe(editor)
    expect((editor as HTMLTextAreaElement).value, 'B1：落回的应是光标所在那格（甲）').toBe('甲')
    // 整块回到渲染 tile：格子网格在 DOM（非整表源码裸奔）。
    expect(cellsOf(view).length, 'B1：表格 tile 应已物化').toBeGreaterThan(0)
  })

  test('②切回 hybrid：表内无编辑态的「整表源码」真空态不得驻留 ⇒ 修前红', async () => {
    const counters = freshCounters()
    const { view } = switchBackWithCursorInTable(counters)
    await pump(5)

    // 真空态判据（#W394 缺陷②机核同款）：表格块既无 tile 又无编辑面 = 整块源码裸奔。
    // 修前：装饰层 isActive 且无编辑态什么都不发，泵后仍真空 ⇒ 两行全红。
    expect(cellsOf(view).length, '真空态不得驻留：tile 应已物化').toBeGreaterThan(0)
    expect(
      view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`),
      '真空态不得驻留：编辑面应在',
    ).not.toBeNull()
  })

  test('③窄口径反例：光标不在表内时切回 hybrid 不得自动进格编辑（护栏钉，防扩成 B3）', async () => {
    const counters = freshCounters()
    const { view, compartment } = makeView(countedRegistry(counters), counters)
    // 光标在文首（表外）：切回后应保持无编辑态，任何自动恢复都是越权扩张。
    view.dispatch({ selection: { anchor: 0 } })
    view.dispatch({
      effects: compartment.reconfigure(
        createPreviewExtension({ widgets: countedRegistry(counters), mode: 'source' }),
      ),
    })
    view.dispatch({
      effects: compartment.reconfigure(createPreviewExtension({ widgets: countedRegistry(counters) })),
    })
    await pump(5)

    expect(isCellEditActive(view.state), '表外光标不得自动进格编辑').toBe(false)
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
    // 无自续：B1 触发链至多一笔恢复 dispatch，不得出现分批追加的额外笔。
    expect(counters.dispatches, '触发链 dispatch 有界（重配 2＋恢复 ≤1＋装置基线）').toBeLessThan(10)
  })
})

/**
 * #W397 批C 判别面（真实键盘事件链）：「回填表写字填不进去」与「换行点走字消失」
 * 是否同一条的本地读数与契约钉。
 *
 * 探查读数（2026-12-03，本文件探查版实跑）：逐字 keydown→文本增量→input 事件链
 * 打 'XYZ'——①textarea.value="丙XYZ"（字进编辑面）；②doc 不含 'XYZ'（打字当下
 * 不落 doc：编辑面无 input 监听，table-edit.ts 只接 Enter/Tab 收尾）；③点乙格后
 * doc 含 `| 丙XYZ | 丁 |`（换格写回落对行）；④打字过程编辑面身份不变（无重建）。
 * 乙格内 Enter＝收尾退出格编辑（isCellEditActive 同拍翻 false、编辑面拆净、doc
 * 保留）——格内不产生换行，按设计语义照实钉住。
 *
 * 判别结论：两症状共享同一条「换格/收尾才写回」链，本地装置打字面正常，「填不进
 * 去」不可复现（若真机是打字当下格内就看不见字，属焦点/IME 面，需真机读数判）。
 * 本测钉现状三拍契约：字进编辑面／换格前 doc 无／换格后 doc 有。与批A（499b4802）
 * 的差别：批A 用一次性赋值模拟打字，本测走逐字事件链——把「真实打字面」也钉进
 * 判据。jsdom 无键盘默认插入行为，value 增量是 keydown 默认动作的装置模拟，非
 * 「.value= 一次性赋值」。
 */
describe('#W397 批C：真实键盘事件链打字三拍（不挂单例装置）', () => {
  test('打字进编辑面、doc 等收尾写回：三拍契约（字进面／换格前 doc 无／换格后 doc 有）', async () => {
    const counters = freshCounters()
    const { view } = makeView(countedRegistry(counters), counters)
    const editorA = enterCellEdit(view, 2, 21, T_FROM)

    // 逐字真实事件链：keydown → value 增量（默认动作模拟）→ input。
    const typeInto = (ed: HTMLTextAreaElement, text: string): void => {
      for (const ch of text) {
        ed.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }))
        ed.value += ch
        ed.dispatchEvent(new Event('input', { bubbles: true }))
      }
    }
    typeInto(editorA, 'XYZ')

    // ① 字进编辑面（初值＝格文本「丙」，追加后「丙XYZ」）。
    expect(editorA.value, '①打字必须进编辑面').toBe('丙XYZ')
    // ② 换格前 doc 不动：现状＝每键不落 doc，写回只在换格/收尾（table-edit.ts 只接
    //    Enter/Tab，无 input 监听）。若有人改成「打字即写回」或写回链再断，本行翻红。
    expect(view.state.doc.toString(), '②换格前 doc 不得含打字内容（写回只在收尾）').not.toContain('XYZ')
    // ④ 打字过程编辑面不重建（同元素身份）。
    expect(
      view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`),
      '④打字过程编辑面身份不变',
    ).toBe(editorA)

    // ③ 点乙格：写回必须落 doc（批A 同款两落点坐标桩；丁＝37，DOC 第 5 行 30 起）。
    vi.spyOn(view, 'posAtCoords').mockImplementation((c: { x: number }) =>
      c.x === 21 ? T_FROM : 37,
    )
    vi.spyOn(view, 'posAndSideAtCoords').mockImplementation((c: { x: number }) =>
      c.x === 21 ? { pos: T_FROM, assoc: 1 } : { pos: 37, assoc: 1 },
    )
    fireMouse(cellsOf(view)[3]!, 'mousedown', { detail: 1, buttons: 1, clientX: 22, clientY: 2 })
    const docText = view.state.doc.toString()
    expect(docText, '③换格写回必须落 doc').toContain('| 丙XYZ | 丁 |')
    // 落对行：丁所在第 5 行。
    const line = docText.split('\n').find((l) => l.includes('XYZ'))
    expect(line, '③写回落在丙格所在行').toBe('| 丙XYZ | 丁 |')
    expect(
      view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`),
      '换格前提：乙格编辑面物化',
    ).not.toBeNull()

    // 换行面（照现状钉）：乙格内 Enter＝收尾退出格编辑，格内不产生换行。
    const editorB = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    editorB.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(isCellEditActive(view.state), 'Enter＝收尾退出格编辑').toBe(false)
    expect(view.state.doc.toString(), 'Enter 收尾后 doc 保留写回内容').toContain('| 丙XYZ | 丁 |')
    await pump(3)
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`), '收尾后编辑面拆净').toBeNull()
  })
})
