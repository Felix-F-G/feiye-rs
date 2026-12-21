/**
 * 大纲侧栏（M0-6）。
 *
 * 纯展示：树从 `outline-model.ts` 来，当前标题由 App 用光标 offset 算好。
 * 不在这里算 id、不碰 CodeMirror——点击只把 `entry.from` 交回给 App（`goToBlock`）。
 *
 * 多标签安全：React `key` 与 `data-outline-key` 都用 `entry.key`（`tabId:id`），
 * 不用 `id`——两个标签各有一个 `# A` 时 id 都是 `a`。
 *
 * M0-36：整树 `memo`。App 每次键入/光标移动都会 setState 重跑整棵 App，五个 prop
 * （`view` 引用走防抖 state、`currentKey` 是值比较的字符串、`onSelect` 是空依赖
 * useCallback、`onCollapseSidebar` 同样是空依赖 useCallback〔M1-192〕、`hasDocument`
 * 是布尔）在同标题内键入期间全部不变，memo 让 2500 项的大纲子树整块跳过，React 只剩
 * App 自身的浅层 diff。
 *
 * M1-192：标题行右侧常驻收起钮（侧栏快捷键的鼠标等价物，spec v3 §4.2）。三条硬约束——
 * ① 空态（没有打开的文档）也必须在场，否则先关文档就再也叫不回那块宽度；
 * ② `aria-label` 与 `title` 与键盘处理器文案逐字同源（「隐藏侧栏（Ctrl+Shift+L）」）；
 *    m1-294 起两列都是 L（win `Ctrl+Shift+L`、mac `Cmd+Shift+L`），文案统一由
 *    `services/key-hints.ts` 按平台给；
 * ③ 图标 16px 双 chevron，`aria-hidden`＋`focusable="false"`，不抢焦点、不重复念读。
 */
import { memo } from 'react'

import { collapseSidebarLabel } from '@renderer/services/key-hints'
import type { OutlineEntry, OutlineView } from './outline-model'

export interface OutlinePanelProps {
  /** 有激活标签才为 true；false 时显示「没有打开的文档」。 */
  readonly hasDocument: boolean
  readonly view: OutlineView
  readonly currentKey: string | null
  readonly onSelect: (entry: OutlineEntry) => void
  /** 收起侧栏（M1-192）。App 侧必须用空依赖 `useCallback` 传稳定引用。 */
  readonly onCollapseSidebar: () => void
}

interface OutlineItemProps {
  readonly entry: OutlineEntry
  readonly currentKey: string | null
  readonly onSelect: (entry: OutlineEntry) => void
}

function OutlineItem(props: OutlineItemProps): React.JSX.Element {
  const { entry, currentKey, onSelect } = props
  const current = entry.key === currentKey
  return (
    <li className="outline__node" role="none">
      <button
        type="button"
        role="treeitem"
        aria-current={current ? 'location' : undefined}
        aria-level={entry.level}
        aria-selected={current}
        className={current ? 'outline__item outline__item--current' : 'outline__item'}
        data-outline-key={entry.key}
        data-outline-id={entry.id}
        data-outline-from={entry.from}
        data-outline-level={entry.level}
        style={{ paddingLeft: `${8 + entry.depth * 12}px` }}
        title={entry.text}
        onClick={() => onSelect(entry)}
      >
        {entry.text}
      </button>
      {entry.children.length > 0 ? (
        <ul className="outline__tree" role="group">
          {entry.children.map((child) => (
            <OutlineItem key={child.key} entry={child} currentKey={currentKey} onSelect={onSelect} />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

export const OutlinePanel = memo(function OutlinePanel(
  props: OutlinePanelProps,
): React.JSX.Element {
  const { hasDocument, view, currentKey, onSelect, onCollapseSidebar } = props

  return (
    <section className="outline" aria-label="大纲" data-testid="outline">
      <div className="outline__head">
        <span className="outline__title">大纲</span>
        {view.empty === 'ready' ? (
          <span className="outline__count" data-testid="outline-count">
            {view.flat.length}
          </span>
        ) : null}
        <button
          type="button"
          className="outline__collapse"
          data-testid="sidebar-collapse"
          aria-label={collapseSidebarLabel()}
          title={collapseSidebarLabel()}
          onClick={onCollapseSidebar}
        >
          <svg
            viewBox="0 0 16 16"
            width="16"
            height="16"
            strokeWidth="1.5"
            stroke="currentColor"
            fill="none"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M9.5 4.5 L6 8 L9.5 11.5" />
            <path d="M12.5 4.5 L9 8 L12.5 11.5" />
          </svg>
        </button>
      </div>
      {!hasDocument ? (
        <p className="outline__empty" data-testid="outline-empty">
          没有打开的文档
        </p>
      ) : view.empty === 'ready' ? (
        <ul className="outline__tree" role="tree" aria-label="标题树">
          {view.roots.map((entry) => (
            <OutlineItem key={entry.key} entry={entry} currentKey={currentKey} onSelect={onSelect} />
          ))}
        </ul>
      ) : view.empty === 'loading' ? (
        // M1-64：worker 解析落定前的诚实空态（只在切到 cache miss 的标签短暂出现）
        <p className="outline__empty" data-testid="outline-loading">
          大纲解析中…
        </p>
      ) : (
        <p className="outline__empty" data-testid="outline-empty">
          {view.empty === 'document-empty'
            ? '空文档。写一个 # 标题，大纲会出现在这里'
            : '这个文档还没有标题'}
        </p>
      )}
    </section>
  )
})
