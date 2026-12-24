/**
 * R4-16（P4）：Ctrl+Shift+P 命令面板（原 Ctrl+K 与 format.link 链接快捷键冲突，R3-7 改键）。
 *
 * 数据与顶栏应用菜单同源：直接消费 `shared/app-menu.ts` 的 `createAppMenuModel(state)`
 * （不复制第二张命令表/快捷键表）。分组/顺序/文案/快捷键/勾选态/最近打开/禁用项全部来自
 * 模型；本组件只做「过滤 + 键盘走位 + 执行转发」。
 *
 * 执行统一走 `onInvoke({ id, path? })`（App 的 `handleAppMenuInvoke`，与 AppMenuBar 同一条
 * 分派表）；普通命令/最近打开执行后 `onClose()`（App 关闭并 `restoreEditorFocus`），勾选态
 * （`menuitemcheckbox`）执行后保持面板打开（App 状态回流 → `aria-checked` 更新）。
 * 快捷键提示用 `displayAccelerator`（本平台修饰键名，与 AppMenuBar 同一实现）。
 * 开关与全局监听在 App 层（Ctrl+Shift+P / mac Cmd+Shift+P，capture）；本组件只受 `open` 控制。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

import { currentKeymapPlatform } from '@md-studio/editor-core'

import { displayAccelerator, type AppMenuInvokeRequest } from './AppMenuBar'
import {
  createAppMenuModel,
  type AppMenuGroup,
  type AppMenuState,
} from './shared/app-menu'

/** 最近打开分组的显示名（与 `file.recent` 子菜单同源；放最前，同原型 P4）。 */
export const PALETTE_RECENT_GROUP = '文件 · 最近打开'

export interface PaletteEntry {
  readonly kind: 'command' | 'checkbox' | 'recent'
  /** 命令 id；recent 项固定 `'recent.open'`（执行时带 `path`）。 */
  readonly id: string
  readonly label: string
  /** 分组显示名（过滤时参与匹配；渲染时按此连续分组）。 */
  readonly group: string
  readonly path?: string
  /** 本平台显示用快捷键（已转 Ctrl/Cmd）。 */
  readonly accelerator?: string
  readonly disabled: boolean
  readonly checked?: boolean
}

export interface PaletteGroup {
  readonly label: string
  readonly entries: readonly PaletteEntry[]
}

/** 一条命令的过滤文本（label / 分组 / id / 快捷键；小写）。 */
function haystack(entry: PaletteEntry): string {
  return [entry.label, entry.group, entry.id, entry.accelerator ?? ''].join(' ').toLowerCase()
}

/**
 * 模型 → 扁平可显示条目（顺序＝渲染顺序）：
 * 1) 最近打开（`file.recent` 子菜单的 recent 子项；空列表无）+ `recent.clear` 命令；
 * 2) 文件/编辑/视图/帮助各组命令与勾选项（跳过 separator 与 submenu 本体）。
 * 最近打开排最前（同原型 P4「没打字时先列最近」口径）；禁用项保留但不可选/不可执行。
 */
export function flattenPaletteEntries(
  model: readonly AppMenuGroup[],
  platform: Parameters<typeof displayAccelerator>[1] = currentKeymapPlatform(),
): readonly PaletteEntry[] {
  // 最近打开（`file.recent` 子菜单子项 + 清空最近打开）单独先收集、排最前（同原型 P4）；
  // 再按模型组顺序收集其余命令/勾选项（跳过 separator 与 submenu 本体）。
  const recentEntries: PaletteEntry[] = []
  const entries: PaletteEntry[] = []
  for (const group of model) {
    for (const entry of group.entries) {
      if (entry.kind === 'separator') continue
      if (entry.kind === 'submenu') {
        for (const child of entry.children) {
          if (child.kind === 'separator') continue
          if (child.kind === 'recent') {
            recentEntries.push({
              kind: 'recent',
              id: 'recent.open',
              label: child.label,
              group: PALETTE_RECENT_GROUP,
              path: child.path,
              disabled: false,
            })
          } else if (child.kind === 'command') {
            recentEntries.push({
              kind: 'command',
              id: child.id,
              label: child.label,
              group: PALETTE_RECENT_GROUP,
              ...(child.accelerator ? { accelerator: displayAccelerator(child.accelerator, platform) } : {}),
              disabled: child.enabled === false,
            })
          }
        }
        continue
      }
      if (entry.kind === 'checkbox') {
        entries.push({
          kind: 'checkbox',
          id: entry.id,
          label: entry.label,
          group: group.label,
          ...(entry.accelerator ? { accelerator: displayAccelerator(entry.accelerator, platform) } : {}),
          disabled: false,
          checked: entry.checked,
        })
        continue
      }
      entries.push({
        kind: 'command',
        id: entry.id,
        label: entry.label,
        group: group.label,
        ...(entry.accelerator ? { accelerator: displayAccelerator(entry.accelerator, platform) } : {}),
        disabled: entry.enabled === false,
      })
    }
  }
  return [...recentEntries, ...entries]
}

