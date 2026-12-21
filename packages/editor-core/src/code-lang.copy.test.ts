// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { WidgetDescriptor, WidgetKind, WidgetRegistry } from './widget-api'
import { codeLangExtension, codeTextOf } from './code-lang'
import { parseMarkdownTree, scanBlocks } from './scan'

const blocksOf = (doc: string) => scanBlocks(parseMarkdownTree(doc), doc)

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

describe('codeTextOf：整块代码原文提取（M1-237，不含围栏行与 info string）', () => {
  test('顶层围栏块：内容行原文，首行 info string 与围栏行不混入', () => {
    expect(codeTextOf(FENCED, blocksOf(FENCED)[0])).toBe('const a = 1')
  })

  test('多行与内部空行、原有缩进逐字保留', () => {
    const doc = ['```js title="x"', '  indented', '', 'tail', '```', ''].join('\n')
    expect(codeTextOf(doc, blocksOf(doc)[0])).toBe('  indented\n\ntail')
  })

  test('info string 多词属性只随首行剔除', () => {
    const doc = ['```js title="a.js"', 'x', '```', ''].join('\n')
    expect(codeTextOf(doc, blocksOf(doc)[0])).toBe('x')
  })

  test('波浪围栏同样提取', () => {
    const doc = ['~~~', 'code', '~~~', ''].join('\n')
    expect(codeTextOf(doc, blocksOf(doc)[0])).toBe('code')
  })

  test('未闭合围栏块：取到块尾并去掉结尾换行', () => {
    const doc = ['```js', 'const a = 1', ''].join('\n')
    expect(codeTextOf(doc, blocksOf(doc)[0])).toBe('const a = 1')
  })

  test('空围栏块（两行围栏零内容行）：返回空串', () => {
    const doc = ['```', '```', ''].join('\n')
    expect(codeTextOf(doc, blocksOf(doc)[0])).toBe('')
  })

  test('缩进代码块：null（本票不做缩进块复制）', () => {
    const doc = ['前段', '', '    const a = 1', ''].join('\n')
    expect(codeTextOf(doc, blocksOf(doc)[0])).toBeNull()
  })

  test('容器内围栏块（引用/列表）：null（容器前缀剥离不做，票尾边界）', () => {
    const quote = ['> ```js', '> code', '> ```', ''].join('\n')
    const list = ['- ```js', '  code', '  ```', ''].join('\n')
    for (const doc of [quote, list]) {
      const block = blocksOf(doc).find((b) => b.kind === 'code' && b.attrs.fenced)
      expect(block).toBeDefined()
      expect(codeTextOf(doc, block!)).toBeNull()
    }
  })
})

