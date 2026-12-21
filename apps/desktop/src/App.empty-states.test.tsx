// @vitest-environment jsdom
/**
 * M1-169 空态（U1）与侧栏三态（U2），jsdom 腿、App 级。
 *
 * 为什么是 App 级：两处空态都挂在 App 的真实状态上（`activeId`／`blankDocument`／
 * `workspaceScanning`），单独测组件等于把这套判定抄进测试里自证。这里一律从 DOM 的
 * testid 与真实点击链走，不直调内部函数。
 *
 * 实测前提（票尾也记了）：**启动时应用就带着一篇空的「未命名.md」**（`app-store.ts`
 * 的 `createInitialStore`，`INITIAL_TEXT = ''`），所以 U1 的主场景是「空白文档」而不是
 * 「没有标签」——后者只有标签全关时才出现，本文件两条都覆盖。
 *
 * 装桥走 `?e2e=1`（只为了 `openTab`/`getTabs` 读数与关标签路径）；侧栏要用到
 * `showDirectoryPicker` 时按 `workspace-service.ts` 的探测口径桩 `window`，走的仍是
 * 真实 `choose()` → `scan()` 链路，不绕开 `workspaceScanning`。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EditorView } from '@codemirror/view'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import { SETTINGS_STORAGE_KEY } from './settings/local-settings'
import type { HostApi } from './shared/api'
import type { MdStudioTestBridge } from './testing/test-bridge'

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

type WindowWithBridge = Window & {
  __mdstudioTest?: MdStudioTestBridge
  showDirectoryPicker?: () => Promise<unknown>
}

/** 目录句柄最小结构（与 `workspace-service.ts` 的 `DirectoryHandleLike` 同形）。 */
interface FakeDir {
  readonly name: string
  readonly kind: 'directory'
  values(): AsyncIterable<unknown>
}

/**
 * 假目录：`gate` 兑现之前 `values()` 一直挂着——用来把「读取中」这一段拉到可观测的长度。
 * 不 gate 时直接吐子项。
 */
function fakeDir(name: string, children: () => Promise<readonly unknown[]>): FakeDir {
  return {
    name,
    kind: 'directory',
    async *values(): AsyncIterable<unknown> {
      for (const child of await children()) yield child
    },
  }
}

function deferred<T>(): { readonly promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

let root: Root | null = null
let container: HTMLDivElement | null = null

function bridge(): MdStudioTestBridge {
  const installed = (window as WindowWithBridge).__mdstudioTest
  if (!installed) throw new Error('桥未装上（?e2e=1 下应装）')
  return installed
}

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

function allTestid(id: string): HTMLElement[] {
  if (!container) throw new Error('未挂载')
  return [...container.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)]
}

function click(element: HTMLElement | null): void {
  if (!element) throw new Error('元素不在场')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function tabNames(): string[] {
  return bridge()
    .getTabs()
    .map((tab) => tab.name)
}

/** 等 React 把异步链路（`await choose()` / `await scan()`）的 setState 落完。 */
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
  await flush() // journal read / 设置诊断落地
}

/** 种子设置：只管 `recentFiles`，其余照默认形状（校验在 `@md-studio/host`）。 */
function seedRecents(paths: readonly string[]): void {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({
      version: 3,
      sidebar: { width: 260, collapsed: false },
      theme: 'system',
      autosave: { enabled: true, intervalMs: 2000 },
      editor: { fontSize: 16, focusMode: false, typewriterMode: false },
      recentFiles: paths,
    }),
  )
}

function editorView(): EditorView {
  const content = container?.querySelector<HTMLElement>('.cm-content') ?? null
  const view = content ? EditorView.findFromDOM(content) : null
  if (!view) throw new Error('CM6 view 未就绪')
  return view
}

