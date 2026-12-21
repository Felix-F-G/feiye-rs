// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { describe, expect, test } from 'vitest'
import type { WidgetDescriptor, WidgetKind, WidgetRegistry } from './widget-api'
import { codeLangBadges, codeLangExtension, infoEditForLanguage } from './code-lang'
import { parseMarkdownTree, scanBlocks } from './scan'

const blocksOf = (doc: string) => scanBlocks(parseMarkdownTree(doc), doc)
const caret = (pos: number) => [{ anchor: pos, head: pos }]

function fakeRegistry(kinds: readonly WidgetKind[]): WidgetRegistry {
  const map = new Map<string, WidgetDescriptor>()
  for (const kind of kinds) {
    map.set(kind, {
      kind,
      placement: 'block',
      create: () => ({ dom: {} as HTMLElement, destroy: () => {} }),
    })
  }
  return map
}

const FENCED = ['```js', 'const a = 1', '```', ''].join('\n')

describe('codeLangBadges：胶囊出现在哪些块上（M0-25）', () => {
  test('非活动围栏块：出胶囊，文案与语言键取 info string 第一个词', () => {
    const badges = codeLangBadges(FENCED, blocksOf(FENCED), caret(FENCED.length), new Map())
    expect(badges).toHaveLength(1)
    expect(badges[0]).toMatchObject({ from: 0, lang: 'js', label: 'JavaScript' })
    // 锚点跳过围栏行：浮层贴在第一条内容行顶部。
    expect(badges[0].anchor).toBe(FENCED.indexOf('const'))
  })

  test('活动块不出胶囊', () => {
    const inside = FENCED.indexOf('const') + 1
    expect(codeLangBadges(FENCED, blocksOf(FENCED), caret(inside), new Map())).toEqual([])
  })

  test('未知语言：胶囊显示「纯文本」，不抛错', () => {
    const doc = ['```foobar', 'x', '```', ''].join('\n')
    const badges = codeLangBadges(doc, blocksOf(doc), caret(doc.length), new Map())
    expect(badges[0]).toMatchObject({ lang: 'foobar', label: '纯文本' })
  })

  test('无 info string 的空围栏块：显示「纯文本」，锚点退回块起点', () => {
    const doc = ['```', '```', ''].join('\n')
    const badges = codeLangBadges(doc, blocksOf(doc), caret(doc.length), new Map())
    expect(badges[0]).toMatchObject({ from: 0, anchor: 0, lang: '', label: '纯文本' })
  })

  test('缩进代码块没有 info string 语法：不出胶囊', () => {
    const doc = ['前段', '', '    const a = 1', ''].join('\n')
    expect(codeLangBadges(doc, blocksOf(doc), caret(doc.length), new Map())).toEqual([])
  })

  test('mermaid 被渲染成 widget 时不出胶囊（否则浮在图上）', () => {
    const doc = ['```mermaid', 'graph TD', '```', ''].join('\n')
    expect(codeLangBadges(doc, blocksOf(doc), caret(doc.length), fakeRegistry(['mermaid']))).toEqual(
      [],
    )
  })

  test('别名归一：```{.JS} 也算 JavaScript', () => {
    const doc = ['```{.JS}', 'x', '```', ''].join('\n')
    const badges = codeLangBadges(doc, blocksOf(doc), caret(doc.length), new Map())
    expect(badges[0]).toMatchObject({ lang: 'js', label: 'JavaScript' })
  })
})

