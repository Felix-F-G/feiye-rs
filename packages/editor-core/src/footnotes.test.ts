// @vitest-environment jsdom
/**
 * M0-26 脚注编辑期渲染：上标、定义行隐藏、文末区、跳转。
 *
 * 索引本身（编号/重复/缺失/未引用）在 markdown-core 的 `footnotes.test.ts` 钉住；
 * 这里只测「索引 → 装饰 → DOM」这一段，以及跳转不改文档/不进 undo。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { history, undo } from '@codemirror/commands'
import { describe, expect, test } from 'vitest'
import type { MdNode } from '@md-studio/markdown-core'
import { buildFootnotesFromText } from '@md-studio/markdown-core'
import { createPreviewExtension } from './index'
import { assembleFootnoteDefs } from './preview'
import type { WidgetRegistry } from './widget-api'

Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

function makeView(doc: string): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [markdown(), history(), createPreviewExtension({ widgets: new Map() })],
    }),
    parent: document.body,
  })
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

async function click(element: Element): Promise<void> {
  element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  await flush()
}

const DOC = '[^1]: note one\n\ntext[^1] end\n\ntail\n'

/** 光标放到文档末尾（tail 段），保证脚注那段是**非活动**块。 */
function withCursorAtEnd(view: EditorView): EditorView {
  view.dispatch({ selection: { anchor: view.state.doc.length } })
  return view
}

describe('M0-26：引用上标', () => {
  test('非活动块把 `[^1]` 换成 `<sup class="md-footnote-ref" data-md-footnote-index="1">1</sup>`', async () => {
    const view = withCursorAtEnd(makeView(DOC))
    await flush()
    const sups = view.contentDOM.querySelectorAll('sup.md-footnote-ref')
    expect(sups.length).toBe(1)
    const sup = sups[0] as HTMLElement
    expect(sup.textContent).toBe('1')
    expect(sup.dataset.mdFootnoteIndex).toBe('1')
    // 引用源码整段不可见
    expect(view.contentDOM.textContent).not.toContain('[^1]')
    view.destroy()
  })

  test('编号按首次引用顺序，不是定义顺序', async () => {
    const doc = '[^b]: B\n[^a]: A\n\nfirst[^a] then[^b]\n\ntail\n'
    const view = withCursorAtEnd(makeView(doc))
    await flush()
    const sups = [...view.contentDOM.querySelectorAll('sup.md-footnote-ref')]
    expect(sups.map((sup) => sup.textContent)).toEqual(['1', '2'])
    expect(sups.map((sup) => (sup as HTMLElement).dataset.mdFootnoteIndex)).toEqual(['1', '2'])
    view.destroy()
  })

  test('活动块里引用源码可见可编辑，不出上标', async () => {
    const view = makeView(DOC)
    view.dispatch({ selection: { anchor: DOC.indexOf('end') } })
    await flush()
    expect(view.contentDOM.querySelectorAll('sup.md-footnote-ref').length).toBe(0)
    expect(view.contentDOM.textContent).toContain('[^1]')
    view.destroy()
  })

  test('缺失定义的引用照样出上标、编号已占，源码不吞', async () => {
    const doc = 'see[^nope]\n\ntail\n'
    const view = withCursorAtEnd(makeView(doc))
    await flush()
    const sups = view.contentDOM.querySelectorAll('sup.md-footnote-ref')
    expect(sups.length).toBe(1)
    expect(sups[0]!.textContent).toBe('1')
    view.destroy()
  })

  // M0-39 审计更正钉：dataset 写的是**编号**（`FootnoteRef.index`，order 序位），不是
  // label——`[^note]` 时 label='note'、编号='1'。e2e 已能挡「marker.text 改喂 label」
  // 这个回归（fixture label 即非数字 a/b，footnotes.spec.ts 对 sup 断言 toHaveText('1')
  // + data-md-footnote-index，喂 label 会双红）；此钉是单测层冗余防线——快、不依赖
  // e2e 环境。行为本已正确（decorations.ts 构造点自 M0-26 就是 `String(ref.index)`），
  // 此钉是特征锁，无红可先。
  test('非数字 label（`[^note]`）：dataset 仍是编号，点击跳定义按当前源码区间动态解析（M1-128）', async () => {
    const doc = '[^note]: 文本\n\nsee[^note] end\n\ntail\n'
    const view = withCursorAtEnd(makeView(doc))
    await flush()
    const sup = view.contentDOM.querySelector('sup.md-footnote-ref') as HTMLElement
    expect(sup.textContent).toBe('1')
    expect(sup.dataset.mdFootnoteIndex).toBe('1')
    // M1-128：源码区间不再缓存进 dataset（eq 放宽后 widget DOM 跨键复用，缓存必过期），
    // 跳转锚由委托点击时动态解析（posAtDOM＋当前装饰面反查）。
    expect(sup.dataset.mdMarkerSourceFrom).toBeUndefined()
    expect(sup.dataset.mdMarkerSourceTo).toBeUndefined()
    await click(sup)
    // 行为钉（M1-128 验收腿）：动态解析后点击仍落正确源位置——定义行 `文本` 处，文档不变。
    expect(view.state.doc.toString()).toBe(doc)
    expect(view.state.selection.main.head).toBe(doc.indexOf('文本'))
    view.destroy()
  })
})

