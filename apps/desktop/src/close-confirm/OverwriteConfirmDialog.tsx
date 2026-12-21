/**
 * M1-173 覆盖确认弹窗（自绘，零新依赖）。
 *
 * 为什么另起一个、而不是给 `CloseConfirmDialog` 加第四种 scope：那一套的三键＋
 * `prompt|saving|failed` 状态机已经被 M1-168 的真机验收与判据文档 L2 七格钉死，
 * 再塞一个 scope 就是把一张已验收的判定面重算一遍。这里只需要两键一问一答，
 * 另有自己的单飞语义——待答请求在 App 的 ref 里，弹窗只是它的投影（`name` 为
 * null 即不渲染）。
 *
 * 交互：`取消`（Esc 同义）｜`继续保存`（主键、默认焦点）；点遮罩**无动作**。
 * testid 独立一套 `overwrite-confirm-*`，不借 `close-confirm-*` 的名字；
 * 样式复用 `.close-confirm*` 类（只复用版式，不改现有类值）。
 */

import { useEffect, useRef } from 'react'

export interface OverwriteConfirmDialogProps {
  /** 待答请求的标签名；null＝当前没有待答请求（同一时刻最多一条）。 */
  readonly name: string | null
  /** 「取消」/Esc：不写盘，`overwriteConfirm` 不清，下次保存仍要问。 */
  readonly onCancel: () => void
  /** 「继续保存」：按原保存逻辑继续，只写一次盘。 */
  readonly onContinue: () => void
}

export function OverwriteConfirmDialog(props: OverwriteConfirmDialogProps) {
  const { name, onCancel, onContinue } = props
  const primaryRef = useRef<HTMLButtonElement>(null)
  const open = name !== null

  // 默认焦点：主按钮是非破坏性动作（取消也随时可用，Esc 同义）
  useEffect(() => {
    if (!open) return
    primaryRef.current?.focus()
  }, [open, name])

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
    <div className="close-confirm-scrim" data-testid="overwrite-confirm-scrim">
      <div
        className="close-confirm"
        data-testid="overwrite-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="overwrite-confirm-title"
        aria-describedby="overwrite-confirm-message"
      >
        <h2
          className="close-confirm__title"
          id="overwrite-confirm-title"
          data-testid="overwrite-confirm-title"
        >
          覆盖磁盘上的版本？
        </h2>
        <p
          className="close-confirm__message"
          id="overwrite-confirm-message"
          data-testid="overwrite-confirm-message"
        >
          「{name}」在磁盘上已被外部修改。
        </p>
        <p className="close-confirm__detail" data-testid="overwrite-confirm-detail">
          「继续保存」会用编辑器里的内容覆盖磁盘版本；「取消」不写盘，你的修改还在。
        </p>
        <div className="close-confirm__actions">
          <button
            type="button"
            className="close-confirm__button"
            data-testid="overwrite-confirm-cancel"
            onClick={onCancel}
          >
            取消
          </button>
          <button
            type="button"
            className="close-confirm__button close-confirm__button--primary"
            data-testid="overwrite-confirm-continue"
            onClick={onContinue}
            ref={primaryRef}
          >
            继续保存
          </button>
        </div>
      </div>
    </div>
  )
}
