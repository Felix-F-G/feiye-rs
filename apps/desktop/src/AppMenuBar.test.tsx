// @vitest-environment jsdom
/**
 * M1-157 顶栏单入口应用菜单（票面验收④键盘可达 ＋ 硬性限制①WCO 不吞点击 ＋ ②最近打开空态）。
 *
 * jsdom 只在本文件启用（先例 OverflowMenu.test.tsx / ErrorBoundary.test.tsx）；
 * 渲染走仓库惯例 createRoot + act + 原生 DOM 事件，不引测试库（零新依赖）。
 *
 * 拖动区那一条拆两半验：
 * - 几何侧——`computeTitlebarDragSpans` 把按钮矩形从可拖区域里扣掉（wco-drag-spans.test.ts）；
 * - 声明侧——`.appmenu` / `.appmenu__trigger` / `.appmenu__panel` 在 styles.css 里
 *   都显式 `-webkit-app-region: no-drag`（jsdom 不算 app-region，只能核样式源文本；
 *   源文本读取放 main 侧 `appmenu-styles.test.ts`——渲染层文件不许碰 Node 内置模块，
 *   而 vitest 的 `?raw` 在 `css:false` 下拿到空串，不能用来核声明）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import { AppMenuBar, displayAccelerator, type AppMenuInvokeRequest } from './AppMenuBar'
import type { AppMenuState } from './shared/app-menu'

interface Mounted {
  readonly container: HTMLElement
  readonly root: Root
  readonly invokes: AppMenuInvokeRequest[]
  readonly closedCount: () => number
}

const mounted: Mounted[] = []

function mountBar(state: Partial<AppMenuState> = {}): Mounted {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const invokes: AppMenuInvokeRequest[] = []
  let closed = 0
  const full: AppMenuState = {
    focusMode: false,
    typewriterMode: false,
    recentFiles: [],
    ...state,
  }
  act(() => {
    root.render(
      <AppMenuBar
        state={full}
        iconSrc="data:image/png;base64,iVBORw0KGgo="
        onInvoke={(request) => {
          invokes.push(request)
        }}
        onClosed={() => {
          closed += 1
        }}
      />,
    )
  })
  const entry: Mounted = { container, root, invokes, closedCount: () => closed }
  mounted.push(entry)
  return entry
}

afterEach(() => {
  for (const item of mounted.splice(0)) {
    act(() => {
      item.root.unmount()
    })
    item.container.remove()
  }
})

const q = <T extends HTMLElement>(scope: ParentNode, selector: string): T => {
  const found = scope.querySelector<T>(selector)
  if (!found) throw new Error(`找不到元素：${selector}`)
  return found
}

const trigger = (scope: ParentNode): HTMLButtonElement =>
  q(scope, '[data-testid="appmenu-trigger"]')

const panel = (scope: ParentNode): HTMLElement => q(scope, '[data-testid="appmenu-panel"]')

const items = (scope: ParentNode): HTMLButtonElement[] =>
  Array.from(
    panel(scope).querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"]:not(:disabled), [role="menuitemcheckbox"]:not(:disabled)',
    ),
  )

const key = (target: EventTarget, value: string): void => {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }),
    )
  })
}

const click = (target: HTMLElement): void => {
  act(() => {
    target.click()
  })
}

/** 关态守卫挂在 document 上：修饰键键序按真实 keydown/keyup 逐发投递。 */
const keyEvent = (type: 'keydown' | 'keyup', value: string, init: KeyboardEventInit = {}): void => {
  act(() => {
    document.dispatchEvent(
      new KeyboardEvent(type, { key: value, bubbles: true, cancelable: true, ...init }),
    )
  })
}

/** Alt 唤出：keydown 置待开、keyup 才开（M1-178 起判定在 keyup）。 */
const pressAlt = (): void => {
  keyEvent('keydown', 'Alt')
  keyEvent('keyup', 'Alt')
}

