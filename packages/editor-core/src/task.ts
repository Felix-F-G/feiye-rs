/**
 * 任务框（M0-22）：源码切换的**纯函数**。
 *
 * 编辑期只有这一处决定「点一下 checkbox 之后文档变成什么」：DOM 与事务在
 * `preview.ts`，这里只管三个字符（`[ ]` ↔ `[x]` / `[X]`）。
 *
 * 大小写口径：用户写 `[X]` 就被记住，取消后再勾回仍是 `[X]`；没有记忆时一律写小写
 * `x`——不替用户猜大小写。记忆存在 `preview.ts` 的 StateField 里（位置随编辑映射），
 * 不在这层做全局状态，纯函数才可单测。
 */

/** 一次勾选切换：等长替换（3 个字符），不进选区、不动其余文本。 */
export interface TaskToggle {
  readonly from: number
  readonly to: number
  /** 替换文本：`[ ]` / `[x]` / `[X]`。 */
  readonly insert: string
  /** 切换后的勾选态。 */
  readonly checked: boolean
  /** 该任务框的勾选字符：取消时是用户写的那个，勾选时是本次写进去的那个。 */
  readonly char: 'x' | 'X'
}

const TASK_BOX = /^\[([ xX])\]$/

/**
 * 算一次切换。`remembered` 是该任务框上次取消时记住的字符（可缺省）。
 *
 * 返回 `null` 表示区间不是任务框：调用方必须原样放过，不写坏源码。
 */
export function toggleTaskBox(
  doc: string,
  from: number,
  to: number,
  remembered?: 'x' | 'X',
): TaskToggle | null {
  if (from < 0 || to > doc.length || to - from !== 3) return null
  const match = TASK_BOX.exec(doc.slice(from, to))
  if (!match) return null
  const current = match[1]
  if (current === ' ') {
    const char = remembered ?? 'x'
    return { from, to, insert: `[${char}]`, checked: true, char }
  }
  return { from, to, insert: '[ ]', checked: false, char: current as 'x' | 'X' }
}
