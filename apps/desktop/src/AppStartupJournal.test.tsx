// @vitest-environment jsdom
/**
 * M1-44 红测取证：启动 1s 防抖 write 不得用空白投影覆写待恢复条目（数据安全，P2）。
 *
 * 机制三环（票面「机制」节，Host 读码＋Chief 核定 2026-11-15）：
 * ① `projectJournal` 按 `text !== savedText` 过滤（journal-sync.ts:24）——启动时标签全空白，
 *    投影成 `[]`。该环单测已由 M1-40 钉死（journal-sync.test.ts「空白草稿不落条」两态＋
 *    有内容对照），此处不重复钉，只作组合面前提。
 * ② 防抖尾巴 `journalBridge.write(buildJournalProjection())`（App.tsx:400-408，
 *    JOURNAL_DEBOUNCE_MS=1000 于 App.tsx:94）——守卫只有 M1-25 的 discard 授权（:404），
 *    没有 recovery 守卫：盘上有待恢复条目时，启动 1s 后 write([]) 把它整份抹掉
 *    （write 是覆盖式全量写，空数组即清空 journal）。
 * ③ `recovery` 仅内存驻留：App.tsx:374-375 `setRecovery(pending)` 只是 React state；
 *    写回只发生在用户点「恢复」（:1183 recoverJournalEntries → dispatch open/text）、
 *    「丢弃」才 clear（:1209）。横幅挂着期间盘上 journal 是唯一兜底，②把它抹掉后
 *    二次崩溃兜底即失（真机双崩溃复现归真机清单，票面「诚实边界」节）。
 *
 * 红测壳已删（修法落库转绿，断言一字不改，红测纪律先例 2cd4/438c）；对照组留壳外，
 * 证明装置正常、不是永久红。主断言取结果面（Chief 令 2026-11-15）：防抖推进＋微任务
 * flush 后，盘上 journal 末态（＝最后一次 write 的内容；一次没写即原条目）仍须包含
 * 待恢复条目；「写入集无空数组」为附加断言（调用面），堵「先抹后补」的半绿。
 * 落地修法＝两条写路径同源（buildJournalProjection）：read 未落定返回 null、两路都
 * 跳过（exit-flush null 语义既有）；横幅挂着期间把 pending 并回写入集（「合并写回」支）。
 * 第二写路径（退出 flush）与竞态守卫各有独立钉（本文件后两条）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JournalEntry } from '@md-studio/host'
import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import type { HostApi } from './shared/api'

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  // createServices（App 挂载时）也从这个模块导入 hasNativeFiles/describeHostError；
  // hasNativeFiles false＝浏览器腿语义（无原生文件），与无桥分支一致。
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

/** 盘上待恢复条目：text ≠ savedText（pendingRecoveries 过滤后保留，journal.ts:98-100）。 */
const PENDING: JournalEntry = {
  id: 'recover-me',
  name: '崩溃前.md',
  text: '# 崩溃前写的内容',
  savedText: '',
  updatedAt: 1234,
}

function setup(entries: readonly JournalEntry[]): {
  journal: {
    read: ReturnType<typeof vi.fn>
    write: ReturnType<typeof vi.fn>
    clear: ReturnType<typeof vi.fn>
    flush: ReturnType<typeof vi.fn>
  }
  root: Root
  container: HTMLDivElement
} {
  const journal = {
    read: vi.fn(() => Promise.resolve(entries)),
    write: vi.fn(() => Promise.resolve()),
    clear: vi.fn(() => Promise.resolve()),
    // M1-44：退出 flush（pagehide）是 journal 第二写路径，与防抖 write 分开取证
    flush: vi.fn((): void => undefined),
  }
  vi.mocked(readHostBridge).mockReturnValue({ journal } as unknown as HostApi)
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  return { journal, root, container }
}

