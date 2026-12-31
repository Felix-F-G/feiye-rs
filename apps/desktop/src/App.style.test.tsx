// @vitest-environment jsdom
/**
 * M1-251 外观（形状轴）App 级：设置里的 `style` → `<html data-style>` ＋ 四栏高，切皮当场生效。
 *
 * jsdom 不排版，这里锁四件事：
 * 1. 启动就按设置写 `dataset.style` 与四个 `--shell-*-height`（不是等用户动一次）；
 * 2. 面板点「外观」那一项后属性与四栏高整套换掉、设置落盘、不重载页面；
 * 3. `data-style` 与 `data-theme` 两轴独立（切皮不动主题）；
 * 4. 用户可见文案是「平铺风」「卡片风」＋各一句说明（锋哥 2026-11-30 改名），
 *    不出现内部 id 与品牌名。
 * 真实像素与焦点环由 e2e 腿证（本容器无 DISPLAY，见 AGENTS.md「环境事实」）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EditorView } from '@codemirror/view'
import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import { SETTINGS_STORAGE_KEY } from './settings/local-settings'
import type { HostApi } from './shared/api'

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

let root: Root | null = null
let container: HTMLDivElement | null = null

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

/** 根上内联的四栏高（顺序固定，方便一次比对整套皮）。 */
function shellHeights(): readonly string[] {
  return [
    '--shell-titlebar-height',
    '--shell-command-bar-height',
    '--shell-status-bar-height',
    '--shell-tabstrip-height',
  ].map((name) => document.documentElement.style.getPropertyValue(name).trim())
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function mount(): Promise<void> {
  await act(async () => {
    root?.render(<App />)
  })
  await flush()
}

async function clickTestId(id: string): Promise<void> {
  await act(async () => {
    testid(id)?.click()
  })
  await flush()
}

/** 全形设置种子：读取发生在 App 挂载时，所以必须在 `mount()` 之前写。 */
function seedSettings(style: 'settings' | 'outlook', theme = 'light'): void {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({
      version: 3,
      style,
      sidebar: { width: 300, collapsed: false },
      theme,
      autosave: { enabled: true, intervalMs: 2000 },
      editor: { fontSize: 16, focusMode: false, typewriterMode: false },
      recentFiles: [],
    }),
  )
}

function storedStyle(): string | undefined {
  const raw = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}') as { style?: string }
  return raw.style
}

beforeEach(() => {
  window.history.replaceState(null, '', '/?e2e=1')
  vi.mocked(readHostBridge).mockReturnValue({
    describe: vi.fn(() => Promise.resolve({ version: '1.1.0' })),
    journal: {
      read: vi.fn(() => Promise.resolve([])),
      write: vi.fn(() => Promise.resolve()),
      clear: vi.fn(() => Promise.resolve()),
      flush: vi.fn((): void => undefined),
    },
  } as unknown as HostApi)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  const current = root
  root = null
  if (current) {
    await act(async () => {
      current.unmount()
    })
  }
  container?.remove()
  container = null
  Reflect.deleteProperty(window, 'matchMedia')
  delete document.documentElement.dataset['theme']
  delete document.documentElement.dataset['style']
  for (const name of [
    '--shell-titlebar-height',
    '--shell-command-bar-height',
    '--shell-status-bar-height',
    '--shell-tabstrip-height',
  ]) {
    document.documentElement.style.removeProperty(name)
  }
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('M1-251 外观：启动按设置落 data-style 与四栏高', () => {
  it('存的是设置风：启动即 data-style=settings ＋ 44/44/28/36', async () => {
    seedSettings('settings')
    await mount()

    expect(document.documentElement.dataset['style']).toBe('settings')
    // 标题行两套已统一 44（锋哥 2026-11-30 拍板 A），两套的差只剩状态栏与标签条。
    expect(shellHeights()).toEqual(['44px', '44px', '28px', '36px'])
  })

  it('存的是邮件风：启动即 data-style=outlook ＋ 44/44/26/34', async () => {
    seedSettings('outlook')
    await mount()

    expect(document.documentElement.dataset['style']).toBe('outlook')
    expect(shellHeights()).toEqual(['44px', '44px', '26px', '34px'])
  })

  it('设置里没有 style 键（老文件）：按缺省皮 outlook 起，不是留空属性', async () => {
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        version: 3,
        sidebar: { width: 260, collapsed: false },
        theme: 'light',
        autosave: { enabled: true, intervalMs: 2000 },
        editor: { fontSize: 16, focusMode: false, typewriterMode: false },
        recentFiles: [],
      }),
    )
    await mount()

    expect(document.documentElement.dataset['style']).toBe('outlook')
    expect(shellHeights()).toEqual(['44px', '44px', '26px', '34px'])
  })
})

