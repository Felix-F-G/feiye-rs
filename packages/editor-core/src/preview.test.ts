// @vitest-environment jsdom
import { EditorState, type RangeSet } from '@codemirror/state'
import { EditorView, keymap, type Decoration } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { defaultKeymap, history, undo } from '@codemirror/commands'
import { describe, expect, test, vi } from 'vitest'
import { createPreviewExtension, goToBlock } from './index'
import { clearLanguageCache } from './languages'
import { clearSyntaxCache } from './syntax'
import type { WidgetDescriptor, WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

interface FakeState {
  created: number
  destroyed: number
  contexts: number
}

function fakeRegistry(state: FakeState): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'table',
    placement: 'block',
    create: (ctx) => {
      state.created += 1
      state.contexts += 1
      expect(ctx.node.type).toBe('table')
      expect(ctx.signal.aborted).toBe(false)
      const dom = document.createElement('div')
      dom.className = 'fake-table'
      dom.textContent = 'fake table'
      return { dom, destroy: () => void (state.destroyed += 1) }
    },
  }
  return new Map([['table', descriptor]])
}

function makeView(doc: string, widgets: WidgetRegistry, url?: (href: string) => void): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [markdown(), createPreviewExtension({ widgets, openLink: url })],
    }),
    parent: document.body,
  })
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

const TABLE_DOC = '| a | b |\n| - | - |\n| 1 | 2 |\n\ntext\n'

describe('createPreviewExtension：widget 挂载与销毁', () => {
  test('非活动块挂载 widget，激活后销毁并回到源码，文档始终不变', async () => {
    const state: FakeState = { created: 0, destroyed: 0, contexts: 0 }
    const view = makeView(TABLE_DOC, fakeRegistry(state))
    view.dispatch({ selection: { anchor: TABLE_DOC.length } })
    await flush()

    expect(view.contentDOM.querySelector('.fake-table')).not.toBeNull()
    expect(state.created).toBe(1)
    expect(state.destroyed).toBe(0)

    view.dispatch({ selection: { anchor: 2 } })
    await flush()

    expect(view.contentDOM.querySelector('.fake-table')).toBeNull()
    expect(state.destroyed).toBe(1)
    expect(view.contentDOM.textContent).toContain('| a | b |')
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })

  test('光标离开表格后重新挂载（destroy 恰好一次，再次 create）', async () => {
    const state: FakeState = { created: 0, destroyed: 0, contexts: 0 }
    const view = makeView(TABLE_DOC, fakeRegistry(state))
    view.dispatch({ selection: { anchor: TABLE_DOC.length } })
    await flush()
    view.dispatch({ selection: { anchor: 2 } })
    await flush()
    view.dispatch({ selection: { anchor: TABLE_DOC.length } })
    await flush()

    expect(state.created).toBe(2)
    expect(state.destroyed).toBe(1)
    expect(view.contentDOM.querySelector('.fake-table')).not.toBeNull()
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })

  test('create 抛错：降级为源码 + render-error，编辑器不崩', async () => {
    const errors: { kind: string; message: string }[] = []
    const registry: WidgetRegistry = new Map([
      [
        'table',
        {
          kind: 'table',
          placement: 'block',
          create: () => {
            throw new Error('boom')
          },
        } satisfies WidgetDescriptor,
      ],
    ])
    const view = new EditorView({
      state: EditorState.create({
        doc: TABLE_DOC,
        extensions: [
          markdown(),
          createPreviewExtension({
            widgets: registry,
            onRenderError: (error) => errors.push({ kind: error.kind, message: error.message }),
          }),
        ],
      }),
      parent: document.body,
    })
    view.dispatch({ selection: { anchor: TABLE_DOC.length } })
    await flush()

    const fallback = view.contentDOM.querySelector('.cm-md-widget-error')
    expect(fallback?.textContent).toContain('| a | b |')
    expect(errors).toEqual([{ kind: 'table', message: 'boom' }])
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })
})

