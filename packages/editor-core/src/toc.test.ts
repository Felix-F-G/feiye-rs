// @vitest-environment jsdom
/**
 * M0-24 `[TOC]` 目录块：识别边界、层级/项数、实时更新、空态、多目录、点击跳转，
 * 外加一条与 markdown-core `buildOutline` 的逐项对比（编辑期数据源 = 块扫描）。
 *
 * 对比 fixture 只收两条路线**语义等价**的输入：行内强调 / 行内代码 / 链接 / 容器内标题 /
 * setext / 空标题 / 跳级。已知有意分歧（不进 fixture，票尾记）：
 * - 字符实体：编辑期可见文本保留 `&amp;` 原文（M0-20 用 marker widget 替换，不是隐藏），
 *   remark 的 text 节点已解码成 `&`；
 * - 图片：编辑期整段是 widget（不在隐藏区间里），remark 取 `alt`。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { cursorCharLeft, cursorCharRight, history, undo } from '@codemirror/commands'
import { describe, expect, test } from 'vitest'
import { buildOutline, parseDocument } from '@md-studio/markdown-core'
import { createPreviewExtension } from './index'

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

async function click(element: Element): Promise<MouseEvent> {
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
  element.dispatchEvent(event)
  await flush()
  return event
}

/** 光标放到文档末尾，保证 `[TOC]` 所在段是**非活动**块。 */
async function atEnd(doc: string): Promise<EditorView> {
  const view = makeView(doc)
  view.dispatch({ selection: { anchor: doc.length } })
  await flush()
  return view
}

function navs(view: EditorView): HTMLElement[] {
  return [...view.contentDOM.querySelectorAll<HTMLElement>('nav.md-toc')]
}

/** DOM 里的 `[li[data-level], 文本]` 序列（文档顺序 = 先序遍历）。 */
function domItems(view: EditorView): [string, string][] {
  return [...view.contentDOM.querySelectorAll<HTMLElement>('.md-toc li')].map((li) => [
    li.dataset.level ?? '',
    li.querySelector('.md-toc__link')?.textContent ?? '',
  ])
}

function outlineItems(md: string): [string, string][] {
  const ast = parseDocument(md).ast
  const out: [string, string][] = []
  const walk = (nodes: ReturnType<typeof buildOutline>): void => {
    for (const node of nodes) {
      out.push([String(node.level), node.text])
      walk(node.children)
    }
  }
  walk(buildOutline(ast))
  return out
}

const DOC = '# 一级\n\n段落\n\n## 二级\n\n### 三级\n\n[TOC]\n\ntail\n'

describe('M0-24：识别边界', () => {
  test('单独一行 `[TOC]` 渲染出 `.md-toc`，项数 = 标题数，文本不含 `[TOC]`', async () => {
    const view = await atEnd(DOC)
    const [nav] = navs(view)
    expect(nav).toBeDefined()
    expect(nav!.dataset.mdToc).toBe('true')
    // 三层标题 = 三个嵌套列表（根 + 第二级 + 第三级）
    expect(nav!.querySelectorAll('ul.md-toc__list').length).toBe(3)
    expect(view.contentDOM.querySelectorAll('.md-toc__link').length).toBe(3)
    expect(nav!.textContent).not.toContain('[TOC]')
    expect(view.state.doc.toString()).toBe(DOC)
    view.destroy()
  })

  test('`[toc]` 与 ` [TOC] `（行首尾空白）同样识别', async () => {
    for (const line of ['[toc]', ' [TOC] ']) {
      const doc = `# A\n\n${line}\n\ntail\n`
      const view = await atEnd(doc)
      expect(navs(view).length, line).toBe(1)
      view.destroy()
    }
  })

  test('`见 [TOC]`、代码块里的 `[TOC]`、`[toc]: url` 都不渲染', async () => {
    const cases = [
      '# A\n\n见 [TOC] 这里\n\ntail\n',
      '# A\n\n```md\n[TOC]\n```\n\ntail\n',
      '# A\n\n[toc]: https://example.com\n\ntail\n',
    ]
    for (const doc of cases) {
      const view = await atEnd(doc)
      expect(navs(view).length, doc).toBe(0)
      view.destroy()
    }
  })
})

