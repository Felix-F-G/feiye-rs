// @vitest-environment jsdom
/**
 * m1-195 文件树手动刷新入口，App 级 jsdom 腿。
 *
 * 为什么在 App 层：入口本身是一个钮，但票面要的三件事全在编排里——「触发后真的走既有
 * rescan 链」「刷新后展开态与选区保持（m1-190 §6 锚定＋定点展开）」「in-flight 单飞不
 * 重入」。组件级测法只能把这套编排抄进测试自证，所以这里一律从 DOM 的真实入口驱动，
 * 断言只看 DOM 与「scan 被调了几次」。
 *
 * 工作区腿走**真实** `showDirectoryPicker` → `scan()` 链路（同 `App.empty-states.test.tsx`
 * 的口径），句柄是手搓假目录：`values()` 每次被扫时给测试回调一次机会，所以
 * 「扫了几次」「这次扫到什么」都在测试手里——外部新增文件后树**不动**，正是 ADR-0025 §7
 * 说的「超 watch 覆盖、要靠手动刷新」的场景。
 *
 * 不碰虚拟表（`bridge().search.setFiles`）：那条腿一变表就自动重扫，没法把「刷新」与
 * 「自动推送」分开，测出来的绿证明不了入口干活。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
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

/** `scan()` 每往里走一层就调一次 `values()`；根目录那次就是「又扫了一遍」的信号。 */
function dir(name: string, children: () => Promise<readonly unknown[]>, onScan?: () => void): FakeDir {
  return {
    name,
    kind: 'directory',
    async *values(): AsyncIterable<unknown> {
      onScan?.()
      for (const child of await children()) yield child
    },
  }
}

/** 假文件：`scan` 只读名字，内容留到点开时再取（与真实适配器同一口径）。 */
function file(name: string): unknown {
  return {
    name,
    kind: 'file',
    getFile: async () => ({ name, text: async () => `# ${name}` }),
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

function click(element: HTMLElement | null): void {
  if (!element) throw new Error('元素不在场')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

/** 树行（排除大纲面板：那里的行同样是 `role="treeitem"`，M1-200）。 */
function rows(): HTMLButtonElement[] {
  return [...(container?.querySelectorAll<HTMLButtonElement>('.tree [role="treeitem"]') ?? [])]
}

function rowByPath(path: string): HTMLButtonElement {
  const found = rows().find((row) => row.dataset.path === path) ?? null
  if (!found) throw new Error(`行不在场：${path}`)
  return found
}

function rowPaths(): string[] {
  return rows().map((row) => row.dataset.path ?? '')
}

function press(element: HTMLElement, key: string): void {
  act(() => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
}

function rightClick(element: HTMLElement): void {
  act(() => {
    element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 40, clientY: 60 }))
  })
}

function tabIds(): string[] {
  return bridge().getTabs().map((tab) => tab.id)
}

/**
 * 同一拍连点：两次点击都落在同一个 `act()` 里，中间不 flush——第二次点击时
 * `treeRefreshing` 还没进 DOM，只有 ref 闸挡得住（state 闸在这一拍里放行）。
 */
function clickTwiceInOneAct(element: HTMLElement): void {
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

/** 状态栏文案（失败腿读它：失败必须让用户看见，不许静默）。 */
function statusText(): string {
  return container?.querySelector('.app__statusbar')?.textContent?.trim() ?? ''
}

/** 菜单里全部 `menuitem`（在飞期用它们断 `disabled` 与「点下去也不加 scan」）。 */
function menuItems(): HTMLButtonElement[] {
  return [...(container?.querySelectorAll<HTMLButtonElement>('.tree-menu [role="menuitem"]') ?? [])]
}

/** 等 React 把异步链路（`choose()` / `scan()`）的 setState 落完。 */
async function flush(): Promise<void> {
  // 只排微任务：刷新链路每层一个微任务，两三拍会读成假红，所以多排几拍。
  // 注意它**等不到**最短在飞（产品侧 `REFRESH_MIN_BUSY_MS`＝150ms）——空闲态要 `settle()`。
  await act(async () => {
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve()
  })
}

/**
 * 等「最短在飞」窗口过去（#W27 D2：`refreshTree` 把 `sleep(150)` 与 rescan 一起 await，
 * 所以 scan 立刻发、钮的 `disabled`／`aria-busy` 要到 150ms 后才撤）。空闲态断言与
 * 「焦点已交回钮」断言一律放在它之后，不要拿 `flush()` 当场读（当场读到的是在飞态）。
 */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 250))
  })
  await flush()
}

