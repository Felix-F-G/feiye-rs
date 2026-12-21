/**
 * Ctrl+P 快速打开面板（M1-233）。
 *
 * 结构照 `close-confirm/CloseConfirmDialog.tsx` 的模态基座：一层遮罩 + 一块自绘面板、
 * 键位处理在本组件内、关闭交给调用方（App）决定焦点归宿。区别只有一条——本面板是
 * 输入驱动的列表，默认焦点在输入框而不是按钮。
 *
 * 数据面全部由 props 给：工作区候选（文件树摊平后的清单）、最近打开（设置里的路径表）、
 * 扫描是否被截断。面板自己不读盘、不写盘、不新建文件，回车只是把路径交回 App 的既有
 * 打开链路——「面板只是导航」这条边界就在这里。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { normalizeRecentFiles } from '@md-studio/host'

import { fileNameOf, searchQuickOpen, type QuickOpenFile, type QuickOpenMatch } from './filter'

export interface QuickOpenPanelProps {
  /** 当前工作区文件（`flattenWorkspaceFiles` 的结果）；空数组＝没有可搜的文件。 */
  readonly files: readonly QuickOpenFile[]
  /** 设置里的最近打开路径（新→旧）；上限与去重交给 host 的 `normalizeRecentFiles`。 */
  readonly recentFiles: readonly string[]
  /** 是否打开了工作区——只用于空态文案说人话（空文件夹 ≠ 没开文件夹）。 */
  readonly workspaceOpen: boolean
  /** 工作区扫描被截断：面板内提示列表不全（只提示，不阻断）。 */
  readonly truncated: boolean
  readonly onOpen: (path: string) => void
  readonly onClose: () => void
}

/** 最近打开条目：直接复用 host 的归一化（去重、上限 10、新→旧），不另造上限。 */
function recentMatches(recentFiles: readonly string[]): QuickOpenMatch[] {
  return normalizeRecentFiles(recentFiles).map((path) => ({
    file: { path, name: fileNameOf(path), searchText: path.replace(/\\/g, '/') },
    score: 0,
  }))
}

function emptyTextOf(query: string, workspaceOpen: boolean): string {
  if (query !== '') return `没有匹配「${query}」的文件`
  return workspaceOpen
    ? '还没有最近打开的文件——直接键入文件名即可搜索当前工作区'
    : '还没有打开文件夹：先打开一个工作区，再按 Ctrl+P 搜索文件'
}

export function QuickOpenPanel(props: QuickOpenPanelProps): React.JSX.Element {
  const { files, recentFiles, workspaceOpen, truncated, onOpen, onClose } = props
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const trimmed = query.trim()
  const recentItems = useMemo(() => recentMatches(recentFiles), [recentFiles])
  /**
   * 打字时也搜最近打开：工作区没开（或文件被移走）时，最近打开往往是唯一还能到达的
   * 入口，只搜文件树会让这些路径在键盘上彻底失踪。工作区里已有的路径不重复列——
   * 同一条路径出现两次，键盘选中哪一条都像 bug。
   */
  const candidates = useMemo(() => {
    const seen = new Set(files.map((file) => file.path.toLowerCase()))
    const extras = recentItems
      .map((match) => match.file)
      .filter((file) => !seen.has(file.path.toLowerCase()))
    return [...files, ...extras]
  }, [files, recentItems])
  const matches = useMemo(() => searchQuickOpen(candidates, query), [candidates, query])
  const items = useMemo(
    () => (trimmed === '' ? recentItems : matches),
    [trimmed, recentItems, matches],
  )

  // 开面板焦点落输入框：Ctrl+P 之后的第一件事是打字，不是 Tab。
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // Esc 挂在窗口级（照 `close-confirm/CloseConfirmDialog.tsx` 的模态基座）：Tab 离开
  // 输入框、或焦点落在面板空白处之后，键盘仍要能关掉面板。只认这一个键——↑↓ 与回车
  // 仍由输入框那支处理。IME 组合态的 Esc 是取消候选，不当作关闭。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  // 查询一变，选中项回第一条。否则「高亮在第 3 条、回车打开的是另一条」这种错位
  // 在过滤后立刻出现，键盘用户会以为是面板自己乱跳。
  useEffect(() => {
    setSelected(0)
  }, [query])

  // 键盘移动后把选中行留在视口内：列表可能比面板高，↓ 到底不许走到看不见的地方。
  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-selected="true"]')
    active?.scrollIntoView?.({ block: 'nearest' })
  }, [selected, items])

  const selectedItem = items[selected] ?? null

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (items.length === 0) return
      setSelected((current) =>
        event.key === 'ArrowDown'
          ? Math.min(items.length - 1, current + 1)
          : Math.max(0, current - 1),
      )
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (selectedItem !== null) onOpen(selectedItem.file.path)
    }
  }

  return (
    <div
      className="quick-open-scrim"
      data-testid="quick-open-scrim"
      onMouseDown={(event) => {
        // 点遮罩＝放弃这次导航（不动任何文件）；点面板内部不关。
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="quick-open"
        data-testid="quick-open"
        role="dialog"
        aria-modal="true"
        aria-label="快速打开文件"
      >
        <input
          ref={inputRef}
          type="text"
          className="quick-open__input"
          data-testid="quick-open-input"
          role="combobox"
          aria-expanded="true"
          // 列表只在有条目时渲染；零结果时不设指向，免得指一个不存在的 id。
          aria-controls={items.length > 0 ? 'quick-open-list' : undefined}
          aria-autocomplete="list"
          aria-activedescendant={
            selectedItem === null ? undefined : `quick-open-option-${selected}`
          }
          placeholder="输入文件名搜索当前工作区（↑↓ 选择，回车打开，Esc 关闭）"
          spellCheck={false}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={handleKeyDown}
        />
        {truncated ? (
          <p className="quick-open__note" data-testid="quick-open-truncated" role="status">
            工作区文件太多，列表不全——只搜索了扫描到的这一批
          </p>
        ) : null}
        {items.length > 0 ? (
          <ul
            ref={listRef}
            id="quick-open-list"
            className="quick-open__list"
            data-testid="quick-open-list"
            role="listbox"
            aria-label="文件"
          >
            {items.map((item, index) => (
              <li
                key={`${item.file.path}\u0000${index}`}
                id={`quick-open-option-${index}`}
                className={
                  index === selected
                    ? 'quick-open__item quick-open__item--active'
                    : 'quick-open__item'
                }
                data-testid="quick-open-item"
                data-selected={index === selected ? 'true' : 'false'}
                data-path={item.file.path}
                role="option"
                aria-selected={index === selected}
                // mousedown 而不是 click：先于输入框失焦，选中项与「打开的这一条」永远一致。
                onMouseDown={(event) => {
                  event.preventDefault()
                  onOpen(item.file.path)
                }}
                onMouseMove={() => setSelected(index)}
              >
                <span className="quick-open__name">{item.file.name}</span>
                <span className="quick-open__path">{item.file.searchText}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="quick-open__empty" data-testid="quick-open-empty">
            {emptyTextOf(trimmed, workspaceOpen)}
          </p>
        )}
      </div>
    </div>
  )
}