describe('活动块显示源码（ADR-0002 硬约束）', () => {
  test('光标在标题里显示 `#`，离开后隐藏；文档不变', async () => {
    const doc = '# Title\n\npara\n'
    const view = makeView(doc, new Map())
    view.dispatch({ selection: { anchor: 2 } })
    await flush()
    expect(view.contentDOM.textContent).toContain('# Title')

    view.dispatch({ selection: { anchor: doc.length } })
    await flush()
    expect(view.contentDOM.textContent).toContain('Title')
    expect(view.contentDOM.textContent).not.toContain('# Title')
    expect(view.state.doc.toString()).toBe(doc)
    view.destroy()
  })
})

describe('链接：非活动块带 data-href，Ctrl+点击走 openLink', () => {
  test('Ctrl+点击打开链接，不改变文档', async () => {
    const opened: string[] = []
    const doc = 'first\n\n[text](https://example.com)\n'
    const view = makeView(doc, new Map(), (href) => opened.push(href))
    view.dispatch({ selection: { anchor: 0 } })
    await flush()

    const link = view.contentDOM.querySelector('[data-href]')
    expect(link?.getAttribute('data-href')).toBe('https://example.com')

    link?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ctrlKey: true }))
    expect(opened).toEqual(['https://example.com'])
    expect(view.state.doc.toString()).toBe(doc)
    view.destroy()
  })
})

describe('goToBlock', () => {
  test('设置选区并聚焦，越界 offset 被夹到文档范围', async () => {
    const doc = 'a\n\nbb\n\nccc\n'
    const view = makeView(doc, new Map())
    await flush()

    expect(goToBlock(view, 3)).toBe(true)
    expect(view.state.selection.main.head).toBe(3)

    expect(goToBlock(view, 10_000)).toBe(true)
    expect(view.state.selection.main.head).toBe(doc.length)

    expect(goToBlock(view, Number.NaN)).toBe(false)
    view.destroy()
  })
})

describe('预览扩展自带写作快捷键（M0-12 挂载点）', () => {
  function press(view: EditorView, init: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    view.contentDOM.dispatchEvent(event)
    return event
  }

  test('Mod-b 在预览视图里生效：插入成对标记，光标居中', async () => {
    const view = makeView('abc', new Map())
    view.dispatch({ selection: { anchor: 0, head: 3 } })
    await flush()

    expect(press(view, { key: 'b', ctrlKey: true }).defaultPrevented).toBe(true)
    expect(view.state.doc.toString()).toBe('**abc**')
    view.destroy()
  })

  test('Enter 续任务列表：预览视图不需要外壳再补键位', async () => {
    const doc = '- [ ] done'
    const view = makeView(doc, new Map())
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()

    expect(press(view, { key: 'Enter' }).defaultPrevented).toBe(true)
    expect(view.state.doc.toString()).toBe('- [ ] done\n- [ ] ')
    view.destroy()
  })
})

