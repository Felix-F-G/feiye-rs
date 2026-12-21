// @vitest-environment jsdom
/**
 * M1-245：复制键／胶囊点击按按钮位次现查 entries，不认闭包捕获的绝对 from。
 *
 * 病根（#W171 定位，Chief 亲核）：M1-129 重建键＝entries 位次后，纯键入平移块坐标
 * 不重建按钮，`createBadge`/`createCopyButton` 闭包里的 from 过期 → `copyBlock`/
 * `toggleMenu` 按 `badge.from === from` 现查落空 → 点击静默 return（复制键与语言
 * 菜单双双失效）。修法：点击按位次取 `entries[key]`——位次是按钮身份（M1-129），
 * 坐标会过期、位次不会。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { codeLangExtension } from './code-lang'
import type { WidgetRegistry } from './widget-api'

const writeText = vi.fn<(text: string) => Promise<void>>()
const REGISTRY: WidgetRegistry = new Map()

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
  document.body.textContent = ''
})

function mount(doc: string, cursor: number) {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [codeLangExtension({ widgets: REGISTRY })],
    }),
    parent: document.body,
  })
}

const copyKeyOf = (view: EditorView) =>
  view.dom.querySelector<HTMLButtonElement>('button[data-md-action="code-copy"]')

describe('M1-245：块上方打字后，复制键与语言菜单仍按位次现查生效', () => {
  test('块上方键入两行后点复制键：剪贴板收到平移后的整块原文', async () => {
    const doc = ['```js', 'const a = 1', 'let b = 2', '```', '', '后段', ''].join('\n')
    const view = mount(doc, doc.indexOf('后段') + 1)
    const key = copyKeyOf(view)!
    expect(key).not.toBeNull()

    // 块上方纯键入：entries 位次不变 → 按钮不重建（M1-129 语义），闭包 from 过期。
    // 光标留在首行（块外）——非活动块才出胶囊。
    view.dispatch({
      changes: { from: 0, insert: 'x\ny\n' },
      selection: { anchor: 1 },
      userEvent: 'input.type',
    })
    expect(view.state.doc.toString().indexOf('```js')).toBe(4)
    // 前提钉：同一按钮元素（未重建），闭包里还是创建时的旧 from=0。
    expect(copyKeyOf(view)).toBe(key)

    key.click()
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText).toHaveBeenCalledWith('const a = 1\nlet b = 2')
    // M1-34：doc 形状同断（打字只平移块，不碰块内容）。
    expect(view.state.doc.toString()).toBe(doc.replace('```js', 'x\ny\n```js'))
    view.destroy()
  })

  test('块上方键入后点胶囊：语言菜单仍能开（toggleMenu 同机理）', () => {
    const doc = ['```js', 'const a = 1', '```', '', '后段', ''].join('\n')
    const view = mount(doc, doc.indexOf('后段') + 1)
    const badge = view.dom.querySelector<HTMLButtonElement>('.md-code-lang')!
    expect(badge).not.toBeNull()

    view.dispatch({
      changes: { from: 0, insert: 'x\n' },
      selection: { anchor: 1 },
      userEvent: 'input.type',
    })
    expect(view.state.doc.toString().indexOf('```js')).toBe(2)

    badge.click()
    expect(view.dom.querySelector('.cm-md-code-lang-menu')).not.toBeNull()
    expect(badge.getAttribute('aria-expanded')).toBe('true')
    view.destroy()
  })
})