/**
 * 过滤：空查询返回全部条目；非空按 label/分组/id/快捷键/最近路径（小写）子串匹配。
 * 不改变相对顺序（调用方据此保留分组结构）。
 */
export function filterPaletteEntries(
  entries: readonly PaletteEntry[],
  query: string,
): readonly PaletteEntry[] {
  const q = query.trim().toLowerCase()
  if (q === '') return entries
  return entries.filter((entry) => {
    const text = haystack(entry) + (entry.path ? ` ${entry.path.toLowerCase()}` : '')
    return text.includes(q)
  })
}

/** 连续同组条目 → 分组结构（过滤后仍保留分组；空组不出现）。 */
export function groupPaletteEntries(entries: readonly PaletteEntry[]): readonly PaletteGroup[] {
  const groups: { label: string; entries: PaletteEntry[] }[] = []
  for (const entry of entries) {
    const last = groups.at(-1)
    if (last && last.label === entry.group) last.entries.push(entry)
    else groups.push({ label: entry.group, entries: [entry] })
  }
  return groups
}

/** 纯算术：循环走位（`count === 0` 返回 -1）；`delta` 为 ±1。 */
export function nextPaletteIndex(current: number, delta: number, count: number): number {
  if (count <= 0) return -1
  return (((current + delta) % count) + count) % count
}

/**
 * 跳过禁用项的下一个可选项（↑/↓ 循环；全部禁用时停在原处）。
 * `delta`：+1 向下 / -1 向上。
 */
export function nextEnabledIndex(
  entries: readonly { readonly disabled: boolean }[],
  current: number,
  delta: 1 | -1,
): number {
  const count = entries.length
  if (count === 0) return -1
  let index = current
  for (let step = 0; step < count; step += 1) {
    index = nextPaletteIndex(index, delta, count)
    if (entries[index]?.disabled !== true) return index
  }
  return current
}

/** Home/End：首个/末个可选项（全禁用返回 -1）。 */
export function edgeEnabledIndex(
  entries: readonly { readonly disabled: boolean }[],
  edge: 'first' | 'last',
): number {
  if (entries.length === 0) return -1
  const indexes = entries.map((_, index) => index)
  if (edge === 'last') indexes.reverse()
  return indexes.find((index) => entries[index]?.disabled !== true) ?? -1
}

/**
 * 纯函数：这次 keydown 是不是「打开/关闭命令面板」的快捷键（Windows/Linux Ctrl+Shift+P；mac Cmd+Shift+P；
 * 无 shift/alt；忽略其它键）。App 的全局捕获监听与单测共用这一条判据。
 */