describe('异步语言加载后补齐语法高亮（M0-25）', () => {
  const CODE_DOC = '```js\nconst a = 1\n```\n\ntext\n'

  /**
   * 并发跑整仓时动态 import 可能跨多个 tick，固定次数 flush 会偶发假红；
   * 用 `vi.waitFor` 按真实时间轮询，语言加载慢一点也不会误判。
   */
  async function expectHighlighted(view: EditorView): Promise<void> {
    await vi.waitFor(
      () => {
        expect(keywordMarks(view)).toBeGreaterThan(0)
      },
      { timeout: 5_000, interval: 10 },
    )
  }

  function keywordMarks(view: EditorView): number {
    return view.contentDOM.querySelectorAll('.cm-md-syn-keyword').length
  }

  test('首帧是纯文本，语言动态加载完成后非活动围栏块出现关键字染色', async () => {
    clearLanguageCache()
    clearSyntaxCache()
    const view = makeView(CODE_DOC, new Map())
    view.dispatch({ selection: { anchor: CODE_DOC.length } })
    // 不 await：动态 import 最早也在微任务里 resolve，此刻仍是首帧
    expect(keywordMarks(view)).toBe(0)

    await expectHighlighted(view)
    // 只是一次空事务触发重算，文档与选区都没被动过
    expect(view.state.doc.toString()).toBe(CODE_DOC)
    expect(view.state.selection.main.head).toBe(CODE_DOC.length)
    view.destroy()
  })

  test('活动块回到源码不染色，光标离开后重新染色', async () => {
    clearLanguageCache()
    clearSyntaxCache()
    const view = makeView(CODE_DOC, new Map())
    view.dispatch({ selection: { anchor: CODE_DOC.length } })
    await expectHighlighted(view)

    view.dispatch({ selection: { anchor: 8 } })
    await flush()
    expect(keywordMarks(view)).toBe(0)
    expect(view.contentDOM.textContent).toContain('const a = 1')

    view.dispatch({ selection: { anchor: CODE_DOC.length } })
    await expectHighlighted(view)
    view.destroy()
  })

  test('未知语言与动态加载失败都不染色，也不抛错（纯文本降级）', async () => {
    clearLanguageCache()
    clearSyntaxCache()
    const doc = '```foobar\nconst a = 1\n```\n\ntext\n'
    const view = makeView(doc, new Map())
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()
    await flush()
    expect(keywordMarks(view)).toBe(0)
    expect(view.contentDOM.textContent).toContain('const a = 1')
    view.destroy()
  })
})

describe('混合语言文档冷开门等价热开门（M1-29）', () => {
  // 中英混排 + 两种语言围栏 + 公式 + 表格：syntaxReady 波落点（代码块）与
  // 非落点（表格 widget / 公式 / 段落）混在一份文档里，钉「脏窗增量不伤邻块」。
  const MIXED_DOC = [
    '# 中英混排 Heading',
    '',
    '中文段落 with **bold** and `code`。',
    '',
    '```js',
    'const a = 1',
    '```',
    '',
    '```python',
    'def f(x):',
    '    return x',
    '```',
    '',
    '$$',
    'e^{i\\pi} + 1 = 0',
    '$$',
    '',
    '| a | b |',
    '| - | - |',
    '| 1 | 2 |',
    '',
    'English tail *emphasis*。',
    '',
  ].join('\n')

  function marksWithText(view: EditorView, text: string): number {
    let count = 0
    for (const el of Array.from(view.contentDOM.querySelectorAll('.cm-md-syn-keyword'))) {
      if (el.textContent === text) count += 1
    }
    return count
  }

  test('异步语言波收敛后，冷开门装饰与缓存全命中的热开门逐字节一致', async () => {
    clearLanguageCache()
    clearSyntaxCache()
    const cold = makeView(MIXED_DOC, fakeRegistry({ created: 0, destroyed: 0, contexts: 0 }))
    cold.dispatch({ selection: { anchor: MIXED_DOC.length } })
    // 冷开门：两种语言各自异步加载、各自成波（js 关键字 const / python 关键字 def）
    await vi.waitFor(
      () => {
        expect(marksWithText(cold, 'const')).toBeGreaterThan(0)
        expect(marksWithText(cold, 'def')).toBeGreaterThan(0)
      },
      { timeout: 5_000, interval: 10 },
    )
    expect(cold.state.doc.toString()).toBe(MIXED_DOC)
    expect(cold.state.selection.main.head).toBe(MIXED_DOC.length)

    // 热开门：语言与染色缓存全命中，开门单帧拿满装饰（修前收敛态的同构形态）
    const warm = makeView(MIXED_DOC, fakeRegistry({ created: 0, destroyed: 0, contexts: 0 }))
    warm.dispatch({ selection: { anchor: MIXED_DOC.length } })
    await flush()
    expect(marksWithText(warm, 'const')).toBeGreaterThan(0)
    expect(marksWithText(warm, 'def')).toBeGreaterThan(0)

    // 冷热两条路径的最终装饰逐字节一致——无缺块/错块。「闪烁回源」jsdom 不可
    // 观，由 preview-chunks 的「干净窗原引用复用」单测钉住（复用即不重挂 DOM）。
    expect(cold.contentDOM.innerHTML).toBe(warm.contentDOM.innerHTML)
    expect(warm.state.doc.toString()).toBe(MIXED_DOC)
    cold.destroy()
    warm.destroy()
  })
})

