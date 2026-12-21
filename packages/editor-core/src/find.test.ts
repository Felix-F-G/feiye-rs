// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { history, undo } from '@codemirror/commands'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import {
  closeFind,
  findExtension,
  findNext,
  findPrev,
  findSnapshot,
  openFind,
  replaceAll,
  replaceOne,
  setFindQuery,
} from './find'
import type { WidgetDescriptor, WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList
// jsdom 也没有 scrollIntoView（find 导航要用）：给个可 spy 的空实现。
Element.prototype.scrollIntoView = () => {}

const TABLE_DOC = '前段\n\n| 列甲 | 列乙 |\n| --- | --- |\n| cellhit 在格内 | 普通格 |'

/** 记录 create 次数（防退化：查询变更不重建 widget） */
let created = 0

function tableRegistry(cells: readonly string[]): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'table',
    placement: 'block',
    create: () => {
      created += 1
      const table = document.createElement('table')
      const tbody = document.createElement('tbody')
      const tr = document.createElement('tr')
      for (const text of cells) {
        const td = document.createElement('td')
        td.textContent = text
        tr.appendChild(td)
      }
      tbody.appendChild(tr)
      table.appendChild(tbody)
      return { dom: table, destroy: () => {} }
    },
  }
  return new Map([['table', descriptor]])
}

/** dom-only 块 widget（数学块）：渲染文本即真相 */
function domOnlyRegistry(kind: 'math-block', text: string): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind,
    placement: 'block',
    create: () => {
      created += 1
      const dom = document.createElement('div')
      dom.className = 'fake-math'
      dom.textContent = text
      return { dom, destroy: () => {} }
    },
  }
  return new Map([[kind, descriptor]])
}

/** 行内 widget（inline math）：渲染文本独立于模型文本 */
function inlineMathRegistry(text: string): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'math-inline',
    placement: 'inline',
    create: () => {
      created += 1
      const dom = document.createElement('span')
      dom.className = 'fake-katex'
      dom.textContent = text
      return { dom, destroy: () => {} }
    },
  }
  return new Map([['math-inline', descriptor]])
}

function makeView(
  doc: string,
  opts?: { widgets?: WidgetRegistry; mode?: 'hybrid' | 'source' },
): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [
        markdown(),
        history(),
        createPreviewExtension({ widgets: opts?.widgets ?? new Map() }),
        findExtension({ mode: opts?.mode }),
      ],
    }),
    parent: document.body,
  })
}

beforeEach(() => {
  created = 0
  document.body.innerHTML = ''
})

