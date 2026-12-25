/**
 * 顶栏单入口应用菜单（M1-157）：标题栏左侧一颗按钮，点开分「文件／编辑／视图／帮助」四组。
 *
 * 三条硬性限制（Chief #25126）在本组件的落点：
 * ① WCO 拖动区不吞点击——按钮与面板都显式 `-webkit-app-region: no-drag`
 *    （见 styles.css 的 `.appmenu` 段）；`.app__bar` 仍是 drag 区，按钮之外的
 *    标题区照旧按住即拖。可拖区域几何由 `services/wco-inset.ts` 的
 *    `computeTitlebarDragSpans` 给出，按钮矩形一个像素都不进拖动区。
 * ② 最近打开：上限／倒序／Windows 大小写不敏感去重全部在 `@md-studio/host`
 *    的 `recent-files` 纯函数里（本组件只消费 `state.recentFiles`）；空列表时
 *    子组标题置灰、「清空最近打开」置灰（不可用与不存在要能分开看）。
 * ③ 版本号：本组件不碰版本——关于弹窗从 `host.appInfo.version()`（运行时
 *    `app.getVersion()`）读，禁 `import package.json`。
 *
 * 渲染源唯一：分组／顺序／文案／快捷键／勾选态全部来自 `shared/app-menu.ts` 的
 * `createAppMenuModel`，与主进程原生菜单同一份数据——「菜单项↔快捷键↔现有功能」
 * 三列对账表才对得准。
 *
 * 键盘可达（票面验收④）：Alt 唤出（关态才挂监听）→ 开即首项获焦 → 方向键循环 /
 * Home / End → 回车/空格执行 → Esc 关、Tab 关且焦点回编辑器（`onClosed`）。
 * M1-187②：开态再按 Alt 也关（开态单挂一套脏标监听，见下方 effect）。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

import { currentKeymapPlatform, type KeymapPlatform } from '@md-studio/editor-core'

import {
  createAppMenuModel,
  type AppMenuCommandEntry,
  type AppMenuGroup,
  type AppMenuRecentChild,
  type AppMenuState,
} from './shared/app-menu'
import { PRODUCT_DISPLAY_NAME } from './shared/product'

/** 菜单命令的执行请求（与 preload／main 的 IPC 同形，渲染层只发 id）。 */
export interface AppMenuInvokeRequest {
  readonly id: string
  readonly path?: string
}

export interface AppMenuBarProps {
  readonly state: AppMenuState
  /**
   * R4-16（P3′）：`logo`＝旧标题栏图标触发（默认，浏览器/Electron 腿）；`kebab`＝工具栏最右
   * 三个点触发钮（Tauri 腿；面板右对齐）。键盘/Alt/最近/勾选/快捷键逻辑两种形态共用。
   */
  readonly variant?: 'logo' | 'kebab'
  /** R4-16 可见性（2026-12-25 锋哥：工具栏「⋯」太不明显）：kebab 形态加文字「菜单」。 */
  readonly showLabel?: boolean
  /** 顶栏图标（M1-14 惯用 32px 源图按 16px 显示；字节替换归 M1-155）。 */
  readonly iconSrc: string
  /** 执行一条菜单命令；渲染层自有动作在 App 层本地分派，role 类交主进程。 */
  readonly onInvoke: (request: AppMenuInvokeRequest) => void
  /** 面板关闭后的焦点归还（票面口径：回编辑器）。 */
  readonly onClosed: () => void
  readonly appName?: string
}

/**
 * 可操作项选择器：命令项 `menuitem` 与状态开关 `menuitemcheckbox` 一视同仁，
 * 禁用项不参与走位（与 OverflowMenu 同一口径）。
 */
const ITEM_SELECTOR = '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)'

function itemsOf(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(ITEM_SELECTOR))
}

/**
 * 快捷键显示名：模型里是 Electron 的 `CmdOrCtrl+…` 写法（原生菜单逐字照挂），
 * 面板上要给人看**本平台**的修饰键名——win `Ctrl+…`、mac `Cmd+…`（m1-296）。
 * 只改显示，不改模型值；平台读数走键位 seam，不读 navigator。
 */
export function displayAccelerator(
  accelerator: string,
  platform: KeymapPlatform = currentKeymapPlatform(),
): string {
  const modifier = platform === 'mac' ? 'Cmd' : 'Ctrl'
  return accelerator.replace(/\bCmdOrCtrl\b/g, modifier).replace(/\bCommandOrControl\b/g, modifier)
}