describe('M0-33：容器内的 `[TOC]` 不渲染（只认顶层段落，Architect 裁定）', () => {
  test('`> [TOC]`：不渲染 nav，引用行类照常、源码不被吞', async () => {
    const doc = '# A\n\n> [TOC]\n\ntail\n'
    const view = await atEnd(doc)
    expect(navs(view).length, doc).toBe(0)
    // 容器结构不被吃掉：引用的行类竖条（M0-18，`>` 字形本就由 `.cm-md-quote` 行类
    // 承担、`.md-marker--quote` 不显字形）还在这行上。
    expect(view.contentDOM.querySelectorAll('.cm-md-quote').length).toBeGreaterThan(0)
    expect(view.state.doc.toString()).toBe(doc)
    view.destroy()
  })

  test('`- [TOC]` 与 `1. [TOC]`（列表项内段落）：不渲染 nav', async () => {
    for (const line of ['- [TOC]', '1. [TOC]']) {
      const doc = `# A\n\n${line}\n\ntail\n`
      const view = await atEnd(doc)
      expect(navs(view).length, doc).toBe(0)
      expect(view.state.doc.toString()).toBe(doc)
      view.destroy()
    }
  })

  test('顶层与容器内同时出现：只有顶层那个渲染', async () => {
    const doc = '# A\n\n[TOC]\n\n> [TOC]\n\ntail\n'
    const view = await atEnd(doc)
    expect(navs(view).length, doc).toBe(1)
    view.destroy()
  })

  test('顶层回归：`[TOC]` 照常渲染 nav（M0-24 行为一字不变）', async () => {
    const view = await atEnd('# A\n\n[TOC]\n\ntail\n')
    expect(navs(view).length).toBe(1)
    view.destroy()
  })
})

describe('M0-24：层级与项数', () => {
  test('`data-level` 与嵌套列表跟标题层级一致，缩进只由嵌套列表给', async () => {
    const view = await atEnd(DOC)
    expect(domItems(view)).toEqual([
      ['1', '一级'],
      ['2', '二级'],
      ['3', '三级'],
    ])
    // 第 2 级挂在第 1 项的 li 里，第 3 级挂在第 2 项的 li 里（不是平铺）
    const first = view.contentDOM.querySelector<HTMLElement>('.md-toc li')!
    expect(first.dataset.level).toBe('1')
    const nested2 = first.querySelector('ul.md-toc__list')!
    expect(nested2.closest('li')?.dataset.level).toBe('1')
    expect(nested2.querySelector('li')?.dataset.level).toBe('2')
    view.destroy()
  })

  test('跳级不补空层：H1 直接到 H3，DOM 里没有中间层，`data-level` 写真层级', async () => {
    const doc = '# A\n\n### C\n\n[TOC]\n\ntail\n'
    const view = await atEnd(doc)
    expect(domItems(view)).toEqual([
      ['1', 'A'],
      ['3', 'C'],
    ])
    // 只多一层嵌套，没有为跳过的 H2 造空 ul
    expect(view.contentDOM.querySelectorAll('.md-toc ul.md-toc__list').length).toBe(2)
    view.destroy()
  })

  test('首项不是 H1 时以首项层级为根，`data-level` 仍是源码真层级', async () => {
    const doc = '## B\n\n### C\n\n[TOC]\n\ntail\n'
    const view = await atEnd(doc)
    expect(domItems(view)).toEqual([
      ['2', 'B'],
      ['3', 'C'],
    ])
    view.destroy()
  })
})

describe('M0-24：空态与多目录', () => {
  test('只有 `[TOC]` 没有标题时出空态占位（有内容、点击能进源码）', async () => {
    const doc = '[TOC]\n\ntail\n'
    const view = await atEnd(doc)
    const [nav] = navs(view)
    expect(nav).toBeDefined()
    expect(nav!.dataset.mdTocEmpty).toBe('true')
    expect(nav!.querySelector('.md-toc__empty')?.textContent).toBe('暂无标题')
    // 不塌陷：占位节点有可见文本，块级 replace 不会退化成零高的空盒子
    expect(nav!.textContent).toBe('暂无标题')

    await click(nav!)
    expect(view.state.selection.main.head).toBe(0)
    expect(view.contentDOM.textContent).toContain('[TOC]')
    view.destroy()
  })

  test('多个 `[TOC]` 各自渲染同一份目录，不互相吞并', async () => {
    const doc = '# A\n\n## B\n\n[TOC]\n\n中间\n\n[TOC]\n\ntail\n'
    const view = await atEnd(doc)
    const all = navs(view)
    expect(all.length).toBe(2)
    for (const nav of all) expect(nav.querySelectorAll('.md-toc__link').length).toBe(2)
    expect(view.contentDOM.querySelectorAll('.md-toc li').length).toBe(4)
    view.destroy()
  })

  test('活动块显示 `[TOC]` 源码、不出 nav', async () => {
    const view = makeView(DOC)
    view.dispatch({ selection: { anchor: DOC.indexOf('[TOC]') } })
    await flush()
    expect(navs(view).length).toBe(0)
    expect(view.contentDOM.textContent).toContain('[TOC]')
    view.destroy()
  })
})

