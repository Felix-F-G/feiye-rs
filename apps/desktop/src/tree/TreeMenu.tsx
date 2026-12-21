/**
 * 文件树右键菜单（M1-190，票面补遗 §1／§5，Designer spec §8）。
 *
 * 与 `OverflowMenu` 同骨架（`role="menu"`、开即首项聚焦、方向键循环、Home／End、
 * Esc＝关且回触发节点、Tab＝关且回触发节点、pointerdown 外点关），差别只有两处：
 * - 定位是**指针处**（`position: fixed` + 视口坐标），不是触发钮锚点；
 * - 项集合按 `kind` 算：空白／`files-new` 只给「新建」两项；节点给打开（仅文件）、
 *   重命名、删除。
 *
 * §5 硬口径：不可变更时**整组不渲染**，不是 disabled——所以 App 在不可变更时
 * 根本不会挂本组件（这里不做 available 判断）。
 */

import { useEffect, useRef } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

/** `kind === 'new'` 只出「新建」两项；`kind === 'node'` 出节点操作。 */
export type TreeMenuKind = 'new' | 'node'

/** 右键／`files-new`／Shift+F10 打开菜单时需要的最小上下文。 */
export interface TreeMenuTarget {
  readonly kind: TreeMenuKind
  /** 节点菜单的行；「新建」菜单为 null（新建落在根）。 */
  readonly path: string | null
  readonly name: string | null
  readonly entryKind: 'file' | 'directory' | null
  /** 新建的落点目录：节点为目录时是它自己，文件时是它的父目录，空白处为根。 */
  readonly dir: string
}

interface TreeMenuProps {
  readonly target: TreeMenuTarget
  readonly x: number
  readonly y: number
  /** 关闭后焦点归还的节点（行按钮或 `files-new`）；空树空白处为 null。 */
  readonly trigger: HTMLElement | null
  /** mutation 在飞：菜单项全部禁用（§6）。 */
  readonly busy: boolean
  readonly onClose: () => void
  readonly onNewFile: (dir: string) => void
  readonly onNewFolder: (dir: string) => void
  readonly onOpen: (path: string) => void
  readonly onRename: (path: string) => void
  readonly onDelete: (path: string) => void
  /** m1-195：手动刷新（次入口）。与侧栏头的刷新钮同一处编排、同一处单飞闸。 */
  readonly onRefresh: () => void
}

interface MenuItem {
  readonly key: string
  readonly testid: string
  readonly label: string
  readonly run: () => void
}

const ITEM_SELECTOR = '[role="menuitem"]:not(:disabled)'

export function TreeMenu(props: TreeMenuProps): React.JSX.Element {
  const {
    target,
    x,
    y,
    trigger,
    busy,
    onClose,
    onNewFile,
    onNewFolder,
    onOpen,
    onRename,
    onDelete,
    onRefresh,
  } = props
  const panelRef = useRef<HTMLDivElement | null>(null)

  const items: MenuItem[] = []
  if (target.kind === 'new') {
    items.push({
      key: 'new-file',
      testid: 'tree-menu-new-file',
      label: '新建文件',
      run: () => onNewFile(target.dir),
    })
    items.push({
      key: 'new-folder',
      testid: 'tree-menu-new-folder',
      label: '新建文件夹',
      run: () => onNewFolder(target.dir),
    })
  } else {
    const path = target.path
    if (path !== null) {
      if (target.entryKind === 'file') {
        items.push({
          key: 'open',
          testid: 'tree-menu-open',
          label: '打开',
          run: () => onOpen(path),
        })
      }
      items.push({
        key: 'rename',
        testid: 'tree-menu-rename',
        label: '重命名',
        run: () => onRename(path),
      })
      items.push({
        key: 'delete',
        testid: 'tree-menu-delete',
        label: '删除',
        run: () => onDelete(path),
      })
    }
  }
  // m1-195 次入口：手动刷新（稿 §3，两种 kind 都放**末项**，不加分隔线——
  // 现有渲染只有 `role="menuitem"`，加分隔线等于新增元素与新样式，属本票外的改动面）。
  // 就近入口：手在树上时不用横跨侧栏回头部的钮。
  items.push({
    key: 'refresh',
    testid: 'tree-menu-refresh',
    label: '刷新文件树',
    run: () => onRefresh(),
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
      trigger?.focus()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose, trigger])

  useEffect(() => {
    const onPointer = (event: PointerEvent): void => {
      const node = event.target as Node | null
      if (!node) return
      if (panelRef.current?.contains(node)) return
      onClose()
    }
    document.addEventListener('pointerdown', onPointer, true)
    return () => document.removeEventListener('pointerdown', onPointer, true)
  }, [onClose])

  useEffect(() => {
    panelRef.current?.querySelector<HTMLButtonElement>(ITEM_SELECTOR)?.focus()
  }, [])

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
      event.preventDefault()
      onClose()
      trigger?.focus()
    }
  }

  return (
    <div
      ref={panelRef}
      className="tree-menu"
      role="menu"
      aria-label={target.kind === 'new' ? '新建' : '文件操作'}
      data-testid="tree-menu"
      style={{ left: `${x}px`, top: `${y}px` }}
      onKeyDown={onMenuKeyDown}
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          className="tree-menu__item"
          role="menuitem"
          data-testid={item.testid}
          disabled={busy}
          onClick={() => {
            item.run()
            onClose()
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}
