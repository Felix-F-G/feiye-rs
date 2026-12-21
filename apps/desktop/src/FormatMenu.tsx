import { useCallback, useEffect, useRef } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactElement, RefObject } from 'react'
import {
  CELL_EDIT_KEEP_ATTR,
  commandByName,
  isCellModeDisabledCommand,
} from '@md-studio/editor-core'

import { commandKeyLabel } from './services/command-keys'
import { COMMAND_MENU_GROUPS } from './services/command-groups'

/**
 * 命令栏「格式 ▾」面板（M1-271，形态方向 B：两栏三段）。
 *
 * 职责边界：**只做面板与交互**——触发钮、开合态与命令执行都在 App 层（执行走
 * `commandByName(name).run(view)`，与右键菜单同一条命令实现，面板里不复制任何命令体）。
 * 组成员只从 `services/command-groups.ts` 取，键位只从 `commandByName` 现取——面板
 * 不留第二份命令表，也不留第二份键位表（M1-273 的同源门盯的就是这两件事）。
 *
 * 两栏怎么分：段落组项最多，独占右列后左右两列高度才接近；左列放「格式＋插入」。
 * 视觉上是一栏两段，语义上仍是同级的三个 `role="menu"` 小节——**不实现 ←→ 跨列跳**
 * （那是二级菜单的键法，这里两栏只是排版；实现成左右跳会让 QA 与用户都误读层级）。
 *
 * 键盘路径照 `OverflowMenu` 既有口径：开即首项获焦 → ↑↓ 循环（DOM 顺序＝左列自上
 * 而下再接右列，一维序列）→ Home／End → Enter 触发并关 → Esc／Tab 关且回触发钮 →
 * 点外面关。小节标题 `aria-hidden`，不进 Tab 序、不进可访问名。
 *
 * #W765：格内编辑态下打开本面板时——
 * ① 面板根打 Core 的 `CELL_EDIT_KEEP_ATTR`（与触发钮同一条「应用外框」白名单）：
 *    面板里的 mousedown／焦点转移不再让 `tableCellEditGuard()` 写回退态；
 * ② 按 Core 的**唯一名单** `isCellModeDisabledCommand()` 逐项置灰（与格内右键档同一
 *    口径，本文件零第二份命令名单）；
 * ③ Esc／Tab 关且没执行命令时，焦点先交回格内 textarea（App 判定还活不活着），交不
 *    回去才照旧回触发钮。
 */
interface FormatMenuProps {
  readonly open: boolean
  readonly onClose: () => void
  /** 执行命令（App 层负责取当前编辑器 view 并回焦）。 */
  readonly onRun: (name: string) => void
  /** 触发钮 ref：Esc／Tab 关闭后焦点回它。 */
  readonly triggerRef: RefObject<HTMLButtonElement | null>
  /** #W765：打开面板那一刻格内编辑面是否活着（App 记账，面板只读）。 */
  readonly cellEditActive?: boolean
  /** #W765：格内编辑态的关闭归宿；返回 true ＝ 焦点已交回格内 textarea。 */
  readonly onRestoreCellFocus?: () => boolean
}

interface FormatItem {
  readonly name: string
  readonly label: string
  readonly key?: string
}

/** 面板两栏：左「格式＋插入」，右「段落」（组名即 `COMMAND_MENU_GROUPS` 的 label）。 */
const LEFT_GROUPS = ['格式', '插入'] as const
const RIGHT_GROUPS = ['段落'] as const

const ITEM_SELECTOR = '[role="menuitem"]:not(:disabled)'

/**
 * 取一组的条目。组或命令缺失都直接抛——静默少一项是用户看不见的洞，
 * 宁可让同源门与开发期当场红（与 `command-layout.ts` 的 `keepOf` 同一口径）。
 */
function itemsInGroup(label: string): readonly FormatItem[] {
  const group = COMMAND_MENU_GROUPS.find((candidate) => candidate.label === label)
  if (!group) throw new Error(`命令栏「格式」面板缺组：${label}`)
  return group.commands.map((name) => {
    const command = commandByName(name)
    if (!command) throw new Error(`命令栏「格式」面板引用了不存在的命令：${name}`)
    // m1-296：键位按平台取列（win `command.key`／mac `command.macKey`），不直读 win 列。
    return { name, label: command.label, key: commandKeyLabel(name) }
  })
}

export function FormatMenu({
  open,
  onClose,
  onRun,
  triggerRef,
  cellEditActive = false,
  onRestoreCellFocus,
}: FormatMenuProps): ReactElement | null {
  const panelRef = useRef<HTMLDivElement>(null)

  /**
   * #W765：关面板时的焦点归宿。格内编辑态下先试交回格内 textarea（App 判定还活不活着），
   * 交不回去（非格内态、或编辑面已没了）才照旧回触发钮。
   */
  const closeAndReturnFocus = useCallback((): void => {
    onClose()
    if (cellEditActive && onRestoreCellFocus?.() === true) return
    triggerRef.current?.focus()
  }, [onClose, triggerRef, cellEditActive, onRestoreCellFocus])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeAndReturnFocus()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open, closeAndReturnFocus])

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
    // 开即首项获焦：与 OverflowMenu 同一口径，键盘用户不用先 Tab 进面板。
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
      // Fluent 惯例：菜单打开时 Tab = 关菜单回触发钮（与 OverflowMenu 一致）；
      // #W765 起格内编辑态下先交回格内 textarea。
      event.preventDefault()
      closeAndReturnFocus()
    }
  }

  const renderSection = (label: string): ReactElement => (
    <div className="app__format-section" key={label}>
      <div className="app__format-heading" aria-hidden="true">
        {label}
      </div>
      {itemsInGroup(label).map((item) => {
        // #W765：只用 Core 的唯一来源判置灰，面板不抄名单（右键档同一条集合）。
        const disabled = cellEditActive && isCellModeDisabledCommand(item.name)
        return (
          <button
            key={item.name}
            type="button"
            role="menuitem"
            data-format-item={item.name}
            disabled={disabled}
            onClick={() => {
              // 防御：disabled 钮在真机不会派发 click；万一被程序化触发也不许落到正文。
              if (disabled) return
              onRun(item.name)
              onClose()
            }}
          >
            <span className="app__format-label">{item.label}</span>
            {item.key ? (
              <span className="app__format-key" data-format-key={item.name}>
                {item.key}
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )

  return (
    <div
      ref={panelRef}
      className="app__format-panel"
      role="menu"
      aria-label="格式"
      data-testid="format-panel"
      // #W765：面板根进 Core 的「应用外框」白名单（两栏三段外壳全在它底下）。
      {...{ [CELL_EDIT_KEEP_ATTR]: '1' }}
      onKeyDown={onMenuKeyDown}
    >
      <div className="app__format-col">{LEFT_GROUPS.map(renderSection)}</div>
      <span className="app__format-divider" aria-hidden="true" />
      <div className="app__format-col">{RIGHT_GROUPS.map(renderSection)}</div>
    </div>
  )
}