describe('M0-18：marker widget 与光标可达性', () => {
  const LIST_DOC = '- 甲\n\n尾段\n'

  test('列表 marker 的 DOM：类名、data-md-marker-* 齐全，innerText 不含 `-`', async () => {
    const view = makeView(LIST_DOC, new Map())
    view.dispatch({ selection: { anchor: LIST_DOC.length } })
    await flush()

    const marker = view.contentDOM.querySelector<HTMLElement>('.md-marker--bullet')
    expect(marker).not.toBeNull()
    expect(marker?.textContent).toBe('•')
    expect(marker?.dataset.mdMarkerKind).toBe('bullet')
    expect(marker?.dataset.mdMarkerLevel).toBe('1')
    // M1-128：源码坐标不再缓存进 dataset（eq 放宽后 widget DOM 跨键复用，缓存必过期），
    // 点击时由委托动态解析。
    expect(marker?.dataset.mdMarkerSourceFrom).toBeUndefined()
    expect(marker?.dataset.mdMarkerSourceTo).toBeUndefined()
    expect(marker?.classList.contains('md-marker')).toBe(true)
    expect(view.contentDOM.textContent).not.toContain('- 甲')
    expect(view.contentDOM.textContent).toContain('•')
    expect(view.contentDOM.textContent).toContain('甲')
    view.destroy()
  })

  test('M1-128：eq 放宽后 marker widget 跨编辑复用，点击仍落到当前源位置', async () => {
    const doc = '- 甲\n- 乙\n\n尾段\n'
    const view = makeView(doc, new Map())
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()
    expect(view.contentDOM.querySelectorAll('.md-marker--bullet').length).toBe(2)

    // 第 1 行行中插 2 字符 → 第 2 个标记的源坐标漂移 [4,5]→[6,7]（marker 只覆盖
    // `-` 单字符）。eq 放宽后（只比视觉字段）第 2 个 marker 的 DOM 被判等复用、
    // 不重建——构造期若缓存坐标必已过期，点击必须动态解析。
    view.dispatch({ changes: { from: 2, insert: 'ab' }, selection: { anchor: 4 } })
    await flush()
    const doc2 = view.state.doc.toString()
    expect(doc2).toBe('- ab甲\n- 乙\n\n尾段\n')

    // 插入后第 1 行变活动、其标记撤销；剩下的 bullet 标记就是第 2 行的（复用 DOM）。
    const markers = view.contentDOM.querySelectorAll<HTMLElement>('.md-marker--bullet')
    expect(markers.length).toBe(1)
    markers[0]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    await flush()
    // 光标落当前标记区间终点 7（`- ` 之后、`乙` 之前）。读过期缓存会落 5（落进
    // 第 1 行 `ab` 中间）——M1-128 要防的回归点。
    expect(view.state.selection.main.head).toBe(7)
    view.destroy()
  })

  test('M1-128：引用标记点击落到标记区间终点（当前源位置）', async () => {
    const doc = '> 一层\n\n尾段\n'
    const view = makeView(doc, new Map())
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()
    const quote = view.contentDOM.querySelector<HTMLElement>('.md-marker--quote')
    expect(quote).not.toBeNull()
    quote!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    await flush()
    expect(view.state.selection.main.head).toBe(2)
    view.destroy()
  })

  test('引用 marker：每层一个空 marker，innerText 不含 `>`，`cm-md-quote--2` 落在行上', async () => {
    const doc = '> 一层\n>> 两层\n\n尾段\n'
    const view = makeView(doc, new Map())
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()

    const quotes = view.contentDOM.querySelectorAll('.md-marker--quote')
    expect(quotes.length).toBe(3)
    expect(quotes[2].getAttribute('data-md-marker-level')).toBe('2')
    expect(view.contentDOM.textContent).not.toContain('>')
    expect(view.contentDOM.querySelector('.cm-line.cm-md-quote--2')).not.toBeNull()
    view.destroy()
  })

  test('点击 marker：光标落到 sourceTo，块展开、marker 撤销、文档不变', async () => {
    const view = makeView(LIST_DOC, new Map())
    view.dispatch({ selection: { anchor: LIST_DOC.length } })
    await flush()

    const marker = view.contentDOM.querySelector<HTMLElement>('.md-marker--bullet')
    expect(marker).not.toBeNull()
    marker?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    await flush()

    expect(view.state.selection.main.head).toBe(1)
    expect(view.contentDOM.querySelector('.md-marker--bullet')).toBeNull()
    expect(view.contentDOM.textContent).toContain('- 甲')
    expect(view.state.doc.toString()).toBe(LIST_DOC)
    view.destroy()
  })

  test('任务项：`-` 出 bullet、`[ ]` 出 checkbox，checked 由源码决定', async () => {
    const doc = '- [ ] 待办\n- [x] 已办\n\n尾段\n'
    const view = makeView(doc, new Map())
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()

    const boxes = view.contentDOM.querySelectorAll<HTMLInputElement>('.md-task-checkbox')
    expect(boxes.length).toBe(2)
    expect(boxes[0].type).toBe('checkbox')
    expect(boxes[0].checked).toBe(false)
    expect(boxes[1].checked).toBe(true)
    // 不抢 Tab：复选框不进 tab 序列，焦点仍归编辑器。
    expect(boxes[0].tabIndex).toBe(-1)
    expect(view.contentDOM.textContent).not.toContain('[ ]')
    expect(view.contentDOM.textContent).not.toContain('[x]')
    // `-` 仍由 M0-18 的 bullet marker 承载，checkbox 不吞它。
    expect(view.contentDOM.querySelectorAll('.md-marker--bullet').length).toBe(2)
    view.destroy()
  })
})

