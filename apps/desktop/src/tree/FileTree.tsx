/**
 * 文件树（M1-190，父票 M1-186）。纯渲染＋键盘导航，编排全在 `App.tsx`：
 * 这里只把「用户点了什么」报上去，不自己发通道调用、不自己判规则。
 *
 * 结构口径（票面补遗 §1，Designer spec §8）：
 * - 根 `<ul role="tree" tabIndex={-1} aria-label="文件">`，键盘监听挂这一层——**不挂
 *   document**，编辑器里按 Delete 不得删文件；
 * - 行＝`<li role="none">` 套 `.tree__row`，行内是 `role="treeitem"` 的按钮，
 *   `aria-level` 从 1 起、目录带 `aria-expanded`、当前打开文件带 `aria-current`；
 * - roving tabindex：任意时刻恰一行 `tabindex="0"`（`focusPath` 那一行，空树时为
 *   容器本身），DOM focus 即选中，不设第二层 selected；
 * - 空目录展开态渲染一行 muted「空文件夹」（非按钮、不进 Tab 序）。
 */

import { useEffect, useRef } from 'react'
import type { WorkspaceEntry } from '@md-studio/host'

import { isUnderPath, visibleRows } from './tree-crud'

/** 就地输入状态（新建文件夹命名／重命名共用）。App 持有，行只渲染。 */
export interface TreeInlineEdit {
  readonly path: string
  readonly value: string
  readonly busy: boolean
  readonly error: string | null
  /** 开始编辑的序号：只有它变才重设选区（打字不把光标抢回开头）。 */
  readonly seq: number
  readonly start: number
  readonly end: number
}

export interface FileTreeProps {
  readonly entries: readonly WorkspaceEntry[]
  readonly expanded: ReadonlySet<string>
  /** 当前打开文件的 `pathHint`（`aria-current` 用），无则 null。 */
  readonly activePath: string | null
  /** roving tabindex 落在哪一行。 */
  readonly focusPath: string | null
  /** 递增即「请把 DOM 焦点挪到 `focusPath`」（导航、操作后归还焦点用）。 */
  readonly focusSeq: number
  readonly edit: TreeInlineEdit | null
  readonly onToggle: (path: string) => void
  readonly onOpen: (entry: WorkspaceEntry) => void
  readonly onFocusRow: (path: string) => void
  readonly onRequestFocus: (path: string) => void
  readonly onEditInput: (value: string) => void
  /** 提交就地输入；`next`/`prev` 表示提交后按 Tab 方向前移（§3.5），Enter／失焦不带头。 */
  readonly onEditSubmit: (direction?: 'next' | 'prev') => void
  readonly onEditCancel: () => void
  readonly onContextMenu: (entry: WorkspaceEntry | null, x: number, y: number) => void
  readonly onRenameRequest: (entry: WorkspaceEntry) => void
  readonly onDeleteRequest: (entry: WorkspaceEntry) => void
  readonly depth?: number
}

