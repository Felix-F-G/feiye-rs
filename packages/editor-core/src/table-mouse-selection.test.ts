// @vitest-environment jsdom
/**
 * M1-27 缺陷②红测：表格 cell 点击 no-op / 右键弹通用菜单（ADR-0013 决议 4/6）。
 *
 * 病灶：widgets `registry/instance.ts:271` 的 `ignoreEvent = findAction(target)==null`
 * 对表格恒 true，CM6 `eventBelongsToEditor`（@codemirror/view dist:4921-4929）逐事件
 * 整链丢弃——内建选区与 editor-core 自挂 domEventHandlers 都收不到 mousedown /
 * contextmenu。假实例必须照真契约带 `ignoreEvent`（复刻 :271 判定），缺了它病灶
 * 复现不出来，红测会假绿。
 *
 * 口径（M1-27 钉 ADR-0013 终稿 2026-11-15；#W338 改判多击段，2026-12-01）：
 * - cell 内容区间 = `parseTableSource` 修剪后 span（外缘空白与管道不在区间内，
 *   `block.from + cell.from/to`，与 find.ts `tableDomHits` 同源）；
 * - #W338 改判：cell 内任何击数（1/2/3）与修饰键统一进格内编辑态，doc 选区恒
 *   单击语义（光标钉 span 起点）；M1-27「双击=wordAt／三击=cell 区间」的 doc 面
 *   精确选区口径废除，选词交编辑面 textarea 原生完成，表格永不翻源码；
 * - 窄接管：非表格目标回内建——回归⑤按「head 落表格块边界」方向性钉（已知限制，
 *   不要求 head 进 cell，Chief 2026-11-15）；纯文本点/拖/击/扩/加选为保真钉；
 * - 六条回归全走真实鼠标事件路径（dispatchEvent mousedown/mousemove/mouseup），
 *   不许手造事务（M1-10 坐标基错误先例）；
 * - 表格块不进 atomicRanges（preview.ts 插件路径显式跳过块级 widget、StateField 只出
 *   decorations）——cell 内选区不会被 skipAtomsForSelection 推到块边界（dist 实证）。
 *
 * 壳已删（M1-27 实现笔，2026-11-15 Lead）：9 条绊线逐条确认「expected to fail, but passed」
 * 后删 `test.fails`，断言一字未改；无壳用例是保真钉（修前就该绿，实现后必须仍绿）。
 */
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { history } from '@codemirror/commands'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import { CELL_EDIT_KEEP_ATTR, TABLE_CELL_EDITOR_CLASS, resolveTableEditField } from './table-edit'
import { type MenuHost, type MenuItemSpec, type MenuSpec } from './context-menu'
import type { WidgetDescriptor, WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（find.test 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

// 偏移推导（手工计数；CM6 doc 只见 \n；cell 区间 = parseTableSource 修剪 span）：
// L0  '第一段普通文本。'   [0,8)    \n@8
// L1  ''                  \n@9
// L2  '| 甲一 bar | 乙二 |' [10,25)  \n@25 → 表头 cell0 [12,18) '甲一 bar'（bar=[15,18)）、cell1 [21,23) '乙二'
// L3  '| --- | --- |'      [26,39)  \n@39
// L4  '| 丙三 | 丁四 |'     [40,51)  \n@51 → body cell0 [42,44) '丙三'、cell1 [47,49) '丁四'
// L5  '| | 戊五 |'         [52,60)  \n@60 → 空 cell 空白段 [53,54) 修剪塌点 {54,54}、cell1 [56,58) '戊五'
// L6  ''                  \n@61
// L7  '$$'                [62,64)  \n@64
// L8  'E=mc^2'            [65,71)  \n@71
// L9  '$$'                [72,74)  \n@74
// L10 ''                  \n@75（闭围栏后必须断段：否则「结尾段落。」并进同一段落，
//     isMathBlockSource 看到的末行不是 $$，整块判假渲染成文本——探针实证）
// L11 '结尾段落。'         [76,81)
const DOC = [
  '第一段普通文本。',
  '',
  '| 甲一 bar | 乙二 |',
  '| --- | --- |',
  '| 丙三 | 丁四 |',
  '| | 戊五 |',
  '',
  '$$',
  'E=mc^2',
  '$$',
  '',
  '结尾段落。',
].join('\n')

/** 表格块起点（L2 首字符），回归⑤「head 落表格块边界」的建模值。 */
const T_FROM = 10
const HEADER0 = { from: 12, to: 18 } // '甲一 bar'
const BODY00 = { from: 42, to: 44 } // '丙三'
const BODY01 = { from: 47, to: 49 } // '丁四'
/** 空 cell 空白段 [53,54) 的修剪塌点：54（管道符位上的空选区，不吞分隔符字面）。 */
const EMPTY_CELL_AT = 54

/** 桩坐标：每个 x 对应一个建模 pos（真实几何在 jsdom 不存在，按真机行为建模）。 */
const X = {
  text: 11, // L0 内文本 → pos 2
  text2: 14, // L0 内文本 → pos 5
  cell00: 21, // 丙三 td
  cell01: 31, // 丁四 td
  cellEmpty: 41, // 空 td
  header00: 51, // 甲一 bar th
  mathAction: 61, // math widget 的 [data-md-action]
} as const

const TEXT_POS = 2
const TEXT_POS2 = 5
/** math 块起点（L7 '$$'）——action 按钮上 mousedown 的内建落点（widget 边界）。 */
const MATH_FROM = 62

type CoordMap = Readonly<Record<number, { readonly pos: number; readonly assoc: -1 | 1 }>>

/** 复刻 widgets `registry/instance.ts:271` 真契约：findAction(target)==null → 吞。 */
const ignoreLikeWidgets = (event: Event): boolean =>
  !(event.target instanceof Element && event.target.closest('[data-md-action]'))

function tableRegistry(): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'table',
    placement: 'block',
    create: () => {
      // DOM 结构照真渲染层：THEAD（th）+ TBODY（td）——context-menu 的
      // sourceRow = tbodyIndex + 2 依赖这个分层，假 DOM 分层错了行列映射就是假的。
      // 桩与真渲染层（widgets render/table.ts:76-84）的差异逐条登记（Widgets 核查结论）：
      // ① 真根是 div.md-table.md-table--scroll 包装层，桩是裸 table——closest 上溯与
      //    querySelectorAll 下溯都穿过它，不影响本批；仅「命中包装层滚动空白」测不到；
      // ② 真 cell 带 md-table__cell(--head/--对齐)、tr 带 md-table__row、th 带 scope="col"，
      //    桩全裸——editor-core 唯一按类名查的是 table.md-table__grid，此处已同名；
      // ③ header-only 表格真渲染层不出 tbody，桩未建模（本批 DOC 有 body 行，不触发）；
      // ④ cell 内 inline widget 的 ignoreEvent 桩未建模（点击被吞的口径另立 M1-38）。
      const table = document.createElement('table')
      table.className = 'md-table__grid' // domMenuHitOf 只认本产品渲染层类名
      const thead = document.createElement('thead')
      const headerRow = document.createElement('tr')
      for (const text of ['甲一 bar', '乙二']) {
        const th = document.createElement('th')
        th.textContent = text
        headerRow.appendChild(th)
      }
      thead.appendChild(headerRow)
      table.appendChild(thead)
      const tbody = document.createElement('tbody')
      const rows: readonly (readonly string[])[] = [['丙三', '丁四'], ['', '戊五']]
      for (const cells of rows) {
        const tr = document.createElement('tr')
        for (const text of cells) {
          const td = document.createElement('td')
          td.textContent = text
          tr.appendChild(td)
        }
        tbody.appendChild(tr)
      }
      table.appendChild(tbody)
      return { dom: table, destroy: () => {}, ignoreEvent: ignoreLikeWidgets }
    },
  }
  return new Map([['table', descriptor]])
}

