// @vitest-environment jsdom
import type { InvokeArgs } from '@tauri-apps/api/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createTauriFileService,
  hasTauriHost,
  TAURI_FILE_COMMANDS,
  TAURI_FILE_EVENTS,
  type TauriFileServiceDeps,
} from './tauri-file-service'

/**
 * R1-9 / R1-2：Tauri 文件适配器（`FileService` 的 Tauri 腿）。
 *
 * 手法：`deps.invoke` / `deps.listen` 注入假件，不启动 Tauri 壳（Pod 无 GUI）。
 * 钉的是「命令名 + 入参形状 + 三态映射」——命令名与 `crates/ipc/src/commands.rs` 一致；
 * 入参形状按 `docs/architecture/ipc-contract.md`（`{ defaultDir }` / `{ input }` / `{ path }`）。
 */

interface InvokeCall {
  readonly command: string
  readonly args: InvokeArgs | undefined
}

function fakeInvoke(handler: (command: string, args?: InvokeArgs) => unknown): {
  invoke: TauriFileServiceDeps['invoke']
  calls: InvokeCall[]
} {
  const calls: InvokeCall[] = []
  const impl = async (command: string, args?: InvokeArgs): Promise<unknown> => {
    calls.push({ command, args })
    return handler(command, args)
  }
  return { invoke: impl as unknown as TauriFileServiceDeps['invoke'], calls }
}

interface ListenCall {
  readonly event: string
  readonly handler: (payload: unknown) => void
  readonly unlisten: ReturnType<typeof vi.fn>
}

function fakeListen(): { listen: TauriFileServiceDeps['listen']; calls: ListenCall[] } {
  const calls: ListenCall[] = []
  const impl = async (event: string, handler: (payload: unknown) => void) => {
    const unlisten = vi.fn()
    calls.push({ event, handler, unlisten })
    return unlisten
  }
  return { listen: impl as unknown as TauriFileServiceDeps['listen'], calls }
}

const FILE = { name: 'a.md', path: 'C:\\docs\\a.md', text: '# 标题\n', mtimeMs: 111 }

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
})

describe('hasTauriHost：Tauri 2 运行探测', () => {
  it('window 上没有 __TAURI_INTERNALS__ → false', () => {
    expect(hasTauriHost()).toBe(false)
  })

  it('__TAURI_INTERNALS__ 在场（Tauri 2 注入）→ true', () => {
    ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
    expect(hasTauriHost()).toBe(true)
  })
})

describe('Tauri FileService：打开', () => {
  it('openFile：invoke host_files_open（defaultDir 透传；缺省 null），映射成 OpenFile', async () => {
    const { invoke, calls } = fakeInvoke(() => FILE)
    const service = createTauriFileService({ invoke })

    const opened = await service.openFile('C:\\docs')
    expect(calls).toEqual([{ command: TAURI_FILE_COMMANDS.open, args: { defaultDir: 'C:\\docs' } }])
    expect(opened).toEqual({
      name: 'a.md',
      pathHint: 'C:\\docs\\a.md',
      text: '# 标题\n',
      mtimeMs: 111,
    })
  })

  it('openFile：用户取消（null）→ 返回 null', async () => {
    const { invoke, calls } = fakeInvoke(() => null)
    const service = createTauriFileService({ invoke })

    await expect(service.openFile()).resolves.toBeNull()
    expect(calls[0]?.args).toEqual({ defaultDir: null })
  })
})

describe('Tauri FileService：保存', () => {
  it('saveFile 已写盘：带 path/suggestedName/text/expectedMtimeMs 下传，返回 handle 与新 mtime', async () => {
    const { invoke, calls } = fakeInvoke(() => ({
      kind: 'saved',
      file: { name: 'a.md', path: 'C:\\docs\\a.md', mtimeMs: 222 },
    }))
    const service = createTauriFileService({ invoke })

    const result = await service.saveFile(
      { name: 'a.md', pathHint: 'C:\\docs\\a.md', text: 'old', mtimeMs: 111 },
      'new',
    )
    expect(calls).toEqual([
      {
        command: TAURI_FILE_COMMANDS.save,
        // 平铺参数（对齐 src-tauri 的 host_files_save(path, suggested_name, text, expected_mtime_ms)）
        args: {
          path: 'C:\\docs\\a.md',
          suggestedName: 'a.md',
          text: 'new',
          expectedMtimeMs: 111,
        },
      },
    ])
    expect(result).toEqual({ mode: 'handle', name: 'a.md', pathHint: 'C:\\docs\\a.md', mtimeMs: 222 })
  })

  it('saveFile 冲突：返回 conflict（磁盘 mtime 透传），不抛', async () => {
    const { invoke } = fakeInvoke(() => ({ kind: 'conflict', diskMtimeMs: 999 }))
    const service = createTauriFileService({ invoke })

    await expect(
      service.saveFile({ name: 'a.md', pathHint: 'C:\\docs\\a.md', text: 'old', mtimeMs: 111 }, 'new'),
    ).resolves.toEqual({ mode: 'conflict', diskMtimeMs: 999 })
  })

  it('saveFile 取消：抛「保存已取消」（与 Electron 适配器同语义）', async () => {
    const { invoke } = fakeInvoke(() => ({ kind: 'canceled' }))
    const service = createTauriFileService({ invoke })

    await expect(
      service.saveFile({ name: 'a.md', pathHint: 'C:\\docs\\a.md', text: 'old' }, 'new'),
    ).rejects.toThrow('保存已取消')
  })

  it('saveFileAs：不带 path 下传（另存为不覆盖原文件），取消返回 null', async () => {
    const { invoke, calls } = fakeInvoke(() => ({ kind: 'canceled' }))
    const service = createTauriFileService({ invoke })

    await expect(service.saveFileAs('new', '副本.md')).resolves.toBeNull()
    expect(calls).toEqual([
      {
        command: TAURI_FILE_COMMANDS.save,
        // 另存为：平铺参数且不带 path / expectedMtimeMs 键
        args: { suggestedName: '副本.md', text: 'new' },
      },
    ])
  })
})