describe('front matter 整块隐藏（M0-19）', () => {
  const FM_DOC = '---\ntitle: secret\n---\n\n# H1\n\npara\n'

  test('非活动态：整块被替换，YAML 与两条 `---` 都不可见，不抛跨行 RangeError', async () => {
    const view = makeView(FM_DOC, new Map())
    view.dispatch({ selection: { anchor: FM_DOC.length } })
    await flush()

    expect(view.contentDOM.textContent).not.toContain('title: secret')
    expect(view.contentDOM.textContent).not.toContain('---')
    expect(view.contentDOM.textContent).toContain('H1')
    expect(view.state.doc.toString()).toBe(FM_DOC)
    view.destroy()
  })

  test('活动态：光标回到文首块内，整段 YAML 可见、可编辑（不隐藏）', async () => {
    const view = makeView(FM_DOC, new Map())
    view.dispatch({ selection: { anchor: FM_DOC.length } })
    await flush()
    view.dispatch({ selection: { anchor: 0 }, scrollIntoView: true })
    await flush()

    expect(view.contentDOM.textContent).toContain('title: secret')
    expect(view.state.doc.toString()).toBe(FM_DOC)
    view.destroy()
  })

  test('活动态可编辑：在 YAML 内插入文本真的进文档，离开后重新整块隐藏', async () => {
    const view = makeView(FM_DOC, new Map())
    view.dispatch({ selection: { anchor: FM_DOC.length } })
    await flush()
    // 光标落进 front matter（活动态）后，在 `secret` 中间插入一个字符。
    view.dispatch({ changes: { from: 13, to: 13, insert: 'X' }, selection: { anchor: 14 } })
    await flush()
    expect(view.state.doc.toString()).toContain('title: seXcret')
    expect(view.contentDOM.textContent).toContain('seXcret')

    view.dispatch({ selection: { anchor: view.state.doc.length } })
    await flush()
    expect(view.contentDOM.textContent).not.toContain('seXcret')
    expect(view.state.doc.toString()).toContain('title: seXcret')
    view.destroy()
  })
})