function mathRegistry(withAction: boolean, onClick?: (event: Event) => void): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'math-block',
    placement: 'block',
    create: () => {
      const dom = document.createElement('div')
      dom.className = 'fake-math'
      dom.textContent = withAction ? '' : 'E=mc^2'
      if (withAction) {
        const button = document.createElement('button')
        button.setAttribute('data-md-action', 'zoom')
        // 复刻 widgets instance.ts:208-222：action click 自挂监听 + preventDefault。
        button.addEventListener('click', (event) => {
          event.preventDefault()
          onClick?.(event)
        })
        dom.appendChild(button)
      }
      return { dom, destroy: () => {}, ignoreEvent: ignoreLikeWidgets }
    },
  }
  return new Map([['math-block', descriptor]])
}

function stubHost(): MenuHost & { popupMenu: ReturnType<typeof vi.fn> } {
  return {
    runtime: 'electron',
    openExternal: vi.fn(async () => {}),
    popupMenu: vi.fn(async () => null),
    copyText: vi.fn(async () => {}),
    openPath: vi.fn(async () => {}),
    showItemInFolder: vi.fn(async () => {}),
    copyImageToClipboard: vi.fn(async () => {}),
    copyAsHtml: vi.fn(async () => {}),
  }
}

function makeView(
  doc: string,
  opts: { widgets?: WidgetRegistry; multi?: boolean; host?: MenuHost } = {},
): EditorView {
  const extensions: Extension[] = [
    markdown(),
    history(),
    createPreviewExtension({
      widgets: opts.widgets ?? new Map(),
      ...(opts.host ? { contextMenuHost: opts.host } : {}),
    }),
  ]
  // 产品侧（apps/desktop）未开 allowMultipleSelections——回归⑥先按扩展层语义钉，
  // 产品接线缺口随交卷报 Chief；把 facet 开进测试 view 只为让内建/样式走多选分支。
  if (opts.multi) extensions.push(EditorState.allowMultipleSelections.of(true))
  const view = new EditorView({
    state: EditorState.create({ doc, extensions }),
    parent: document.body,
  })
  view.focus()
  return view
}