async function mount(): Promise<void> {
  await act(async () => {
    root?.render(<App />)
  })
  await flush()
}

/** 从「还没有打开文件夹」点开工作区（真实 `choose()` → `scan()` 链路）。 */
async function openWorkspace(): Promise<void> {
  click(testid('files-open-folder'))
  await flush()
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

describe('m1-195 手动刷新入口：走既有 rescan 链', () => {
  it('外部新增的文件，点刷新后才进树（入口真的重扫了一遍）', async () => {
    let scans = 0
    const kids: unknown[] = [file('旧.md')]
    ;(window as WindowWithBridge).showDirectoryPicker = async () =>
      dir('notes', async () => kids, () => {
        scans += 1
      })
    await mount()
    await openWorkspace()

    // 前提：工作区已开、树已出、扫了且只扫了一次
    expect(scans).toBe(1)
    expect(rowPaths()).toEqual(['旧.md'])
    const refresh = testid('files-refresh')
    expect(refresh).not.toBeNull()
    expect(refresh?.getAttribute('aria-label')).toBe('刷新文件树')

    // 外部（资源管理器）新增：这条腿上没有任何推送，树必须原地不动
    kids.push(file('新.md'))
    expect(rowPaths()).toEqual(['旧.md'])

    click(refresh)
    await flush()

    expect(scans).toBe(2)
    expect(rowPaths()).toEqual(['旧.md', '新.md'])
  })

  it('树右键菜单的「刷新」是次入口：与头部的钮同一条链、同一个单飞闸', async () => {
    let scans = 0
    const kids: unknown[] = [file('旧.md')]
    ;(window as WindowWithBridge).showDirectoryPicker = async () =>
      dir('notes', async () => kids, () => {
        scans += 1
      })
    await mount()
    await openWorkspace()
    expect(scans).toBe(1)

    kids.push(file('新.md'))
    rightClick(rowByPath('旧.md'))

    // 两个入口同时在场；节点菜单末项是「刷新文件树」（Designer 稿 §3）
    expect(testid('files-refresh')).not.toBeNull()
    const items = [...(container?.querySelectorAll<HTMLElement>('.tree-menu [role="menuitem"]') ?? [])]
    expect(items.at(-1)?.dataset.testid).toBe('tree-menu-refresh')
    expect(items.at(-1)?.textContent?.trim()).toBe('刷新文件树')
    expect(testid('tree-menu')?.getAttribute('aria-label')).toBe('文件操作')

    click(testid('tree-menu-refresh'))
    await flush()

    expect(testid('tree-menu')).toBeNull()
    expect(scans).toBe(2)
    expect(rowPaths()).toContain('新.md')

    // 「新建」菜单（空白处／`files-new`）同样有末项刷新——两处入口各自可达。
    // 空白处右键：目标必须是 `.tree` 本身（行的右键会走节点菜单）
    act(() => {
      const tree = container?.querySelector<HTMLElement>('.tree')
      tree?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 30, clientY: 90 }))
    })
    expect(testid('tree-menu')?.getAttribute('aria-label')).toBe('新建')
    expect(testid('tree-menu-refresh')?.textContent?.trim()).toBe('刷新文件树')
    press(testid('tree-menu') as HTMLElement, 'Escape')
  })

  it('刷新后展开态与选区保持：两层目录仍展开、焦点与标签仍在那篇文件上', async () => {
    let scans = 0
    ;(window as WindowWithBridge).showDirectoryPicker = async () =>
      dir(
        'notes',
        async () => [
          dir('docs', async () => [dir('deep', async () => [file('a.md')]), file('b.md')]),
        ],
        () => {
          scans += 1
        },
      )
    await mount()
    await openWorkspace()

    // 展开两层：根下只有 docs 一行是可见的
    expect(rowPaths()).toEqual(['docs'])
    click(rowByPath('docs'))
    click(rowByPath('docs/deep'))
    expect(rowPaths()).toEqual(['docs', 'docs/deep', 'docs/deep/a.md', 'docs/b.md'])

    // 选中（＝roving tabindex 停靠）并打开那篇文件：先按键盘/指针把焦点放到行上，
    // 点开之后焦点交给编辑器（树里那条 roving 停靠点仍留在原地）
    await act(async () => {
      rowByPath('docs/deep/a.md').focus()
    })
    click(rowByPath('docs/deep/a.md'))
    await flush()
    expect(rowByPath('docs/deep/a.md').tabIndex).toBe(0)
    const tabsBefore = tabIds()
    expect(bridge().getTabs().map((tab) => tab.name)).toContain('a.md')

    // 主入口是「钮」：用户点完钮，焦点必须还在钮上（D1：刷新只搬树，不许把焦点抢进树）。
    const refresh = testid('files-refresh') as HTMLButtonElement
    refresh.focus()
    expect(document.activeElement).toBe(refresh)
    click(refresh)
    await flush()
    // 在飞期钮 disabled、浏览器把焦点退回 body；`source='sidebar'` 的收尾 effect 会在
    // `treeRefreshing` 转 false 后把焦点接回钮——所以要等最短在飞过去再读。
    await settle()
    expect(refresh.disabled).toBe(false)

    // 真的重扫了（不是把旧树原样留着糊过去）
    expect(scans).toBe(2)
    // 展开态：两层都还 expanded，不是退回只剩根
    expect(rowPaths()).toEqual(['docs', 'docs/deep', 'docs/deep/a.md', 'docs/b.md'])
    expect(rowByPath('docs').getAttribute('aria-expanded')).toBe('true')
    expect(rowByPath('docs/deep').getAttribute('aria-expanded')).toBe('true')
    // 选区：roving 停靠点还在那一行（R2）
    expect(rowByPath('docs/deep/a.md').tabIndex).toBe(0)
    // 焦点：刷新跑完之后也不许把焦点抢进树（D1）——上面那一断是点击前，这里才是关键
    expect(document.activeElement).toBe(refresh)
    expect(document.activeElement?.getAttribute('data-path')).toBeNull()
    expect(tabIds()).toEqual(tabsBefore)
  })

  it('in-flight 单飞：刷新在飞时连点只发一次 scan，钮禁用且报 aria-busy', async () => {
    let scans = 0
    let hold = false
    const gate = deferred<void>()
    ;(window as WindowWithBridge).showDirectoryPicker = async () =>
      dir(
        'notes',
        async () => {
          // 第二趟（＝刷新）挂在闸上，把「在飞」这段拉到可观测的长度
          if (hold) await gate.promise
          return [file('a.md')]
        },
        () => {
          scans += 1
        },
      )
    await mount()
    await openWorkspace()
    expect(scans).toBe(1)

    hold = true
    const refresh = testid('files-refresh') as HTMLButtonElement
    click(refresh)
    await flush()

    // 在飞：独立在飞标志，不复用 `workspaceScanning`——树行、根名都不许闪空
    // （Designer 稿 §5：刷新期间不出现 `files-loading`、根名不显示「读取中…」）
    expect(scans).toBe(2)
    expect(testid('files-loading')).toBeNull()
    expect(rowPaths()).toEqual(['a.md'])
    expect(container?.querySelector('.app__sidebar-root')?.textContent?.trim()).toBe('notes')
    expect(refresh.disabled).toBe(true)
    expect(refresh.getAttribute('aria-busy')).toBe('true')
    // 在飞的可见形态：钮内换成同盒转圈，盒不跳位
    expect(refresh.querySelector('.app__spinner')).not.toBeNull()

    // 连点第二下：钮此刻已 `disabled`，React 对禁用控件的 click 直接不派发，
    // 所以这一条证的是「用户点不动」；ref 闸本身由下面那条同一拍的用例证（那时钮还没 disabled）。
    click(refresh)
    await flush()
    expect(scans).toBe(2)

    await act(async () => {
      gate.resolve()
      await Promise.resolve()
    })
    await settle()

    expect(scans).toBe(2)
    expect(testid('files-loading')).toBeNull()
    expect(refresh.disabled).toBe(false)
    expect(refresh.getAttribute('aria-busy')).toBeNull()
    expect(refresh.querySelector('.app__spinner')).toBeNull()
    expect(refresh.querySelector('svg')).not.toBeNull()

    // 闸必须复位（不假死）：恢复后再点要能发第二趟 scan（断「闸放行」，不是「scan 成功」）。
    click(refresh)
    await settle()
    expect(scans).toBe(3)
    expect(refresh.disabled).toBe(false)
  })

  it('同一拍连点两次：只发一趟 scan（ref 闸，不是 state 闸）', async () => {
    let scans = 0
    let hold = false
    const gate = deferred<void>()
    ;(window as WindowWithBridge).showDirectoryPicker = async () =>
      dir(
        'notes',
        async () => {
          if (hold) await gate.promise
          return [file('a.md')]
        },
        () => {
          scans += 1
        },
      )
    await mount()
    await openWorkspace()
    expect(scans).toBe(1)

    hold = true
    const refresh = testid('files-refresh') as HTMLButtonElement
    // 两次点击之间没有 flush：第二次点击时 `treeRefreshing` 还没落 DOM。
    // state 闸在这里会放行（第三趟 scan），只有 ref 闸挡得住。
    clickTwiceInOneAct(refresh)
    await flush()
    expect(scans).toBe(2)

    await act(async () => {
      gate.resolve()
      await Promise.resolve()
    })
    await settle()
    expect(refresh.disabled).toBe(false)
  })

  it('钮在飞时点菜单项：同一条闸挡住，scan 不增（在飞菜单项全禁用）', async () => {
    let scans = 0
    let hold = false
    const gate = deferred<void>()
    ;(window as WindowWithBridge).showDirectoryPicker = async () =>
      dir(
        'notes',
        async () => {
          if (hold) await gate.promise
          return [file('a.md')]
        },
        () => {
          scans += 1
        },
      )
    await mount()
    await openWorkspace()
    expect(scans).toBe(1)

    // 菜单先开着，两个入口在同一拍里各点一次：此拍内 React 还没把 `treeRefreshing`
    // 渲成 `disabled`，两次点击都会被真正派发——scan 不增只能归因于 ref 闸，
    // 不是「禁用控件的 click 被 React 吞掉」那种空转绿。
    rightClick(rowByPath('a.md'))
    const refresh = testid('files-refresh') as HTMLButtonElement
    const item = testid('tree-menu-refresh') as HTMLButtonElement
    expect(item.disabled).toBe(false)

    hold = true
    act(() => {
      refresh.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      item.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(scans).toBe(2)
    expect(testid('tree-menu')).toBeNull()

    // 在飞期再开菜单，这时才该看到全禁用（R4 的在飞可见态）
    rightClick(rowByPath('a.md'))
    const items = menuItems()
    expect(items.map((node) => node.dataset.testid)).toContain('tree-menu-refresh')
    expect(items.every((node) => node.disabled)).toBe(true)

    await act(async () => {
      gate.resolve()
      await Promise.resolve()
    })
    await settle()
    // 在飞撤掉后菜单项必须恢复可用：刷新不许把菜单卡在禁用态（不假死）
    expect(items.every((node) => node.disabled)).toBe(false)
  })

  it('菜单项在飞时点钮：同一条闸挡住，scan 不增', async () => {
    let scans = 0
    let hold = false
    const gate = deferred<void>()
    ;(window as WindowWithBridge).showDirectoryPicker = async () =>
      dir(
        'notes',
        async () => {
          if (hold) await gate.promise
          return [file('a.md')]
        },
        () => {
          scans += 1
        },
      )
    await mount()
    await openWorkspace()
    expect(scans).toBe(1)

    // 同一拍：菜单项先发这一趟，钮那一下随后派发（那时钮还没 disabled）
    rightClick(rowByPath('a.md'))
    const refresh = testid('files-refresh') as HTMLButtonElement
    const item = testid('tree-menu-refresh') as HTMLButtonElement
    expect(refresh.disabled).toBe(false)

    hold = true
    act(() => {
      item.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      refresh.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(scans).toBe(2)
    expect(refresh.disabled).toBe(true)
    expect(refresh.getAttribute('aria-busy')).toBe('true')

    await act(async () => {
      gate.resolve()
      await Promise.resolve()
    })
    await settle()
    expect(refresh.disabled).toBe(false)
    expect(refresh.getAttribute('aria-busy')).toBeNull()
  })

  it('树内入口（右键菜单）刷新后，roving 停靠点仍在原行', async () => {
    let scans = 0
    ;(window as WindowWithBridge).showDirectoryPicker = async () =>
      dir(
        'notes',
        async () => [dir('docs', async () => [dir('deep', async () => [file('a.md')]), file('b.md')])],
        () => {
          scans += 1
        },
      )
    await mount()
    await openWorkspace()
    click(rowByPath('docs'))
    click(rowByPath('docs/deep'))
    await act(async () => {
      rowByPath('docs/deep/a.md').focus()
    })
    click(rowByPath('docs/deep/a.md'))
    await flush()
    expect(rowByPath('docs/deep/a.md').tabIndex).toBe(0)

    rightClick(rowByPath('docs/deep/a.md'))
    click(testid('tree-menu-refresh'))
    await flush()
    expect(scans).toBe(2)
    // 在飞期钮／菜单项都禁用，焦点按规范退回 body；空闲态与焦点落点要等最短在飞过去再读。
    await settle()

    // roving 停靠点（Tab 进树的落点）不许退回根：仍是那一行，且全场只有它是 0。
    expect(rowByPath('docs/deep/a.md').tabIndex).toBe(0)
    expect(
      rows()
        .filter((row) => row.tabIndex === 0)
        .map((row) => row.dataset.path),
    ).toEqual(['docs/deep/a.md'])
    // 树内触发的刷新必须把 DOM 焦点落回被右键那一行（D1 的 `restoreFocus: source === 'tree'`）。
    // 这一断只可能命中 rescan 收尾的 `requestTreeFocus`：菜单项被点时走 `item.run(); onClose()`，
    // `TreeMenu` **不归还 trigger 焦点**（TreeMenu.tsx:198-201），菜单一卸载焦点就落 body。
    // 也正因如此，上面那两条 tabIndex 断言与 `restoreFocus` 无关——roving 停靠点刷新前
    // 就已经是这一行，把树内分支关掉它们照样绿，只有这一条会读到 body。
    expect(document.activeElement?.getAttribute('data-path')).toBe('docs/deep/a.md')
  })

  it('刷新失败（scan reject）：树保持旧内容、状态栏报错、钮可重试', async () => {
    let scans = 0
    let fail = false
    ;(window as WindowWithBridge).showDirectoryPicker = async () =>
      dir(
        'notes',
        async () => {
          if (fail) throw new Error('EACCES: 拒绝访问')
          return [file('旧.md')]
        },
        () => {
          scans += 1
        },
      )
    await mount()
    await openWorkspace()
    expect(scans).toBe(1)
    expect(rowPaths()).toEqual(['旧.md'])

    fail = true
    const refresh = testid('files-refresh') as HTMLButtonElement
    click(refresh)
    await settle()

    // 失败面：树不空、不回根，状态栏让用户看见原因，钮能再点
    expect(scans).toBe(2)
    expect(rowPaths()).toEqual(['旧.md'])
    expect(testid('files-loading')).toBeNull()
    expect(container?.querySelector('.app__sidebar-root')?.textContent?.trim()).toBe('notes')
    expect(statusText()).toContain('读取文件夹失败')
    expect(refresh.disabled).toBe(false)
    expect(refresh.getAttribute('aria-busy')).toBeNull()

    // 可重试：第三趟扫成功，树仍是同一份内容
    fail = false
    click(refresh)
    await settle()
    expect(scans).toBe(3)
    expect(rowPaths()).toEqual(['旧.md'])
    expect(refresh.disabled).toBe(false)
  })
})