describe('M0-26：定义行隐藏', () => {
  test('非活动态定义行整行隐藏、行类为 cm-md-footnote-def--hidden，innerText 不含 `[^1]:`', async () => {
    const view = withCursorAtEnd(makeView(DOC))
    await flush()
    const lines = view.contentDOM.querySelectorAll('.cm-md-footnote-def--hidden')
    expect(lines.length).toBe(1)
    expect((lines[0] as HTMLElement).textContent).not.toContain('[^1]:')
    view.destroy()
  })

  test('活动态定义行源码可见', async () => {
    const view = makeView(DOC)
    view.dispatch({ selection: { anchor: DOC.indexOf('note') } })
    await flush()
    expect(view.contentDOM.textContent).toContain('[^1]: note one')
    view.destroy()
  })
})

describe('M0-26：文末脚注区', () => {
  const MULTI = '[^1]: first para\n\n    second para\n\ntext[^1]\n\ntail\n'

  test('按引用顺序列出 `li`，带 data-md-footnote-index 与返回箭头', async () => {
    const doc = '[^b]: B\n[^a]: A\n\nfirst[^a] then[^b]\n\ntail\n'
    const view = withCursorAtEnd(makeView(doc))
    await flush()
    const section = view.contentDOM.querySelector('section.md-footnotes')
    expect(section).not.toBeNull()
    const items = [...section!.querySelectorAll('li')]
    expect(items.map((li) => li.dataset.mdFootnoteIndex)).toEqual(['1', '2'])
    expect(items.map((li) => li.firstChild?.textContent)).toEqual(['A', 'B'])
    expect(items.map((li) => li.querySelector('.md-footnote-back')?.textContent)).toEqual(['↩', '↩'])
    view.destroy()
  })

  test('多段 / 缩进续行定义完整显示', async () => {
    const view = withCursorAtEnd(makeView(MULTI))
    await flush()
    const section = view.contentDOM.querySelector('section.md-footnotes')!
    const li = section.querySelector('li')!
    expect(li.textContent).toContain('first para')
    expect(li.textContent).toContain('second para')
    view.destroy()
  })

  test('没有引用时不出区块', async () => {
    const view = withCursorAtEnd(makeView('only text\n\n[^1]: unused\n'))
    await flush()
    expect(view.contentDOM.querySelector('section.md-footnotes')).toBeNull()
    view.destroy()
  })

  test('未引用定义不进区；删掉引用后区实时消失', async () => {
    const doc = '[^1]: one\n[^2]: two\n\ntext[^1]\n\ntail\n'
    const view = withCursorAtEnd(makeView(doc))
    await flush()
    const items = () => [...view.contentDOM.querySelectorAll('section.md-footnotes li')]
    expect(items().length).toBe(1)

    view.dispatch({ changes: { from: doc.indexOf('[^1]', 10), to: doc.indexOf('[^1]', 10) + 4, insert: '' } })
    await flush()
    expect(view.contentDOM.querySelector('section.md-footnotes')).toBeNull()
    view.destroy()
  })
})

describe('M0-26：跳转', () => {
  test('点上标 → 光标到定义正文、文档不变、不进 undo 栈', async () => {
    const view = withCursorAtEnd(makeView(DOC))
    await flush()
    const sup = view.contentDOM.querySelector('sup.md-footnote-ref')!
    await click(sup)
    expect(view.state.doc.toString()).toBe(DOC)
    // 定义正文起点 = `[^1]: ` 之后
    expect(view.state.selection.main.head).toBe(DOC.indexOf('note one'))
    // 跳转不是一次文档变更，Ctrl+Z 没有可撤的东西
    expect(undo(view)).toBe(false)
    view.destroy()
  })

  test('点文末区 `li` → 到定义；点返回箭头 → 回引用处', async () => {
    const view = withCursorAtEnd(makeView(DOC))
    await flush()
    const li = view.contentDOM.querySelector('section.md-footnotes li')!
    await click(li)
    expect(view.state.selection.main.head).toBe(DOC.indexOf('note one'))

    const back = view.contentDOM.querySelector('.md-footnote-back')!
    await click(back)
    expect(view.state.selection.main.head).toBe(DOC.indexOf('[^1]', 10))
    view.destroy()
  })

  test('缺失定义的上标点击退回「光标到源码末尾」，不抛错', async () => {
    const doc = 'see[^nope]\n\ntail\n'
    const view = withCursorAtEnd(makeView(doc))
    await flush()
    await click(view.contentDOM.querySelector('sup.md-footnote-ref')!)
    expect(view.state.doc.toString()).toBe(doc)
    expect(view.state.selection.main.head).toBe(doc.indexOf('[^nope]') + '[^nope]'.length)
    view.destroy()
  })
})