/** 事件路径桩：jsdom 无几何，按真机行为建模——widget 上 posAndSideAtCoords 只落边界。
 *  未建模坐标直接抛错：静默回 0 会把「事件路径走错」洗成假绿。 */
function spyCoords(view: EditorView, map: CoordMap): void {
  vi.spyOn(view, 'posAtCoords').mockImplementation((coords: { x: number; y: number }) => {
    const hit = map[coords.x]
    if (!hit) throw new Error(`posAtCoords 未建模的坐标 x=${coords.x}`)
    return hit.pos
  })
  vi.spyOn(view, 'posAndSideAtCoords').mockImplementation((coords: { x: number; y: number }) => {
    const hit = map[coords.x]
    if (!hit) throw new Error(`posAndSideAtCoords 未建模的坐标 x=${coords.x}`)
    return hit
  })
}

function fireMouse(target: Element, type: string, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

/** 表格网格里的 th/td，文档序 = parseTableSource flat cells 序（表头在前）。 */
function cellsOf(view: EditorView): HTMLElement[] {
  const grid = view.contentDOM.querySelector('table.md-table__grid')
  return grid ? Array.from(grid.querySelectorAll('th,td')) : []
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('M1-27 缺陷②：表格 cell 鼠标行为（ADR-0013）', () => {
  test('M1-27: 单击 cell 光标落 cell 内容区间（行为面①）', () => {
    const view = makeView(DOC, { widgets: tableRegistry() })
    spyCoords(view, { [X.cell00]: { pos: T_FROM, assoc: 1 } })
    view.dispatch({ selection: { anchor: 1 } })
    const td = cellsOf(view)[2]!
    fireMouse(td, 'mousedown', { detail: 1, buttons: 1, clientX: X.cell00, clientY: 1 })
    fireMouse(td, 'mouseup', { detail: 1, buttons: 0, clientX: X.cell00, clientY: 1 })
    const main = view.state.selection.main
    // 期望随 ADR-0013 口径改（落 parseTableSource 修剪区间 [42,44)；区间内取点是实现自由度），不是放宽断言。
    // 修前：事件被 eventBelongsToEditor 整链丢弃，选区停在预设 {1,1}（区间外）。
    expect(main.empty).toBe(true)
    expect(main.from).toBeGreaterThanOrEqual(BODY00.from)
    expect(main.to).toBeLessThanOrEqual(BODY00.to)
    view.destroy()
  })

  test('M1-27: 右键 cell → 档位 table、selection 不变（行为面②）', () => {
    const host = stubHost()
    const view = makeView(DOC, { widgets: tableRegistry(), host })
    vi.spyOn(view, 'posAtCoords').mockReturnValue(BODY00.from)
    view.dispatch({ selection: { anchor: TEXT_POS } })
    const td = cellsOf(view)[2]!
    const event = fireMouse(td, 'contextmenu', { cancelable: true, clientX: X.cell00, clientY: 1 })
    expect(event.defaultPrevented).toBe(true)
    expect(host.popupMenu).toHaveBeenCalledTimes(1)
    const items = host.popupMenu.mock.calls[0]![0] as readonly MenuSpec[]
    const ids = items
      .filter((item): item is MenuItemSpec => item.kind === 'item')
      .map((item) => item.id)
    expect(ids).toEqual([
      'tableInsertRowAbove',
      'tableInsertRowBelow',
      'tableInsertColumnLeft',
      'tableInsertColumnRight',
      'tableDeleteRow',
      'tableDeleteColumn',
      'tableAlignLeft',
      'tableAlignCenter',
      'tableAlignRight',
      'tableDelete',
    ])
    const deleteRow = items.find(
      (item): item is MenuItemSpec => item.kind === 'item' && item.id === 'tableDeleteRow',
    )
    expect(deleteRow?.disabled).toBe(false) // body 行（row≥2）不置灰
    // 右键是查菜单不是定位：selection 前后必须不变（ADR 决议 4 右键条款）。
    expect(view.state.selection.main.anchor).toBe(TEXT_POS)
    expect(view.state.selection.main.head).toBe(TEXT_POS)
    view.destroy()
  })

  test('保真钉：其它 kind（math-block）非 action 点击不落表格映射区间（行为面③）', () => {
    // 修前：事件被整链丢弃，光标停在预设 2；修后：facet 对非表格回 null、内建接管，
    // 光标落 widget 边界（MATH_FROM）。两个世界的共同不变量：都不落 cell 内容区间——
    // 这颗钉防的是「接管面扩大到其它 widget」（ADR-0013 窄接管条款）。
    const view = makeView(DOC, { widgets: mathRegistry(false) })
    spyCoords(view, { [X.mathAction]: { pos: MATH_FROM, assoc: 1 } })
    view.dispatch({ selection: { anchor: TEXT_POS } })
    const widgetDom = view.contentDOM.querySelector('.fake-math')!
    fireMouse(widgetDom, 'mousedown', { detail: 1, buttons: 1, clientX: X.mathAction, clientY: 1 })
    fireMouse(widgetDom, 'mouseup', { detail: 1, buttons: 0, clientX: X.mathAction, clientY: 1 })
    const main = view.state.selection.main
    for (const cell of [HEADER0, BODY00, BODY01]) {
      expect(main.head < cell.from || main.head > cell.to).toBe(true)
    }
    view.destroy()
  })

  test('回归③：[data-md-action] 点击行为不变（mousedown 内建到边界 + click 监听触发）', () => {
    const clicks: Event[] = []
    const view = makeView(DOC, { widgets: mathRegistry(true, (event) => clicks.push(event)) })
    spyCoords(view, { [X.mathAction]: { pos: MATH_FROM, assoc: 1 } })
    view.dispatch({ selection: { anchor: TEXT_POS } })
    const button = view.contentDOM.querySelector('[data-md-action]')!
    fireMouse(button, 'mousedown', { detail: 1, buttons: 1, clientX: X.mathAction, clientY: 1 })
    fireMouse(button, 'mouseup', { detail: 1, buttons: 0, clientX: X.mathAction, clientY: 1 })
    // 现状即如此：action 目标 ignoreEvent=false，事件进内建、posAndSideAtCoords 落 widget 边界。
    expect(view.state.selection.main.head).toBe(MATH_FROM)
    fireMouse(button, 'click', { bubbles: true, cancelable: true, clientX: X.mathAction, clientY: 1 })
    expect(clicks).toHaveLength(1)
    view.destroy()
  })

  test('#W338: 三击 body cell 进编辑态，doc 选区恒单击语义（多击精确选区废除）', () => {
    const view = makeView(DOC, { widgets: tableRegistry() })
    spyCoords(view, { [X.cell00]: { pos: T_FROM, assoc: 1 } })
    const td = cellsOf(view)[2]!
    fireMouse(td, 'mousedown', { detail: 3, buttons: 1, clientX: X.cell00, clientY: 1 })
    fireMouse(td, 'mouseup', { detail: 3, buttons: 0, clientX: X.cell00, clientY: 1 })
    // #W338 改判（Chief 授权，M1-27 三档口径废除）：cell 内多击不再落 doc 精确选区
    // ——统一进编辑态、doc 光标钉 cell 源码 span 起点，选词交编辑面 textarea 原生，
    // 表格永不翻源码。
    expect(view.state.field(resolveTableEditField(view.state), false)).not.toBeNull()
    const main = view.state.selection.main
    expect(main.from).toBe(BODY00.from)
    expect(main.to).toBe(BODY00.from)
    expect(view.contentDOM.textContent).not.toContain('|')
    view.destroy()
  })

  test('#W338: 三击 header cell 同规则（进编辑态，光标钉表头 span 起点）', () => {
    const view = makeView(DOC, { widgets: tableRegistry() })
    spyCoords(view, { [X.header00]: { pos: T_FROM, assoc: 1 } })
    const th = cellsOf(view)[0]!
    fireMouse(th, 'mousedown', { detail: 3, buttons: 1, clientX: X.header00, clientY: 1 })
    fireMouse(th, 'mouseup', { detail: 3, buttons: 0, clientX: X.header00, clientY: 1 })
    // #W338 改判：表头同规则，进编辑态（row=0），doc 光标恒单击语义。
    const edit = view.state.field(resolveTableEditField(view.state), false)
    expect(edit).not.toBeNull()
    expect(edit!.row).toBe(0)
    expect(edit!.col).toBe(0)
    const main = view.state.selection.main
    expect(main.from).toBe(HEADER0.from)
    expect(main.to).toBe(HEADER0.from)
    expect(view.contentDOM.textContent).not.toContain('|')
    view.destroy()
  })

  test('M1-27: 三击空 cell 塌到空白段塌点、不吞分隔符（三边界之二）', () => {
    const view = makeView(DOC, { widgets: tableRegistry() })
    spyCoords(view, { [X.cellEmpty]: { pos: T_FROM, assoc: 1 } })
    const td = cellsOf(view)[4]!
    fireMouse(td, 'mousedown', { detail: 3, buttons: 1, clientX: X.cellEmpty, clientY: 1 })
    fireMouse(td, 'mouseup', { detail: 3, buttons: 0, clientX: X.cellEmpty, clientY: 1 })
    const main = view.state.selection.main
    // 期望随 ADR-0013 三击偏差条款改（空 cell 塌点 = parseTableSource 空白段修剪塌点 54，
    // 空选区不吞 54 上的分隔符字面），不是放宽断言。
    expect(main.from).toBe(EMPTY_CELL_AT)
    expect(main.to).toBe(EMPTY_CELL_AT)
    view.destroy()
  })

  test('#W338: 双击 cell 进编辑态，doc 选区恒单击语义（wordAt 词选区废除，选词交 textarea）', () => {
    const view = makeView(DOC, { widgets: tableRegistry() })
    spyCoords(view, { [X.cell00]: { pos: T_FROM, assoc: 1 } })
    const td = cellsOf(view)[2]!
    fireMouse(td, 'mousedown', { detail: 2, buttons: 1, clientX: X.cell00, clientY: 1 })
    fireMouse(td, 'mouseup', { detail: 2, buttons: 0, clientX: X.cell00, clientY: 1 })
    // #W338 改判（Chief 授权）：双击 = 进编辑态（textarea 物化后原生选词），doc
    // 面不再落 wordAt 词选区，光标钉 cell 源码 span 起点。
    expect(view.state.field(resolveTableEditField(view.state), false)).not.toBeNull()
    const main = view.state.selection.main
    expect(main.from).toBe(BODY00.from)
    expect(main.to).toBe(BODY00.from)
    expect(view.contentDOM.textContent).not.toContain('|')
    view.destroy()
  })

  test('M1-27: 回归① 跨 cell 拖选仍能选（anchor∈丙三、head∈丁四）', () => {
    const view = makeView(DOC, { widgets: tableRegistry() })
    spyCoords(view, {
      [X.cell00]: { pos: T_FROM, assoc: 1 },
      // 起手落点（渲染态 cell）经 DOM↔cell 映射定 cell，不走坐标桩；收口落点按真机模：
      // mousedown 之后表格因选区相交翻 active（ADR-0002），渲染态 widget 被销毁，
      // 同一处像素下面是**源码行**里丁四那段文字——x=cell01 落到的源码 pos 就是丁四区间内。
      [X.cell01]: { pos: BODY01.from, assoc: 1 },
    })
    view.dispatch({ selection: { anchor: TEXT_POS } })
    // 桩的 DOM 文档序前两个 cell 是表头 th（甲一/乙二），body 从下标 2 起：跨 cell 拖选的
    // 两端须取 body 首两个（丙三/丁四），否则 anchor 落表头、与断言模型不同源（取点修正，
    // 断言一字未改）。
    const td00 = cellsOf(view)[2]!
    fireMouse(td00, 'mousedown', { detail: 1, buttons: 1, clientX: X.cell00, clientY: 1 })
    // 拖选后续两帧必须打在**仍在文档里**的节点上：mousedown 之后 td01 已随 widget 销毁
    // 脱离文档（探针实证 gridInDoc=false / td01.isConnected=false），对脱离节点派发事件
    // 不会冒泡到 document，CM6 的 mousemove/mouseup 监听收不到——那是测试环境的假红。
    // 真机同一像素此刻压在露出的源码行上，故后续帧打 contentDOM、坐标桩给源码 pos。
    fireMouse(view.contentDOM, 'mousemove', { detail: 0, buttons: 1, clientX: X.cell01, clientY: 1 })
    fireMouse(view.contentDOM, 'mouseup', { detail: 0, buttons: 0, clientX: X.cell01, clientY: 1 })
    const main = view.state.selection.main
    // 期望随 ADR-0013 口径改（跨 cell 方向性：anchor 在起手 cell 内容区间、head 在
    // 收口 cell 内容区间；端点取区间内哪一点是实现自由度），不是放宽断言。
    expect(main.empty).toBe(false)
    expect(main.anchor).toBeGreaterThanOrEqual(BODY00.from)
    expect(main.anchor).toBeLessThanOrEqual(BODY00.to)
    expect(main.head).toBeGreaterThanOrEqual(BODY01.from)
    expect(main.head).toBeLessThanOrEqual(BODY01.to)
    view.destroy()
  })

  test('M1-27: 回归④ shift 扩选进 cell（anchor 保持、head 扩到目标 cell）', () => {
    const view = makeView(DOC, { widgets: tableRegistry() })
    spyCoords(view, { [X.cell01]: { pos: T_FROM, assoc: 1 } })
    // anchor 必须建模在表格外（ADR-0002 当前行展开的架构事实）：选区与块相交即
    // active（decorations.ts blockIsActive），active 表格露源码、渲染态 cell 不存在
    // ——「anchor 在 cell 里还点渲染态 cell」是不可能状态，探针实证只会拿到
    // TypeError 假红。ADR-0013 回归④只钉「与①②走同一 facet get」，不钉 anchor 位置。
    view.dispatch({ selection: { anchor: TEXT_POS } })
    const td01 = cellsOf(view)[3]!
    fireMouse(td01, 'mousedown', {
      detail: 1,
      buttons: 1,
      shiftKey: true,
      clientX: X.cell01,
      clientY: 1,
    })
    fireMouse(td01, 'mouseup', { detail: 1, buttons: 0, clientX: X.cell01, clientY: 1 })
    const main = view.state.selection.main
    // 期望随 ADR-0013 口径改（extend 语义：anchor 不动，head 扩到目标 cell 内容区间；
    // dist 实证 extend/multiple 的选区合成是 style.get 的实现责任），
    // 不是放宽断言。
    expect(main.anchor).toBe(TEXT_POS)
    expect(main.head).toBeGreaterThanOrEqual(BODY01.from)
    expect(main.head).toBeLessThanOrEqual(BODY01.to)
    view.destroy()
  })

  test('回归⑤：文本起手拖进表格，head 落表格块边界（窄接管方向性，已知限制）', () => {
    const view = makeView(DOC, { widgets: tableRegistry() })
    // 真机行为建模：文本区 posAndSideAtCoords 准、widget 上只落块边界（T_FROM）。
    spyCoords(view, {
      [X.text]: { pos: TEXT_POS, assoc: -1 },
      [X.cell01]: { pos: T_FROM, assoc: 1 },
    })
    view.dispatch({ selection: { anchor: TEXT_POS } })
    const textLine = view.contentDOM.querySelector('.cm-line')!
    const td01 = cellsOf(view)[3]!
    fireMouse(textLine, 'mousedown', { detail: 1, buttons: 1, clientX: X.text, clientY: 1 })
    fireMouse(td01, 'mousemove', { detail: 0, buttons: 1, clientX: X.cell01, clientY: 1 })
    fireMouse(td01, 'mouseup', { detail: 0, buttons: 0, clientX: X.cell01, clientY: 1 })
    const main = view.state.selection.main
    // 期望按 ADR-0013 窄接管方向性条款写（2026-11-15 Chief）：文本起手走内建，
    // head 落表格块边界即过、不要求落进 cell；与图片/公式块同款已知限制。
    expect(main.anchor).toBe(TEXT_POS)
    expect(main.head).toBe(T_FROM)
    view.destroy()
  })

  test('M1-27: 回归⑥ ctrl 多选仍成立（扩展层语义；产品未开 facet 另报）', () => {
    const view = makeView(DOC, { widgets: tableRegistry(), multi: true })
    spyCoords(view, { [X.cell01]: { pos: T_FROM, assoc: 1 } })
    // 同回归④：anchor 建模在表格外——选区与表格相交即露源码，渲染态 cell 不存在。
    view.dispatch({ selection: { anchor: TEXT_POS } })
    const td01 = cellsOf(view)[3]!
    fireMouse(td01, 'mousedown', {
      detail: 1,
      buttons: 1,
      ctrlKey: true,
      clientX: X.cell01,
      clientY: 1,
    })
    fireMouse(td01, 'mouseup', { detail: 1, buttons: 0, clientX: X.cell01, clientY: 1 })
    const selection = view.state.selection
    // 期望随 ADR-0013 口径改（addRange 语义：预设 range 原样保留 + 追加目标 cell
    // 内容区间；dist 实证合成责任在 style.get，ctrl 判定走 addsSelectionRange，
    // 非 mac = ctrlKey），不是放宽断言。
    expect(selection.ranges).toHaveLength(2)
    expect(selection.ranges[0]!.from).toBe(TEXT_POS)
    expect(selection.ranges[0]!.to).toBe(TEXT_POS)
    expect(selection.ranges[1]!.from).toBe(BODY01.from)
    expect(selection.ranges[1]!.to).toBe(BODY01.to)
    view.destroy()
  })
})

describe('M1-27 保真钉：纯文本路径照旧（窄接管不碰非表格目标）', () => {
  test('单击直通 posAndSideAtCoords', () => {
    const view = makeView(DOC)
    spyCoords(view, { [X.text]: { pos: TEXT_POS, assoc: -1 } })
    const line = view.contentDOM.querySelector('.cm-line')!
    fireMouse(line, 'mousedown', { detail: 1, buttons: 1, clientX: X.text, clientY: 1 })
    fireMouse(line, 'mouseup', { detail: 1, buttons: 0, clientX: X.text, clientY: 1 })
    expect(view.state.selection.main.anchor).toBe(TEXT_POS)
    view.destroy()
  })

  test('拖选照旧', () => {
    const view = makeView(DOC)
    spyCoords(view, {
      [X.text]: { pos: TEXT_POS, assoc: -1 },
      [X.text2]: { pos: TEXT_POS2, assoc: 1 },
    })
    const line = view.contentDOM.querySelector('.cm-line')!
    fireMouse(line, 'mousedown', { detail: 1, buttons: 1, clientX: X.text, clientY: 1 })
    fireMouse(line, 'mousemove', { detail: 0, buttons: 1, clientX: X.text2, clientY: 1 })
    fireMouse(line, 'mouseup', { detail: 0, buttons: 0, clientX: X.text2, clientY: 1 })
    const main = view.state.selection.main
    expect(main.anchor).toBe(TEXT_POS)
    expect(main.head).toBe(TEXT_POS2)
    view.destroy()
  })

  test('三击视觉行照旧（含行尾 break）', () => {
    const view = makeView(DOC)
    spyCoords(view, { [X.text]: { pos: TEXT_POS, assoc: -1 } })
    const line = view.contentDOM.querySelector('.cm-line')!
    fireMouse(line, 'mousedown', { detail: 3, buttons: 1, clientX: X.text, clientY: 1 })
    fireMouse(line, 'mouseup', { detail: 3, buttons: 0, clientX: X.text, clientY: 1 })
    const main = view.state.selection.main
    // 内建三击：视觉行 [0,8) + 行尾 break（to==line.to 且非文末 → to+1）→ [0,9)。
    expect(main.from).toBe(0)
    expect(main.to).toBe(9)
    view.destroy()
  })

  test('shift 扩选照旧', () => {
    const view = makeView(DOC)
    spyCoords(view, { [X.text2]: { pos: TEXT_POS2, assoc: 1 } })
    view.dispatch({ selection: { anchor: TEXT_POS } })
    const line = view.contentDOM.querySelector('.cm-line')!
    fireMouse(line, 'mousedown', {
      detail: 1,
      buttons: 1,
      shiftKey: true,
      clientX: X.text2,
      clientY: 1,
    })
    fireMouse(line, 'mouseup', { detail: 1, buttons: 0, clientX: X.text2, clientY: 1 })
    const main = view.state.selection.main
    expect(main.anchor).toBe(TEXT_POS)
    expect(main.head).toBe(TEXT_POS2)
    view.destroy()
  })

  test('ctrl 加选照旧', () => {
    const view = makeView(DOC, { multi: true })
    spyCoords(view, { [X.text2]: { pos: TEXT_POS2, assoc: 1 } })
    view.dispatch({ selection: { anchor: TEXT_POS } })
    const line = view.contentDOM.querySelector('.cm-line')!
    fireMouse(line, 'mousedown', {
      detail: 1,
      buttons: 1,
      ctrlKey: true,
      clientX: X.text2,
      clientY: 1,
    })
    fireMouse(line, 'mouseup', { detail: 1, buttons: 0, clientX: X.text2, clientY: 1 })
    const selection = view.state.selection
    expect(selection.ranges).toHaveLength(2)
    expect(selection.ranges[0]!.from).toBe(TEXT_POS)
    expect(selection.ranges[1]!.from).toBe(TEXT_POS2)
    view.destroy()
  })
})

/**
 * #W769（P0）：进格那枚手势自己的 mouseup 被格内编辑面 `swallow`（stopPropagation）
 * 吞掉时，`confirmClick` 必须照样摘得掉。
 *
 * 真机形状（QA 真浏览器实测）：进格 mousedown 后 tile 重物化、textarea 正好盖在光标下
 * ⇒ 这枚手势的 mouseup target 是 `textarea.md-table-cell-editor`，table-edit 在它身上
 * stopPropagation；改前 `confirmClick` 挂 document **冒泡阶段**，收不到 ⇒ 永久残留。
 * 残留钩子在下一枚 mouseup（点命令栏）开火：坐标已变、target 不在 tile 内 ⇒
 * `clearTableCellEdit` 把格态清掉——就是锋哥报的「光标会跳出表格」。
 *
 * jsdom 不做真命中测试，必须手工把 up 派到 textarea 上才能复现这条因果链。
 */
describe('#W769：格内手势的 up 被编辑面吞掉时不留残留钩子', () => {
  /** 真 mousedown 链进格（facet 在这里注册 confirmClick），返回物化后的编辑面。 */
  function enterCellByMouse(view: EditorView, td: HTMLElement, x: number): HTMLTextAreaElement {
    fireMouse(td, 'mousedown', { detail: 1, buttons: 1, clientX: x, clientY: 1 })
    const editor = view.contentDOM.querySelector(
      `textarea.${TABLE_CELL_EDITOR_CLASS}`,
    ) as HTMLTextAreaElement | null
    expect(editor).not.toBeNull()
    // 真机这一下由浏览器原生把焦点交给盖在光标下的 textarea（facet 的 confirmClick
    // 单击分支同样会补焦，但那枚 up 已被 swallow，跑不到）——jsdom 不模拟，显式补。
    editor!.focus()
    return editor!
  }

  test('进格 up 落在 textarea（被 swallow）⇒ 下一枚应用外框手势不退态、不动值', () => {
    const view = makeView(DOC, { widgets: tableRegistry() })
    spyCoords(view, { [X.cell00]: { pos: T_FROM, assoc: 1 } })
    view.dispatch({ selection: { anchor: TEXT_POS } })
    const editor = enterCellByMouse(view, cellsOf(view)[2]!, X.cell00)
    editor.value = '丙三改'
    editor.setSelectionRange(1, 3)

    // 这枚手势自己的 up：真机落在 textarea 上，swallow 只 stopPropagation、不 preventDefault。
    const ownUp = fireMouse(editor, 'mouseup', {
      detail: 1,
      buttons: 0,
      clientX: X.cell00,
      clientY: 1,
    })
    expect(ownUp.defaultPrevented).toBe(false)

    // 应用外框（命令栏触发钮／面板）：带 Core 的「不算离开格子」标记。
    const frame = document.createElement('button')
    frame.setAttribute(CELL_EDIT_KEEP_ATTR, '1')
    document.body.appendChild(frame)
    fireMouse(frame, 'mousedown', { detail: 1, buttons: 1, clientX: 900, clientY: 2 })
    fireMouse(frame, 'mouseup', { detail: 1, buttons: 0, clientX: 900, clientY: 2 })

    // 格态、编辑面、值、doc、焦点、选区——这枚 up 一样都不许动。
    expect(view.state.field(resolveTableEditField(view.state), false)).not.toBeNull()
    const alive = view.contentDOM.querySelector(
      `textarea.${TABLE_CELL_EDITOR_CLASS}`,
    ) as HTMLTextAreaElement | null
    expect(alive).toBe(editor)
    expect(alive!.isConnected).toBe(true)
    expect(alive!.value).toBe('丙三改')
    expect(view.state.doc.toString()).toBe(DOC)
    expect(document.activeElement).toBe(alive)
    expect([alive!.selectionStart, alive!.selectionEnd]).toEqual([1, 3])
    view.destroy()
  })

  test('第三道防线：残留钩子即使吃到应用外框的 up 也不清态', () => {
    const view = makeView(DOC, { widgets: tableRegistry() })
    spyCoords(view, { [X.cell00]: { pos: T_FROM, assoc: 1 } })
    view.dispatch({ selection: { anchor: TEXT_POS } })
    const editor = enterCellByMouse(view, cellsOf(view)[2]!, X.cell00)
    editor.value = '丙三改'
    // 故意不派进格那枚 up（模拟它被吞且捕获也没收到——窗口外松开等边界），让钩子残留；
    // 下一枚 up 落在带标记的应用外框上：这是真机点命令栏的形状，不许清态。
    const frame = document.createElement('button')
    frame.setAttribute(CELL_EDIT_KEEP_ATTR, '1')
    document.body.appendChild(frame)
    fireMouse(frame, 'mouseup', { detail: 1, buttons: 0, clientX: 900, clientY: 2 })

    expect(view.state.field(resolveTableEditField(view.state), false)).not.toBeNull()
    expect(view.state.doc.toString()).toBe(DOC)
    expect(editor.value).toBe('丙三改')
    view.destroy()
  })

  test('反向腿：下一枚落在无标记正文的手势照旧写回并退态（老契约不松）', () => {
    const view = makeView(DOC, { widgets: tableRegistry() })
    spyCoords(view, { [X.cell00]: { pos: T_FROM, assoc: 1 }, [X.text]: { pos: TEXT_POS, assoc: -1 } })
    view.dispatch({ selection: { anchor: TEXT_POS } })
    const editor = enterCellByMouse(view, cellsOf(view)[2]!, X.cell00)
    editor.value = '丙三改'
    editor.setSelectionRange(1, 3)
    fireMouse(editor, 'mouseup', { detail: 1, buttons: 0, clientX: X.cell00, clientY: 1 })

    // 不带标记的正文手势：tile 外 mousedown 照旧写回退态（W594／M1-259 B④）。
    const line = view.contentDOM.querySelector('.cm-line')!
    fireMouse(line, 'mousedown', { detail: 1, buttons: 1, clientX: X.text, clientY: 1 })
    fireMouse(line, 'mouseup', { detail: 1, buttons: 0, clientX: X.text, clientY: 1 })

    expect(view.state.field(resolveTableEditField(view.state), false)).toBeNull()
    expect(view.state.doc.toString()).toContain('丙三改')
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
    view.destroy()
  })
})