describe('infoEditForLanguage：一次事务改 info string 第一个词', () => {
  const blockAt = (doc: string) => blocksOf(doc)[0]

  test('替换第一个词，info string 其余属性保留', () => {
    const doc = ['```js title="a.js"', 'x', '```', ''].join('\n')
    const edit = infoEditForLanguage(doc, blockAt(doc), 'python')
    expect(edit).not.toBeNull()
    expect(doc.slice(edit!.from, edit!.to)).toBe('js')
    const next = doc.slice(0, edit!.from) + edit!.insert + doc.slice(edit!.to)
    expect(next.startsWith('```python title="a.js"')).toBe(true)
  })

  test('没有 info string：插到围栏字符后面', () => {
    const doc = ['```', 'x', '```', ''].join('\n')
    const edit = infoEditForLanguage(doc, blockAt(doc), 'ts')
    expect(edit).toMatchObject({ from: 3, to: 3, insert: 'ts' })
  })

  test('选「纯文本」：删掉第一个词，属性保留', () => {
    const doc = ['```js title="a.js"', 'x', '```', ''].join('\n')
    const edit = infoEditForLanguage(doc, blockAt(doc), '')
    expect(edit).toMatchObject({ insert: '' })
    expect(doc.slice(edit!.from, edit!.to)).toBe('js')
  })

  test('缩进代码块返回 null（不改文档、不造 info string）', () => {
    const doc = ['    const a = 1', ''].join('\n')
    expect(infoEditForLanguage(doc, blockAt(doc), 'js')).toBeNull()
  })
})

describe('codeLangExtension：胶囊交互（M0-25 验收第 2 条）', () => {
  function mount(doc: string, cursor: number) {
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: cursor },
        extensions: [history(), codeLangExtension({ widgets: new Map() })],
      }),
      parent: document.body,
    })
    return view
  }

  test('点胶囊 → 菜单出现；选语言 → 改 info string、高亮随语言、撤销一步回退', () => {
    const doc = ['```js', 'const a = 1', '```', '', '后段光标在', ''].join('\n')
    // 光标放在代码块后面的段落里：块是非活动态，胶囊应存在。
    const cursor = doc.indexOf('后段光标在') + 2
    const view = mount(doc, cursor)

    const badge = view.dom.querySelector<HTMLButtonElement>('.md-code-lang')
    expect(badge?.classList.contains('cm-md-code-lang-badge')).toBe(true)
    expect(badge?.dataset.mdAction).toBe('code-lang')
    expect(badge).not.toBeNull()
    expect(badge!.getAttribute('data-md-action')).toBe('code-lang')
    expect(badge!.textContent).toBe('JavaScript')

    badge!.click()
    const menu = view.dom.querySelector('.cm-md-code-lang-menu')
    expect(menu).not.toBeNull()

    const option = Array.from(
      view.dom.querySelectorAll<HTMLButtonElement>('.cm-md-code-lang-item'),
    ).find((item) => item.dataset.lang === 'python')
    expect(option).toBeDefined()
    option!.click()

    // 一次事务：```js → ```python，其余不动。
    expect(view.state.doc.toString()).toBe(doc.replace('```js', '```python'))
    // 选区被事务正确映射（python 比 js 长 4）。
    expect(view.state.selection.main.head).toBe(cursor + 4)

    undo(view)
    expect(view.state.doc.toString()).toBe(doc)
    view.destroy()
  })

  test('菜单里选「纯文本」：删掉 info string，胶囊文案回到纯文本', () => {
    const doc = ['```js', 'x', '```', '', '尾巴', ''].join('\n')
    const view = mount(doc, doc.indexOf('尾巴') + 1)
    view.dom.querySelector<HTMLButtonElement>('.md-code-lang')!.click()
    const option = Array.from(
      view.dom.querySelectorAll<HTMLButtonElement>('.cm-md-code-lang-item'),
    ).find((item) => item.dataset.lang === '')
    expect(option).toBeDefined()
    option!.click()

    expect(view.state.doc.toString()).toBe(['```', 'x', '```', '', '尾巴', ''].join('\n'))
    const badge = view.dom.querySelector<HTMLButtonElement>('.md-code-lang')
    expect(badge?.classList.contains('cm-md-code-lang-badge')).toBe(true)
    expect(badge?.dataset.mdAction).toBe('code-lang')
    expect(badge?.textContent).toBe('纯文本')
    view.destroy()
  })

  test('光标进入代码块：胶囊消失（活动块显示源码）', () => {
    const doc = ['```js', 'const a = 1', '```', ''].join('\n')
    const view = mount(doc, doc.indexOf('const') + 1)
    expect(view.dom.querySelector('.md-code-lang')).toBeNull()
    view.destroy()
  })
})
