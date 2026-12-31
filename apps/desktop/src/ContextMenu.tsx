/**
 * R7-1（A 方案）：Tauri 渲染层自绘右键菜单。
 *
 * 复用 `packages/editor-core/src/context-menu.ts` 的 `buildContextMenu` 一次性模型
 * （`MenuSpec[]`：item / separator / submenu），不改 52 命令 / 18 事件契约、不加依赖。
 * 位置取 `contextmenu` 事件的 clientX/clientY（`contextMenuExtension` 传入）。
 * 键盘：Esc 关；点菜单外/失焦关（返回 null）；点项返回 id 由闭包执行。
 *
 * 2.0.6：
 * - 根节点带 Core 的 `data-cell-edit-keep`（与命令栏格式面板同款标记）——格编辑面
 *   开着时点菜单，`tableCellEditGuard`／`flushOnFocusOut` 不写回、不退态，格内
 *   选区原样保留 → 右键「格式」只作用于选中部分（I-1/I-3/I-4 整格误伤的根因）。
 * - 根菜单限高可滚（文档底部不再超出视口挡内容）；子菜单改 `position: fixed`
 *   按锚点矩形定位（贴右翻左、贴底下收、自身限高滚动）——不再被根菜单裁切，
 *   根菜单滚动也不再受限（fixed 不受祖先 overflow 裁切）。
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import type { MenuSpec, MenuSubmenuSpec } from '@md-studio/editor-core'

export interface ContextMenuProps {
  readonly items: readonly MenuSpec[]
  readonly x: number
  readonly y: number
  /** 点了可用项：传 id（父层 resolve 后关菜单）。 */
  readonly onPick: (id: string) => void
  /** Esc / 点菜单外：传 null 关菜单。 */
  readonly onClose: () => void
}

/** 根菜单定位/限高（与 styles.css 的 .context-menu max-height 保持一致）。 */
const MENU_MARGIN = 8
const ROOT_MAX_HEIGHT = 520
const SUBMENU_WIDTH_ESTIMATE = 200

/** 视口内夹取：留边距，不超出。 */
function clampToViewport(left: number, top: number, width: number, height: number) {
  return {
    left: Math.max(MENU_MARGIN, Math.min(left, window.innerWidth - width - MENU_MARGIN)),
    top: Math.max(MENU_MARGIN, Math.min(top, window.innerHeight - height - MENU_MARGIN)),
  }
}

interface SubMenuProps {
  readonly items: readonly MenuSpec[]
  readonly anchor: HTMLElement
  readonly onPick: (id: string) => void
}

/**
 * 子菜单：fixed 定位（默认贴锚点右侧；右侧放不下翻左侧；上下夹取）。
 * 首帧按估算位渲染（visibility:hidden 防闪），量到实际宽高后落位。
 */