describe('M0-24：光标进出', () => {
  test('左右键能走进 `[TOC]` 行（源码露出）也能走出来，不卡在 widget 内', async () => {
    const doc = '# A\n\n[TOC]\n\ntail\n'
    const tocFrom = doc.indexOf('[TOC]')
    const view = makeView(doc)
    view.dispatch({ selection: { anchor: doc.indexOf('tail') } })
    await flush()
    expect(navs(view).length).toBe(1)

    // 左键逐字符退：先到 `[TOC]` 行尾，再进到行内 → 该块活动、widget 撤销
    expect(cursorCharLeft(view)).toBe(true)
    expect(cursorCharLeft(view)).toBe(true)
    expect(cursorCharLeft(view)).toBe(true)
    await flush()
    expect(view.state.selection.main.head).toBeLessThan(tocFrom + '[TOC]'.length)
    expect(navs(view).length).toBe(0)
    expect(view.contentDOM.textContent).toContain('[TOC]')

    // 再右键走出来，目录重新渲染
    for (let i = 0; i < 3; i += 1) expect(cursorCharRight(view)).toBe(true)
    await flush()
    expect(view.state.selection.main.head).toBe(doc.indexOf('tail'))
    expect(navs(view).length).toBe(1)
    view.destroy()
  })
})

describe('M0-24：实时更新', () => {
  test('新增标题后项数立刻变，改名后文本跟着变', async () => {
    const doc = '# A\n\n[TOC]\n\ntail\n'
    const view = await atEnd(doc)
    expect(domItems(view)).toEqual([['1', 'A']])

    // 插在 `# A` 之后：标题顺序变了，目录顺序必须跟着源码顺序走
    view.dispatch({ changes: { from: doc.indexOf('\n\n[TOC]'), insert: '\n\n## B' } })
    await flush()
    expect(domItems(view)).toEqual([
      ['1', 'A'],
      ['2', 'B'],
    ])

    const at = view.state.doc.toString().indexOf('# A')
    view.dispatch({ changes: { from: at + 2, to: at + 3, insert: '甲乙' } })
    await flush()
    expect(domItems(view)[0]).toEqual(['1', '甲乙'])
    view.destroy()
  })
})

describe('M0-24：点击跳转', () => {
  test('点目录项 → 光标到标题行首、该行变活动块、文档不变、不进 undo', async () => {
    const view = await atEnd(DOC)
    const link = [...view.contentDOM.querySelectorAll('.md-toc__link')][1] as HTMLElement
    expect(link.dataset.mdHeadingFrom).toBe(String(DOC.indexOf('## 二级')))

    await click(link)
    expect(view.state.selection.main.head).toBe(DOC.indexOf('## 二级'))
    expect(view.state.doc.toString()).toBe(DOC)
    // 该块随即变活动：`##` 源码露出（这正是「点进去能改」的路径）
    expect(view.contentDOM.textContent).toContain('## 二级')
    expect(undo(view)).toBe(false)
    view.destroy()
  })

  test('不要让浏览器真去导航：mousedown 被 preventDefault 掉', async () => {
    const view = await atEnd(DOC)
    const link = [...view.contentDOM.querySelectorAll('.md-toc__link')][0]!
    // 监听在目标节点上会先于 CM6 的容器委托跑（冒泡顺序），所以只能事后看同一个事件对象
    const event = await click(link)
    expect(event.defaultPrevented).toBe(true)
    view.destroy()
  })
})

describe('M0-24：与 markdown-core `buildOutline` 口径对比', () => {
  const FIXTURE = [
    '开头段落，不是标题',
    '',
    '# 一级标题',
    '',
    '## 二级 **加粗** 与 *斜体*',
    '',
    '### `行内代码` 标题',
    '',
    '#### [链接](https://example.com) 标题',
    '',
    '##### 五级 ###',
    '',
    '###### 六级',
    '',
    'Setext 一级',
    '===========',
    '',
    'Setext 二级',
    '-----------',
    '',
    '> ## 引用里的二级',
    '',
    '- ### 列表里的三级',
    '',
    '```md',
    '# 代码块里的井号不算标题',
    '```',
    '',
    '##',
    '',
    '## 结尾',
    '',
    '[TOC]',
    '',
    'tail',
  ].join('\n')

  test('项数、层级、文本逐项相等（空标题两边都不进）', async () => {
    const view = await atEnd(FIXTURE)
    const dom = domItems(view)
    const outline = outlineItems(FIXTURE)
    expect(dom.length).toBeGreaterThan(10)
    expect(dom).toEqual(outline)
    view.destroy()
  })

  test('`data-md-heading-from` 与 `buildOutline` 的 `from` 逐项相等（位置映射同一口径）', async () => {
    const view = await atEnd(FIXTURE)
    const links = [...view.contentDOM.querySelectorAll<HTMLElement>('.md-toc__link')]
    const outline: number[] = []
    const walk = (nodes: ReturnType<typeof buildOutline>): void => {
      for (const node of nodes) {
        outline.push(node.from)
        walk(node.children)
      }
    }
    walk(buildOutline(parseDocument(FIXTURE).ast))
    expect(links.map((link) => Number(link.dataset.mdHeadingFrom))).toEqual(outline)
    // 每个 from 都能直接交给选区：落在标题源码上，不在行中
    for (const from of outline) {
      const before = FIXTURE.slice(0, from)
      expect(before === '' || before.endsWith('\n') || before.endsWith('> ') || before.endsWith('- ')).toBe(true)
    }
    view.destroy()
  })
})
