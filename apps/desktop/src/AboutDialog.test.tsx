// @vitest-environment jsdom
/**
 * M1-157 关于弹窗（票面验收③版本号单一来源 ＋ 新增三项②）
 * ＋ M1-188 更新内容区与历史折叠（spec v3 §2.1／§2.5／§2.8；验收 A6／A8／A9／A10／A11）。
 *
 * 版本号与文案都只从 props 进来——本组件不 import package.json、不读环境变量、
 * 不 import 数据文件，所以这里能直接钉住「传什么渲染什么」，
 * 并把 null（浏览器腿无桥）显示成「—」、把空内容整块不渲染。
 *
 * jsdom 无布局：几何判据（热区／行高／滚动条）归 QA 的浏览器腿，
 * 这里只钉 DOM 结构、语义属性与焦点顺序。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import { AboutDialog, type AboutHistoryEntry } from './AboutDialog'

const mounted: Array<{ root: Root; container: HTMLElement }> = []

interface MountOptions {
  readonly open?: boolean
  readonly version?: string | null
  readonly notes?: readonly string[] | null
  readonly history?: readonly AboutHistoryEntry[] | null
  readonly onClose?: () => void
}

function mount(options: MountOptions = {}): HTMLElement {
  const {
    open = true,
    version = '0.28.0',
    notes = null,
    history = null,
    onClose = () => {},
  } = options
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(
      <AboutDialog
        open={open}
        version={version}
        notes={notes}
        history={history}
        onClose={onClose}
      />,
    )
  })
  mounted.push({ root, container })
  return container
}

interface PersistentHandle {
  readonly container: HTMLElement
  /** 同一 root 上只改 props（模拟 `App` 里常驻挂载、只翻 `open`）。 */
  update(next: MountOptions): void
}

/**
 * 常驻挂载腿：`App` 里一直是 `<AboutDialog open={aboutOpen} …>`，关窗不卸载组件，
 * 所以「关一次再开」必须靠改 prop 复现——重新 `mount()` 会造新实例，把状态残留藏起来。
 */
function mountPersistent(options: MountOptions = {}): PersistentHandle {
  let props: Required<MountOptions> = {
    open: options.open ?? true,
    version: options.version === undefined ? '0.28.0' : options.version,
    notes: options.notes === undefined ? null : options.notes,
    history: options.history === undefined ? null : options.history,
    onClose: options.onClose ?? (() => {}),
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const render = (): void => {
    act(() => {
      root.render(
        <AboutDialog
          open={props.open}
          version={props.version}
          notes={props.notes}
          history={props.history}
          onClose={props.onClose}
        />,
      )
    })
  }
  render()
  mounted.push({ root, container })
  return {
    container,
    update: (next) => {
      props = { ...props, ...next }
      render()
    },
  }
}

/** 键盘打一发：默认打在 document 上（组件用 document 级监听）。 */
function press(key: string, init: KeyboardEventInit = {}): void {
  act(() => {
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
    )
  })
}

function q(container: HTMLElement, testId: string): HTMLElement | null {
  return container.querySelector(`[data-testid="${testId}"]`)
}

afterEach(() => {
  for (const item of mounted.splice(0)) {
    act(() => {
      item.root.unmount()
    })
    item.container.remove()
  }
})

