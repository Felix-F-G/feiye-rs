/**
 * R7-6 2.1.1：右键「格式 → 字体 → 自定义…」的字族名输入弹窗。
 *
 * 复用覆盖确认弹窗的观感（`close-confirm-*` 类），只换内容：一个输入框 ＋ 取消/确定。
 * 宿主（App）通过 `menuHost.promptFontFamily` 弹它；取消 / Esc / 空串 → null（不落笔）。
 */
import { useEffect, useRef, useState } from 'react'

export interface FontPromptDialogProps {
  /** 是否显示；false 时返回 null（不占 DOM）。 */
  readonly open: boolean
  /** 取消 / Esc：返回 null。 */
  readonly onCancel: () => void
  /** 确定 / Enter：字族名（已 trim；空串调用方按取消处理）。 */
  readonly onConfirm: (family: string) => void
}

export function FontPromptDialog(props: FontPromptDialogProps) {
  const { open, onCancel, onConfirm } = props
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setValue('')
    // 打开后聚焦输入框（下一拍，等弹窗挂上 DOM）。
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onCancel])

  if (!open) return null

  const confirm = (): void => {
    const family = value.trim()
    if (family === '') {
      onCancel()
      return
    }
    onConfirm(family)
  }

  return (
    <div className="close-confirm-scrim" data-testid="font-prompt-scrim">
      <div
        className="close-confirm"
        data-testid="font-prompt"
        role="dialog"
        aria-modal="true"
        aria-labelledby="font-prompt-title"
      >
        <h2 className="close-confirm__title" id="font-prompt-title">
          选中文字的自定义字体
        </h2>
        <p className="close-confirm__message" data-testid="font-prompt-message">
          输入字体名（如 思源宋体、Source Han Serif SC、霞鹜文楷），会包在选中的文字外面。
        </p>
        <input
          ref={inputRef}
          type="text"
          className="close-confirm__input"
          data-testid="font-prompt-input"
          aria-label="字体名"
          placeholder="例如：思源宋体"
          value={value}
          onChange={(event) => setValue(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              confirm()
            }
          }}
        />
        <div className="close-confirm__actions">
          <button
            type="button"
            className="close-confirm__button"
            data-testid="font-prompt-cancel"
            onClick={onCancel}
          >
            取消
          </button>
          <button
            type="button"
            className="close-confirm__button close-confirm__button--primary"
            data-testid="font-prompt-ok"
            onClick={confirm}
          >
            确定
          </button>
        </div>
      </div>
    </div>
  )
}
