import { useEffect, useRef, useState } from 'react'
import type { EditorView } from '@codemirror/view'
import {
  closeFind,
  findNext,
  findPrev,
  findSnapshot,
  replaceAll,
  replaceOne,
  setFindMode,
  setFindQuery,
  type FindSnapshot,
} from '@md-studio/editor-core'

export interface FindPanelProps {
  /**
   * 激活标签的最新查找快照（MarkdownEditor 在每次 CM6 更新后比对推送）。
   * 状态真值在 editor-core 的 findField，这里纯消费：null 或 open=false 都不渲染——
   * 面板 DOM 只在打开期间存在（e2e 以 not.toBeVisible 钉关闭态）。
   */
  readonly snapshot: FindSnapshot | null
  /** 当前 CM6 view（facade 调用全走它）；编辑器未挂载为 null。 */
  readonly getView: () => EditorView | null
}

/**
 * 查找/替换面板（M1-3，契约 v1 / v1.1 / v1.2，DOM 真值见 tests/e2e/find.spec.ts 头注）。
 *
 * 键位分层（Chief 2026-11-14 裁定①，两边不重复挂）：编辑器焦点域的
 * Ctrl+F / Ctrl+H / Esc 在 findExtension 的 keymap 里；焦点在面板输入框时 keydown
 * 物理到不了 CM6，这里自处理——Esc 关面板（焦点回编辑器）、Ctrl+F/Ctrl+H 双向切到
 * 对应档并回焦点（Ctrl+F 在替换档切回查找档、Ctrl+H 在查找档切到替换档；查找框
 * 聚焦时再按 Ctrl+F 的路径，e2e「搜源码形态 0/0」两条会走到）、查找框
 * Enter/Shift+Enter、替换框 Enter/Ctrl+Enter（契约 v1.1② 原文就把这两条钉在替换框上；
 * IME 组合中的按键不算，isComposing 挡掉）。滚动定位归 Core（revealCurrent，Chief 裁定）。
 */
export function FindPanel(props: FindPanelProps): React.JSX.Element | null {
  const { snapshot, getView } = props
  /** 替换串不进 find 状态（快照没有这个字段），是面板本地状态，开合不丢。 */
  const [replaceText, setReplaceText] = useState('')
  const queryRef = useRef<HTMLInputElement>(null)
  const wasOpenRef = useRef(false)

  // 开面板瞬间焦点落查找框（键盘路径第一落点；e2e 钉 Ctrl+F 后 activeElement）
  useEffect(() => {
    const open = snapshot?.open === true
    if (open && !wasOpenRef.current) queryRef.current?.focus()
    wasOpenRef.current = open
  }, [snapshot])

  if (!snapshot?.open) return null

  const withView = (action: (view: EditorView) => void): void => {
    const view = getView()
    if (view) action(view)
  }

  const close = (): void => {
    withView((view) => {
      closeFind(view)
      // 焦点回编辑器：Esc/关闭后 Ctrl+F 重开与继续编辑都要编辑器接得住按键
      view.focus()
    })
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.ctrlKey || event.metaKey) {
      const key = event.key.toLowerCase()
      if (key !== 'f' && key !== 'h') return
      // 面板聚焦态的 Ctrl+F / Ctrl+H：双向切到对应档并把焦点带回查找框
      //（QA review 条件 1 / Lead 2026-11-14 令：Ctrl+F 在替换档切回查找档、
      // Ctrl+H 在查找档切到替换档，两个方向都要判全；已在对应档只回焦点）
      event.preventDefault()
      if (key === 'f' && snapshot.mode !== 'find') {
        withView((view) => setFindMode(view, 'find'))
      } else if (key === 'h' && snapshot.mode !== 'replace') {
        withView((view) => setFindMode(view, 'replace'))
      }
      queryRef.current?.focus()
      return
    }
    if (event.key !== 'Escape') return
    event.preventDefault()
    close()
  }

  return (
    <div
      className={snapshot.invalid ? 'md-find-panel md-find-invalid' : 'md-find-panel'}
      role="search"
      onKeyDown={onKeyDown}
    >
      <input
        ref={queryRef}
        className="md-find-query"
        type="text"
        aria-label="查找"
        placeholder="查找"
        value={snapshot.query}
        onChange={(event) => withView((view) => setFindQuery(view, event.currentTarget.value))}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          withView((view) => (event.shiftKey ? findPrev(view) : findNext(view)))
        }}
      />
      {snapshot.mode === 'replace' ? (
        <input
          className="md-find-replace"
          type="text"
          aria-label="替换"
          placeholder="替换"
          value={replaceText}
          onChange={(event) => setReplaceText(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            withView((view) =>
              event.ctrlKey || event.metaKey
                ? replaceAll(view, replaceText)
                : replaceOne(view, replaceText),
            )
          }}
        />
      ) : null}
      {/* 契约①书写序 regex/word：e2e 按 nth(0)/nth(1) 定位；命名依 v1.2 */}
      <button
        type="button"
        className="md-find-opt"
        aria-label="正则表达式"
        aria-pressed={snapshot.opts.regex}
        onClick={() =>
          withView((view) => setFindQuery(view, snapshot.query, { regex: !snapshot.opts.regex }))
        }
      >
        正则
      </button>
      <button
        type="button"
        className="md-find-opt"
        aria-label="全词匹配"
        aria-pressed={snapshot.opts.word}
        onClick={() =>
          withView((view) => setFindQuery(view, snapshot.query, { word: !snapshot.opts.word }))
        }
      >
        全词
      </button>
      <span className="md-find-count" aria-live="polite">
        {snapshot.total > 0 ? `${snapshot.current + 1}/${snapshot.total}` : '0/0'}
      </span>
      <button
        type="button"
        className="md-find-prev"
        aria-label="上一个命中"
        onClick={() => withView(findPrev)}
      >
        ↑
      </button>
      <button
        type="button"
        className="md-find-next"
        aria-label="下一个命中"
        onClick={() => withView(findNext)}
      >
        ↓
      </button>
      {/* v1.1①：替换钮只在替换档渲染（查找档 count 0，e2e 钉死）；0 命中禁全部替换（v1.1⑤） */}
      {snapshot.mode === 'replace' ? (
        <>
          <button
            type="button"
            className="md-find-replace-one"
            aria-label="替换当前命中"
            onClick={() => withView((view) => replaceOne(view, replaceText))}
          >
            替换
          </button>
          <button
            type="button"
            className="md-find-replace-all"
            aria-label="全部替换"
            disabled={snapshot.total === 0}
            onClick={() =>
              withView((view) => {
                replaceAll(view, replaceText)
                // 全部替换到 0 命中时本按钮按契约自禁用，DOM 会把焦点从 disabled
                // 按钮丢回 body，用户再按 Ctrl+F/Esc 就没了着落（QA 实测
                // activeElement=BODY）。焦点回查找框而不是留在本按钮：按钮已
                // disabled 不能聚焦，查找框永不禁用，面板键位照常可达——仍是
                // 裁定 B 口径（焦点留面板，不回编辑器）。
                if (findSnapshot(view).total === 0) queryRef.current?.focus()
              })
            }
          >
            全部替换
          </button>
        </>
      ) : null}
      <button type="button" className="md-find-close" aria-label="关闭查找" onClick={close}>
        ×
      </button>
    </div>
  )
}
