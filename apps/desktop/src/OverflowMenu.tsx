import { useEffect, useRef } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'

/**
 * 「⋯ 更多」溢出菜单面板（M1-51，ued.md §8.4）。
 *
 * 职责边界：**只做面板与交互**——收起决策（computeOverflowCollapse）与触发钮
 * 渲染在 App 层（量测需要命令栏整体上下文）。面板只在 `open` 时挂载：不占位、
 * 不可 Tab、不进可访问树（Chief 开工令①：无收项时触发钮隐藏，面板随之不存）。
 *
 * 键盘路径（§3 硬规则，进验收）：触发钮 Tab 可达 → Enter 开（button 原生）→
 * 开即 focus 首项 → 方向键循环 / Home / End → Enter 触发并关 → Esc 关且回焦点
 * 触发钮；Tab 在面板内 = 关菜单回触发钮。外点（pointerdown 捕获）关。
 *
 * Esc 吞法（Chief 开工令⑤）：**只在菜单打开时**挂捕获监听——关态零监听，
 * 编辑器既有 Esc 快捷键行为不受本组件任何影响。
 *
 * M1-94 扩展：面板项除「命令」外也可以是**状态开关**（`checked` 给出布尔值时渲染
 * `role="menuitemcheckbox"`＋`aria-checked`，点击执行后同样关闭面板）。这不改 M1-51
 * 「命令栏按钮的移动、非复制」契约——收进本面板的按钮仍是同一颗按钮的整体迁移、
 * id 同源；「视图」面板是独立触发钮下的另一处使用，项不是栏上按钮的复制品。
 */
export interface OverflowEntry {
  /** 稳定键；与命令栏按钮 id 同源（收进菜单的是同一颗按钮的移动，非复制）。 */
  readonly id: string
  readonly label: string
  readonly disabled?: boolean
  readonly title?: string
  /** 原命令栏按钮的 testid 随按钮整体迁移（同一时刻仅一份 DOM）。 */
  readonly testid?: string
  /**
   * 状态开关项（M1-94）：给出布尔值即渲染 `role="menuitemcheckbox"` ＋ `aria-checked`，
   * 面板上带 ✓。`undefined` 表示普通命令项（`role="menuitem"`，与 M1-51 原样）。
   * 勾选态真值只有设置一处，本组件只负责已算好的布尔值，不自己翻转。
   */
  readonly checked?: boolean
  readonly onAction: () => void
}

interface OverflowMenuProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly entries: readonly OverflowEntry[]
  /** 触发钮 ref：Esc / Tab 关闭后焦点回它，键盘循环闭合。 */
  readonly triggerRef: RefObject<HTMLButtonElement | null>
}

/**
 * 可操作项选择器（M1-94）：面板里混有两类项——普通命令 `menuitem` 与状态开关
 * `menuitemcheckbox`，键盘路径（首焦 / 方向键 / Home / End）两者一视同仁。
 */
const ITEM_SELECTOR = '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)'

export function OverflowMenu({ open, onClose, entries, triggerRef }: OverflowMenuProps) {
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
      triggerRef.current?.focus()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open, onClose, triggerRef])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent): void => {
      const target = event.target as Node | null
      if (!target) return
      if (panelRef.current?.contains(target)) return
      if (triggerRef.current?.contains(target)) return
      onClose()
    }
    document.addEventListener('pointerdown', onPointer, true)
    return () => document.removeEventListener('pointerdown', onPointer, true)
  }, [open, onClose, triggerRef])

  useEffect(() => {
    if (!open) return
    // 首项可能 disabled（导出中收进菜单的场景）：跳过不可用项，焦点落首个可用项。
    panelRef.current?.querySelector<HTMLButtonElement>(ITEM_SELECTOR)?.focus()
  }, [open])

  if (!open) return null

  const focusAt = (buttons: HTMLButtonElement[], index: number): void => {
    if (buttons.length === 0) return
    buttons[((index % buttons.length) + buttons.length) % buttons.length]?.focus()
  }

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const buttons = [
      ...(panelRef.current?.querySelectorAll<HTMLButtonElement>(ITEM_SELECTOR) ?? []),
    ]
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusAt(buttons, index + 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusAt(buttons, index === -1 ? buttons.length - 1 : index - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusAt(buttons, 0)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusAt(buttons, buttons.length - 1)
    } else if (event.key === 'Tab') {
      // Fluent 惯例：菜单打开时 Tab = 关菜单回触发钮，不把焦点放进页面深处。
      event.preventDefault()
      onClose()
      triggerRef.current?.focus()
    }
  }

  return (
    <div ref={panelRef} className="app__overflow-panel" role="menu" onKeyDown={onMenuKeyDown}>
      {entries.map((entry) => (
        <button
          key={entry.id}
          type="button"
          role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
          aria-checked={entry.checked === undefined ? undefined : entry.checked}
          data-testid={entry.testid}
          data-overflow-item={entry.id}
          disabled={entry.disabled}
          title={entry.title}
          onClick={() => {
            entry.onAction()
            onClose()
          }}
        >
          {entry.checked === undefined ? null : (
            <span className="app__overflow-check" aria-hidden="true">
              {entry.checked ? '✓' : ''}
            </span>
          )}
          {entry.label}
        </button>
      ))}
    </div>
  )
}
