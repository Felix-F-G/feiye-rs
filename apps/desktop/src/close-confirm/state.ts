/**
 * M1-152 关窗弹窗的状态机（纯函数面）。
 *
 * 为什么单独一文件：弹窗的四种形态（`idle` / `prompt` / `saving` / `failed`）是
 * 判据文档 L1-11 那条「闸必须做成可单测的纯状态」的落点，组件只按状态渲染。
 * 与 main 的 `createClosePrompt` 分工不同——那边管「同一次请求只问一遍 + 超时按
 * 取消」，这边管「问的过程中 UI 长什么样、连点会不会开两条保存序列」。
 */

export type CloseConfirmMode = 'idle' | 'prompt' | 'saving' | 'failed'

/** 某几个标签没存上：点名 + 原因，失败态文案逐行展示（Chief 2026-11-22 第 1 条）。 */
export interface CloseConfirmFailure {
  readonly file: string
  readonly reason: string
}

export interface CloseConfirmState {
  readonly mode: CloseConfirmMode
  /** 主进程报上来的未保存标签数（文案用，也是「有没有东西可存」的依据）。 */
  readonly unsaved: number
  /** 失败态的逐行清单；`prompt` 态恒空。 */
  readonly failures: readonly CloseConfirmFailure[]
  /**
   * 保存序列启动次数。L2 用它断言「连点只跑一条序列」（`saveRuns === 1`）——
   * 这条在浏览器腿测不到 main 的重入闸，只能在渲染层状态上取证。
   */
  readonly saveRuns: number
  /** 退回 `prompt` 态的提示（例如「保存位置被取消」）；空串＝不显示。 */
  readonly note: string
}

export const IDLE_CLOSE_CONFIRM: CloseConfirmState = {
  mode: 'idle',
  unsaved: 0,
  failures: [],
  saveRuns: 0,
  note: '',
}

function sanitizeUnsaved(unsaved: unknown): number {
  return typeof unsaved === 'number' && Number.isInteger(unsaved) && unsaved > 0 ? unsaved : 0
}

/**
 * 主进程请求关窗 → 开弹窗。
 *
 * 三条不做的事：
 * - 数不清（0／坏值）时不开弹窗，保持原状（没有脏标签就不该问）；
 * - 已经在 `prompt` / `failed` / `saving` 时不叠加第二次弹窗（main 的单飞是
 *   第一道闸，这里是第二道，防同一窗口收到重复 `onPrompt`）；
 * - 不因为重复请求把 `saveRuns` 归零（连点取证要能数准）。
 */
export function openCloseConfirm(state: CloseConfirmState, unsaved: unknown): CloseConfirmState {
  const count = sanitizeUnsaved(unsaved)
  if (count === 0) return state
  if (state.mode !== 'idle') return state
  return { mode: 'prompt', unsaved: count, failures: [], saveRuns: 0, note: '' }
}

/** 「全部保存并关闭」/「重试」：进 `saving`，`saveRuns` 加一（不许在 saving 里再进）。 */
export function beginCloseSave(state: CloseConfirmState): CloseConfirmState {
  if (state.mode !== 'prompt' && state.mode !== 'failed') return state
  return { ...state, mode: 'saving', failures: [], note: '', saveRuns: state.saveRuns + 1 }
}

/** 保存序列中止（写盘失败／IO 错）：进 `failed`，清单按「哪几个文件没存上」并集累加。 */
export function failCloseSave(
  state: CloseConfirmState,
  failures: readonly CloseConfirmFailure[],
): CloseConfirmState {
  if (state.mode !== 'saving') return state
  const merged: CloseConfirmFailure[] = [...state.failures]
  for (const failure of failures) {
    if (!merged.some((item) => item.file === failure.file && item.reason === failure.reason)) {
      merged.push(failure)
    }
  }
  return { ...state, mode: 'failed', failures: merged }
}

/**
 * 保存序列主动中止（用户在选择保存位置时点了取消）：退回 `prompt` 并留一句说明。
 * 不许静默跳过、不许按失败报错——用户只是没选位置，窗口照旧保持不动。
 */
export function revertCloseSave(state: CloseConfirmState, file: string): CloseConfirmState {
  if (state.mode !== 'saving') return state
  return {
    ...state,
    mode: 'prompt',
    failures: [],
    note: `已取消保存位置，「${file}」没有保存。`,
  }
}

/**
 * M1-173：保存序列撞上「磁盘已被外部修改」而主动中止——退回 `prompt`，说明由调用方给
 * （要如实报「已经写了几个」，序列不是原子的，`note` 不能是固定的「没存上」）。
 *
 * 与 `revertCloseSave` 分开的理由：那条的语义专指「用户取消了保存位置」，文案写死；
 * 这条的文案随已写盘数量变，混用会把两种完全不同的中止说成同一件事。
 */
export function abortCloseSave(state: CloseConfirmState, note: string): CloseConfirmState {
  if (state.mode !== 'saving') return state
  return { ...state, mode: 'prompt', failures: [], note }
}

/** 关掉弹窗（取消 / 已经放行关窗）：回到空闲，计数与清单全清。 */
export function closeCloseConfirm(state: CloseConfirmState): CloseConfirmState {
  return state.mode === 'idle' ? state : IDLE_CLOSE_CONFIRM
}

/**
 * 回话后收起弹窗，**保留 `saveRuns`**（其余同 `closeCloseConfirm`）。
 *
 * 为什么另开一个而不是改 `closeCloseConfirm`：判据文档 L2-3 / L2-5 要在**弹窗已经
 * 消失之后**读保存序列启动次数（「连点只跑一条序列」`saveRuns === 1`、Esc 等价取消
 * 之后计数仍在）。`closeCloseConfirm` 是「全清」语义，留给新一次问话前的重置；
 * 收起走这一条，计数只在「新 prompt / 桥口 open」时归零。
 */
export function dismissCloseConfirm(state: CloseConfirmState): CloseConfirmState {
  if (state.mode === 'idle') return state
  return { ...IDLE_CLOSE_CONFIRM, saveRuns: state.saveRuns }
}

/** 保存序列在跑时三键全禁（Chief 2026-11-22 第 3 条：防连点造成两次关闭）。 */
export function isCloseConfirmBusy(state: CloseConfirmState): boolean {
  return state.mode === 'saving'
}