export function FileTree(props: FileTreeProps): React.JSX.Element {
  const {
    entries,
    expanded,
    activePath,
    focusPath,
    focusSeq,
    edit,
    depth = 0,
    onToggle,
    onOpen,
    onFocusRow,
    onRequestFocus,
    onEditInput,
    onEditSubmit,
    onEditCancel,
    onContextMenu,
    onRenameRequest,
    onDeleteRequest,
  } = props

  const listRef = useRef<HTMLUListElement | null>(null)
  const rows = visibleRows(entries, expanded)

  // Tab 停靠点（spec §6.1 §6.2／M1-200 ①⑦）：全树恰一行 tabIndex=0。已设焦点行不可见
  // （父目录收起、行被删、外部删除）时回落「当前打开文件行 → 第一个可见行」，否则键盘
  // 会卡在树外。只算一次、下传给嵌套层，保证各层口径一致。
  const resolvedFocusPath =
    depth !== 0
      ? focusPath
      : focusPath !== null && rows.some((row) => row.path === focusPath)
        ? focusPath
        : activePath !== null && rows.some((row) => row.path === activePath)
          ? activePath
          : (rows[0]?.path ?? null)

  /** 行节点（按钮或就地输入框）：焦点搬迁与菜单定位都靠它。 */
  const rowElement = (path: string | null): HTMLElement | null => {
    const list = listRef.current
    if (!list || path === null) return null
    for (const node of list.querySelectorAll<HTMLElement>('[data-path]')) {
      if (node.dataset.path === path) return node
    }
    return null
  }

  // 焦点搬迁：只在 App 明确要求时做（`focusSeq` 变化），否则用户点到别处会被抢回来。
  useEffect(() => {
    if (depth !== 0 || focusSeq === 0) return
    const target = rowElement(resolvedFocusPath)
    if (target !== null) target.focus()
    else listRef.current?.focus()
    // rowElement 是本次渲染的闭包，依赖里只放触发条件（本仓未启用 react-hooks 规则，
    // 不写 eslint-disable——指向未注册的规则会让 lint 直接报错）
  }, [depth, focusSeq, resolvedFocusPath])

  // 就地输入开张：聚焦并设初值选区（文件选主名、目录全选）
  const editSeq = edit?.seq ?? 0
  const editPath = edit?.path ?? null
  useEffect(() => {
    if (depth !== 0 || editSeq === 0) return
    const list = listRef.current
    if (!list) return
    const input = list.querySelector<HTMLInputElement>('input[data-path]')
    if (!input) return
    input.focus()
    input.setSelectionRange(props.edit?.start ?? 0, props.edit?.end ?? input.value.length)
  }, [depth, editSeq, editPath])

  // 键盘动作的目标只看 `focusPath`（用户实际停靠在哪一行）；`resolvedFocusPath` 的回落
  // 只用来补 Tab 停靠点，不许当成「用户已选中这一行」——否则 F2／Delete 会打到用户没选的行上。
  const indexOfFocus = rows.findIndex((row) => row.path === focusPath)
  const current = indexOfFocus >= 0 ? rows[indexOfFocus] : null

  const moveTo = (index: number): void => {
    if (rows.length === 0) return
    const clamped = Math.min(rows.length - 1, Math.max(0, index))
    onRequestFocus(rows[clamped].path)
  }

  const parentOf = (entry: WorkspaceEntry): WorkspaceEntry | null => {
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      const candidate = rows[index]
      if (isUnderPath(entry.path, candidate.path, 'directory') && candidate.path !== entry.path) {
        return candidate
      }
    }
    return null
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLUListElement>): void => {
    if (depth !== 0) return
    // 就地输入自己处理键，不要被树的导航抢先
    if ((event.target as HTMLElement).tagName === 'INPUT') return

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        moveTo(indexOfFocus < 0 ? 0 : indexOfFocus + 1)
        return
      case 'ArrowUp':
        event.preventDefault()
        moveTo(indexOfFocus < 0 ? 0 : indexOfFocus - 1)
        return
      case 'ArrowRight': {
        if (!current) return
        event.preventDefault()
        if (current.kind !== 'directory') return
        if (!expanded.has(current.path)) {
          onToggle(current.path)
          return
        }
        // 已展开：进第一个子行（只在它确实是子行时动）
        const next = rows[indexOfFocus + 1]
        if (next && isUnderPath(next.path, current.path, 'directory')) onRequestFocus(next.path)
        return
      }
      case 'ArrowLeft': {
        if (!current) return
        event.preventDefault()
        if (current.kind === 'directory' && expanded.has(current.path)) {
          onToggle(current.path)
          return
        }
        const parent = parentOf(current)
        if (parent) onRequestFocus(parent.path)
        return
      }
      case 'Home':
        event.preventDefault()
        moveTo(0)
        return
      case 'End':
        event.preventDefault()
        moveTo(rows.length - 1)
        return
      case 'Enter':
      case ' ': {
        if (!current) return
        event.preventDefault()
        if (current.kind === 'directory') onToggle(current.path)
        else onOpen(current)
        return
      }
      case 'F2': {
        if (!current) return
        event.preventDefault()
        onRenameRequest(current)
        return
      }
      case 'Delete': {
        if (!current) return
        event.preventDefault()
        onDeleteRequest(current)
        return
      }
      case 'ContextMenu':
      case 'F10': {
        if (!current) return
        if (event.key === 'F10' && !event.shiftKey) return
        event.preventDefault()
        const rect = rowElement(current.path)?.getBoundingClientRect()
        onContextMenu(current, rect?.left ?? 0, rect?.bottom ?? 0)
        return
      }
      default:
        return
    }
  }

  const renderRow = (entry: WorkspaceEntry, level: number): React.JSX.Element => {
    const isDir = entry.kind === 'directory'
    const isOpen = isDir && expanded.has(entry.path)
    const isActive = !isDir && activePath !== null && activePath === entry.path
    const inline = edit !== null && edit.path === entry.path ? edit : null
    return (
      <li className="tree__node" role="none" key={entry.path}>
        <div className="tree__row">
          {inline !== null ? (
            <span className="tree__item tree__item--input">
              <span className="tree__arrow" aria-hidden="true">
                {isDir ? '▾' : '·'}
              </span>
              <input
                className="tree__input"
                data-testid="tree-rename-input"
                data-path={entry.path}
                data-kind={entry.kind}
                type="text"
                value={inline.value}
                readOnly={inline.busy}
                aria-busy={inline.busy ? 'true' : undefined}
                aria-label={isDir ? '文件夹名' : '文件名'}
                onChange={(event) => onEditInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    if (!inline.busy) onEditSubmit()
                    return
                  }
                  if (event.key === 'Tab') {
                    // 提交后按方向前移（§3.5）：吞掉原生跳焦，由 App 决定落点；
                    // 提交在途只读，既不提交也不吞键
                    if (inline.busy) return
                    event.preventDefault()
                    onEditSubmit(event.shiftKey ? 'prev' : 'next')
                    return
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    onEditCancel()
                  }
                }}
                onBlur={() => {
                  if (!inline.busy) onEditSubmit()
                }}
              />
            </span>
          ) : (
            <button
              type="button"
              className={
                isDir ? 'tree__item tree__item--dir' : 'tree__item tree__item--file'
              }
              role="treeitem"
              aria-level={level}
              aria-expanded={isDir ? isOpen : undefined}
              aria-current={isActive ? 'true' : undefined}
              aria-selected={resolvedFocusPath === entry.path ? 'true' : undefined}
              tabIndex={resolvedFocusPath === entry.path ? 0 : -1}
              title={entry.path}
              data-path={entry.path}
              data-kind={entry.kind}
              onFocus={() => onFocusRow(entry.path)}
              onClick={() => (isDir ? onToggle(entry.path) : onOpen(entry))}
              onContextMenu={(event) => {
                event.preventDefault()
                onFocusRow(entry.path)
                onContextMenu(entry, event.clientX, event.clientY)
              }}
            >
              <span className="tree__arrow" aria-hidden="true">
                {isDir ? (isOpen ? '▾' : '▸') : '·'}
              </span>
              <span className="tree__name">{entry.name}</span>
            </button>
          )}
        </div>
        {inline !== null && inline.error !== null ? (
          <p className="tree__error" data-testid="tree-rename-error" role="alert">
            {inline.error}
          </p>
        ) : null}
        {isDir && isOpen ? (
          <FileTree
            {...props}
            entries={entry.children ?? []}
            depth={depth + 1}
            focusPath={resolvedFocusPath}
          />
        ) : null}
      </li>
    )
  }

  const list = entries.map((entry) => renderRow(entry, depth + 1))

  if (depth !== 0) {
    return (
      <ul className="tree tree--nested" role="group">
        {list}
        {entries.length === 0 ? (
          <li className="tree__node tree__node--empty" role="none">
            <div className="tree__row">
              <span className="tree__empty">空文件夹</span>
            </div>
          </li>
        ) : null}
      </ul>
    )
  }

  return (
    <ul
      className="tree"
      role="tree"
      aria-label="文件"
      tabIndex={-1}
      ref={listRef}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => {
        // 树的空白处：只开「新建」两项（节点上的右键已被行自己吞掉）
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onContextMenu(null, event.clientX, event.clientY)
      }}
    >
      {list}
    </ul>
  )
}