describe('AppMenuBar 结构与分组', () => {
  it('四组标题照模型渲染，顺序＝文件/编辑/视图/帮助', () => {
    const { container } = mountBar()
    click(trigger(container))
    const labels = Array.from(panel(container).querySelectorAll('.appmenu__group-label')).map(
      (node) => node.textContent,
    )
    // 最近打开是文件组里的子组标题，共 5 个标签：文件、最近打开、编辑、视图、帮助
    expect(labels).toEqual(['文件', '最近打开', '编辑', '视图', '帮助'])
  })

  it('按钮带 aria-haspopup/aria-expanded，关闭时不渲染面板', () => {
    const { container } = mountBar()
    const button = trigger(container)
    expect(button.getAttribute('aria-haspopup')).toBe('menu')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()
    click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()
  })

  it('命令项显示 Windows 口径快捷键（CmdOrCtrl → Ctrl）', () => {
    const { container } = mountBar()
    click(trigger(container))
    const save = q<HTMLElement>(container, '[data-menu-id="file.save"]')
    expect(q(save, '.appmenu__accel').textContent).toBe('Ctrl+S')
    expect(displayAccelerator('CmdOrCtrl+Shift+S')).toBe('Ctrl+Shift+S')
    // m1-296：mac 上同一串显示成 Cmd；显式传平台时不看环境探测。
    expect(displayAccelerator('CmdOrCtrl+Shift+S', 'mac')).toBe('Cmd+Shift+S')
    expect(displayAccelerator('CommandOrControl+Q', 'mac')).toBe('Cmd+Q')
  })
})

