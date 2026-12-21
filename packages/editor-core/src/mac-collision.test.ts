// @vitest-environment jsdom
/**
 * #W660：mac 列与 `@codemirror/*` 内核键位的撞车绊线（25 条里只有 2 条真交集）。
 *
 * 机读结论（审计脚本 `/tmp/w660/extract.mjs` + `_cross.mjs`，用后即删）：
 *   - `Cmd-i` → `Meta-i` ↔ `defaultKeymap` 的 `selectParentSyntax`（`Mod-i`）
 *   - `Cmd-u` → `Meta-u` ↔ `historyKeymap` 的 `undoSelection`（`Mod-u`）
 * 其余 23 条零命中（`Meta-e`≠内核 `Ctrl-e`、`Meta-h`≠内核 `Ctrl-h`——归一化串不同即不撞）。
 *
 * 这两条**现在是我们赢**：产品键整表 `Prec.high`（`commands.ts:1260`）压过外壳挂的
 * plain `defaultKeymap`／`historyKeymap`。但「内核有绑定」离「内核赢」只差一层优先级：
 * 哪天 `shortcuts()` 掉出装配、或有人摘掉 `Prec.high`，这两键会**静默**变成扩选区／
 * 撤销选区（症状＝按了做了别的事，最难查）。所以这里钉真 dispatch，不钉字符串。
 *
 * ⚠️ jsdom 陷阱（踩过，写下来）：CM6 的 `currentPlatform` 由 `browser.mac` 决定
 * （view dist:9102），jsdom 里恒为 false ⇒ `Mod-i` 归一成 `Ctrl-i`，内核层整层失效、
 * 对照组会**假绿**（按键无人接、文档不动，看起来像「内核赢了」）。所以下面的
 * `kernelMacLayer()` 显式把 `Mod-` 改写成 `Meta-` 再挂，让内核层在 jsdom 里也真的是
 * mac 形态——对照组才证明得了「摘掉我们的表后内核确实赢」。
 */
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { setKeymapPlatform } from './keymap'
import { shortcuts } from './shortcuts'

/** CM6 在真 mac 上把 `Mod-` 归一成 `Meta-`；jsdom 不认平台，这里显式照做。 */
function macify(key: string | undefined): string {
  return (key ?? '').replace(/^Mod-/, 'Meta-')
}

/**
 * 外壳同款内核层（`MarkdownEditor.tsx:525-527`）：`defaultKeymap`（摘掉 `Mod-/`）
 * + `historyKeymap`，**plain** 优先级、注册在我们的键之前；键位显式按 mac 解析。
 */
function kernelMacLayer(): Extension {
  return keymap.of([
    ...defaultKeymap
      .filter((binding) => binding.key !== 'Mod-/')
      .map((binding) => ({ key: macify(binding.key), run: binding.run })),
    ...historyKeymap.map((binding) => ({ key: macify(binding.key), run: binding.run })),
  ])
}

/** 真 EditorView；`ours`＝false 时只挂内核层（对照组，用来证明本测试能红）。 */
function mount(doc: string, anchor: number, ours: boolean): { view: EditorView; host: HTMLElement } {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const extensions: Extension[] = [history(), kernelMacLayer(), markdown({ addKeymap: false })]
  if (ours) extensions.push(shortcuts())
  const view = new EditorView({
    state: EditorState.create({ doc, selection: { anchor }, extensions }),
    parent: host,
  })
  return { view, host }
}

/** 派发一个 mac 组合。jsdom 不从 `key` 推 `keyCode`（探针实证 keyCode=0），补真机码值。 */
function press(view: EditorView, key: string, keyCode: number): void {
  const event = new KeyboardEvent('keydown', {
    key,
    metaKey: true,
    bubbles: true,
    cancelable: true,
  })
  Object.defineProperty(event, 'keyCode', { get: () => keyCode })
  view.contentDOM.dispatchEvent(event)
}

const sel = (view: EditorView): [number, number] => [
  view.state.selection.main.from,
  view.state.selection.main.to,
]

describe('#W660 mac 列 × 内核 keymap 撞车（真 dispatch）', () => {
  beforeEach(() => setKeymapPlatform('mac'))
  afterEach(() => setKeymapPlatform(null))

  test('A1 Cmd-i 跑的是我们的斜体（插 `*`），不是 selectParentSyntax', () => {
    const { view, host } = mount('**甲乙**', 2, true)
    try {
      press(view, 'i', 73)
      // `format.italic` 空选区插一对 `*`，光标落中间。
      expect(view.state.doc.toString()).toBe('****甲乙**')
      expect(sel(view)).toEqual([3, 3])
      // selectParentSyntax 会扩选区到父语法节点（实测 [0,2]），我们这条必须仍是空选区。
      expect(view.state.selection.main.empty).toBe(true)
    } finally {
      view.destroy()
      host.remove()
    }
  })

  test('A2 Cmd-u 跑的是我们的下划线（插 `<u></u>`），不是 undoSelection', () => {
    const { view, host } = mount('甲乙丙', 1, true)
    try {
      // 关键：先造一步可撤销的历史。否则内核 `undoSelection` 无历史可选会 return false，
      // 我们的键照样接住——那样 A2 就分不出「我们赢」还是「内核让路」，红不了（实测踩过）。
      view.dispatch({ changes: { from: 1, insert: 'X' } })
      expect(view.state.doc.toString()).toBe('甲X乙丙')
      press(view, 'u', 85)
      // 我们赢：在光标处（仍在 1，插 X 不动选区）插 `<u></u>`；内核赢：撤掉那个 X
      // 回到 `甲乙丙`。两种结局的文档完全不同，一眼分得出。
      expect(view.state.doc.toString()).toBe('甲<u></u>X乙丙')
      expect(sel(view)).toEqual([4, 4])
    } finally {
      view.destroy()
      host.remove()
    }
  })

  test('对照组①：摘掉我们的键表后 Cmd-i 真落到 selectParentSyntax（文档不动、选区扩到 [0,2]）', () => {
    const { view, host } = mount('**甲乙**', 2, false)
    try {
      press(view, 'i', 73)
      expect(view.state.doc.toString()).toBe('**甲乙**')
      expect(sel(view)).toEqual([0, 2])
    } finally {
      view.destroy()
      host.remove()
    }
  })

  test('对照组②：摘掉我们的键表后 Cmd-u 真落到 undoSelection（撤掉刚插的字）', () => {
    const { view, host } = mount('甲乙丙', 1, false)
    try {
      // 先造一步可撤销的历史，undoSelection 才有东西可撤。
      view.dispatch({ changes: { from: 1, insert: 'X' } })
      expect(view.state.doc.toString()).toBe('甲X乙丙')
      press(view, 'u', 85)
      expect(view.state.doc.toString()).toBe('甲乙丙')
    } finally {
      view.destroy()
      host.remove()
    }
  })
})
