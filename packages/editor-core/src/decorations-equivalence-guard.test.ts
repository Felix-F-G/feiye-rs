// @vitest-environment jsdom
/**
 * M1-89 A1 等值护栏（Chief 硬条件②，2026-11-18 群令）：specsEquivalent 的引用短路
 * 不变式在 A1 改形式（逐条引用 → 逐对 (引用, delta)），**形式改动前先钉住等值语义**
 * ——往返之后渲染结果逐值不变，语义不随实现形式漂移。
 *
 * 钉法（Widgets 口径 2026-11-18，码面核过）：一律按值断言（.cm-content innerHTML
 * 逐字节，类/文本/widget DOM 全含），**不拿对象身份/引用当等值判据**——A1 改了重建
 * 形式后那类断言会假红；`MarkdownWidget.eq` 按值比较（widget-adapter.ts:203-212），
 * 缓存注释「delta===0 同引用」是性能性质不是等值语义，不混进本护栏。
 *
 * 往返面（四条，每条先断中间态真不同，防 0=0 假绿）：
 * ① 粘贴→撤销：多块插入再撤销，渲染逐值回到粘贴前；
 * ② 撤销往返：两笔编辑→撤销两笔→重做两笔→再撤销两笔，两个恢复点逐值双向相等；
 * ③ 纯光标往返：光标移到文首（front matter 活动态翻转）再移回，渲染逐值复原；
 * ④ 渲染态↔源码态往返（「开→关」）：光标进出代码块，活动块翻转往返，渲染逐值复原。
 * 每个恢复点同时钉 doc 形状逐字相等（[438c]）。
 *
 * history() 由测试装配（与 commands/context-menu 的真路径同源）；被测面是 spec
 * 管线与缓存，不是撤销栈本身。键入路径纪律（M1-10）：真实 `view.dispatch` 带
 * selection 的事务。
 */
import { history, redo, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { createPreviewExtension } from './index'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = [
  '---',
  'title: 守卫',
  '---',
  '',
  '[TOC]',
  '',
  '## 标题 A',
  '',
  '段落 *强调* 与 `inline code` 与 [链接][ref]。',
  '',
  '- 列表 一',
  '- 列表 二',
  '',
  '```ts',
  'const a = 1',
  '```',
  '',
  '> 引用块',
  '',
  '脚注引用[^1]',
  '',
  '[^1]: 脚注定义',
  '',
  '[ref]: https://example.com',
  '',
].join('\n')

/** 编辑点：标题 A 下段落正文中（`inline code` 之前）。 */
const EDIT_AT = DOC.indexOf('与 `inline')

function mount(): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc: DOC,
      selection: { anchor: EDIT_AT },
      extensions: [history(), createPreviewExtension({ widgets: new Map() })],
    }),
    parent: document.body,
  })
}

/** 渲染签名：.cm-content innerHTML 逐字节——装饰类、文本、块级 widget DOM 全按值。 */
function sig(view: EditorView): string {
  const content = view.dom.querySelector('.cm-content')
  if (!content) throw new Error('cm-content 不存在：视图未挂载')
  return content.innerHTML
}

/**
 * M1-99 视口拉取门（甲案）引入的挂载时序：field init 快照未知 fail-closed（纯文本），
 * 已载语言的块由重门恢复补色——补色可能落在挂载后的头几个事务里（整包并发下探针
 * 实证：第 1 个纯选区事务内同步补色）。护栏量的是「往返不改渲染」，不是「语法加载
 * 时序」，所以先等恢复落地（染色出现）再取 before。**没有静默兜底**：可见块等不到
 * 染色（恢复链断了）就地抛错变红——「染色根本没恢复」正是本护栏要防的回归，不许
 * 被超时续路盖过去。本文件四条测试的 ts 块走真实语言加载，不存在降级终态面。
 */
async function settleSyntax(view: EditorView): Promise<void> {
  const deadline = Date.now() + 2_000
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5))
    if (view.dom.querySelector('[class*="cm-md-syn-"]')) return
  }
  throw new Error('M1-99 甲案挂载后 2s 内可见代码块未恢复染色——重门恢复链断，护栏红')
}

describe('M1-89 A1 等值护栏：往返后渲染逐值不变（按值）', () => {
  test('① 粘贴→撤销：渲染逐值回到粘贴前', async () => {
    const view = mount()
    try {
      await settleSyntax(view)
      const before = sig(view)
      const paste = '\n\n粘贴段 *新强调* 与 `新代码`。\n\n第二段正文。\n'
      view.dispatch({
        changes: { from: EDIT_AT, insert: paste },
        selection: { anchor: EDIT_AT + paste.length },
      })
      expect(view.state.doc.toString()).not.toBe(DOC) // 中间态 sanity：粘贴真发生了
      expect(sig(view)).not.toBe(before) // 中间态 sanity：渲染真变了（防 0=0）
      undo(view)
      expect(view.state.doc.toString()).toBe(DOC) // [438c] doc 形状
      expect(sig(view)).toBe(before) // 逐值复原
    } finally {
      view.destroy()
    }
  })

  test('② 撤销往返：两个恢复点逐值双向相等', async () => {
    const view = mount()
    try {
      await settleSyntax(view)
      const before = sig(view)
      view.dispatch({ changes: { from: EDIT_AT, insert: '甲' }, selection: { anchor: EDIT_AT + 1 } })
      view.dispatch({ changes: { from: EDIT_AT + 1, insert: '乙' }, selection: { anchor: EDIT_AT + 2 } })
      const edited = sig(view)
      expect(edited).not.toBe(before)
      undo(view)
      undo(view)
      expect(view.state.doc.toString()).toBe(DOC)
      expect(sig(view)).toBe(before)
      redo(view)
      redo(view)
      expect(view.state.doc.toString()).not.toBe(DOC)
      expect(sig(view)).toBe(edited) // 重做恢复点也逐值
      undo(view)
      undo(view)
      expect(view.state.doc.toString()).toBe(DOC)
      expect(sig(view)).toBe(before)
    } finally {
      view.destroy()
    }
  })

  test('③ 纯光标往返：front matter 活动态翻转后渲染逐值复原', async () => {
    const view = mount()
    try {
      await settleSyntax(view)
      const before = sig(view)
      view.dispatch({ selection: { anchor: 1 } }) // 文首：front matter 变活动块
      expect(sig(view)).not.toBe(before)
      view.dispatch({ selection: { anchor: EDIT_AT } })
      expect(view.state.doc.toString()).toBe(DOC)
      expect(sig(view)).toBe(before)
    } finally {
      view.destroy()
    }
  })

  test('④ 渲染态↔源码态往返：光标进出代码块渲染逐值复原', async () => {
    const view = mount()
    try {
      await settleSyntax(view)
      const before = sig(view)
      const inCode = DOC.indexOf('const a') + 2
      view.dispatch({ selection: { anchor: inCode } }) // 进代码块：源码态
      expect(sig(view)).not.toBe(before)
      view.dispatch({ selection: { anchor: EDIT_AT } }) // 出代码块：渲染态
      expect(view.state.doc.toString()).toBe(DOC)
      expect(sig(view)).toBe(before)
    } finally {
      view.destroy()
    }
  })
})