describe('find：命中与计数', () => {
  test('活动块源码直搜：Mark 落渲染文本，计数 1/1，current=0', () => {
    const view = makeView('hello world')
    openFind(view)
    setFindQuery(view, 'world')
    const snap = findSnapshot(view)
    expect(snap.open).toBe(true)
    expect(snap.total).toBe(1)
    expect(snap.current).toBe(0)
    expect(snap.invalid).toBe(false)
    const hit = view.contentDOM.querySelector('.md-find-hit')
    expect(hit?.textContent).toBe('world')
    expect(hit?.classList.contains('md-find-current')).toBe(true)
    view.destroy()
  })

  test('渲染语义：bold 取内层，源码形态 0/0；查询变更不重建 widget', () => {
    const view = makeView('前\n\n**boldmark** 后')
    openFind(view)
    setFindQuery(view, 'boldmark')
    expect(findSnapshot(view).total).toBe(1)
    const hit = view.contentDOM.querySelector('.md-find-hit')
    expect(hit?.textContent).toBe('boldmark')
    setFindQuery(view, '**boldmark**')
    expect(findSnapshot(view).total).toBe(0)
    expect(view.contentDOM.querySelector('.md-find-hit')).toBeNull()
    view.destroy()
  })

  test('表格 widget：命中 span 落 td 内、source 映射供替换；查询变更不重建 widget', () => {
    const view = makeView(TABLE_DOC, { widgets: tableRegistry(['cellhit 在格内', '普通格']) })
    view.dispatch({ selection: { anchor: 1 } }) // 光标落「前段」，表格块保持渲染态
    view.dispatch({}) // 块 widget 挂载晚一帧（实测），补一帧让 replace 装饰上 DOM
    openFind(view)
    setFindQuery(view, 'cellhit')
    const snap = findSnapshot(view)
    expect(snap.total).toBe(1)
    const span = view.contentDOM.querySelector('.md-find-hit')
    expect(span?.closest('td')).not.toBeNull()
    expect(span?.textContent).toBe('cellhit')
    // 防退化：查询变更不重建 widget（契约写死）
    const before = created
    setFindQuery(view, '普通格')
    expect(findSnapshot(view).total).toBe(1)
    expect(created).toBe(before)
    view.destroy()
  })

  test('代码块：命中落 cm-md-code-block 渲染行（实测无 pre，见群报）', () => {
    const view = makeView('前段\n\n```ts\nconst codehit = 1;\n```\n\n后段')
    openFind(view)
    setFindQuery(view, 'codehit')
    expect(findSnapshot(view).total).toBe(1)
    const span = view.contentDOM.querySelector('.md-find-hit')
    expect(span?.closest('.cm-md-code-block')).not.toBeNull()
    expect(span?.textContent).toBe('codehit')
    view.destroy()
  })

  test('dom-only 块（数学块）：DOM 文本可命中，替换不落源码', () => {
    // 前段让光标默认位置在块外：光标在块内时块是活动态、渲染源码，widget 路径不可达
    const view = makeView('前段\n\n$$\nmc^2\n$$', { widgets: domOnlyRegistry('math-block', 'mc2') })
    view.dispatch({ selection: { anchor: 1 } }) // 光标落「前段」，公式块保持渲染态
    view.dispatch({}) // 块 widget 挂载晚一帧（实测），补一帧让 replace 装饰上 DOM
    openFind(view)
    setFindQuery(view, 'mc')
    expect(findSnapshot(view).total).toBe(1)
    const span = view.contentDOM.querySelector('.md-find-hit')
    expect(span?.closest('.fake-math')).not.toBeNull()
    const before = view.state.doc.toString()
    replaceAll(view, 'MC')
    expect(view.state.doc.toString()).toBe(before) // DOM-only 只高亮不可替换
    view.destroy()
  })

  test('行内 math：widget DOM 命中与同段普通文本命中并存', () => {
    const view = makeView('隔壁\n\n公式 $E=mc^2$ 样本', { widgets: inlineMathRegistry('mc2') })
    view.dispatch({ selection: { anchor: 1 } }) // 光标落「隔壁」，公式段落保持渲染态
    openFind(view)
    setFindQuery(view, 'mc')
    expect(findSnapshot(view).total).toBe(1)
    expect(view.contentDOM.querySelector('.md-find-hit')?.closest('.fake-katex')).not.toBeNull()
    setFindQuery(view, '公式')
    expect(findSnapshot(view).total).toBe(1)
    expect(view.contentDOM.querySelector('.md-find-hit')?.textContent).toBe('公式')
    view.destroy()
  })

  test('非正法正则：invalid=true、0/0、无装饰', () => {
    const view = makeView('bold')
    openFind(view)
    setFindQuery(view, '(', { regex: true })
    const snap = findSnapshot(view)
    expect(snap.invalid).toBe(true)
    expect(snap.total).toBe(0)
    expect(view.contentDOM.querySelector('.md-find-hit')).toBeNull()
    view.destroy()
  })
})