describe('M1-251 外观：面板切皮当场生效', () => {
  it('设置风 → 点邮件风：属性／四栏高／落盘三处一起换，主题轴不动', async () => {
    seedSettings('settings', 'light')
    await mount()
    expect(document.documentElement.dataset['theme']).toBe('light')

    await clickTestId('open-settings')
    expect(testid('settings-panel')).not.toBeNull()
    // 当前选中项可辨：平铺风按下、卡片风没按下
    expect(testid('style-settings')?.getAttribute('aria-pressed')).toBe('true')
    expect(testid('style-outlook')?.getAttribute('aria-pressed')).toBe('false')

    await clickTestId('style-outlook')

    expect(document.documentElement.dataset['style']).toBe('outlook')
    expect(shellHeights()).toEqual(['44px', '44px', '26px', '34px'])
    expect(storedStyle()).toBe('outlook')
    // 两轴独立：切皮不许顺手改主题
    expect(document.documentElement.dataset['theme']).toBe('light')
    expect(testid('style-outlook')?.getAttribute('aria-pressed')).toBe('true')
  })

  it('切过去再切回来：四栏高回到原来那套（不残留、不重载页面）', async () => {
    seedSettings('outlook')
    await mount()
    await clickTestId('open-settings')

    await clickTestId('style-settings')
    // 切皮后仍要按新皮重注入：两套现只在状态栏/标签条两列有差，这两个数就是重注入的证据。
    expect(shellHeights()).toEqual(['44px', '44px', '28px', '36px'])
    await clickTestId('style-outlook')
    expect(shellHeights()).toEqual(['44px', '44px', '26px', '34px'])
    expect(storedStyle()).toBe('outlook')
    // 面板还是同一个（不重载页面）
    expect(testid('settings-panel')).not.toBeNull()
  })

  it('用户可见文案是「平铺风」「卡片风」＋各一句说明：无内部 id、无品牌名', async () => {
    seedSettings('outlook')
    await mount()
    await clickTestId('open-settings')

    const panel = testid('settings-panel')
    // 只量「外观」这一组：面板页脚本来就写着产品名与版本（M1-33），那不是本票文案面
    const group = Array.from(panel?.querySelectorAll('section.settings__group') ?? []).find(
      (section) => section.querySelector('h2')?.textContent === '外观',
    )
    expect(group, '设置面板应有「外观」一组').toBeTruthy()
    expect(group?.textContent).toContain('平铺风')
    expect(group?.textContent).toContain('卡片风')
    // 各配一句说明（不是只有名字）：两句逐字钉住，防下次改名又回到看不懂的状态
    expect(group?.textContent).toContain('细线分区，内容铺满窗口')
    expect(group?.textContent).toContain('内容装进卡片，带圆角与阴影')
    // 形状轴的内部 id 不上用户面（data-style 里才用它们），品牌名同理
    expect(group?.textContent).not.toMatch(/settings|outlook/i)
    expect(group?.textContent).not.toMatch(/HEHYMD|md-studio|扉页|Feiye/i)
  })
})

