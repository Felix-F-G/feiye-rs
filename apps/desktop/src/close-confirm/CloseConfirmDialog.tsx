/**
 * M1-152 关窗确认弹窗（自绘，零新依赖）。
 *
 * 为什么不用 `dialog.showMessageBox`：M1-25 的系统 MessageBox 只能放按钮、给一段
 * 纯文本，「保存并关闭」/「全部保存并关闭」需要在弹窗里跑一条可能失败的保存序列并把
 * 「哪几个文件没存上、原因」逐行说清，还得禁用按键防连点——系统对话框做不到，只能自绘。
 *
 * 交互（Chief 2026-11-22 定案）：
 * - 三个按钮顺序：`取消` ｜ `不保存，直接关闭`（危险色，次要）｜ 主按钮（第三键，默认焦点）：
 *   窗口作用域＝`全部保存并关闭`，标签作用域＝`保存并关闭`（同日 Chief 定的文案澄清，
 *   只换字，不动三键语义与 test id）；
 * - Esc＝取消；保存中三键全禁、`aria-busy="true"`；
 * - 点遮罩**无动作**（Chief 决定：alertdialog 不靠点外部关闭，误触风险）；
 * - 失败态换成 `取消` ｜ `重试`，并逐行列出没存上的文件。
 *
 * 测试面（判据文档 L2 认这组名字，改名等于改验收）：
 * `close-confirm-scrim` / `close-confirm` / `close-confirm-title` /
 * `close-confirm-message` / `close-confirm-detail` / `close-confirm-cancel` /
 * `close-confirm-discard` / `close-confirm-save-all` / `close-confirm-failures` /
 * `close-confirm-failure`（带 `data-file`）/ `close-confirm-retry`；
 * 状态用 `data-mode="prompt|saving|failed"`。
 */

import { useEffect, useRef } from 'react'

import { PRODUCT_DISPLAY_NAME } from '../shared/product'
import { isCloseConfirmBusy, type CloseConfirmState } from './state'

export interface CloseConfirmDialogProps {
  readonly state: CloseConfirmState
  /**
   * M1-168：这套弹窗现在服务两个入口——`window`（默认，M1-152 关窗）与 `tab`（单个脏标签
   * 关闭）。`tab` 换文案里的主体（「关闭 扉页？」→「关闭「x.md」？」、「窗口」→「标签」），
   * 第三键也按作用域换字：`window` 仍是 `全部保存并关闭`（0.22.0 原口径），`tab` 是
   * `保存并关闭`——只是文案澄清，三键语义、test id 与状态机一个不动。
   */
  readonly scope?: 'window' | 'tab'
  /**
   * M1-190：同一个脏文件还有第三种要先问的动作——**改名**（ADR-0025 裁决⑥／票面验收
   * 第 24 条）。`rename` 只换文案：主体仍是标签名，第三键换「保存并改名」、第二键换
   * 「不保存，直接改名」，状态机与 test id 一个不动；收尾由 App 侧续跑改名而不是关标签。
   */
  readonly intent?: 'close' | 'rename'
  /** `scope: 'tab'` 时被关标签的名字，只进文案，不参与任何判据。 */
  readonly tabName?: string
  readonly onCancel: () => void
  readonly onDiscard: () => void
  /** 「保存并关闭」/「全部保存并关闭」与失败态的「重试」共用：都是重新跑一遍保存序列。 */
  readonly onSaveAll: () => void
}

/**
 * M1-190：`renaming` 为真时同一套状态机只说改名的话——标题从「关闭…」换成「改名…」，
 * 失败态说「保持原名」而不是「保持不动」，正文不再提「关闭」。三种模式（prompt／saving／
 * failed）与 `scope` 的组合一个不少。
 */
function titleOf(state: CloseConfirmState, tabName: string | undefined, renaming: boolean): string {
  if (state.mode === 'failed') return '有几个文件没存上'
  if (renaming) return `改名「${tabName ?? '本文件'}」？`
  if (tabName !== undefined) return `关闭「${tabName}」？`
  return `关闭 ${PRODUCT_DISPLAY_NAME}？`
}

function messageOf(state: CloseConfirmState, tabName: string | undefined, renaming: boolean): string {
  if (state.mode === 'saving') {
    return tabName !== undefined ? `正在保存「${tabName}」…` : `正在保存 ${state.unsaved} 个标签…`
  }
  if (state.mode === 'failed') {
    if (renaming) return '文件保持原名，未保存的修改都还在。'
    return tabName !== undefined ? '标签保持不动，未保存的修改都还在。' : '窗口保持不动，未保存的修改都还在。'
  }
  if (tabName !== undefined) return `「${tabName}」有未保存的修改。`
  return `${state.unsaved} 个标签有未保存的修改。`
}