describe('codeLangExtension 复制键：出块集合与交互（M1-237）', () => {
  const writeText = vi.fn<(text: string) => Promise<void>>()

  beforeEach(() => {
    writeText.mockReset()
    writeText.mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
  })

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard')
    vi.useRealTimers()
  })

  function mount(doc: string, cursor: number, widgets: WidgetRegistry = new Map()) {
    return new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: cursor },
        extensions: [codeLangExtension({ widgets })],
      }),
      parent: document.body,
    })
  }

  const copyKeyOf = (view: EditorView) =>
    view.dom.querySelector<HTMLButtonElement>('button[data-md-action="code-copy"]')

  test('非活动围栏块：复制键与胶囊并存', () => {
    const doc = ['```js', 'const a = 1', '```', '', '后段', ''].join('\n')
    const view = mount(doc, doc.indexOf('后段') + 1)
    expect(view.dom.querySelector('.md-code-lang')).not.toBeNull()
    expect(copyKeyOf(view)).not.toBeNull()
    expect(copyKeyOf(view)!.textContent).toBe('复制')
    view.destroy()
  })

  test('点击复制键：剪贴板收到整块原文、文档与选区不动', async () => {
    const doc = ['```js title="a.js"', 'const a = 1', 'let b = 2', '```', '', '后段', ''].join('\n')
    const cursor = doc.indexOf('后段') + 1
    const view = mount(doc, cursor)

    copyKeyOf(view)!.click()
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText).toHaveBeenCalledWith('const a = 1\nlet b = 2')
    expect(view.state.doc.toString()).toBe(doc)
    expect(view.state.selection.main.head).toBe(cursor)
    view.destroy()
  })

  test('复制成功：轻提示「已复制」，约 1.2s 后自动恢复「复制」', async () => {
    vi.useFakeTimers()
    const doc = ['```js', 'const a = 1', '```', '', '后段', ''].join('\n')
    const view = mount(doc, doc.indexOf('后段') + 1)
    const key = copyKeyOf(view)!
    key.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(key.textContent).toBe('已复制')
    await vi.advanceTimersByTimeAsync(1500)
    expect(key.textContent).toBe('复制')
    view.destroy()
  })

  test('复制失败（剪贴板拒绝）：提示「复制失败」后恢复，不抛错', async () => {
    vi.useFakeTimers()
    writeText.mockRejectedValue(new Error('denied'))
    const doc = ['```js', 'x', '```', '', '后段', ''].join('\n')
    const view = mount(doc, doc.indexOf('后段') + 1)
    const key = copyKeyOf(view)!
    key.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(key.textContent).toBe('复制失败')
    await vi.advanceTimersByTimeAsync(1500)
    expect(key.textContent).toBe('复制')
    view.destroy()
  })

  test('剪贴板 API 缺失：按失败提示处理，不抛错', async () => {
    vi.useFakeTimers()
    Reflect.deleteProperty(navigator, 'clipboard')
    const doc = ['```js', 'x', '```', '', '后段', ''].join('\n')
    const view = mount(doc, doc.indexOf('后段') + 1)
    const key = copyKeyOf(view)!
    expect(() => key.click()).not.toThrow()
    await vi.advanceTimersByTimeAsync(0)
    expect(key.textContent).toBe('复制失败')
    view.destroy()
  })

  test('活动块：复制键不出现（与胶囊同口径）', () => {
    const doc = ['```js', 'const a = 1', '```', ''].join('\n')
    const view = mount(doc, doc.indexOf('const') + 1)
    expect(copyKeyOf(view)).toBeNull()
    view.destroy()
  })

  test('mermaid widget 块：复制键不出现（否则浮在图上）', () => {
    const doc = ['```mermaid', 'graph TD', '```', '', '后段', ''].join('\n')
    const view = mount(doc, doc.indexOf('后段') + 1, fakeRegistry(['mermaid']))
    expect(view.dom.querySelector('.md-code-lang')).toBeNull()
    expect(copyKeyOf(view)).toBeNull()
    view.destroy()
  })

  test('缩进代码块：复制键不出现', () => {
    const doc = ['前段', '', '    const a = 1', '', '后段', ''].join('\n')
    const view = mount(doc, doc.indexOf('后段') + 1)
    expect(copyKeyOf(view)).toBeNull()
    view.destroy()
  })

  test('容器内围栏块：胶囊出、复制键不出（本票边界）', () => {
    const doc = ['> ```js', '> code', '> ```', '', '后段', ''].join('\n')
    const view = mount(doc, doc.indexOf('后段') + 1)
    expect(view.dom.querySelector('.md-code-lang')).not.toBeNull()
    expect(copyKeyOf(view)).toBeNull()
    view.destroy()
  })

  test('两个围栏块：各出一个复制键，点击各复制各块', async () => {
    const doc = ['```js', 'first', '```', '', '中段', '', '```py', 'second', '```', '', '尾段', ''].join('\n')
    const view = mount(doc, doc.indexOf('尾段') + 1)
    const keys = view.dom.querySelectorAll<HTMLButtonElement>('button[data-md-action="code-copy"]')
    expect(keys).toHaveLength(2)
    keys[1].click()
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('second'))
    view.destroy()
  })

  test('空围栏块：出复制键，复制空串（与胶囊同集合）', async () => {
    const doc = ['```', '```', '', '后段', ''].join('\n')
    const view = mount(doc, doc.indexOf('后段') + 1)
    expect(copyKeyOf(view)).not.toBeNull()
    copyKeyOf(view)!.click()
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(''))
    view.destroy()
  })
})
