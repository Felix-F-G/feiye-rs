// @vitest-environment jsdom
/**
 * M1-173 保存链「磁盘已被外部修改」确认（jsdom 腿，App 级）。
 *
 * 被测物是「原生 `window.confirm` → 自绘两键弹窗」这条替换链，以及它周围那圈并发
 * 语义。jsdom 里原生 confirm 恒 false（等于永远取消），所以这条判定面以前**测不了**；
 * 现在换成自绘弹窗，判定面才第一次可取证。
 *
 * 手法：`createBrowserFileService` 用假盘包一层（不动其它适配器能力，装配链照旧走
 * `services/index.ts` 真代码），`saveFile` 的读数是「真写过几次盘」——不是断言返回值。
 * 脏标签仍走真实编辑链路（CM6 `view.dispatch`），同 `App.tab-close.test.tsx`。
 *
 * **不要用 `await act(async …)` 等这条链**：本仓 jsdom 腿实测（M1-173 第一版整片超时）
 * 在「有保存请求挂起待答」时 async act 会卡在等 actQueue 排空上——挂起的那条 promise
 * 让队列永远不空，5s/20s 判超时，DOM 又在超时之后才被 afterEach 清掉，读数全串位。
 * 所以这里统一：**kick（不 await、不进 act）→ `flush()`（真定时器让微任务跑完 +
 * 同步 act 提交）→ 再 await 需要的那条 promise**。
 *
 * 覆盖的不变量（Chief 2026-11-23 裁定的 A/B 两条）：
 * ① 冲突后弹窗、单飞（挂起期间新保存返回 null、不写盘、不叠第二个弹窗、不顶掉 pending）；
 * ② 回答「继续保存」后**只有一次**写盘（mtime ＋ 内容各只变一次）；
 * ③ 取消＝零写、dirty 不动、`overwriteConfirm` 不清（下次保存仍要问）；
 * ④ 关窗保存序列 × 冲突：不叠第二层模态、退回 prompt、如实报已写盘数；
 * ⑤ 真卸载时挂起的询问按取消结算（promise 不悬挂）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EditorView } from '@codemirror/view'

import type { OpenFile, SaveResult } from '@md-studio/host'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import type { HostApi } from './shared/api'
import type { MdStudioTestBridge } from './testing/test-bridge'

/**
 * 假盘（hoisted：`vi.mock` 工厂先于 import 求值）。
 *
 * `content` / `mtime` / `writes` 是**唯一**的磁盘读数源：判定「写了几次」看 `writes`
 * 长度与 `mtime` 增量，不看 `saveFile` 的返回值（Chief 的钉法）。
 */
const disk = vi.hoisted(() => {
  const content = new Map<string, string>()
  const mtime = new Map<string, number>()
  const writes: { path: string; text: string }[] = []
  /** 下一次写这个路径时按「磁盘基线不符」返回 conflict（模拟保存前磁盘被外部改过）。 */
  const conflictOnce = new Set<string>()
  const START_MTIME = 1000

  function write(path: string, text: string): SaveResult {
    content.set(path, text)
    const next = (mtime.get(path) ?? START_MTIME) + 1
    mtime.set(path, next)
    writes.push({ path, text })
    return { mode: 'handle', name: path.split(/[\\/]/).pop() ?? path, pathHint: path, mtimeMs: next }
  }

  async function saveFile(file: OpenFile, text: string): Promise<SaveResult> {
    const path = file.pathHint ?? file.name
    // 消费式：只拦一次，用户确认覆盖之后必须真写进去
    if (conflictOnce.delete(path)) return { mode: 'conflict', diskMtimeMs: mtime.get(path) ?? 0 }
    return write(path, text)
  }

  async function saveFileAs(text: string, suggestedName: string): Promise<SaveResult | null> {
    return write(suggestedName, text)
  }

  return {
    content,
    mtime,
    writes,
    conflictOnce,
    saveFile,
    saveFileAs,
    reset(): void {
      content.clear()
      mtime.clear()
      writes.length = 0
      conflictOnce.clear()
    },
    seed(path: string, text: string): void {
      content.set(path, text)
      mtime.set(path, START_MTIME)
    },
  }
})

vi.mock('./services/browser-file-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/browser-file-service')>()
  const withFakeDisk: typeof actual.createBrowserFileService = (...args) => {
    const base = actual.createBrowserFileService(...args)
    return { ...base, saveFile: disk.saveFile, saveFileAs: disk.saveFileAs }
  }
  return { ...actual, createBrowserFileService: withFakeDisk }
})

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

type WindowWithBridge = Window & { __mdstudioTest?: MdStudioTestBridge }

const NOTE = 'C:\\w\\笔记.md'
const NOTE_TEXT = '# 原文'