describe('M1-44 启动防抖 vs 待恢复条目（数据安全）', () => {
  let root: Root
  let container: HTMLDivElement

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(async () => {
    await act(async () => {
      root?.unmount()
    })
    container?.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('对照组（现状绿）：无待恢复条目时，启动防抖照常 write([]) 清账——M1-40 语义，修法不许回退', async () => {
    const mounted = setup([])
    root = mounted.root
    container = mounted.container
    const journal = mounted.journal
    await act(async () => {
      root.render(<App />)
    })
    await act(async () => {}) // read() promise 落地（pending 空，无横幅）
    await act(async () => {
      vi.advanceTimersByTime(1000) // JOURNAL_DEBOUNCE_MS 尾巴
    })
    await act(async () => {}) // flush 微任务
    // 空白标签投影成 []，覆盖式写回＝journal 清账（M1-40 语义，M1-44 修法不许回退）
    expect(journal.write).toHaveBeenCalledWith([])
  })

  it('启动防抖不得用空白投影覆写待恢复条目（M1-44 修法回归钉）', async () => {
    const mounted = setup([PENDING])
    root = mounted.root
    container = mounted.container
    const journal = mounted.journal
    await act(async () => {
      root.render(<App />)
    })
    await act(async () => {}) // read() 落地：recovery 挂横幅（仅内存，环③取证见头注）
    await act(async () => {
      vi.advanceTimersByTime(1000) // 防抖尾巴：修法在此处把 pending 并回写入集
    })
    await act(async () => {}) // flush 微任务：write 的 promise 链走完
    const writes = journal.write.mock.calls.map((call) => call[0] as readonly JournalEntry[])
    // 主断言（结果面，Chief 令 2026-11-15）：盘上 journal 末态＝最后一次 write 的
    // 内容（一次没写就还是原条目），仍须包含待恢复条目。
    // 现状 write([]) 抹掉 → 红；「不写」「合并 pending 写回」两条修法均转绿。
    const lastWrite = writes[writes.length - 1] as readonly JournalEntry[] | undefined
    const finalState = lastWrite ?? [PENDING]
    const surviving = finalState.find((entry) => entry.id === PENDING.id)
    expect(surviving).toBeDefined()
    expect(surviving?.text).toBe(PENDING.text)
    expect(surviving?.savedText).toBe(PENDING.savedText)
    // 附加断言（调用面）：写入集不得出现空数组——堵「先抹后补」的半绿
    //（末态对但中途有丢失窗口）。
    expect(writes.some((entries) => entries.length === 0)).toBe(false)
  })

  it('挂横幅期间关窗：退出 flush 同样不得用空白投影覆写待恢复条目（M1-44 第二写路径）', async () => {
    const mounted = setup([PENDING])
    root = mounted.root
    container = mounted.container
    const journal = mounted.journal
    await act(async () => {
      root.render(<App />)
    })
    await act(async () => {}) // read() 落地：recovery 挂横幅
    await act(async () => {
      window.dispatchEvent(new Event('pagehide')) // 挂横幅期间正常关窗（不点按钮）
    })
    await act(async () => {})
    const flushes = journal.flush.mock.calls.map((call) => call[0] as readonly JournalEntry[])
    const lastFlush = flushes[flushes.length - 1] as readonly JournalEntry[] | undefined
    const surviving = lastFlush?.find((entry) => entry.id === PENDING.id)
    expect(surviving).toBeDefined()
    expect(surviving?.text).toBe(PENDING.text)
    expect(surviving?.savedText).toBe(PENDING.savedText)
    expect(flushes.some((entries) => entries.length === 0)).toBe(false)
  })

  it('read 未落定：两条写路径都不得碰盘（M1-44 竞态守卫）', async () => {
    const mounted = setup([])
    // read 永不落定：盘上有没有待恢复条目未知，无从投影
    mounted.journal.read.mockImplementation(() => new Promise<readonly JournalEntry[]>(() => {}))
    root = mounted.root
    container = mounted.container
    const journal = mounted.journal
    await act(async () => {
      root.render(<App />)
    })
    await act(async () => {
      vi.advanceTimersByTime(1000) // 防抖尾巴到点：必须跳过，不得 write
    })
    await act(async () => {})
    await act(async () => {
      window.dispatchEvent(new Event('pagehide')) // 退出 flush：同样必须跳过
    })
    await act(async () => {})
    expect(journal.write).not.toHaveBeenCalled()
    expect(journal.flush).not.toHaveBeenCalled()
  })
})