describe('find：导航', () => {
  test('next/prev 循环，current 类名跟着走', () => {
    const view = makeView('甲 t 乙 t 丙 t')
    openFind(view)
    setFindQuery(view, 't')
    expect(findSnapshot(view).total).toBe(3)
    const currentText = () => view.contentDOM.querySelector('.md-find-hit.md-find-current')?.textContent
    expect(currentText()).toBe('t')
    findNext(view)
    expect(findSnapshot(view).current).toBe(1)
    expect(view.contentDOM.querySelectorAll('.md-find-hit')).toHaveLength(3)
    expect(view.contentDOM.querySelectorAll('.md-find-hit.md-find-current')).toHaveLength(1)
    findNext(view)
    expect(findSnapshot(view).current).toBe(2)
    findNext(view)
    expect(findSnapshot(view).current).toBe(0) // 循环
    findPrev(view)
    expect(findSnapshot(view).current).toBe(2)
    view.destroy()
  })

  test('滚动定位：DOM 命中 scrollIntoView（jsdom 桩计数）', () => {
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView')
    const view = makeView(TABLE_DOC, { widgets: tableRegistry(['cellhit 在格内', '普通格']) })
    view.dispatch({ selection: { anchor: 1 } }) // 光标落「前段」，表格块保持渲染态
    view.dispatch({}) // 块 widget 挂载晚一帧（实测），补一帧让 replace 装饰上 DOM
    openFind(view)
    setFindQuery(view, 'cellhit')
    findNext(view) // 循环回 0，仍是 DOM 命中
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
    view.destroy()
  })

  test('closeFind：清理装饰与 DOM span', () => {
    const view = makeView(TABLE_DOC, { widgets: tableRegistry(['cellhit 在格内', '普通格']) })
    view.dispatch({ selection: { anchor: 1 } }) // 光标落「前段」，表格块保持渲染态
    view.dispatch({}) // 块 widget 挂载晚一帧（实测），补一帧让 replace 装饰上 DOM
    openFind(view)
    setFindQuery(view, 'cellhit')
    expect(view.contentDOM.querySelectorAll('.md-find-hit').length).toBeGreaterThan(0)
    closeFind(view)
    expect(findSnapshot(view).open).toBe(false)
    expect(findSnapshot(view).total).toBe(0)
    expect(view.contentDOM.querySelector('.md-find-hit')).toBeNull()
    view.destroy()
  })

  test('Ctrl+F 键位开面板（键盘路径）', () => {
    const view = makeView('hello')
    view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }),
    )
    expect(findSnapshot(view).open).toBe(true)
    view.destroy()
  })

  test('Ctrl+H 键位开替换档（键盘路径）', () => {
    const view = makeView('hello')
    view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'h', ctrlKey: true, bubbles: true }),
    )
    const snap = findSnapshot(view)
    expect(snap.open).toBe(true)
    expect(snap.mode).toBe('replace')
    view.destroy()
  })

  test('Esc 键位关面板；未开时不吞键（放行给其他扩展）', () => {
    const view = makeView('hello')
    view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    expect(findSnapshot(view).open).toBe(false) // 未开：handler 返回 false
    openFind(view)
    view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    expect(findSnapshot(view).open).toBe(false) // 开→关
    view.destroy()
  })

  test('滚动：setFindQuery 落命中后滚到当前命中（e2e「fill 后首个命中可见」依赖）', () => {
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView')
    const view = makeView(TABLE_DOC, { widgets: tableRegistry(['cellhit 在格内', '普通格']) })
    view.dispatch({ selection: { anchor: 1 } })
    view.dispatch({}) // 块 widget 挂载晚一帧（实测）
    openFind(view)
    setFindQuery(view, 'cellhit')
    expect(spy).toHaveBeenCalled() // jsdom 无布局 rect 全 0 → 视为不可见 → 居中
    spy.mockRestore()
    view.destroy()
  })

  test('滚动边界：面板未开不滚、0 命中不滚（Lead 裁定）', () => {
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView')
    const view = makeView('hello')
    setFindQuery(view, 'zzz') // 面板未开
    expect(spy).not.toHaveBeenCalled()
    openFind(view)
    setFindQuery(view, 'zzz') // 0 命中
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
    view.destroy()
  })
})