describe('Tauri FileService：读文本与错误归一', () => {
  it('readText：invoke host_files_read（{ path }），返回 text + mtime', async () => {
    const { invoke, calls } = fakeInvoke(() => FILE)
    const service = createTauriFileService({ invoke })
    const readText = service.readText
    expect(readText, 'Tauri FileService 必须实现 readText').toBeTruthy()

    await expect(readText?.('C:\\docs\\a.md')).resolves.toEqual({
      text: '# 标题\n',
      mtimeMs: 111,
    })
    expect(calls).toEqual([{ command: TAURI_FILE_COMMANDS.readText, args: { path: 'C:\\docs\\a.md' } }])
  })

  it('invoke 以原生串 reject → 包成 Error，message 原样（不把实现细节抛给 UI）', async () => {
    const { invoke } = fakeInvoke(() => {
      throw '磁盘写满'
    })
    const service = createTauriFileService({ invoke })

    await expect(
      service.saveFile({ name: 'a.md', pathHint: 'C:\\docs\\a.md', text: 'old' }, 'new'),
    ).rejects.toThrow('磁盘写满')
  })
})

describe('Tauri FileService：监听组（event 订阅）', () => {
  it('onWatchEvent 订阅 host://watch/external-change；收到事件转给监听者；取消调用 unlisten', async () => {
    const { invoke } = fakeInvoke(() => undefined)
    const { listen, calls } = fakeListen()
    const service = createTauriFileService({ invoke, listen })
    const listener = vi.fn()

    const off = service.onWatchEvent?.(listener)
    expect(calls[0]?.event).toBe(TAURI_FILE_EVENTS.watchExternalChange)
    await Promise.resolve()
    await Promise.resolve()

    const event = { path: 'C:\\docs\\a.md', kind: 'change' as const }
    calls[0]?.handler(event)
    expect(listener).toHaveBeenCalledWith(event)

    off?.()
    expect(calls[0]?.unlisten).toHaveBeenCalledTimes(1)
  })

  it('onWatchDegraded 订阅 host://watch/degraded；watchDocs 发 host_watch_sync（单向）', () => {
    const { invoke, calls } = fakeInvoke(() => undefined)
    const { listen, calls: listenCalls } = fakeListen()
    const service = createTauriFileService({ invoke, listen })
    const listener = vi.fn()

    service.onWatchDegraded?.(listener)
    expect(listenCalls[0]?.event).toBe(TAURI_FILE_EVENTS.watchDegraded)

    service.watchDocs?.({ root: 'C:\\docs', files: ['C:\\docs\\a.md'] })
    expect(calls).toEqual([
      {
        command: TAURI_FILE_COMMANDS.watchSync,
        args: { targets: { root: 'C:\\docs', files: ['C:\\docs\\a.md'] } },
      },
    ])
  })

  it('订阅完成前取消：补调 unlisten（异步 listen 的竞态兜底）', async () => {
    const { invoke } = fakeInvoke(() => undefined)
    let resolveListen: ((off: () => void) => void) | undefined
    const unlisten = vi.fn()
    const listen = ((_event: string, _handler: (payload: unknown) => void) =>
      new Promise<() => void>((resolve) => {
        resolveListen = resolve
      })) as unknown as TauriFileServiceDeps['listen']
    const service = createTauriFileService({ invoke, listen })

    const off = service.onWatchEvent?.(() => undefined)
    off?.()
    resolveListen?.(unlisten)
    await Promise.resolve()
    await Promise.resolve()
    expect(unlisten).toHaveBeenCalledTimes(1)
  })
})