function SubMenu({ items, anchor, onPick }: SubMenuProps): ReactElement {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  // R7-6 2.1.1：子菜单里还能有下一级子菜单（右键「格式 → 字体」）——同根菜单的 openSub 机制。
  const [openNested, setOpenNested] = useState<{ id: string; anchor: HTMLElement } | null>(null)
  const findNested = (list: readonly MenuSpec[], id: string): MenuSubmenuSpec | null => {
    for (const spec of list) {
      if (spec.kind === 'submenu') {
        if (spec.id === id) return spec
        const deeper = findNested(spec.items, id)
        if (deeper) return deeper
      }
    }
    return null
  }

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = anchor.getBoundingClientRect()
    const width = el.offsetWidth || SUBMENU_WIDTH_ESTIMATE
    const height = el.offsetHeight
    const desiredLeft = rect.right + 4
    const left =
      desiredLeft + width > window.innerWidth - MENU_MARGIN
        ? Math.max(MENU_MARGIN, rect.left - width - 4)
        : desiredLeft
    setPos(clampToViewport(left, rect.top - 4, width, Math.max(height, 40)))
  }, [anchor])

  const renderItems = (list: readonly MenuSpec[]): ReactElement[] =>
    list.map((spec, index) => {
      if (spec.kind === 'separator') {
        return <div key={`sep-${index}`} className="context-menu__sep" role="separator" />
      }
      if (spec.kind === 'submenu') {
        const expanded = openNested?.id === spec.id
        return (
          <div
            key={spec.id}
            className="context-menu__subwrap"
            onMouseEnter={(event) =>
              setOpenNested({ id: spec.id, anchor: event.currentTarget as HTMLElement })
            }
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={expanded}
              className="context-menu__item"
              data-testid={`context-menu-item-${spec.id}`}
              onClick={(event) => {
                event.stopPropagation()
                setOpenNested({ id: spec.id, anchor: event.currentTarget as HTMLElement })
              }}
            >
              <span className="context-menu__label">{spec.label}</span>
              <span className="context-menu__arrow" aria-hidden="true">›</span>
            </button>
          </div>
        )
      }
      return (
        <button
          key={spec.id}
          type="button"
          role="menuitem"
          disabled={spec.disabled}
          className="context-menu__item"
          data-testid={`context-menu-item-${spec.id}`}
          onMouseEnter={() => setOpenNested(null)}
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
      ref={ref}
      className="context-menu__submenu"
      role="menu"
      data-testid="context-menu-submenu"
      data-cell-edit-keep="1"
      style={
        pos
          ? { left: pos.left, top: pos.top }
          : { left: -9999, top: -9999, visibility: 'hidden' }
      }
      onContextMenu={(event) => event.preventDefault()}
    >
      {renderItems(items)}
      {openNested
        ? (() => {
            const spec = findNested(items, openNested.id)
            return spec ? (
              <SubMenu items={spec.items} anchor={openNested.anchor} onPick={onPick} />
            ) : null
          })()
        : null}
    </div>
  )
}

export function ContextMenu({ items, x, y, onPick, onClose }: ContextMenuProps): ReactElement {
  const rootRef = useRef<HTMLDivElement>(null)
  const [openSub, setOpenSub] = useState<{ id: string; anchor: HTMLElement } | null>(null)
  const [rootPos, setRootPos] = useState<{ left: number; top: number } | null>(null)

  // 首帧按给定点渲染，量到实际高度后把 top 夹回视口（文档底部不再撑出屏外）。
  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el) return
    const height = el.offsetHeight
    const maxTop = Math.max(MENU_MARGIN, window.innerHeight - Math.min(height, ROOT_MAX_HEIGHT) - MENU_MARGIN)
    setRootPos((prev) => {
      const base = prev ?? { left: x, top: y }
      return clampToViewport(base.left, Math.min(base.top, maxTop), el.offsetWidth || 220, height)
    })
  }, [x, y])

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

  const left = rootPos?.left ?? x
  const top = rootPos?.top ?? y

  const renderItems = (list: readonly MenuSpec[]): ReactElement[] =>
    list.map((spec, index) => {
      if (spec.kind === 'separator') {
        return <div key={`sep-${index}`} className="context-menu__sep" role="separator" />
      }
      if (spec.kind === 'submenu') {
        const expanded = openSub?.id === spec.id
        return (
          <div
            key={spec.id}
            className="context-menu__subwrap"
            onMouseEnter={(event) =>
              setOpenSub({ id: spec.id, anchor: event.currentTarget as HTMLElement })
            }
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={expanded}
              className="context-menu__item"
              data-testid={`context-menu-item-${spec.id}`}
              onClick={(event) =>
                setOpenSub({ id: spec.id, anchor: event.currentTarget as HTMLElement })
              }
            >
              <span className="context-menu__label">{spec.label}</span>
              <span className="context-menu__arrow" aria-hidden="true">›</span>
            </button>
          </div>
        )
      }
      return (
        <button
          key={spec.id}
          type="button"
          role="menuitem"
          disabled={spec.disabled}
          className="context-menu__item"
          data-testid={`context-menu-item-${spec.id}`}
          onMouseEnter={() => setOpenSub(null)}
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
      data-cell-edit-keep="1"
      style={{ left, top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {renderItems(items)}
      {openSub
        ? (() => {
            const spec = findSub(items, openSub.id)
            return spec ? (
              <SubMenu items={spec.items} anchor={openSub.anchor} onPick={onPick} />
            ) : null
          })()
        : null}
    </div>
  )
}

function findSub(list: readonly MenuSpec[], id: string): Extract<MenuSpec, { kind: 'submenu' }> | null {
  for (const spec of list) {
    if (spec.kind === 'submenu' && spec.id === id) return spec
  }
  return null
}