beforeEach(() => {
  window.history.replaceState(null, '', '/?e2e=1')
  vi.mocked(readHostBridge).mockReturnValue({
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
  delete (window as WindowWithBridge).__mdstudioTest
  delete (window as WindowWithBridge).showDirectoryPicker
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('M1-169 U1 空白文档：编辑器上浮一层可见入口', () => {
  it('启动即带一篇空的未命名.md → 浮层在场，标题/指引/两个入口齐', async () => {
    await mount()

    // 前提：确实是「有标签但空白」，不是「没有标签」
    expect(tabNames()).toEqual(['未命名.md'])
    expect(testid('empty-blank-doc')).not.toBeNull()
    expect(testid('empty-no-tabs')).toBeNull()

    const block = testid('empty-blank-doc')
    expect(block?.classList.contains('app__empty--overlay')).toBe(true)
    expect(block?.querySelector('.app__empty-title')?.textContent?.trim()).toBe('开始写作')
    expect(block?.querySelector('.app__empty-lead')?.textContent?.trim()).not.toBe('')
    // 空白文档态的主按钮是「打开文件」（已经有一篇可写的新文档了，再点「新建」没有意义）
    expect(testid('empty-open-file')).not.toBeNull()
    expect(testid('empty-new')).toBeNull()
    expect(testid('empty-open-folder')).not.toBeNull()
  })

  it('一有字浮层立刻消失（不许挡住正在写的内容）', async () => {
    await mount()
    expect(testid('empty-blank-doc')).not.toBeNull()

    const view = editorView()
    act(() => {
      view.dispatch({ changes: { from: 0, insert: 'X' } })
    })

    expect(bridge().getTabs()[0]?.dirty).toBe(true)
    expect(testid('empty-blank-doc')).toBeNull()
    // 正文真的进去了（浮层消失不是靠卸载编辑器换来的）
    expect(container?.querySelector('.cm-content')?.textContent).toContain('X')
  })

  it('打开已有文件后浮层不再回来', async () => {
    const open = vi.fn(async () => [
      { name: '旧笔记.md', getFile: async () => ({ name: '旧笔记.md', text: async () => '# 旧' }) },
    ])
    ;(window as WindowWithBridge & { showOpenFilePicker?: unknown }).showOpenFilePicker = open
    await mount()

    click(testid('empty-open-file'))
    await flush()

    expect(open).toHaveBeenCalledOnce()
    expect(tabNames()).toContain('旧笔记.md')
    expect(testid('empty-blank-doc')).toBeNull()
  })
})

describe('M1-169 U1 无标签：标签全关时占满正文区', () => {
  it('关掉唯一（且干净）的标签 → 无标签空态，主按钮是「新建文档」', async () => {
    await mount()
    click(container?.querySelector<HTMLElement>('.tab__close[aria-label="关闭 未命名.md"]') ?? null)

    expect(tabNames()).toEqual([])
    expect(testid('empty-no-tabs')).not.toBeNull()
    expect(testid('empty-blank-doc')).toBeNull()
    expect(testid('empty-new')).not.toBeNull()
    expect(testid('empty-open-file')).toBeNull()
  })

  it('点「新建文档」→ 新标签回来、空白文档浮层接上（两态互相接得住）', async () => {
    await mount()
    click(container?.querySelector<HTMLElement>('.tab__close[aria-label="关闭 未命名.md"]') ?? null)
    expect(testid('empty-no-tabs')).not.toBeNull()

    click(testid('empty-new'))
    await flush()

    expect(tabNames()).toEqual(['未命名.md'])
    expect(testid('empty-no-tabs')).toBeNull()
    expect(testid('empty-blank-doc')).not.toBeNull()
  })
})

describe('M1-169 U1 最近打开：最多 3 条、显示文件名、title 是全路径', () => {
  it('5 条里只渲染前 3 条，正反斜杠两种路径都取到文件名', async () => {
    const paths = [
      'C:\\Users\\feng\\notes\\周报.md',
      '/home/dev/notes/日记.md',
      'C:\\Users\\feng\\notes\\ideas.markdown',
      'C:\\a\\b\\four.md',
      'C:\\a\\b\\five.md',
    ]
    seedRecents(paths)
    await mount()

    const items = allTestid('empty-recent')
    expect(items).toHaveLength(3)
    expect(items.map((item) => item.textContent?.trim())).toEqual([
      '周报.md',
      '日记.md',
      'ideas.markdown',
    ])
    // title 挂完整路径：同名文件在浮层上分不开，hover 要能看出来源
    expect(items.map((item) => item.getAttribute('title'))).toEqual(paths.slice(0, 3))
  })

  it('点最近一条真的走按路径读盘链（读不到就老实报错，不静默）', async () => {
    seedRecents(['C:\\Users\\feng\\notes\\周报.md'])
    await mount()

    click(testid('empty-recent'))
    await flush()

    // 浏览器腿没有这个路径的文件：走 `workspace.readFile` 的失败分支 → 状态栏报错
    expect(container?.textContent).toContain('打开失败')
    expect(container?.textContent).toContain('周报.md')
    expect(tabNames()).toEqual(['未命名.md'])
  })

  it('没有最近记录时不出这一块（空列表不留空标题）', async () => {
    await mount()
    expect(allTestid('empty-recent')).toHaveLength(0)
    expect(container?.querySelector('.app__empty-recent')).toBeNull()
  })
})

describe('M1-169 U2 侧栏「文件」：加载态与两种空态形状可分', () => {
  it('运行时不支持选文件夹 → 静态句「当前运行时不支持打开文件夹。」，没有按钮、不转圈', async () => {
    await mount()

    const block = testid('files-no-folder')
    expect(block).not.toBeNull()
    expect(block?.textContent?.trim()).toBe('当前运行时不支持打开文件夹。')
    expect(testid('files-open-folder')).toBeNull()
    expect(testid('files-loading')).toBeNull()
    expect(testid('files-empty')).toBeNull()
  })

  it('支持但还没选 → 「还没有打开文件夹。」＋可点的「选择文件夹」', async () => {
    ;(window as WindowWithBridge).showDirectoryPicker = async () => fakeDir('notes', async () => [])
    await mount()

    const block = testid('files-no-folder')
    expect(block).not.toBeNull()
    expect(block?.textContent).toContain('还没有打开文件夹。')
    expect(testid('files-open-folder')).not.toBeNull()
    expect(testid('files-loading')).toBeNull()
  })

  it('扫描在途 → 转圈＋「读取中…」，扫完变静态的空文件夹句', async () => {
    const gate = deferred<void>()
    ;(window as WindowWithBridge).showDirectoryPicker = async () =>
      fakeDir('notes', async () => {
        await gate.promise
        return []
      })
    await mount()

    click(testid('files-open-folder'))
    await flush()

    const busy = testid('files-loading')
    expect(busy).not.toBeNull()
    expect(busy?.getAttribute('role')).toBe('status')
    expect(busy?.textContent?.trim()).toBe('读取中…')
    // 「动的」这一半：转圈元素在场（真的在转归 e2e 的 getAnimations 取证）
    expect(busy?.querySelector('.app__spinner')).not.toBeNull()
    // 侧栏头部不许同时说「未打开文件夹」：同一块里两种说法会自相矛盾
    expect(container?.querySelector('.app__sidebar-root')?.textContent?.trim()).toBe('读取中…')
    // 加载中不许同时摆出空态结论（否则用户还是分不清在读还是读完了）
    expect(testid('files-empty')).toBeNull()
    expect(testid('files-no-folder')).toBeNull()

    await act(async () => {
      gate.resolve()
      await Promise.resolve()
    })
    await flush()

    expect(testid('files-loading')).toBeNull()
    const empty = testid('files-empty')
    expect(empty).not.toBeNull()
    expect(empty?.textContent?.trim()).toBe('这个文件夹里没有 Markdown 文件')
    expect(empty?.querySelector('.app__spinner')).toBeNull()
  })

  it('扫到 md 文件时直接出树（加载态收掉，不被空态截胡）', async () => {
    ;(window as WindowWithBridge).showDirectoryPicker = async () =>
      fakeDir('notes', async () => [
        {
          name: '笔记.md',
          kind: 'file',
          getFile: async () => ({ name: '笔记.md', text: async () => '# 笔记' }),
        },
      ])
    await mount()

    click(testid('files-open-folder'))
    await flush()

    expect(testid('files-loading')).toBeNull()
    expect(testid('files-empty')).toBeNull()
    expect(container?.querySelector('.tree')).not.toBeNull()
    expect(container?.textContent).toContain('笔记.md')
  })

  it('选择器取消 → 不转圈、退回「还没有打开文件夹。」', async () => {
    ;(window as WindowWithBridge).showDirectoryPicker = async () => {
      const abort = new Error('用户取消')
      abort.name = 'AbortError'
      throw abort
    }
    await mount()

    click(testid('files-open-folder'))
    await flush()

    expect(testid('files-loading')).toBeNull()
    expect(testid('files-no-folder')).not.toBeNull()
    expect(container?.textContent).toContain('已取消打开文件夹')
  })
})

/**
 * M1-260 空态按钮主次类名归属与禁用位（1.5 三颗按钮统一）。
 *
 * jsdom 不应用样式表，这里钉「类名归属」与 `disabled` 位本身：主/次两级靠
 * `app__empty-primary`／`app__empty-secondary` 成对成立；置灰的透明度由全局
 * `button:disabled` 规则承担，视觉面归真渲染层读数（票尾）。
 */
describe('M1-260 空态按钮主次类名归属与禁用位', () => {
  it('运行时无 picker 能力：主次成对，空文档「选择文件夹」禁用', async () => {
    await mount()

    expect(testid('empty-open-file')?.classList.contains('app__empty-primary')).toBe(true)
    const secondary = testid('empty-open-folder')
    expect(secondary?.classList.contains('app__empty-secondary')).toBe(true)
    expect(secondary?.classList.contains('app__empty-primary')).toBe(false)
    expect((secondary as HTMLButtonElement | null)?.disabled).toBe(true)
  })

  it('有 picker 能力：空文档「选择文件夹」可点，侧栏那颗是主按钮', async () => {
    ;(window as WindowWithBridge).showDirectoryPicker = async () => fakeDir('notes', async () => [])
    await mount()

    expect((testid('empty-open-folder') as HTMLButtonElement | null)?.disabled).toBe(false)
    expect(testid('empty-open-folder')?.classList.contains('app__empty-secondary')).toBe(true)
    expect(testid('files-open-folder')?.classList.contains('app__empty-primary')).toBe(true)
  })
})