describe('AppMenuBar 键盘可达', () => {
  it('Alt 唤出并聚焦首项（文件 · 打开…）', () => {
    const { container } = mountBar()
    pressAlt()
    expect(container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()
    expect((document.activeElement as HTMLElement).dataset.menuId).toBe('file.open')
  })

  it('方向键循环、Home/End 走首末项', () => {
    mountBar()
    pressAlt()
    const first = document.activeElement as HTMLElement
    expect(first.dataset.menuId).toBe('file.open')

    key(document.activeElement as HTMLElement, 'ArrowDown')
    expect((document.activeElement as HTMLElement).dataset.menuId).toBe('file.save')

    key(document.activeElement as HTMLElement, 'ArrowUp')
    expect((document.activeElement as HTMLElement).dataset.menuId).toBe('file.open')

    // 首项再按上 → 绕到末项（帮助 · 关于 扉页）
    key(document.activeElement as HTMLElement, 'ArrowUp')
    expect((document.activeElement as HTMLElement).dataset.menuId).toBe('help.about')

    key(document.activeElement as HTMLElement, 'ArrowDown')
    expect((document.activeElement as HTMLElement).dataset.menuId).toBe('file.open')

    key(document.activeElement as HTMLElement, 'End')
    expect((document.activeElement as HTMLElement).dataset.menuId).toBe('help.about')

    key(document.activeElement as HTMLElement, 'Home')
    expect((document.activeElement as HTMLElement).dataset.menuId).toBe('file.open')
  })

  it('禁用项不参与走位（最近打开为空时「清空最近打开」被跳过）', () => {
    const { container } = mountBar()
    click(trigger(container))
    const all = items(container)
    expect(all.some((item) => item.dataset.menuId === 'recent.clear')).toBe(false)
  })

  it('Esc 关面板并把焦点交回编辑器（onClosed）', () => {
    const bar = mountBar()
    pressAlt()
    key(document.activeElement as HTMLElement, 'Escape')
    expect(bar.container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()
    expect(bar.closedCount()).toBe(1)
  })

  it('Tab 关面板（焦点不困在浮层里）', () => {
    const bar = mountBar()
    pressAlt()
    key(document.activeElement as HTMLElement, 'Tab')
    expect(bar.container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()
    expect(bar.closedCount()).toBe(1)
  })

  it('回车/点击执行命令：发 id 并关面板', () => {
    const bar = mountBar()
    click(trigger(bar.container))
    click(q<HTMLElement>(bar.container, '[data-menu-id="file.settings"]'))
    expect(bar.invokes).toEqual([{ id: 'file.settings' }])
    expect(bar.closedCount()).toBe(1)
  })
})

/**
 * M1-178：Alt 唤出守卫从「keydown 时刻快照」改成「keyup 判定＋脏标」。
 *
 * 覆盖的三类键序都是真实事件序列（每个 keydown/keyup 带上当时真实按住的修饰键），
 * 不是手造的抽象状态——真机里「同时按 Ctrl+Alt」落到事件流上就是这几种次序。
 */
describe('AppMenuBar Alt 守卫：Ctrl+Alt 不放行（M1-178）', () => {
  it('M178-3 键序 Alt↓→Ctrl↓→Ctrl↑→Alt↑ 不开面板（脏标核心：Alt keyup 时 ctrlKey 已回 false）', () => {
    const { container } = mountBar()
    keyEvent('keydown', 'Alt')
    keyEvent('keydown', 'Control', { ctrlKey: true })
    keyEvent('keyup', 'Control')
    // Alt 后松：这一刻 ctrlKey 已回到 false——只看快照会误开，脏标才堵得住
    keyEvent('keyup', 'Alt')
    expect(container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()
  })

  it('M178-1 键序 Ctrl↓→Alt↓→Alt↑→Ctrl↑ 不开面板（Ctrl 先按住，Alt keydown 即记脏）', () => {
    const { container } = mountBar()
    keyEvent('keydown', 'Control', { ctrlKey: true })
    keyEvent('keydown', 'Alt', { ctrlKey: true })
    keyEvent('keyup', 'Alt', { ctrlKey: true })
    keyEvent('keyup', 'Control')
    expect(container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()
  })

  it('Alt 按住期间按过 Meta／Shift 也不开（任一修饰键都记脏）', () => {
    const meta = mountBar()
    keyEvent('keydown', 'Alt')
    keyEvent('keydown', 'Meta', { metaKey: true })
    keyEvent('keyup', 'Meta')
    keyEvent('keyup', 'Alt')
    expect(meta.container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()

    const shift = mountBar()
    keyEvent('keydown', 'Alt')
    keyEvent('keydown', 'Shift', { shiftKey: true })
    keyEvent('keyup', 'Alt')
    expect(shift.container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()
  })

  it('脏标与待开不残留：一次 Ctrl+Alt 之后单按 Alt 照旧开面板（对照腿）', () => {
    const { container } = mountBar()
    keyEvent('keydown', 'Alt')
    keyEvent('keydown', 'Control', { ctrlKey: true })
    keyEvent('keyup', 'Alt')
    expect(container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()

    pressAlt()
    expect(container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()
  })

  it('Alt 按住时窗口失焦：keyup 收不到也不留残标，回来单按 Alt 照旧开', () => {
    const { container } = mountBar()
    keyEvent('keydown', 'Alt')
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    keyEvent('keyup', 'Alt')
    expect(container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()

    pressAlt()
    expect(container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()
  })
})

/**
 * M1-187 追加（Chief 2026-11-24 裁定）：关态唤出守卫的脏标补到「任何其它键」。
 *
 * 旧守卫只对 Ctrl/Meta/Shift 记脏，`Alt↓→F↓→Alt↑` 这条真实键序在**关态**会把
 * 面板误开——`Alt+F` 是原生「文件」菜单加速键（`shared/app-menu.ts` 与主进程原生
 * 菜单逐字同源），两处不能抢。本用例在未补的树上红（误开），补齐后绿；开态行为
 * 一字不动。票面记「关态守卫对称补齐（追加，非原票面范围）」。
 */
describe('AppMenuBar 关态 Alt+字母不误开（M1-187 追加）', () => {
  it('关态 Alt↓→F↓→F↑→Alt↑ 不开面板（字母也记脏）', () => {
    const { container } = mountBar()
    keyEvent('keydown', 'Alt')
    keyEvent('keydown', 'f', { altKey: true })
    keyEvent('keyup', 'f', { altKey: true })
    keyEvent('keyup', 'Alt')
    expect(container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()
  })

  it('脏标不残留：那趟 Alt+F 之后单按 Alt 照旧开面板（对照腿）', () => {
    const { container } = mountBar()
    keyEvent('keydown', 'Alt')
    keyEvent('keydown', 'f', { altKey: true })
    keyEvent('keyup', 'f', { altKey: true })
    keyEvent('keyup', 'Alt')
    expect(container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()

    pressAlt()
    expect(container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()
  })
})

/**
 * M1-187②：开态 Alt 关闭。
 *
 * 锋哥真机原话「按 alt 可以调出菜单，但再次 alt，菜单无法关闭」。修法与关态唤出
 * 同一套脏标结构（关态参照见上面的 M1-178 组）：Alt keydown 记「待关」，按住期间
 * 任何其它键（修饰键或字母）按下即置脏，Alt keyup 且未脏、此刻无修饰键才关。
 * 字母也记脏是为了不抢 `Alt+F` 之类的原生 accelerator（M1-187 票面修法方向②）。
 * 关态唤出那一支的同类误开（`Alt↓→F↓→Alt↑`）由 Chief 2026-11-24 裁定「留着、
 * 对称补齐」，用例单列在上面的「关态 Alt+字母」组（M1-178 的「不为此加脏标」
 * 口径已被这一裁定覆盖，M1-178 票面原话保留不动）；开态自身行为不再改。
 */
describe('AppMenuBar 开态 Alt 关闭（M1-187）', () => {
  it('Alt 开 → 再按 Alt 关闭，焦点交回编辑器（onClosed）', () => {
    const bar = mountBar()
    pressAlt()
    expect(bar.container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()
    pressAlt()
    expect(bar.container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()
    expect(bar.closedCount()).toBe(1)
  })

  it('开态 Ctrl+Alt 两种键序都不关（修饰键记脏，Alt keyup 快照放不住）', () => {
    const a = mountBar()
    pressAlt()
    // Alt↓ → Ctrl↓ → Ctrl↑ → Alt↑：Alt keyup 时 ctrlKey 已回 false，只看快照会误关
    keyEvent('keydown', 'Alt')
    keyEvent('keydown', 'Control', { ctrlKey: true })
    keyEvent('keyup', 'Control')
    keyEvent('keyup', 'Alt')
    expect(a.container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()

    const b = mountBar()
    pressAlt()
    // Ctrl↓ → Alt↓ → Alt↑ → Ctrl↑：Ctrl 先按住时 Alt keydown 直接记脏
    keyEvent('keydown', 'Control', { ctrlKey: true })
    keyEvent('keydown', 'Alt', { ctrlKey: true })
    keyEvent('keyup', 'Alt', { ctrlKey: true })
    keyEvent('keyup', 'Control')
    expect(b.container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()
  })

  it('Alt 按住期间按过 Meta／Shift／字母都不关（不抢 Alt+F 类原生 accelerator）', () => {
    const meta = mountBar()
    pressAlt()
    keyEvent('keydown', 'Alt')
    keyEvent('keydown', 'Meta', { metaKey: true })
    keyEvent('keyup', 'Meta')
    keyEvent('keyup', 'Alt')
    expect(meta.container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()

    const shift = mountBar()
    pressAlt()
    keyEvent('keydown', 'Alt')
    keyEvent('keydown', 'Shift', { shiftKey: true })
    keyEvent('keyup', 'Alt')
    expect(shift.container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()

    const letter = mountBar()
    pressAlt()
    keyEvent('keydown', 'Alt')
    keyEvent('keydown', 'f')
    keyEvent('keyup', 'f')
    keyEvent('keyup', 'Alt')
    expect(letter.container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()
  })

  it('脏标不残留：一次 Ctrl+Alt 之后单按 Alt 照旧关；关→开→关→开连续切换不丢状态', () => {
    const bar = mountBar()
    pressAlt()
    keyEvent('keydown', 'Alt')
    keyEvent('keydown', 'Control', { ctrlKey: true })
    keyEvent('keyup', 'Alt')
    // 上面这发不关；再单按 Alt 应能关
    pressAlt()
    expect(bar.container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()

    // 关态唤出照旧：再按 Alt 又开
    pressAlt()
    expect(bar.container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()
    // 开态再按 Alt 又关
    pressAlt()
    expect(bar.container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()
    // 关态 Alt 唤出、Esc 关闭两条既有路径不回归（Esc 组已有独立用例，这里只验交替）
    pressAlt()
    expect(bar.container.querySelector('[data-testid="appmenu-panel"]')).not.toBeNull()
  })

  it('开态 Esc／Tab 行为零改动（Esc 关并把焦点交回，Tab 关并把焦点交回）', () => {
    const esc = mountBar()
    pressAlt()
    key(document.activeElement as HTMLElement, 'Escape')
    expect(esc.container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()
    expect(esc.closedCount()).toBe(1)

    const tab = mountBar()
    pressAlt()
    key(document.activeElement as HTMLElement, 'Tab')
    expect(tab.container.querySelector('[data-testid="appmenu-panel"]')).toBeNull()
    expect(tab.closedCount()).toBe(1)
  })
})

/**
 * M1-187①：面板溢出。
 *
 * jsdom 没有布局，量不到真实高度；「可滚动」由 styles.css 的 `.appmenu__panel`
 * 约束钉住（源文本断言在 main 侧 `appmenu-styles.test.ts`，同一做法见 M1-157 的
 * WCO 声明钉）。这里钉住另外两件 jsdom 能证的事：满 10 条最近打开时**全部条目
 * 都渲染**（不因矮窗丢项），以及面板本身仍是 `.appmenu__panel` 契约。
 */
describe('AppMenuBar 面板溢出（M1-187）', () => {
  it('最近打开满 10 条时面板仍渲染全部条目（不丢项）', () => {
    const recentFiles = Array.from({ length: 10 }, (_, index) => `C:\\docs\\file-${index}.md`)
    const bar = mountBar({ recentFiles })
    click(trigger(bar.container))
    expect(panel(bar.container).className).toContain('appmenu__panel')
    expect(bar.container.querySelectorAll('[data-recent-path]')).toHaveLength(10)
    expect(
      items(bar.container).filter((item) => item.dataset.menuId === 'recent.open'),
    ).toHaveLength(10)
  })
})

describe('AppMenuBar 勾选态与最近打开（硬性限制②）', () => {
  it('专注/打字机勾选态镜像设置真值', () => {
    const { container } = mountBar({ focusMode: true })
    click(trigger(container))
    const focus = q<HTMLElement>(container, '[data-menu-id="view.focus-mode"]')
    const typewriter = q<HTMLElement>(container, '[data-menu-id="view.typewriter-mode"]')
    expect(focus.getAttribute('role')).toBe('menuitemcheckbox')
    expect(focus.getAttribute('aria-checked')).toBe('true')
    expect(typewriter.getAttribute('aria-checked')).toBe('false')
  })

  it('最近打开为空：子组置灰、清空项禁用、没有条目', () => {
    const { container } = mountBar()
    click(trigger(container))
    const group = q<HTMLElement>(container, '[data-testid="appmenu-recent"]')
    expect(group.dataset.empty).toBe('true')
    expect(q(group, '.appmenu__group-label').className).toContain('appmenu__group-label--muted')
    const clear = q<HTMLButtonElement>(container, '[data-menu-id="recent.clear"]')
    expect(clear.disabled).toBe(true)
    expect(container.querySelector('[data-recent-path]')).toBeNull()
  })

  it('最近打开有条目：顺序照传入（已倒序）、title＝全路径、点条目发 path', () => {
    const bar = mountBar({ recentFiles: ['C:\\docs\\b.md', 'C:\\docs\\a.md'] })
    click(trigger(bar.container))
    const entries = Array.from(bar.container.querySelectorAll<HTMLElement>('[data-recent-path]'))
    expect(entries.map((node) => node.dataset.recentPath)).toEqual([
      'C:\\docs\\b.md',
      'C:\\docs\\a.md',
    ])
    expect(entries.map((node) => node.textContent)).toEqual(['b.md', 'a.md'])
    expect(entries[0]?.title).toBe('C:\\docs\\b.md')
    const clear = q<HTMLButtonElement>(bar.container, '[data-menu-id="recent.clear"]')
    expect(clear.disabled).toBe(false)
    click(entries[0] as HTMLElement)
    expect(bar.invokes).toEqual([{ id: 'recent.open', path: 'C:\\docs\\b.md' }])
  })
})

describe('R4-16（P3′）：kebab 变体（工具栏最右「⋯」）', () => {
  it('默认 logo 形态不变：img 触发钮、无 --kebab/--right class；面板左对齐', () => {
    const m = mountBar()
    const trigger = m.container.querySelector<HTMLButtonElement>('[data-testid="appmenu-trigger"]')
    expect(trigger?.className).toBe('appmenu__trigger')
    expect(trigger?.querySelector('img')).toBeTruthy()
    expect(trigger?.querySelector('svg')).toBeNull()
    expect(m.container.querySelector('.appmenu')?.className).toBe('appmenu')
    expect(m.container.querySelector('.appmenu--right')).toBeNull()
    expect(trigger?.getAttribute('title')).toBe('应用菜单（Alt）')
  })

  it('kebab + showLabel：触发钮带文字「菜单」（锋哥 2026-12-25：三个点太不明显）；默认不带', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <AppMenuBar
          variant="kebab"
          showLabel
          state={{ focusMode: false, typewriterMode: false, recentFiles: [] }}
          iconSrc="icon-32.png"
          onInvoke={() => undefined}
          onClosed={() => undefined}
        />,
      )
    })
    try {
      const trigger = container.querySelector<HTMLButtonElement>('[data-testid="appmenu-trigger"]')
      expect(trigger?.querySelector('.appmenu__label')?.textContent).toBe('菜单')
      expect(trigger?.querySelectorAll('svg circle')).toHaveLength(3)
    } finally {
      act(() => root.unmount())
      container.remove()
    }
  })

  it('kebab 形态：三个点 SVG（16px）、.appmenu__trigger--kebab、wrapper appmenu--right、aria-label/title 为「应用菜单（Alt）」；面板仍开合', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const invokes: AppMenuInvokeRequest[] = []
    act(() => {
      root.render(
        <AppMenuBar
          variant="kebab"
          state={{ focusMode: false, typewriterMode: false, recentFiles: [] }}
          iconSrc="icon-32.png"
          onInvoke={(request) => invokes.push(request)}
          onClosed={() => undefined}
        />,
      )
    })
    try {
      const trigger = container.querySelector<HTMLButtonElement>('[data-testid="appmenu-trigger"]')
      expect(trigger?.className).toContain('appmenu__trigger--kebab')
      expect(trigger?.getAttribute('aria-label')).toBe('应用菜单（Alt）')
      expect(trigger?.getAttribute('title')).toBe('应用菜单（Alt）')
      expect(trigger?.getAttribute('data-testid')).toBe('appmenu-trigger')
      // kebab 不渲染 logo img；三点 SVG 16px、3 个圆点
      expect(trigger?.querySelector('img')).toBeNull()
      const svg = trigger?.querySelector('svg')
      expect(svg?.getAttribute('width')).toBe('16')
      expect(svg?.getAttribute('height')).toBe('16')
      expect(svg?.querySelectorAll('circle')).toHaveLength(3)
      // 右对齐 class 在 wrapper 上（CSS `.appmenu--right .appmenu__panel { left:auto; right:0 }`）
      expect(container.querySelector('.appmenu')?.className).toBe('appmenu appmenu--right')
      // 面板照常开合（逻辑与 logo 形态共用）
      act(() => {
        trigger?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      expect(container.querySelector('[data-testid="appmenu-panel"]')).toBeTruthy()
      expect(trigger?.getAttribute('aria-expanded')).toBe('true')
      act(() => {
        root.unmount()
      })
    } finally {
      container.remove()
    }
  })
})