describe('AboutDialog', () => {
  // ---- M1-157 原有五条，断言内容不变 ----
  it('关闭态不占 DOM', () => {
    const container = mount({ open: false, version: '0.23.0' })
    expect(q(container, 'about-dialog')).toBeNull()
  })

  it('显示产品名、版本号与版权行', () => {
    const container = mount({ version: '0.23.0' })
    const dialog = q(container, 'about-dialog')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('扉页')
    expect(q(container, 'about-version')?.textContent).toBe('版本 0.23.0')
    expect(dialog?.textContent).toContain('© 2026 扉页')
  })

  it('无版本（浏览器腿无桥）显示占位「—」，不显示 undefined', () => {
    const container = mount({ version: null })
    const text = q(container, 'about-version')?.textContent ?? ''
    expect(text).toBe('版本 —')
    expect(text).not.toContain('undefined')
  })

  it('开即焦点落「关闭」，Esc 关', () => {
    let closed = 0
    const container = mount({
      version: '0.23.0',
      onClose: () => {
        closed += 1
      },
    })
    expect(document.activeElement).toBe(q(container, 'about-close'))
    press('Escape')
    expect(closed).toBe(1)
  })

  it('点是「关闭」也回调 onClose', () => {
    let closed = 0
    const container = mount({
      version: '0.23.0',
      onClose: () => {
        closed += 1
      },
    })
    act(() => {
      ;(q(container, 'about-close') as HTMLButtonElement).click()
    })
    expect(closed).toBe(1)
  })

  // ---- A8：无内容退化（null 与 [] 都整块不渲染） ----
  it('notes 缺省 null：不渲染分隔线与说明区，弹窗退回表头+页脚', () => {
    const container = mount({ version: '0.28.0' })
    expect(container.querySelector('.about__rule')).toBeNull()
    expect(q(container, 'about-release')).toBeNull()
  })

  it('notes 为空数组：整块同样不渲染（[] 与 null 都空，但不是同一种数据）', () => {
    const container = mount({ version: '0.28.0', notes: [] })
    expect(container.querySelector('.about__rule')).toBeNull()
    expect(q(container, 'about-release')).toBeNull()
  })

  // ---- A9：说明区语义 ----
  it('说明区 role=region、aria-label 带当前版本号、可聚焦、条目按传入顺序渲染', () => {
    const container = mount({
      version: '0.28.0',
      notes: ['甲条', '乙条', '丙条'],
    })
    const release = q(container, 'about-release')
    expect(release?.getAttribute('role')).toBe('region')
    expect(release?.getAttribute('aria-label')).toBe('更新内容 0.28.0')
    expect(release?.getAttribute('tabindex')).toBe('0')
    expect(container.querySelector('.about__rule')).not.toBeNull()
    const items = Array.from(container.querySelectorAll('.about__release-item')).map(
      (node) => node.textContent,
    )
    expect(items).toEqual(['甲条', '乙条', '丙条'])
  })

  it('version 为 null 但有 notes：aria-label 不带 version 字样，也不出现 undefined', () => {
    const container = mount({ version: null, notes: ['甲条'] })
    const label = q(container, 'about-release')?.getAttribute('aria-label') ?? ''
    expect(label).toBe('更新内容')
    expect(label).not.toContain('undefined')
  })

  // ---- A6 第一档：无说明区 → Tab 即关（现状行为，补断言不是作废） ----
  it('无说明区：Tab 即关窗（单钮浮层不做循环陷阱）', () => {
    let closed = 0
    mount({
      version: '0.28.0',
      onClose: () => {
        closed += 1
      },
    })
    press('Tab')
    expect(closed).toBe(1)
  })

  // ---- A6 第二档：有说明区、无历史 → 两站循环 ----
  it('有说明区无历史：Tab 在 release↔close 两站循环，Shift+Tab 反向，焦点不出 dialog', () => {
    let closed = 0
    const container = mount({
      version: '0.28.0',
      notes: ['甲条'],
      onClose: () => {
        closed += 1
      },
    })
    const release = q(container, 'about-release')
    const close = q(container, 'about-close')
    expect(document.activeElement).toBe(close)

    press('Tab')
    expect(document.activeElement).toBe(release)
    press('Tab')
    expect(document.activeElement).toBe(close)
    press('Tab')
    expect(document.activeElement).toBe(release)
    press('Tab', { shiftKey: true })
    expect(document.activeElement).toBe(close)
    press('Tab', { shiftKey: true })
    expect(document.activeElement).toBe(release)
    // 循环里 Tab 不关窗
    expect(closed).toBe(0)
  })

  it('两站循环里 Esc 仍关窗', () => {
    let closed = 0
    mount({
      notes: ['甲条'],
      onClose: () => {
        closed += 1
      },
    })
    press('Escape')
    expect(closed).toBe(1)
  })

  // ---- A6 第三档：有三站（release → 折叠钮 → close） ----
  it('有历史：Tab 依次 release→折叠钮→close→release，Shift+Tab 反向，焦点不出 dialog', () => {
    const container = mount({
      version: '0.28.0',
      notes: ['甲条'],
      history: [{ version: '0.27.0', notes: ['乙条'] }],
    })
    const release = q(container, 'about-release')
    const toggle = q(container, 'about-history-toggle')
    const close = q(container, 'about-close')
    expect(toggle).not.toBeNull()
    expect(document.activeElement).toBe(close)

    press('Tab')
    expect(document.activeElement).toBe(release)
    press('Tab')
    expect(document.activeElement).toBe(toggle)
    press('Tab')
    expect(document.activeElement).toBe(close)
    press('Tab')
    expect(document.activeElement).toBe(release)
    press('Tab', { shiftKey: true })
    expect(document.activeElement).toBe(close)
    press('Tab', { shiftKey: true })
    expect(document.activeElement).toBe(toggle)
  })

  it('三站档下 Esc 关窗', () => {
    let closed = 0
    mount({
      notes: ['甲条'],
      history: [{ version: '0.27.0', notes: ['乙条'] }],
      onClose: () => {
        closed += 1
      },
    })
    press('Escape')
    expect(closed).toBe(1)
  })

  it('说明区获焦时方向键／PageUp／PageDown／空格不被劫持（defaultPrevented === false，走原生滚动）', () => {
    const container = mount({ version: '0.28.0', notes: ['甲条', '乙条'] })
    const release = q(container, 'about-release') as HTMLElement
    act(() => {
      release.focus()
    })
    expect(document.activeElement).toBe(release)
    for (const key of ['ArrowDown', 'PageDown', 'ArrowUp', 'PageUp', ' ']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      act(() => {
        release.dispatchEvent(event)
      })
      expect(event.defaultPrevented, `key=${key}`).toBe(false)
    }
  })

  // ---- A10：历史折叠有无 ----
  it('history 为 null／[] 时折叠钮与历史区都不在 DOM', () => {
    for (const history of [null, []] as const) {
      const container = mount({ version: '0.28.0', notes: ['甲条'], history })
      expect(q(container, 'about-history-toggle')).toBeNull()
      expect(q(container, 'about-history')).toBeNull()
    }
  })

  it('history 非空时折叠钮紧跟条目列表之后、同属说明区', () => {
    const container = mount({
      version: '0.28.0',
      notes: ['甲条'],
      history: [{ version: '0.27.0', notes: ['乙条'] }],
    })
    const toggle = q(container, 'about-history-toggle')
    const list = container.querySelector('.about__release-list')
    expect(toggle?.previousElementSibling).toBe(list)
    expect(toggle?.parentElement).toBe(q(container, 'about-release'))
  })

  // ---- A11：历史折叠默认与展开 ----
  it('默认收起：aria-expanded=false、内容 hidden；点击展开→true／可见；再点回收起', () => {
    const container = mount({
      version: '0.28.0',
      notes: ['甲条'],
      history: [
        { version: '0.27.0', notes: ['乙条'] },
        { version: '0.26.0', notes: ['丙条'] },
      ],
    })
    const toggle = q(container, 'about-history-toggle') as HTMLButtonElement
    const panel = q(container, 'about-history') as HTMLElement
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('aria-controls')).toBe('about-history')
    expect(panel.hidden).toBe(true)

    act(() => {
      toggle.focus()
      toggle.click()
    })
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(panel.hidden).toBe(false)
    // 展开后焦点留在钮上，不跳到第一条历史
    expect(document.activeElement).toBe(toggle)

    act(() => {
      toggle.click()
    })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(panel.hidden).toBe(true)
  })

  it('历史条目按 props 顺序渲染（渲染层不排序），每组自成 aria-label 区域', () => {
    const container = mount({
      version: '0.28.0',
      notes: ['甲条'],
      history: [
        { version: '0.10.0', notes: ['乙条'] },
        { version: '0.9.0', notes: ['丙条'] },
      ],
    })
    const versions = Array.from(container.querySelectorAll('.about__history-version')).map(
      (node) => node.textContent,
    )
    expect(versions).toEqual(['0.10.0', '0.9.0'])
    const entries = container.querySelectorAll('.about__history-entry')
    expect(entries).toHaveLength(2)
    expect(entries[0]?.querySelectorAll('.about__release-item')).toHaveLength(1)
    expect(entries[0]?.getAttribute('aria-label')).toBe('更新内容 0.10.0')
  })

  it('折叠钮带历史组数，chevron 是装饰（aria-hidden）', () => {
    const container = mount({
      version: '0.28.0',
      notes: ['甲条'],
      history: [
        { version: '0.27.0', notes: ['乙条'] },
        { version: '0.26.0', notes: ['丙条'] },
      ],
    })
    expect(container.querySelector('.about__history-count')?.textContent).toBe('2')
    expect(container.querySelector('.about__history-chevron')?.getAttribute('aria-hidden')).toBe(
      'true',
    )
  })

  it('无说明区时即使给了 history 也不渲染折叠钮（历史长在说明区里）', () => {
    const container = mount({
      version: '0.28.0',
      notes: [],
      history: [{ version: '0.27.0', notes: ['乙条'] }],
    })
    expect(q(container, 'about-release')).toBeNull()
    expect(q(container, 'about-history-toggle')).toBeNull()
  })

  // ---- M1-188 关窗复位：头注承诺「每次关窗再打开，历史折叠自动回落到收起」 ----
  it('展开 → 关 → 再开，历史区回落到收起（aria-expanded=false）', () => {
    const dialog = mountPersistent({
      open: true,
      version: '0.28.0',
      notes: ['甲条'],
      history: [{ version: '0.25.0', notes: ['乙条'] }],
    })

    act(() => {
      q(dialog.container, 'about-history-toggle')?.click()
    })
    expect(q(dialog.container, 'about-history-toggle')?.getAttribute('aria-expanded')).toBe('true')
    expect(q(dialog.container, 'about-history')?.hidden).toBe(false)

    // 关窗：组件不卸载（常驻挂载、open=false 只 return null），折叠状态还留在实例里。
    dialog.update({ open: false })
    expect(q(dialog.container, 'about-dialog')).toBeNull()

    // 再开：必须从收起态开始——这是头注与 QA 清单的同一句承诺。
    dialog.update({ open: true })
    expect(q(dialog.container, 'about-history-toggle')?.getAttribute('aria-expanded')).toBe('false')
    expect(q(dialog.container, 'about-history')?.hidden).toBe(true)
  })
})