function detailOf(state: CloseConfirmState, tabName: string | undefined, renaming: boolean): string {
  if (state.mode === 'saving') {
    if (renaming) return '保存成功才改名。'
    return tabName !== undefined ? '保存成功才会关闭这个标签。' : '保存全部成功才会关窗。'
  }
  if (state.mode === 'failed') {
    if (renaming) return '点「重试」再存一遍，或点「取消」放弃改名。'
    return tabName !== undefined
      ? '点「重试」再存一遍，或点「取消」留在标签里手工处理。'
      : '点「重试」再存一遍，或点「取消」留在窗口里手工处理。'
  }
  if (state.note !== '') return state.note
  if (renaming) {
    return '「保存并改名」会先保存这个文件，存成功才改名字；「不保存，直接改名」保留编辑器里的修改，文件按新名字落地。'
  }
  if (tabName !== undefined) {
    return '「保存并关闭」会先保存这个标签，存成功才关闭；未命名文档会先问保存位置。'
  }
  return '「全部保存并关闭」会逐个保存，全部成功才关窗；有未命名文档会先问保存位置。'
}

export function CloseConfirmDialog(props: CloseConfirmDialogProps) {
  const { state, scope, tabName, intent, onCancel, onDiscard, onSaveAll } = props
  // 只有 `tab` 入口才换主体；默认（未传 scope）逐字保持 M1-152 关窗文案。
  const subject = scope === 'tab' ? (tabName ?? '本标签') : undefined
  // M1-190：改名入口只换文案（第三键「保存并改名」、第二键「不保存，直接改名」）。
  const renaming = intent === 'rename'
  // 第三键只换字：`tab` 说「保存并关闭」（只涉及这一个标签），`window` 保留 0.22.0 的
  // 「全部保存并关闭」；不传 scope 视为 `window`，逐字不变。
  const saveLabel = renaming ? '保存并改名' : scope === 'tab' ? '保存并关闭' : '全部保存并关闭'
  const discardLabel = renaming ? '不保存，直接改名' : '不保存，直接关闭'
  const primaryRef = useRef<HTMLButtonElement>(null)
  const busy = isCloseConfirmBusy(state)
  const failed = state.mode === 'failed'
  const open = state.mode !== 'idle'

  // 默认焦点：主按钮是非破坏性动作，焦点放它身上（Esc 仍是取消）。
  // 只认 mode：prompt→failed 时主按钮换成「重试」，焦点要跟着挪。
  useEffect(() => {
    if (state.mode === 'idle' || state.mode === 'saving') return
    primaryRef.current?.focus()
  }, [state.mode])

  useEffect(() => {
    if (state.mode === 'idle') return
    const saving = state.mode === 'saving'
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      // 保存中不许中途取消：序列在跑，撤不掉半途的写盘
      if (saving) return
      onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [state.mode, onCancel])

  if (!open) return null

  return (
    <div className="close-confirm-scrim" data-testid="close-confirm-scrim">
      <div
        className={failed ? 'close-confirm close-confirm--failed' : 'close-confirm'}
        data-testid="close-confirm"
        data-mode={state.mode}
        role="alertdialog"
        aria-modal="true"
        aria-busy={busy ? 'true' : undefined}
        aria-labelledby="close-confirm-title"
        aria-describedby="close-confirm-message"
      >
        <h2 className="close-confirm__title" id="close-confirm-title" data-testid="close-confirm-title">
          {titleOf(state, subject, renaming)}
        </h2>
        <p
          className="close-confirm__message"
          id="close-confirm-message"
          data-testid="close-confirm-message"
        >
          {messageOf(state, subject, renaming)}
        </p>
        <p className="close-confirm__detail" data-testid="close-confirm-detail">
          {detailOf(state, subject, renaming)}
        </p>
        {failed && state.failures.length > 0 ? (
          <ul className="close-confirm__failures" data-testid="close-confirm-failures">
            {state.failures.map((failure) => (
              <li
                className="close-confirm__failure"
                data-testid="close-confirm-failure"
                data-file={failure.file}
                key={`${failure.file}\u0000${failure.reason}`}
              >
                <span className="close-confirm__failure-file">{failure.file}</span>
                <span className="close-confirm__failure-reason">{failure.reason}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="close-confirm__actions">
          <button
            type="button"
            className="close-confirm__button"
            data-testid="close-confirm-cancel"
            onClick={onCancel}
            disabled={busy}
          >
            取消
          </button>
          {failed ? (
            <button
              type="button"
              className="close-confirm__button close-confirm__button--primary"
              data-testid="close-confirm-retry"
              onClick={onSaveAll}
              disabled={busy}
              ref={primaryRef}
            >
              重试
            </button>
          ) : (
            <>
              <button
                type="button"
                className="close-confirm__button close-confirm__button--danger"
                data-testid="close-confirm-discard"
                onClick={onDiscard}
                disabled={busy}
              >
                {discardLabel}
              </button>
              <button
                type="button"
                className="close-confirm__button close-confirm__button--primary"
                data-testid="close-confirm-save-all"
                onClick={onSaveAll}
                disabled={busy}
                ref={primaryRef}
              >
                {saveLabel}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
