/**
 * R7-1（A 方案）：Tauri 渲染层自绘右键菜单。
 *
 * 复用 `packages/editor-core/src/context-menu.ts` 的 `buildContextMenu` 一次性模型
 * （`MenuSpec[]`：item / separator / submenu），不改 52 命令 / 18 事件契约、不加依赖；
 * 旧 TS 版 Electron 走原生 `Menu.popup`，Tauri 没有原生弹层 → 这里按同一份模型自绘。
 * 位置取 `contextmenu` 事件的 clientX/clientY（`contextMenuExtension` 传入）。
 * 键盘：Esc 关；点菜单外/失焦关（返回 null）；点项返回 id 由闭包执行。
 */
import { useEffect, useRef, useState, type ReactElement } from 'react'
import type { MenuSpec } from '@md-studio/editor-core'

export interface ContextMenuProps {
  readonly items: readonly MenuSpec[]
  readonly x: number
  readonly y: number
  /** 点了可用项：传 id（父层 resolve 后关菜单）。 */
  readonly onPick: (id: string) => void
  /** Esc / 点菜单外：传 null 关菜单。 */
  readonly onClose: () => void
}

const MENU_WIDTH = 220
const MENU_MAX_HEIGHT = 360

export function ContextMenu({ items, x, y, onPick, onClose }: ContextMenuProps): ReactElement {
  const rootRef = useRef<HTMLDivElement>(null)
  const [openSub, setOpenSub] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    const onDown = (event: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) onClose()
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('mousedown', onDown, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('mousedown', onDown, true)
    }
  }, [onClose])

  const left = Math.max(8, Math.min(x, window.innerWidth - MENU_WIDTH - 8))
  const top = Math.max(8, Math.min(y, window.innerHeight - MENU_MAX_HEIGHT))

  const renderItems = (list: readonly MenuSpec[], nested: boolean): ReactElement[] =>
    list.map((spec, index) => {
      if (spec.kind === 'separator') {
        return <div key={`sep-${index}`} className="context-menu__sep" role="separator" />
      }
      if (spec.kind === 'submenu') {
        const expanded = openSub === spec.id
        return (
          <div
            key={spec.id}
            className="context-menu__subwrap"
            onMouseEnter={() => setOpenSub(spec.id)}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={expanded}
              className="context-menu__item"
              data-testid={`context-menu-item-${spec.id}`}
              onClick={() => setOpenSub(expanded ? null : spec.id)}
            >
              <span className="context-menu__label">{spec.label}</span>
              <span className="context-menu__arrow" aria-hidden="true">
                ›
              </span>
            </button>
            {expanded ? (
              <div className="context-menu__submenu" role="menu" data-testid={`context-menu-submenu-${spec.id}`}>
                {renderItems(spec.items, true)}
              </div>
            ) : null}
          </div>
        )
      }
      return (
        <button
          key={spec.id}
          type="button"
          role="menuitem"
          disabled={spec.disabled}
          className={nested ? 'context-menu__item context-menu__item--nested' : 'context-menu__item'}
          data-testid={`context-menu-item-${spec.id}`}
          onClick={() => {
            if (!spec.disabled) onPick(spec.id)
          }}
        >
          <span className="context-menu__label">{spec.label}</span>
          {spec.shortcut ? <span className="context-menu__accel">{spec.shortcut}</span> : null}
        </button>
      )
    })

  return (
    <div
      ref={rootRef}
      className="context-menu"
      role="menu"
      data-testid="context-menu"
      style={{ left, top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {renderItems(items, false)}
    </div>
  )
}
