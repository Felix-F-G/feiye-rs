// @vitest-environment jsdom
/**
 * M1-37 产品接线回归：ctrl/cmd 加选在**产品 view** 生效。
 *
 * 缺口（M1-27 回归⑥红测建模期坐实）：产品装配（MarkdownEditor.extensionsOf）未开
 * `EditorState.allowMultipleSelections`，CM6 `addsSelectionRange` 分支在产品里全局不可用
 * ——纯文本加选与表格 cell 加选同缺。本票只落产品开关，editor-core 语义零改动
 * （扩展层钉在 `table-mouse-selection.test.ts`，本文件不重复钉扩展语义，只钉产品装配）。
 *
 * 三条钉：
 * ① facet 接线：产品 view 的 `allowMultipleSelections` facet 为 true（装配层开关注入）；
 * ② 纯文本两段加选走真实鼠标路径（ctrl+mousedown，非 mac = ctrlKey，同 M1-27 保真钉）；
 * ③ 表格 cell 加选按 M1-27 回归⑥语义在产品 view 下成立：预设 range 原样保留、
 *    追加目标 cell 内容区间（addRange 合成责任在 style.get，dist 实证）。
 *
 * 装置（照 table-mouse-selection.test.ts 建模，坐标与 doc 偏移同源手工计数）：
 * - 挂**真装配组件** MarkdownEditor（不复制 extensionsOf 列表——复制品测不出接线缺口）；
 * - jsdom 无几何：Range.getClientRects 补空 + posAtCoords/posAndSideAtCoords 桩
 *   （未建模坐标抛错，静默回 0 会把「事件路径走错」洗成假绿）；
 * - 六条回归全走真实 dispatchEvent 鼠标路径，不许手造事务（M1-10 先例）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（table-mouse-selection.test 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

// doc 建模偏移（手工计数；CM6 doc 只见 \n；cell 区间 = parseTableSource 修剪 span，
// 同 editor-core table-mouse-selection.test.ts 头注——本文档取其 L0-L4 前缀，偏移不变）：
// L0  '第一段普通文本。'   [0,8)    \n@8
// L1  ''                  \n@9
// L2  '| 甲一 bar | 乙二 |' [10,25)  \n@25 → 表头 cell0 [12,18)
// L3  '| --- | --- |'      [26,39)  \n@39
// L4  '| 丙三 | 丁四 |'     [40,51)  \n@51 → body cell0 [42,44) '丙三'、cell1 [47,49) '丁四'
const DOC = ['第一段普通文本。', '', '| 甲一 bar | 乙二 |', '| --- | --- |', '| 丙三 | 丁四 |'].join(
  '\n',
)

const TEXT_POS = 2
const TEXT_POS2 = 5
const BODY01 = { from: 47, to: 49 } // '丁四'（M1-27 回归⑥同一目标 cell）
/** 表格块起点（L2 首字符）——widget 上 posAndSideAtCoords 只落块边界（真机行为建模）。 */
const T_FROM = 10

/** 桩坐标：每个 x 对应一个建模 pos（真实几何在 jsdom 不存在，按真机行为建模）。 */
const X = { text: 11, text2: 14, cell01: 31 } as const

type CoordMap = Readonly<Record<number, { readonly pos: number; readonly assoc: -1 | 1 }>>

/** 事件路径桩：未建模坐标直接抛错（同 table-mouse-selection.test.ts spyCoords）。 */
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

describe('M1-37 产品接线：ctrl/cmd 加选在产品 view 生效', () => {
  let root: Root
  let container: HTMLDivElement
  let view: EditorView

  beforeEach(() => {
    document.body.innerHTML = ''
  })

  afterEach(async () => {
    await act(async () => {
      root?.unmount()
    })
    container?.remove()
    vi.restoreAllMocks()
  })

  /** 挂真装配组件（widget-registry 走真单例，表格同步渲染；renderTable 纯字符串）。 */
  async function mountEditor(): Promise<void> {
    const handle: { current: MarkdownEditorHandle | null } = { current: null }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => {
      root.render(
        <MarkdownEditor
          ref={handle}
          docKey="m1-37"
          value={DOC}
          onChange={() => {}}
        />,
      )
    })
    const current = handle.current?.getView()
    if (!current) throw new Error('产品 view 未挂载（getView() 为 null）')
    view = current
  }

  it('装配开启 allowMultipleSelections facet（产品开关接线钉）', async () => {
    await mountEditor()
    expect(view.state.facet(EditorState.allowMultipleSelections)).toBe(true)
  })

  it('纯文本 ctrl 加选两段（首段保留；真实鼠标路径）', async () => {
    await mountEditor()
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
    // 内建 addRange：预设 range 原样保留 + 追加新 range（非 mac = ctrlKey）
    expect(selection.ranges).toHaveLength(2)
    expect(selection.ranges[0]!.from).toBe(TEXT_POS)
    expect(selection.ranges[1]!.from).toBe(TEXT_POS2)
  })

  it('表格 cell ctrl 加选（M1-27 回归⑥语义在产品 view 下成立）', async () => {
    await mountEditor()
    spyCoords(view, { [X.cell01]: { pos: T_FROM, assoc: 1 } })
    // anchor 建模在表格外（同回归④⑥：选区与表格块相交即露源码，渲染态 cell 不存在）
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
    // M1-27 回归⑥：预设段原样保留 + 追加目标 cell 内容区间 [47,49)
    expect(selection.ranges).toHaveLength(2)
    expect(selection.ranges[0]!.from).toBe(TEXT_POS)
    expect(selection.ranges[0]!.to).toBe(TEXT_POS)
    expect(selection.ranges[1]!.from).toBe(BODY01.from)
    expect(selection.ranges[1]!.to).toBe(BODY01.to)
  })
})
