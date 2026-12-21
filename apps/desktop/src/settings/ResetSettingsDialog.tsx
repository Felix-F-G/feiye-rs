/**
 * M1-241 恢复出厂设置的确认弹窗（自绘，零新依赖）。
 *
 * 为什么要有确认：恢复会一次改掉主题／侧栏／自动保存／正文四组值，手滑点到就找不回来
 * （没有「按项恢复」也没有撤销）。自绘而不走系统 MessageBox，是为了和关窗确认保持同一
 * 套外观与键盘习惯（Esc＝取消、焦点落在取消键上），也不引入新依赖。
 *
 * 交互（票面口径）：
 * - 两键：`取消`（默认焦点，Esc 同效）｜`恢复默认`（危险色）；
 * - 点遮罩无动作（alertdialog 不靠点外部关闭，与关窗确认同口径）；
 * - 不在这里写设置：`onConfirm` 由 App 调 `resetSettingsToDefaults`，弹窗只管问。
 *
 * 测试面（单测认这组名字，改名等于改验收）：
 * `reset-settings-scrim` / `reset-settings-dialog` / `reset-settings-title` /
 * `reset-settings-message` / `reset-settings-detail` / `reset-settings-cancel` /
 * `reset-settings-confirm`。
 */
import { useEffect, useRef } from 'react'

export interface ResetSettingsDialogProps {
  readonly open: boolean
  readonly onCancel: () => void
  readonly onConfirm: () => void
}

export function ResetSettingsDialog(props: ResetSettingsDialogProps) {
  const { open, onCancel, onConfirm } = props
  // 默认焦点给「取消」：这是破坏性动作，误按回车的代价是整份设置。
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    cancelRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onCancel])

  if (!open) return null

  return (
    <div className="close-confirm-scrim" data-testid="reset-settings-scrim">
      <div
        className="close-confirm"
        data-testid="reset-settings-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="reset-settings-title"
        aria-describedby="reset-settings-message"
      >
        <h2
          className="close-confirm__title"
          id="reset-settings-title"
          data-testid="reset-settings-title"
        >
          恢复默认设置？
        </h2>
        <p
          className="close-confirm__message"
          id="reset-settings-message"
          data-testid="reset-settings-message"
        >
          主题、侧栏、自动保存与正文设置都会回到出厂值。
        </p>
        <p className="close-confirm__detail" data-testid="reset-settings-detail">
          最近打开列表和你的文档不受影响；点「恢复默认」立刻生效。
        </p>
        <div className="close-confirm__actions">
          <button
            type="button"
            className="close-confirm__button"
            data-testid="reset-settings-cancel"
            onClick={onCancel}
            ref={cancelRef}
          >
            取消
          </button>
          <button
            type="button"
            className="close-confirm__button close-confirm__button--danger"
            data-testid="reset-settings-confirm"
            onClick={onConfirm}
          >
            恢复默认
          </button>
        </div>
      </div>
    </div>
  )
}