describe('R7-6 2.1.0：护眼模式 + 字体设置 + mac 风格', () => {
  it('护眼模式开关：默认关、勾选后 html[data-eye-care="1"]、落盘、取消后移除', async () => {
    seedSettings('outlook')
    await mount()
    expect(document.documentElement.dataset['eyeCare']).toBeUndefined()

    await clickTestId('open-settings')
    const toggle = testid('eye-care-toggle') as HTMLInputElement
    expect(toggle).not.toBeNull()
    await act(async () => {
      toggle.click()
    })
    await flush()
    expect(document.documentElement.dataset['eyeCare']).toBe('1')
    const stored = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}') as {
      eyeCare?: boolean
    }
    expect(stored.eyeCare).toBe(true)

    await act(async () => {
      toggle.click()
    })
    await flush()
    expect(document.documentElement.dataset['eyeCare']).toBeUndefined()
  })

  it('字体设置（2.1.1）：下拉选预设 → html 内联变量写入、落盘；选「默认」清空；选「自定义…」出输入框', async () => {
    seedSettings('outlook')
    await mount()
    await clickTestId('open-settings')
    // 2.1.1：字体改为 <select>（预设 + 自定义…），不再用 datalist（WebView2 只显示当前项）。
    const body = testid('font-family') as HTMLSelectElement
    expect(body).not.toBeNull()
    expect(body.tagName).toBe('SELECT')
    // 下拉里必须同时有多个可选预设（E-2 第二条：不能只显示当前项）。
    const bodyOptions = [...body.options].map((option) => option.textContent)
    expect(bodyOptions.length).toBeGreaterThan(5)
    expect(bodyOptions).toContain('微软雅黑')
    expect(bodyOptions).toContain('自定义…')
    const code = testid('code-font-family') as HTMLSelectElement
    expect(code).not.toBeNull()
    expect(code.tagName).toBe('SELECT')

    const selectValue = async (select: HTMLSelectElement, value: string): Promise<void> => {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
        setter?.call(select, value)
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await flush()
    }

    await selectValue(body, 'Microsoft YaHei')
    expect(document.documentElement.style.getPropertyValue('--md-font-family')).toBe('Microsoft YaHei')
    expect(body.value).toBe('Microsoft YaHei')

    await selectValue(code, 'Consolas')
    expect(document.documentElement.style.getPropertyValue('--md-mono-font-family')).toBe('Consolas')
    const stored = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}') as {
      editor?: { fontFamily?: string; codeFontFamily?: string }
    }
    expect(stored.editor?.fontFamily).toBe('Microsoft YaHei')
    expect(stored.editor?.codeFontFamily).toBe('Consolas')

    await selectValue(body, '')
    expect(document.documentElement.style.getPropertyValue('--md-font-family')).toBe('')
    expect((JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}') as { editor?: { fontFamily?: string } }).editor?.fontFamily).toBe('')

    // 自定义… → 出现输入框，输入后即时生效 + 落盘。
    await selectValue(body, '__custom__')
    const custom = testid('font-family-custom') as HTMLInputElement
    expect(custom).not.toBeNull()
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(custom, '思源宋体')
      custom.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await flush()
    expect(document.documentElement.style.getPropertyValue('--md-font-family')).toBe('思源宋体')
    expect(body.value).toBe('__custom__')
  })

  it('选中文字后选正文字体：只对选区包行内字体 span（不改整篇设置）；无选区时整篇生效', async () => {
    seedSettings('outlook')
    await mount()
    await act(async () => {
      testid('editor')?.querySelector('.cm-content')
    })
    const dom = container?.querySelector<HTMLElement>('.cm-editor') ?? null
    expect(dom).not.toBeNull()
    const view = EditorView.findFromDOM(dom!)
    expect(view).not.toBeNull()
    await act(async () => {
      view!.dispatch({ changes: { from: 0, insert: '第一段普通文本' } })
      view!.dispatch({ selection: { anchor: 0, head: 3 } })
    })
    await flush()
    await clickTestId('open-settings')
    const body = testid('font-family') as HTMLSelectElement
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
      setter?.call(body, 'Microsoft YaHei')
      body.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await flush()
    const text = view!.state.doc.toString()
    expect(text).toContain(`<span style="font-family: 'Microsoft YaHei'">第一段</span>`)
    // 整篇设置没有被改（仍是默认空串）。
    expect(document.documentElement.style.getPropertyValue('--md-font-family')).toBe('')
    const stored = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}') as {
      editor?: { fontFamily?: string }
    }
    expect(stored.editor?.fontFamily ?? '').toBe('')
    // 换字体＝替换（不叠两层）；选「默认」＝清除选区字体 span。
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
      setter?.call(body, 'SimSun')
      body.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await flush()
    expect(view!.state.doc.toString()).toContain(`<span style="font-family: 'SimSun'">第一段</span>`)
    expect(view!.state.doc.toString()).not.toContain('Microsoft YaHei')
    await act(async () => {
      const docNow = view!.state.doc.toString()
      const spanStart = docNow.indexOf('第一段')
      view!.dispatch({ selection: { anchor: spanStart, head: spanStart + 3 } }) // 选 span 内的「第一段」
    })
    await flush()
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
      setter?.call(body, '')
      body.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await flush()
    expect(view!.state.doc.toString()).toContain('第一段')
    expect(view!.state.doc.toString()).not.toContain('<span')
  })

  it('mac 风格：设置面板出现「mac 风格」选项，点击后 data-style=mac 且落盘', async () => {
    seedSettings('outlook')
    await mount()
    await clickTestId('open-settings')
    const macBtn = testid('style-mac')
    expect(macBtn).not.toBeNull()
    expect(macBtn?.textContent).toContain('mac 风格')
    await act(async () => {
      macBtn?.click()
    })
    await flush()
    expect(document.documentElement.dataset['style']).toBe('mac')
    const stored = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}') as { style?: string }
    expect(stored.style).toBe('mac')
  })
})