describe('find：替换（契约 v1.1）', () => {
  test('④ 单次替换：写回源码、选区塌缩到写入文本末尾、计数重算不归零、撤销一步', () => {
    const view = makeView('aa replaceme bb')
    openFind(view)
    setFindQuery(view, 'replaceme')
    replaceOne(view, 'replaceme2')
    expect(view.state.doc.toString()).toBe('aa replaceme2 bb')
    expect(view.state.selection.main.anchor).toBe(13) // 3 + 'replaceme2'.length
    expect(findSnapshot(view).total).toBe(1) // 替换串仍含查询串 → 不归零
    undo(view)
    expect(view.state.doc.toString()).toBe('aa replaceme bb')
    view.destroy()
  })

  test('④ 全部替换：一次事务、光标原位保持、撤销一步全回', () => {
    const doc = 'x omegatoken y\n\nz omegatoken w'
    const view = makeView(doc)
    openFind(view)
    setFindQuery(view, 'omegatoken')
    view.dispatch({ selection: { anchor: 1 } }) // 光标在第一段，不在命中区间内
    replaceAll(view, 'Z')
    expect(view.state.doc.toString()).toBe('x Z y\n\nz Z w')
    expect(view.state.selection.main.anchor).toBe(1) // 原位保持
    undo(view)
    expect(view.state.doc.toString()).toBe(doc) // 一步全回
    view.destroy()
  })

  test('④ 全部替换：光标落在被替换区间内 → 落该区间末端', () => {
    const view = makeView('om om')
    openFind(view)
    setFindQuery(view, 'om')
    view.dispatch({ selection: { anchor: 1 } }) // 在第一个命中 [0,2) 内
    replaceAll(view, 'OMMM')
    expect(view.state.doc.toString()).toBe('OMMM OMMM')
    expect(view.state.selection.main.anchor).toBe(4) // 第一处写入文本末端
    view.destroy()
  })

  test('⑤ 全部替换含表格 cell：源码写回正确（多次命中倒序不串位）', () => {
    const doc = '| a | b |\n| --- | --- |\n| omegatoken 格 | omegatoken 格 |'
    const view = makeView(doc, { widgets: tableRegistry(['omegatoken 格', 'omegatoken 格']) })
    openFind(view)
    setFindQuery(view, 'omegatoken')
    expect(findSnapshot(view).total).toBe(2)
    replaceAll(view, 'Ω')
    expect(view.state.doc.toString()).toBe('| a | b |\n| --- | --- |\n| Ω 格 | Ω 格 |')
    view.destroy()
  })
})

// M1-11：缩进代码块进入模型搜索目标。Chief 裁定：target 文本 = node.position
// 原始切片全行原样、含前导缩进。编辑侧随之而来一处去重修正：缩进块上
// lezer from = 首个内容字符、remark from = 行首（含缩进），两侧不等，
// 「from 相等」去重失效 → 活动块直搜与模型命中双计；改为区间相交判定。
describe('find：缩进代码块（M1-11）', () => {
  const DOC = '前段\n\n    const indentedhit = 1\n\n后段'

  test('命中计数含缩进块：替换保缩进结构、一步撤销', () => {
    const view = makeView(DOC)
    openFind(view)
    setFindQuery(view, 'indentedhit')
    expect(findSnapshot(view).total).toBe(1)
    view.dispatch({ selection: { anchor: 1 } }) // 光标在「前段」，不在命中区间内
    replaceOne(view, 'renamed')
    expect(view.state.doc.toString()).toBe('前段\n\n    const renamed = 1\n\n后段')
    undo(view)
    expect(view.state.doc.toString()).toBe(DOC) // 一步撤销回原态
    view.destroy()
  })

  test('光标在缩进块内：直搜与模型命中不双计（total=1）', () => {
    const view = makeView(DOC)
    openFind(view)
    setFindQuery(view, 'indentedhit')
    view.dispatch({ selection: { anchor: 20 } }) // 光标落块内 'indentedhit' 词中
    expect(findSnapshot(view).total).toBe(1)
    view.destroy()
  })
})