describe('M0-20：尖括号链接 / 裸 URL / 转义 / 实体的 DOM 表现', () => {
  test('CI-5 自动链接：innerText 只有链接文本，`<` `>` 不可见，data-href 正确', async () => {
    const doc = '<https://example.com>\n'
    const view = makeView(doc, new Map())
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()

    const line = view.contentDOM.querySelector('.cm-line')
    expect(line?.textContent).toBe('https://example.com')
    const link = view.contentDOM.querySelector<HTMLElement>('.cm-md-link')
    expect(link?.dataset.href).toBe('https://example.com')
    expect(link?.title).toBe('https://example.com')
    view.destroy()
  })

  test('GF-4 裸 URL：文本原样 + 同一套链接样式；行内代码里的 URL 不中招', async () => {
    const doc = 'see https://example.com/a?b=1 and `https://inside.code`\n'
    const view = makeView(doc, new Map())
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()

    const links = view.contentDOM.querySelectorAll<HTMLElement>('.cm-md-link')
    expect(links).toHaveLength(1)
    expect(links[0].dataset.href).toBe('https://example.com/a?b=1')
    expect(view.contentDOM.textContent).toContain('https://inside.code')
    view.destroy()
  })

  test('CI-7 转义：`\\*` 的 `\\` 不可见、字面 `*` 留下、不触发斜体', async () => {
    const doc = '\\*not italic\\*\n'
    const view = makeView(doc, new Map())
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()

    const line = view.contentDOM.querySelector('.cm-line')
    expect(line?.textContent).toBe('*not italic*')
    expect(view.contentDOM.querySelector('.cm-md-em')).toBeNull()
    view.destroy()
  })

  test('CI-8 实体：已知实体显示解码字符、区间进 atomicRanges、点击回到源码', async () => {
    const doc = 'A &amp; B\n'
    const view = makeView(doc, new Map())
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()

    const entity = view.contentDOM.querySelector<HTMLElement>('.md-entity')
    expect(entity?.textContent).toBe('&')
    expect(entity?.dataset.mdMarkerKind).toBe('entity')
    expect(view.contentDOM.textContent).toBe('A & B')

    // 光标不能停进替换区：区间在 atomicRanges 里（点击/方向键都会跳过整段）。
    const atomic: string[] = []
    for (const facet of view.state.facet(EditorView.atomicRanges)) {
      for (let iter = facet(view).iter(); iter.value; iter.next()) {
        atomic.push(`${iter.from}-${iter.to}`)
      }
    }
    expect(atomic).toEqual(['2-7'])

    entity?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    await flush()
    expect(view.state.selection.main.head).toBe(7)
    expect(view.contentDOM.textContent).toContain('&amp;')
    expect(view.state.doc.toString()).toBe(doc)
    view.destroy()
  })

  test('CI-8 未知实体：DOM 里原样可见，不出 .md-entity', async () => {
    const doc = '&notarealentity;\n'
    const view = makeView(doc, new Map())
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()

    expect(view.contentDOM.querySelector('.md-entity')).toBeNull()
    expect(view.contentDOM.textContent).toContain('&notarealentity;')
    view.destroy()
  })
})