let root: Root | null = null
let container: HTMLDivElement | null = null

function bridge(): MdStudioTestBridge {
  const installed = (window as WindowWithBridge).__mdstudioTest
  if (!installed) throw new Error('桥未装上（?e2e=1 下应装）')
  return installed
}

/** 关窗确认桥组在桥上是可选字段（只有装了该组才有），取用前先钉非空。 */
function closeDialog(): NonNullable<MdStudioTestBridge['closeConfirm']> {
  const group = bridge().closeConfirm
  if (!group) throw new Error('关窗确认桥组未装上')
  return group
}

function click(element: HTMLElement | null): void {
  if (!element) throw new Error('元素不在场')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

function has(id: string): boolean {
  return testid(id) !== null
}

function statusText(): string {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>('.app__meta')?.textContent ?? ''
}

function tabDirty(name: string): boolean {
  return bridge().getTabs().find((tab) => tab.name === name)?.dirty === true
}

/**
 * 把在途 promise 的后续与 React 更新推干净：真定时器放微任务跑完，再同步 act 提交。
 * `await act(async …)` 这条腿在本仓会卡住（见文件头），别改回去。
 */
async function flush(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })
  act(() => {})
}

async function until(predicate: () => boolean, label: string): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (predicate()) return
    await flush()
  }
  throw new Error(`等不到：${label}`)
}

/** 开一个带路径的标签并真实编辑一次（脏必须走 CM6 事务，不造假脏）。 */
function openAndDirty(name: string, path: string): void {
  act(() => {
    bridge().openTab(name, NOTE_TEXT, path)
  })
  const content = container?.querySelector<HTMLElement>('.cm-content') ?? null
  const view = content ? EditorView.findFromDOM(content) : null
  if (!view) throw new Error('CM6 view 未就绪')
  act(() => {
    view.dispatch({ changes: { from: 0, insert: 'X' } })
  })
  expect(tabDirty(name)).toBe(true)
}

/**
 * 让标签进入「磁盘已被外部修改」：先保存一次、由适配器报 conflict（`disk-changed`），
 * 这与真实链路「主进程 mtime 比对拦下写盘」同一落点，不是直接改 store。
 */
async function markDiskChanged(path: string): Promise<void> {
  disk.conflictOnce.add(path)
  const save = bridge().save()
  await flush()
  await save
  await flush()
  expect(disk.writes).toHaveLength(0)
}

/**
 * 拉起覆盖确认弹窗：交出那条「还没答」的保存 promise（它要等用户作答才 resolve）。
 *
 * 必须用对象包一层（`{ pending }`）。直接 `return pending` 会写成
 * `Promise<Promise<T>>`——JS 没有嵌套 promise，`await` 对 thenable 是递归展开的，
 * 调用点的 `await askOverwrite()` 会连带等内层那条保存 promise settle，
 * 于是整个用例挂到超时（且超时后 body 才续跑，报出来的只有 timeout，看不出死锁点）。
 * 返回对象则不触发展开。
 */
async function askOverwrite(): Promise<{ pending: Promise<string | null> }> {
  const pending = bridge().save()
  await flush()
  expect(has('overwrite-confirm')).toBe(true)
  return { pending }
}

