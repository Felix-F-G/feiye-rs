/**
 * 文件树删除确认（M1-190，票面补遗 §4，Designer spec v1.2 §4.3／§4.4／§8）。
 *
 * 两段式，同一套 `close-confirm*` 类名（票面 §4⑥ 点死：吃现成样式，不另造一套）：
 * - `trash`：默认「移到回收站」，按钮「移到回收站」；
 * - `hard`：只在通道回 `trash-failed` 时才弹，标题说明移不进回收站、正文问是否
 *   仍然永久删除，按钮「永久删除」。
 *
 * 交互口径（§4）：**取消是默认焦点**（破坏性动作不抢焦点，与 CloseConfirmDialog
 * 的「主按钮默认焦点」相反，因为那边主按钮是非破坏性的保存）；Esc＝取消（提交中不撤）；
 * 两键间 Tab 循环（焦点不出框）；点遮罩无动作；`tree-confirm-cancel` /
 * `tree-confirm-accept` 两个 testid 跨两段复用，靠 `data-stage` 区分——判据按 stage
 * 认框，不按中文文案认。
 *
 * 说明行（§8）：只在「目录回收站删除」与 `hard` 段渲染；不渲染时 `aria-describedby`
 * 也不许挂（指不到真实 id 的 aria 引用等于没有）。
 */

import { useEffect, useRef } from 'react'

export type TreeConfirmStage = 'trash' | 'hard'

export type TreeConfirmKind = 'file' | 'directory'

export interface TreeConfirmState {
  readonly stage: TreeConfirmStage
  /** `file` 与 `directory` 只在 `trash` 段分岔说明行（目录会被一起带走）。 */
  readonly kind: TreeConfirmKind
  readonly path: string
  readonly name: string
  /** `trash-failed` 的原因原文（只进文案；`trash` 段为 null）。 */
  readonly reason: string | null
  /** mutation 在飞：两键全禁、`aria-busy="true"`。 */
  readonly busy: boolean
}

export interface TreeConfirmProps {
  readonly state: TreeConfirmState
  readonly onCancel: () => void
  readonly onAccept: () => void
}

export function TreeConfirm({ state, onCancel, onAccept }: TreeConfirmProps) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const acceptRef = useRef<HTMLButtonElement>(null)
  const { stage, kind, name, reason, busy } = state
  const hard = stage === 'hard'

  // 破坏性动作：默认焦点落「取消」，Enter 不会顺手删东西。
  useEffect(() => {
    cancelRef.current?.focus()
  }, [stage])

  const detail = hard
    ? `删除后无法恢复，也不能从回收站还原。${
        reason === null || reason === '' ? '' : `原因：${reason}`
      }`
    : kind === 'directory'
      ? `「${name}」里的内容会一起移动。`
      : null

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (busy) return
        onCancel()
        return
      }
      if (event.key !== 'Tab') return
      // 两键循环，焦点不出框；提交中连挪都不挪
      event.preventDefault()
      if (busy) return
      // 只有两颗钮：正反两个方向的目标都是「另一颗」，方向不参与判向
      const atCancel = document.activeElement === cancelRef.current
      const target = atCancel ? acceptRef.current : cancelRef.current
      target?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, onCancel])

  return (
    <div className="close-confirm-scrim" data-testid="tree-confirm-scrim">
      <div
        className={hard ? 'close-confirm close-confirm--failed' : 'close-confirm'}
        data-testid="tree-confirm"
        data-stage={stage}
        role="alertdialog"
        aria-modal="true"
        aria-busy={busy ? 'true' : undefined}
        aria-labelledby="tree-confirm-title"
        aria-describedby={detail === null ? undefined : 'tree-confirm-detail'}
      >
        <h2 className="close-confirm__title" id="tree-confirm-title">
          {hard ? `「${name}」无法移到回收站` : `删除「${name}」？`}
        </h2>
        <p className="close-confirm__message">
          {hard ? '仍然要永久删除吗？' : '将移到回收站，可以从回收站还原。'}
        </p>
        {detail === null ? null : (
          <p className="close-confirm__detail" id="tree-confirm-detail" data-testid="tree-confirm-detail">
            {detail}
          </p>
        )}
        <div className="close-confirm__actions">
          <button
            type="button"
            className="close-confirm__button"
            data-testid="tree-confirm-cancel"
            onClick={onCancel}
            disabled={busy}
            ref={cancelRef}
          >
            取消
          </button>
          <button
            type="button"
            className="close-confirm__button close-confirm__button--danger"
            data-testid="tree-confirm-accept"
            onClick={onAccept}
            disabled={busy}
            ref={acceptRef}
          >
            {hard ? '永久删除' : '移到回收站'}
          </button>
        </div>
      </div>
    </div>
  )
}