describe('任务列表 checkbox 写回（M0-22）', () => {
  const TASK_DOC = '- [ ] 待办\n- [x] 已办\n\n尾段\n'

  function makeTaskView(doc: string): EditorView {
    return new EditorView({
      state: EditorState.create({
        doc,
        extensions: [markdown(), history(), createPreviewExtension({ widgets: new Map() })],
      }),
      parent: document.body,
    })
  }

  const boxAt = (view: EditorView, index: number): HTMLInputElement => {
    const boxes = view.contentDOM.querySelectorAll<HTMLInputElement>('.md-task-checkbox')
    return boxes[index] as HTMLInputElement
  }

  const click = async (element: HTMLElement): Promise<void> => {
    element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    await flush()
  }

  test('点击未勾选 → 源码变 `[x]`、checkbox 勾上；再点回 `[ ]`；两次点击分两步撤销', async () => {
    const view = makeTaskView(TASK_DOC)
    view.dispatch({ selection: { anchor: TASK_DOC.length } })
    await flush()

    await click(boxAt(view, 0))
    expect(view.state.doc.toString()).toBe('- [x] 待办\n- [x] 已办\n\n尾段\n')
    expect(boxAt(view, 0).checked).toBe(true)

    await click(boxAt(view, 0))
    expect(view.state.doc.toString()).toBe(TASK_DOC)

    // 一次点击一个撤销步：不会两次点击挤进同一组。
    undo(view)
    expect(view.state.doc.toString()).toBe('- [x] 待办\n- [x] 已办\n\n尾段\n')
    undo(view)
    expect(view.state.doc.toString()).toBe(TASK_DOC)
    view.destroy()
  })

  test('大写 `[X]`：取消后再点回 `[X]`，不改用户大写', async () => {
    const doc = '- [X] 大写\n\n尾段\n'
    const view = makeTaskView(doc)
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()

    await click(boxAt(view, 0))
    expect(view.state.doc.toString()).toBe('- [ ] 大写\n\n尾段\n')
    await click(boxAt(view, 0))
    expect(view.state.doc.toString()).toBe(doc)
    view.destroy()
  })

  test('小写 `[x]` 取消后点回：仍是小写 `x`，不被“修复”成大写', async () => {
    const doc = '- [x] 小写\n\n尾段\n'
    const view = makeTaskView(doc)
    view.dispatch({ selection: { anchor: doc.length } })
    await flush()

    await click(boxAt(view, 0))
    await click(boxAt(view, 0))
    expect(view.state.doc.toString()).toBe(doc)
    view.destroy()
  })

  test('活动块：光标进任务行即露源码，checkbox 不存在、方括号可编辑', async () => {
    const doc = '- [ ] 待办\n\n尾段\n'
    const view = makeTaskView(doc)
    view.dispatch({ selection: { anchor: doc.indexOf('[ ]') + 1 } })
    await flush()

    expect(view.contentDOM.querySelector('.md-task-checkbox')).toBeNull()
    expect(view.contentDOM.textContent).toContain('[ ]')
    view.destroy()
  })

  test('点击 checkbox 不移动光标、不丢选区、不改其他行', async () => {
    const doc = '- [ ] 甲\n- [ ] 乙\n\n尾段正文\n'
    const view = makeTaskView(doc)
    const anchor = doc.indexOf('尾段正文')
    view.dispatch({ selection: { anchor, head: anchor + 4 } })
    await flush()

    await click(boxAt(view, 1))
    expect(view.state.doc.toString()).toBe('- [ ] 甲\n- [x] 乙\n\n尾段正文\n')
    expect(view.state.selection.main.anchor).toBe(anchor)
    expect(view.state.selection.main.head).toBe(anchor + 4)
    // 只改被点的那一个框。
    expect(view.state.doc.toString().slice(0, 6)).toBe('- [ ] ')
    view.destroy()
  })

  test('键位优先级：外壳的 defaultKeymap 在场时 Ctrl+Enter 仍切换勾选（不插空行）', async () => {
    // QA 真实应用实测：`Mod-Enter`（insertBlankLine）由 defaultKeymap 先注册，
    // 裸 keymap 抢不过，按下去是「插空行、勾选没变」。MS0-22 修复用 Prec.highest。
    const doc = '- [ ] 甲\n- [ ] 乙\n'
    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [
          markdown(),
          history(),
          // 模拟 MarkdownEditor.tsx 的挂载顺序：外壳键位在前，预览扩展在后。
          keymap.of(defaultKeymap),
          createPreviewExtension({ widgets: new Map() }),
        ],
      }),
      parent: document.body,
    })
    view.dispatch({ selection: { anchor: doc.indexOf('乙') } })
    await flush()

    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    view.contentDOM.dispatchEvent(event)
    await flush()

    expect(view.state.doc.toString()).toBe('- [ ] 甲\n- [x] 乙\n')
    expect(event.defaultPrevented).toBe(true)
    view.destroy()
  })

  test('Ctrl+Enter 切换光标所在行的任务框，其他行不动；非任务行不吞键', async () => {
    const doc = '- [ ] 甲\n- [ ] 乙\n\n正文\n'
    const view = makeTaskView(doc)
    view.dispatch({ selection: { anchor: doc.indexOf('乙') } })
    await flush()

    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    view.contentDOM.dispatchEvent(event)
    await flush()
    expect(event.defaultPrevented).toBe(true)
    expect(view.state.doc.toString()).toBe('- [ ] 甲\n- [x] 乙\n\n正文\n')

    // 正文行按 Ctrl+Enter：不该改文档，也不该吃掉键位。
    view.dispatch({ selection: { anchor: doc.indexOf('正文') } })
    await flush()
    const plain = new KeyboardEvent('keydown', {
      key: 'Enter',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    view.contentDOM.dispatchEvent(plain)
    await flush()
    expect(plain.defaultPrevented).toBe(false)
    view.destroy()
  })
})