beforeEach(() => {
  disk.reset()
  disk.seed(NOTE, NOTE_TEXT)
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
    await flush()
    act(() => {
      current.unmount()
    })
  }
  container?.remove()
  container = null
  delete (window as WindowWithBridge).__mdstudioTest
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

async function mount(): Promise<void> {
  act(() => {
    root?.render(<App />)
  })
  await flush() // journal read 落地
}

describe('M1-173 覆盖确认（自绘，替换原生 window.confirm）', () => {
  it('冲突后弹窗；挂起期间再保存返回 null、零写、只有一个弹窗；「继续保存」只写一次', async () => {
    await mount()
    openAndDirty('笔记.md', NOTE)
    await markDiskChanged(NOTE)
    // 冲突本身不弹确认：先挂仲裁横幅，等用户再按一次保存
    expect(has('overwrite-confirm')).toBe(false)
    expect(tabDirty('笔记.md')).toBe(true)

    const { pending } = await askOverwrite()
    expect(testid('overwrite-confirm-title')?.textContent?.trim()).toBe('覆盖磁盘上的版本？')
    expect(testid('overwrite-confirm-message')?.textContent).toContain('笔记.md')
    expect(testid('overwrite-confirm-message')?.textContent).toContain('磁盘上已被外部修改')

    // 单飞：挂起期间的第二、第三次保存请求一律立即作废，不写盘、不叠弹窗、不顶掉 pending
    const again1 = bridge().save()
    await flush()
    await expect(again1).resolves.toBeNull()
    const again2 = bridge().save()
    await flush()
    await expect(again2).resolves.toBeNull()
    expect(disk.writes).toHaveLength(0)
    expect(disk.mtime.get(NOTE)).toBe(1000)
    expect(has('close-confirm')).toBe(false)
    expect(tabDirty('笔记.md')).toBe(true)

    // 「继续保存」＝只写一次：mtime 与内容各只动一次
    click(testid('overwrite-confirm-continue'))
    await expect(pending).resolves.toBe('X# 原文')
    await flush()
    expect(has('overwrite-confirm')).toBe(false)
    expect(disk.writes).toHaveLength(1)
    expect(disk.writes[0]?.path).toBe(NOTE)
    expect(disk.writes[0]?.text).toBe('X# 原文')
    expect(disk.mtime.get(NOTE)).toBe(1001)
    expect(tabDirty('笔记.md')).toBe(false)
  })

  it('「取消」零写、dirty 与 overwriteConfirm 都不清（下次保存仍要问）', async () => {
    await mount()
    openAndDirty('笔记.md', NOTE)
    await markDiskChanged(NOTE)

    const { pending } = await askOverwrite()
    click(testid('overwrite-confirm-cancel'))
    await expect(pending).resolves.toBeNull()
    await flush()

    expect(disk.writes).toHaveLength(0)
    expect(disk.mtime.get(NOTE)).toBe(1000)
    expect(tabDirty('笔记.md')).toBe(true)
    expect(statusText()).toContain('已取消保存')
    expect(has('overwrite-confirm')).toBe(false)

    // overwriteConfirm 未被清掉：再按保存还是同一问，不是直接覆盖
    const { pending: second } = await askOverwrite()
    expect(has('close-confirm')).toBe(false)
    click(testid('overwrite-confirm-cancel'))
    await expect(second).resolves.toBeNull()
    expect(disk.writes).toHaveLength(0)
  })

  it('挂起时来关窗请求：覆盖确认让位、只留一层模态、那条保存按取消结算', async () => {
    await mount()
    openAndDirty('笔记.md', NOTE)
    await markDiskChanged(NOTE)
    const { pending } = await askOverwrite()

    act(() => {
      closeDialog().open({ unsaved: 1 })
    })
    await flush()

    await expect(pending).resolves.toBeNull()
    expect(has('overwrite-confirm')).toBe(false)
    expect(has('close-confirm')).toBe(true)
    expect(closeDialog().state().mode).toBe('prompt')
    expect(disk.writes).toHaveLength(0)
    expect(tabDirty('笔记.md')).toBe(true)
  })

  it('关窗保存序列撞上冲突：不叠确认弹窗、退回 prompt 并如实报已保存数', async () => {
    await mount()
    disk.seed('C:\\w\\a.md', '# a')
    disk.seed('C:\\w\\b.md', '# b')
    openAndDirty('a.md', 'C:\\w\\a.md')
    openAndDirty('b.md', 'C:\\w\\b.md')
    // b 已经处于「磁盘被外部修改」待确认状态（保存前被适配器拦过一次）
    await markDiskChanged('C:\\w\\b.md')
    expect(tabDirty('b.md')).toBe(true)

    act(() => {
      closeDialog().open({ unsaved: 2 })
    })
    act(() => {
      closeDialog().answer('save-all')
    })
    await until(() => closeDialog().state().mode === 'prompt', '序列退回 prompt')

    const state = closeDialog().state()
    expect(state.note).toBe('已保存 1 个，「b.md」在磁盘上已被外部修改，先处理冲突。')
    expect(state.saveRuns).toBe(1)
    expect(has('overwrite-confirm')).toBe(false)
    // 序列不是原子的：只有 a 真写盘了，b 一个字节没动
    expect(disk.writes.map((write) => write.path)).toEqual(['C:\\w\\a.md'])
    expect(disk.mtime.get('C:\\w\\b.md')).toBe(1000)
    expect(tabDirty('b.md')).toBe(true)

    // overwriteConfirm 不清：关掉关窗弹窗之后，b 再存一次仍要问
    act(() => {
      closeDialog().answer('cancel')
    })
    act(() => {
      bridge().activateTab('b.md')
    })
    const { pending } = await askOverwrite()
    click(testid('overwrite-confirm-cancel'))
    await expect(pending).resolves.toBeNull()
    expect(disk.writes).toHaveLength(1)
  })

  it('真卸载时把挂起的询问按取消结算（promise 不悬挂）', async () => {
    await mount()
    openAndDirty('笔记.md', NOTE)
    await markDiskChanged(NOTE)
    const { pending } = await askOverwrite()

    const current = root
    root = null
    act(() => {
      current?.unmount()
    })

    await expect(pending).resolves.toBeNull()
    expect(disk.writes).toHaveLength(0)
  })
})
