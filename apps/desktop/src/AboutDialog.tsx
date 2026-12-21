/**
 * 关于对话框（M1-157 新增三项之一；M1-188 补更新内容区与历史折叠，spec v3 §2.1–§2.8）。
 *
 * 版本号只有一个来源（Chief #25126 ③）：调用方从运行时 `host.appInfo.version()`
 * 取（主进程 `app.getVersion()`），本组件**不 import package.json**、不读环境变量、
 * 不写死字符串——三方一致（关于弹窗／包身份／安装包 FileVersion）靠这条成立。
 * 更新文案同理全走 prop（`notes`／`history`），组件不 import 数据文件。
 *
 * 浮层不占布局：`open` 为假时返回 null。但组件是**常驻挂载**的（调用方一直渲染、
 * 只翻 `open`），所以关窗那一帧要显式把历史折叠复位到收起，才能兑现
 * 「每次关窗再打开，历史折叠自动回落到收起」。键盘见 spec §2.5：
 * - `Esc` 恒关窗；
 * - 无说明区（`notes` 为空）时浮层里只有一个可聚焦元素，`Tab` 即关窗（现状行为，
 *   「Tab 关窗」不是作废，只是限定在这个分支）；
 * - 有说明区、无历史：两站循环 `release` ↔ 关闭钮；
 * - 有说明区、有历史：三站循环 `release` → 折叠钮 → 关闭钮 → 回 `release`。
 *   焦点不出浮层（`aria-modal` 语义）。
 * 只拦 `Tab` 与 `Esc`：说明区获焦时方向键／PageUp／PageDown／空格走原生滚动，不 preventDefault。
 */
import { useEffect, useRef, useState } from 'react'

import { PRODUCT_DISPLAY_NAME } from './shared/product'
import type { AboutHistoryEntry } from './shared/release-notes'

export type { AboutHistoryEntry }

export interface AboutDialogProps {
  readonly open: boolean
  readonly version: string | null
  /** 当前版本的更新条目；缺省 `null`＝无说明区（整块不渲染，键盘回到「Tab 即关」档）。 */
  readonly notes?: readonly string[] | null
  /** 历史版本（新→旧，顺序由数据层给死）；缺省 `null`＝无历史（不渲染折叠钮）。 */
  readonly history?: readonly AboutHistoryEntry[] | null
  readonly onClose: () => void
}

/** 版权行（产品名取 `shared/product.ts` 单源，M1-291：显示名 扉页／内部标识仍 HEHYMD）。 */
const COPYRIGHT = `© 2026 ${PRODUCT_DISPLAY_NAME}`

export function AboutDialog({
  open,
  version,
  notes = null,
  history = null,
  onClose,
}: AboutDialogProps): React.JSX.Element | null {
  const closeRef = useRef<HTMLButtonElement>(null)
  const releaseRef = useRef<HTMLElement>(null)
  const historyRef = useRef<HTMLButtonElement>(null)
  const [historyOpen, setHistoryOpen] = useState(false)

  const release = notes !== null && notes.length > 0 ? notes : null
  const past = history !== null && history.length > 0 ? history : null
  const hasRelease = release !== null
  const hasHistory = past !== null

  // 关窗即复位到收起（对齐头注）：常驻挂载下 `open=false` 只 return null，
  // 不重置的话「展开 → 关 → 再开」会留着展开态，与头注承诺和 QA 清单打架。
  useEffect(() => {
    if (!open) setHistoryOpen(false)
  }, [open])

  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key !== 'Tab') return

      // 无说明区：单钮浮层不做循环陷阱（转成关闭，行为与 M1-157 一致）。
      if (!hasRelease) {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }

      // 站点顺序＝DOM 顺序：release → 折叠钮（有历史才在）→ 关闭钮。
      const stations = [releaseRef.current, hasHistory ? historyRef.current : null, closeRef.current]
        .filter((station): station is HTMLElement => station !== null)
      if (stations.length === 0) return

      event.preventDefault()
      event.stopPropagation()
      const current = stations.findIndex((station) => station === document.activeElement)
      const step = event.shiftKey ? -1 : 1
      const from = current === -1 ? (event.shiftKey ? 0 : stations.length - 1) : current
      const next = stations[(from + step + stations.length) % stations.length]
      next?.focus()
    }

    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open, onClose, hasRelease, hasHistory])

  if (!open) return null

  return (
    <div className="about__backdrop" data-testid="about-backdrop">
      <div
        className="about"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        data-testid="about-dialog"
      >
        <h2 className="about__title" id="about-title">
          {PRODUCT_DISPLAY_NAME}
        </h2>
        <p className="about__tagline">Markdown 编辑器</p>
        <p className="about__version" data-testid="about-version">
          版本 {version ?? '—'}
        </p>

        {release && (
          <>
            <div className="about__rule" role="presentation" />
            <section
              ref={releaseRef}
              className="about__release"
              role="region"
              aria-label={`更新内容 ${version ?? ''}`.trim()}
              tabIndex={0}
              data-testid="about-release"
            >
              <h3 className="about__release-title">更新内容</h3>
              <ul className="about__release-list">
                {release.map((text, index) => (
                  <li className="about__release-item" key={`${version ?? 'v'}-${index}`}>
                    {text}
                  </li>
                ))}
              </ul>

              {past && (
                <>
                  <button
                    ref={historyRef}
                    type="button"
                    id="about-history-toggle"
                    className="about__history-toggle"
                    data-testid="about-history-toggle"
                    aria-expanded={historyOpen}
                    aria-controls="about-history"
                    onClick={() => setHistoryOpen((opened) => !opened)}
                  >
                    <svg
                      className="about__history-chevron"
                      width="12"
                      height="12"
                      viewBox="0 0 12 12"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M4 2.5 7.5 6 4 9.5" />
                    </svg>
                    历史版本
                    <span className="about__history-count">{past.length}</span>
                  </button>
                  <div
                    id="about-history"
                    className="about__history"
                    hidden={!historyOpen}
                    data-testid="about-history"
                  >
                    {past.map((entry) => (
                      <section
                        className="about__history-entry"
                        key={entry.version}
                        aria-label={`更新内容 ${entry.version}`}
                      >
                        <h4 className="about__history-version">{entry.version}</h4>
                        <ul className="about__release-list">
                          {entry.notes.map((text, index) => (
                            <li className="about__release-item" key={`${entry.version}-${index}`}>
                              {text}
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                </>
              )}
            </section>
          </>
        )}

        <div className="about__footer">
          <p className="about__copyright">{COPYRIGHT}</p>
          <button
            ref={closeRef}
            type="button"
            className="about__close"
            data-testid="about-close"
            onClick={onClose}
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