describe('M0-36：纯光标帧装饰短路（B）', () => {
  /**
   * 本文件里唯一的 atomicRanges 输入是预览扩展自己（`view.plugin(plugin)?.atomic`），
   * marker/atomic 装饰不在场时返回空集，这里取非空那份当 plugin 产出的观测面。
   */
  function atomicOf(view: EditorView): RangeSet<Decoration> | null {
    let found: RangeSet<Decoration> | null = null
    for (const facet of view.state.facet(EditorView.atomicRanges)) {
      const set = facet(view)
      if (set.size > 0) found = set
    }
    return found
  }

  test('同块内移动光标：产出引用稳定（短路生效）；跨块移动：重建且活动装饰照常更新', () => {
    const doc = '- 项目一有 *强调*\n- 项目二有 **加粗**\n'
    const view = makeView(doc, new Map())

    // 光标进 item 1：item 1 活动、item 2 非活动发 marker → atomic 非空。
    view.dispatch({ selection: { anchor: doc.indexOf('项目一') + 1 } })
    const atomic1 = atomicOf(view)
    expect(atomic1).not.toBeNull()

    // 同块内移动光标（块活动判定不变）：短路生效，产出不重新构造。
    view.dispatch({ selection: { anchor: doc.indexOf('项目一') + 3 } })
    const atomic2 = atomicOf(view)
    expect(atomic2).toBe(atomic1)

    // 跨块到 item 2：必须重建（item 2 活动后 marker 撤、item 1 接手），不能被短路吞掉。
    view.dispatch({ selection: { anchor: doc.indexOf('项目二') + 1 } })
    const atomic3 = atomicOf(view)
    expect(atomic3).not.toBe(atomic2)
    expect(atomic3!.size).toBeGreaterThan(0)
    // 行为不变钉：item 2 活动后源码露出（`**` 可见），item 1 的 marker 仍在（atomic 非空）。
    // 文档以 `\n` 结尾，CM6 在末尾多画一行空行，`:last-child` 命中的是空行——按序号取第 2 行。
    const item2Text = view.contentDOM.children[1]?.textContent ?? ''
    expect(item2Text).toContain('**')
    view.destroy()
  })
})
