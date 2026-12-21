/**
 * 命令栏「查找替换」入口的唯一动作（M1-272）。
 *
 * 为什么要单独一个模块而不是在 `App.tsx` 里写三行：这道动作的**唯一硬约束**是
 * 「点开直进替换档」——`find/FindPanel.tsx` 的替换输入框与两个替换钮只在
 * `snapshot.mode === 'replace'` 时渲染。如果哪天有人把这里改成 `openFind(view)`
 * （默认 'find' 档），命令栏那颗钮就会「点开看不到替换」，而 App 级 jsdom 测试
 * 拿不到真 view、e2e 又只在浏览器腿跑——很容易两头都漏。抽成纯函数后，单测拿
 * 一个只记录 `dispatch` 的假 view 就能把「mode 必须是 replace」钉死。
 *
 * 边界：**不新增命令、不新增键位**。`Ctrl+F`／`Ctrl+H` 的键路仍由
 * `packages/editor-core` 的 `findExtension` keymap 承担（Ctrl+H 那里本来就是
 * `openFind(v, 'replace')`），本模块只服务栏上那一颗钮。面板实现也不复制：
 * `FindPanel` 是唯一 UI，本模块只负责「打开它并选替换档」。
 */
import type { EditorView } from '@codemirror/view'
import { openFind } from '@md-studio/editor-core'

/** 把查找面板打开到替换档；编辑器未挂载（无活动文档）时什么都不做。 */
export function openFindReplace(view: EditorView | null): void {
  if (!view) return
  openFind(view, 'replace')
}