export function isPaletteShortcut(
  event: {
    readonly key: string
    readonly ctrlKey: boolean
    readonly metaKey: boolean
    readonly shiftKey: boolean
    readonly altKey: boolean
  },
  platform: Parameters<typeof displayAccelerator>[1] = currentKeymapPlatform(),
): boolean {
  if (event.key.toLowerCase() !== 'p' || !event.shiftKey || event.altKey) return false
  return platform === 'mac' ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

/** 本平台快捷键提示（Windows/Linux `Ctrl+Shift+P`；mac `Cmd+Shift+P`）。 */
export function paletteShortcutLabel(
  platform: Parameters<typeof displayAccelerator>[1] = currentKeymapPlatform(),
): string {
  return platform === 'mac' ? 'Cmd+Shift+P' : 'Ctrl+Shift+P'
}

export interface CommandPaletteProps {
  readonly open: boolean
  readonly state: AppMenuState
  readonly onInvoke: (request: AppMenuInvokeRequest) => void
  /** 关闭（Esc/Tab/点 scrim/执行普通命令或最近打开）；App 负责置 open=false 并还焦点编辑器。 */
  readonly onClose: () => void
}

export function CommandPalette({
  open,
  state,
  onInvoke,
  onClose,
}: CommandPaletteProps): React.JSX.Element | null {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const platform = state.keymapPlatform ?? currentKeymapPlatform()
  const shortcut = paletteShortcutLabel(platform)

  const allEntries = useMemo(() => flattenPaletteEntries(createAppMenuModel(state), platform), [state, platform])
  const entries = useMemo(() => filterPaletteEntries(allEntries, query), [allEntries, query])
  const groups = useMemo(() => groupPaletteEntries(entries), [entries])
  const activeRef = useRef(active)
  activeRef.current = active

  // 打开：清空查询/回到首项并聚焦输入框（每次打开都是干净的一轮）。
  // 依赖只有 open：面板开着时状态回流（勾选切换 → allEntries 变）不得把查询/选中重置。
  const allEntriesRef = useRef(allEntries)
  allEntriesRef.current = allEntries
  useEffect(() => {
    if (!open) return
    setQuery('')
    // 首项若被禁用（如空最近列表里的「清空最近打开」）则落到首个可选项
    setActive(edgeEnabledIndex(allEntriesRef.current, 'first'))
    inputRef.current?.focus()
  }, [open])

  // 打开态：Esc / Tab 关闭（窗口捕获，焦点不在输入框时也生效）；Ctrl+Shift+P 由 App 层全局处理
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose])

  // 条目变化（查询/状态回流）后：原选中项仍在且可用则保留，否则落到首个可选项
  useEffect(() => {
    setActive((prev) => {
      if (entries.length === 0) return -1
      if (prev >= 0 && entries[prev] !== undefined && entries[prev]?.disabled !== true) return prev
      return edgeEnabledIndex(entries, 'first')
    })
  }, [entries])

  // 选中项滚入可视区（jsdom 无 scrollIntoView 时安全跳过）
  useEffect(() => {
    if (!open) return
    const list = listRef.current
    const item = list?.querySelectorAll<HTMLElement>('.palette__item')[active]
    item?.scrollIntoView?.({ block: 'nearest' })
  }, [open, active, query])

  const runEntry = useCallback(
    (entry: PaletteEntry | undefined): void => {
      if (!entry || entry.disabled) return
      if (entry.kind === 'recent') {
        onInvoke({ id: 'recent.open', path: entry.path })
        onClose()
        return
      }
      onInvoke({ id: entry.id })
      // 勾选态：保持面板打开（App 状态回流更新 aria-checked）；普通命令：关闭并还焦点
      if (entry.kind !== 'checkbox') onClose()
    },
    [onInvoke, onClose],
  )

  const move = useCallback(
    (delta: 1 | -1): void => {
      const next = nextEnabledIndex(entries, activeRef.current, delta)
      if (next >= 0) setActive(next)
    },
    [entries],
  )

  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        move(1)
        return
      case 'ArrowUp':
        event.preventDefault()
        move(-1)
        return
      case 'Home': {
        event.preventDefault()
        const first = edgeEnabledIndex(entries, 'first')
        if (first >= 0) setActive(first)
        return
      }
      case 'End': {
        event.preventDefault()
        const last = edgeEnabledIndex(entries, 'last')
        if (last >= 0) setActive(last)
        return
      }
      case 'Enter':
        event.preventDefault()
        runEntry(entries[activeRef.current])
        return
      default:
        return
    }
  }

  if (!open) return null

  let flatIndex = -1
  return (
    <div
      className="palette-scrim palette-scrim--open"
      data-testid="command-palette"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
        data-testid="command-palette-panel"
      >
        <div className="palette__input-wrap">
          <input
            ref={inputRef}
            className="palette__input"
            data-testid="command-palette-input"
            type="text"
            value={query}
            placeholder="输入命令或文件名…"
            aria-label="搜索命令"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              const value = event.target.value
              setQuery(value)
              setActive(edgeEnabledIndex(filterPaletteEntries(allEntries, value), 'first'))
            }}
            onKeyDown={onInputKeyDown}
          />
          <span className="palette__hint" aria-hidden="true">
            {shortcut}
          </span>
        </div>
        <div className="palette__list" role="listbox" aria-label="命令" ref={listRef} data-testid="command-palette-list">
          {groups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label} data-testid="palette-group">
              <div className="palette__group-label">{group.label}</div>
              {group.entries.map((entry) => {
                flatIndex += 1
                const index = flatIndex
                const isActive = index === active
                const isCheck = entry.kind === 'checkbox'
                const key = `${entry.kind}:${entry.id}:${entry.path ?? ''}:${index}`
                return (
                  <button
                    key={key}
                    type="button"
                    role={isCheck ? 'menuitemcheckbox' : 'menuitem'}
                    aria-checked={isCheck ? entry.checked === true : undefined}
                    className={isActive ? 'palette__item palette__item--active' : 'palette__item'}
                    data-testid={
                      entry.kind === 'recent' ? 'palette-item-recent' : `palette-item-${entry.id}`
                    }
                    data-id={entry.id}
                    data-path={entry.path}
                    data-kind={entry.kind}
                    title={entry.accelerator ? `${entry.label}（${entry.accelerator}）` : entry.label}
                    disabled={entry.disabled}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => runEntry(entry)}
                  >
                    <span className="palette__label">{entry.label}</span>
                    {entry.accelerator ? (
                      <span className="palette__accel">{entry.accelerator}</span>
                    ) : null}
                    {isCheck ? (
                      <span className="palette__check" aria-hidden="true">
                        {entry.checked ? '✓' : ''}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          ))}
          {entries.length === 0 ? (
            <div className="palette__empty" data-testid="palette-empty">
              没有匹配「{query.trim()}」的命令
            </div>
          ) : null}
        </div>
        <div className="palette__foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> 选择
          </span>
          <span>
            <kbd>Enter</kbd> 执行
          </span>
          <span>
            <kbd>Esc</kbd> 关闭
          </span>
          <span className="palette__foot-hint">Ctrl+Shift+P 命令面板</span>
        </div>
      </div>
    </div>
  )
}