describe('M0-39 激活笔：整块 widget 投影拿到脚注编号', () => {
  // 真投影端到端：registry 自造 table descriptor，从 create(ctx) 抓投影后的 AST
  // （ctx.node）——不依赖 widgets 包（② 上标形态归 Widgets），断言停在 data 编号层。
  let capturedNode: MdNode | undefined
  const tableRegistry: WidgetRegistry = new Map([
    [
      'table',
      {
        kind: 'table',
        placement: 'block',
        create: (ctx) => {
          capturedNode = ctx.node
          return { dom: document.createElement('div'), destroy() {} }
        },
      },
    ],
  ])

  function makeTableView(doc: string): EditorView {
    return new EditorView({
      state: EditorState.create({
        doc,
        extensions: [markdown(), history(), createPreviewExtension({ widgets: tableRegistry })],
      }),
      parent: document.body,
    })
  }

  function footnoteRefOf(
    node: unknown,
  ): { identifier?: string; data?: Record<string, unknown> } | undefined {
    if (node == null || typeof node !== 'object') return undefined
    const n = node as {
      type?: string
      identifier?: string
      data?: Record<string, unknown>
      children?: unknown[]
    }
    if (n.type === 'footnoteReference') return n
    for (const child of n.children ?? []) {
      const hit = footnoteRefOf(child)
      if (hit) return hit
    }
    return undefined
  }

  test('cell 内已定义引用拿到 data.mdFootnoteIndex=1（不再是字面量）', async () => {
    const doc = '| 见文末[^1] |\n| ----------- |\n\n[^1]: 文本\n'
    const view = withCursorAtEnd(makeTableView(doc))
    await flush()
    const ref = footnoteRefOf(capturedNode)
    expect(ref).toBeDefined()
    expect(ref!.data?.mdFootnoteIndex).toBe(1)
    view.destroy()
  })

  test('编号非 label：label=note 的编号也是 1，编号来自 order 序位', async () => {
    const doc = '| 见文末[^note] |\n| ------------- |\n\n[^note]: 文本\n'
    const view = withCursorAtEnd(makeTableView(doc))
    await flush()
    const ref = footnoteRefOf(capturedNode)
    expect(ref).toBeDefined()
    expect(ref!.identifier).toBe('note')
    expect(ref!.data?.mdFootnoteIndex).toBe(1)
    view.destroy()
  })

  test('cell 编号与正文一致：正文 [^a] 在前 → cell 里 [^b] 编号 2', async () => {
    const doc = 'lead[^a]\n\n| 见[^b] |\n| ------ |\n\n[^a]: A\n[^b]: B\n'
    const view = withCursorAtEnd(makeTableView(doc))
    await flush()
    const ref = footnoteRefOf(capturedNode)
    expect(ref).toBeDefined()
    expect(ref!.data?.mdFootnoteIndex).toBe(2)
    view.destroy()
  })

  test('未定义引用保持字面量：numbers 未含 → micromark 降级 text，无引用节点', async () => {
    const doc = '| 见文末[^nope] |\n| ------------- |\n\n[^1]: 文本\n'
    const view = withCursorAtEnd(makeTableView(doc))
    await flush()
    expect(footnoteRefOf(capturedNode)).toBeUndefined()
    view.destroy()
  })
})

describe('M0-39 激活笔：assembleFootnoteDefs（编辑期索引 → 投影 defs）', () => {
  test('defsText 逐字节等于定义块原文切片、空行相连（不重序列化）', () => {
    const doc = 'lead\n\n[^1]: a\n    续行\n\n[^2]: b\n\ntail\n'
    const out = assembleFootnoteDefs(doc, buildFootnotesFromText(doc))
    expect(out.defsText).toBe('[^1]: a\n    续行\n\n[^2]: b')
  })

  test('numbers 与 FootnoteIndex.order 序位 +1 逐项相等（键同源不二次加工）', () => {
    const doc = 'first[^b] then[^a]\n\n[^b]: B\n[^a]: A\n'
    const index = buildFootnotesFromText(doc)
    const out = assembleFootnoteDefs(doc, index)
    // normalizeLinkLabel 的 fold 方向朝大写（'b' → 'B'，探针实证）：order/defs/refs 都是
    // 同一函数产物，numbers 原样沿用——markdown-core 查表（parse.ts）也是同一归一化，
    // 两侧自洽；这里钉「编辑期原文 label 直接可用，不许自作主张再加工」。
    expect([...index.order]).toEqual(['B', 'A'])
    expect([...out.numbers]).toEqual([
      ['B', 1],
      ['A', 2],
    ])
  })

  test('signature 锁 defsText 与 numbers 内容；无脚注文档三段全空', () => {
    const empty = assembleFootnoteDefs('plain text\n', buildFootnotesFromText('plain text\n'))
    expect(empty).toEqual({ defsText: '', numbers: new Map(), signature: '' })

    const doc = 'x[^1]\n\n[^1]: a\n'
    const before = assembleFootnoteDefs(doc, buildFootnotesFromText(doc))
    const edited = 'x[^1]\n\n[^1]: b\n'
    const after = assembleFootnoteDefs(edited, buildFootnotesFromText(edited))
    expect(before.signature).not.toBe(after.signature)
  })
})