export function AppMenuBar({
  state,
  iconSrc,
  onInvoke,
  onClosed,
  appName = PRODUCT_DISPLAY_NAME,
  variant = 'logo',
  showLabel = false,
}: AppMenuBarProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const groups: readonly AppMenuGroup[] = createAppMenuModel(state)

  /** 关面板。`restoreFocus` 为真时把焦点交回编辑器（票面口径）。 */
  const close = useCallback(
    (restoreFocus: boolean): void => {
      setOpen(false)
      if (restoreFocus) onClosed()
    },
    [onClosed],
  )

  // 开即首项获焦（Enter / Alt / 鼠标点开同一条路径），并把面板滚回顶端
  // （M1-187：上次滚到底再关、再开时不该停在中段；spec v2 §3.4）。
  useEffect(() => {
    if (!open) return
    const panel = panelRef.current
    if (!panel) return
    itemsOf(panel)[0]?.focus()
    panel.scrollTop = 0
  }, [open])

  // 外点关闭（pointerdown 捕获）：面板与触发钮之外的任何按下都关。
  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent): void => {
      const target = event.target as Node | null
      if (!target) return
      if (panelRef.current?.contains(target)) return
      if (triggerRef.current?.contains(target)) return
      close(false)
    }
    document.addEventListener('pointerdown', onPointer, true)
    return () => document.removeEventListener('pointerdown', onPointer, true)
  }, [open, close])

  /**
   * Alt 唤出：只在关态挂监听（开态那段由下面的 M1-187② effect 接手，Esc/Tab 走
   * 面板自己的键路径）。
   * M1-178：判定从 keydown 时刻快照改到 keyup——「同时按 Ctrl+Alt」的键序
   * 往往是 Alt 先到（Alt keydown 那一刻 ctrlKey 还是 false）、Ctrl 先松
   * （Alt keyup 那一刻 ctrlKey 又回到 false），两端快照都放行，面板就误开。
   * 现在 Alt keydown 只置「待开」，按住期间按下任何其它键（修饰键或字母）即置
   * 「脏标」，Alt keyup 时「待开且未脏且此刻无修饰键」才开；Alt+字母组合键照旧
   * 由原生 accelerator 处理，两者不抢（M1-187 追加：关态对称补齐，只对
   * Alt↓→F↓→Alt↑ 这一路记脏，开态行为不动）。
   */
  useEffect(() => {
    if (open) return
    let pending = false
    let dirty = false
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Alt') {
        if (event.repeat) return
        if (event.ctrlKey || event.metaKey || event.shiftKey) {
          // Ctrl 已按住时再按 Alt：直接记脏，不置待开（Alt keyup 时不会开）
          dirty = true
          return
        }
        event.preventDefault()
        pending = true
        dirty = false
        return
      }
      if (pending) dirty = true
    }
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key !== 'Alt') return
      const shouldOpen = pending && !dirty && !event.ctrlKey && !event.metaKey && !event.shiftKey
      pending = false
      dirty = false
      if (!shouldOpen) return
      event.preventDefault()
      setOpen(true)
    }
    // 失焦时 keyup 可能收不到：清掉残留的待开/脏标，避免下次 Alt 被历史污染。
    const reset = (): void => {
      pending = false
      dirty = false
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', reset)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', reset)
    }
  }, [open])

  /**
   * 开态 Alt 关闭（M1-187）：与上面的关态唤出同一套脏标结构，方向相反。
   *
   * 锋哥真机「按 alt 可以调出菜单，但再次 alt，菜单无法关闭」。开态单独挂监听
   * （关态那份 `if (open) return` 在开态整段失效，所以 blur reset 也自带一份）：
   * Alt keydown 记「待关」，按住期间按过任何其它键（修饰键或字母）即置脏，
   * Alt keyup 且未脏、此刻无修饰键才 `close(true)`——焦点照 Esc／Tab 口径交回
   * 编辑器（Chief 2026-11-24 裁定：键盘用户下一步是写字，回触发钮等于原地打转）。
   * 字母也记脏，是为了不抢 `Alt+F` 一类由原生 accelerator 处理的组合键。
   */
  useEffect(() => {
    if (!open) return
    let pending = false
    let dirty = false
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Alt') {
        if (event.repeat) return
        if (event.ctrlKey || event.metaKey || event.shiftKey) {
          // Ctrl 等已按住时再按 Alt：记脏、不置待关
          dirty = true
          pending = false
          return
        }
        pending = true
        dirty = false
        return
      }
      if (pending) dirty = true
    }
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key !== 'Alt') return
      const shouldClose = pending && !dirty && !event.ctrlKey && !event.metaKey && !event.shiftKey
      pending = false
      dirty = false
      if (!shouldClose) return
      event.preventDefault()
      close(true)
    }
    // 开态自带一份失焦清标：关态那份在 open 时已 return，收不到 keyup 就留残局。
    const reset = (): void => {
      pending = false
      dirty = false
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', reset)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', reset)
    }
  }, [open, close])

  const activate = (request: AppMenuInvokeRequest): void => {
    close(true)
    onInvoke(request)
  }

  const onPanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const panel = panelRef.current
    if (!panel) return
    const items = itemsOf(panel)
    if (items.length === 0) return
    const active = document.activeElement
    const index = active instanceof HTMLElement ? items.indexOf(active) : -1
    const focusAt = (next: number): void => {
      items[(next + items.length) % items.length]?.focus()
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        focusAt(index + 1)
        return
      case 'ArrowUp':
        event.preventDefault()
        focusAt(index <= 0 ? items.length - 1 : index - 1)
        return
      case 'Home':
        event.preventDefault()
        focusAt(0)
        return
      case 'End':
        event.preventDefault()
        focusAt(items.length - 1)
        return
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        close(true)
        return
      case 'Tab':
        event.preventDefault()
        close(true)
        return
      default:
        return
    }
  }

  const renderCommand = (entry: AppMenuCommandEntry, key: string): React.JSX.Element => {
    const accelerator = entry.accelerator ? displayAccelerator(entry.accelerator) : ''
    return (
      <button
        key={key}
        type="button"
        role="menuitem"
        className="appmenu__item"
        data-menu-id={entry.id}
        disabled={entry.enabled === false}
        title={accelerator ? `${entry.label}（${accelerator}）` : entry.label}
        onClick={() => activate({ id: entry.id })}
      >
        <span className="appmenu__label">{entry.label}</span>
        {accelerator ? <span className="appmenu__accel">{accelerator}</span> : null}
      </button>
    )
  }

  const renderRecentChild = (entry: AppMenuRecentChild, key: string): React.JSX.Element => {
    if (entry.kind === 'separator') {
      return <div key={key} role="separator" className="appmenu__sep" />
    }
    if (entry.kind === 'recent') {
      // 窄面板只放 basename，完整路径进 title（悬停可读，e2e 可断言）。
      return (
        <button
          key={key}
          type="button"
          role="menuitem"
          className="appmenu__item appmenu__item--recent"
          data-menu-id="recent.open"
          data-recent-path={entry.path}
          title={entry.path}
          onClick={() => activate({ id: 'recent.open', path: entry.path })}
        >
          <span className="appmenu__label">{entry.label}</span>
        </button>
      )
    }
    return renderCommand(entry, key)
  }

  return (
    <div className={variant === 'kebab' ? 'appmenu appmenu--right' : 'appmenu'}>
      <button
        ref={triggerRef}
        type="button"
        className={variant === 'kebab' ? 'appmenu__trigger appmenu__trigger--kebab' : 'appmenu__trigger'}
        data-testid="appmenu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={variant === 'kebab' ? '应用菜单（Alt）' : `${appName} 应用菜单`}
        title="应用菜单（Alt）"
        onClick={() => {
          if (open) close(true)
          else setOpen(true)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        {variant === 'kebab' ? (
          // R4-16（P3′）：三个点 SVG（16px，当前色随主题）；与 logo 触发共用同一面板/键盘逻辑
          <svg
            width={16}
            height={16}
            viewBox="0 0 16 16"
            aria-hidden="true"
            focusable="false"
            data-testid="appmenu-kebab-icon"
          >
            <circle cx={3} cy={8} r={1.5} fill="currentColor" />
            <circle cx={8} cy={8} r={1.5} fill="currentColor" />
            <circle cx={13} cy={8} r={1.5} fill="currentColor" />
          </svg>
        ) : (
          <img src={iconSrc} alt="" width={16} height={16} draggable={false} />
        )}
        {variant === 'kebab' && showLabel ? (
          <span className="appmenu__label" aria-hidden="true">
            菜单
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          ref={panelRef}
          className="appmenu__panel"
          role="menu"
          data-testid="appmenu-panel"
          aria-label="应用菜单"
          onKeyDown={onPanelKeyDown}
        >
          {groups.map((group) => (
            <div
              key={group.id}
              className="appmenu__group"
              role="group"
              aria-labelledby={`appmenu-group-${group.id}`}
            >
              <div className="appmenu__group-label" id={`appmenu-group-${group.id}`}>
                {group.label}
              </div>
              {group.entries.map((entry, index) => {
                const key = `${group.id}-${index}`
                if (entry.kind === 'separator') {
                  return <div key={key} role="separator" className="appmenu__sep" />
                }
                if (entry.kind === 'checkbox') {
                  return (
                    <button
                      key={key}
                      type="button"
                      role="menuitemcheckbox"
                      className="appmenu__item"
                      data-menu-id={entry.id}
                      aria-checked={entry.checked}
                      onClick={() => activate({ id: entry.id })}
                    >
                      <span className="appmenu__check" aria-hidden="true">
                        {entry.checked ? '✓' : ''}
                      </span>
                      <span className="appmenu__label">{entry.label}</span>
                    </button>
                  )
                }
                if (entry.kind === 'submenu') {
                  // 最近打开：面板内联成子组（不另开二级浮层——窄窗与键盘走位更稳）。
                  return (
                    <div
                      key={key}
                      className="appmenu__recent"
                      role="group"
                      aria-label={entry.label}
                      data-testid="appmenu-recent"
                      data-empty={entry.enabled ? 'false' : 'true'}
                    >
                      <div
                        className={
                          entry.enabled
                            ? 'appmenu__group-label appmenu__group-label--sub'
                            : 'appmenu__group-label appmenu__group-label--sub appmenu__group-label--muted'
                        }
                      >
                        {entry.label}
                      </div>
                      {entry.children.map((child, childIndex) =>
                        renderRecentChild(child, `${key}-${childIndex}`),
                      )}
                    </div>
                  )
                }
                return renderCommand(entry, key)
              })}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
