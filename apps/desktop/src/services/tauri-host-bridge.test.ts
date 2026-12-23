// @vitest-environment jsdom
import type { InvokeArgs } from '@tauri-apps/api/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HostApi } from '../shared/api'
import { hasNativeFiles, readHostBridge } from './electron-file-service'
import { hasTauriHost } from './tauri-file-service'
import {
  createTauriHostBridge,
  resetTauriHostBridge,
  TAURI_HOST_COMMANDS,
  TAURI_HOST_EVENTS,
  type TauriHostBridgeDeps,
} from './tauri-host-bridge'

/**
 * R1-9 / R1-2：Tauri 最小宿主桥（`readHostBridge()` 在 Tauri 下返回的 `HostApi` 形状）。
 *
 * 钉三件事：
 * 1. 命令/事件名与 `crates/ipc` 一致；入参形状按 `docs/architecture/ipc-contract.md`；
 * 2. 只实现 `files` + `describe`，其余分组保持 undefined（调用点走既有「无桥」降级）；
 * 3. `readHostBridge()` 的腿选择：Tauri 优先于 Electron，浏览器返回 undefined；
 *    `hasNativeFiles()` 只认 Electron 的 `window.host.files`（Tauri 下为 false → beforeunload 兜底保留）。
 */

interface InvokeCall {
  readonly command: string
  readonly args: InvokeArgs | undefined
}

function fakeInvoke(handler: (command: string, args?: InvokeArgs) => unknown): {
  invoke: TauriHostBridgeDeps['invoke']
  calls: InvokeCall[]
} {
  const calls: InvokeCall[] = []
  const impl = async (command: string, args?: InvokeArgs): Promise<unknown> => {
    calls.push({ command, args })
    return handler(command, args)
  }
  return { invoke: impl as unknown as TauriHostBridgeDeps['invoke'], calls }
}

interface ListenCall {
  readonly event: string
  readonly handler: (payload: unknown) => void
  readonly unlisten: ReturnType<typeof vi.fn>
  active: boolean
}

function fakeListen(): { listen: TauriHostBridgeDeps['listen']; calls: ListenCall[] } {
  const calls: ListenCall[] = []
  const impl = async (event: string, handler: (payload: unknown) => void) => {
    const call: ListenCall = { event, handler, unlisten: vi.fn(), active: true }
    // 取消订阅 = 标记失活（真 Tauri unlisten 语义；emit 侧只触 active 条目）
    call.unlisten.mockImplementation(() => {
      call.active = false
    })
    calls.push(call)
    return call.unlisten
  }
  return { listen: impl as unknown as TauriHostBridgeDeps['listen'], calls }
}

const FILE = { name: 'a.md', path: 'C:\\docs\\a.md', text: '# 标题\n', mtimeMs: 111 }

function setTauri(invoke?: (command: string, args?: InvokeArgs, options?: unknown) => unknown): void {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ =
    invoke === undefined ? {} : { invoke }
}

function setWindowHost(host: unknown): void {
  const win = window as { host?: unknown }
  if (host === undefined) delete win.host
  else win.host = host
}

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  setWindowHost(undefined)
  resetTauriHostBridge()
})

describe('Tauri 最小桥：只实现 files + describe', () => {
  it('describe → invoke host_describe', async () => {
    const { invoke, calls } = fakeInvoke(() => ({ name: '扉页', version: '2.0.0-alpha.0', platform: 'win32' }))
    const bridge = createTauriHostBridge({ invoke })

    await expect(bridge.describe()).resolves.toEqual({
      name: '扉页',
      version: '2.0.0-alpha.0',
      platform: 'win32',
    })
    expect(calls).toEqual([{ command: TAURI_HOST_COMMANDS.describe, args: undefined }])
  })

  it('files.open → host_files_open（{ defaultDir }）', async () => {
    const { invoke, calls } = fakeInvoke(() => FILE)
    const bridge = createTauriHostBridge({ invoke })

    await expect(bridge.files?.open('C:\\docs')).resolves.toEqual(FILE)
    expect(calls).toEqual([
      { command: 'host_files_open', args: { defaultDir: 'C:\\docs' } },
    ])
  })

  it('files.save → host_files_save（{ input }）；files.readText → host_files_read（{ path }）', async () => {
    const { invoke, calls } = fakeInvoke((command) =>
      command === 'host_files_save'
        ? { kind: 'saved', file: { name: 'a.md', path: 'C:\\docs\\a.md', mtimeMs: 222 } }
        : FILE,
    )
    const bridge = createTauriHostBridge({ invoke })

    await bridge.files?.save({ path: 'C:\\docs\\a.md', suggestedName: 'a.md', text: 'new' })
    await bridge.files?.readText('C:\\docs\\a.md')
    expect(calls).toEqual([
      {
        command: 'host_files_save',
        // 平铺参数（对齐 src-tauri 的 host_files_save(path, suggested_name, text, expected_mtime_ms)）
        args: { path: 'C:\\docs\\a.md', suggestedName: 'a.md', text: 'new' },
      },
      { command: 'host_files_read', args: { path: 'C:\\docs\\a.md' } },
    ])
  })

  it('files.save 不带 path（另存为）时不下传 path / expectedMtimeMs 键（不伪造空串路径）', async () => {
    const { invoke, calls } = fakeInvoke(() => ({ kind: 'canceled' }))
    const bridge = createTauriHostBridge({ invoke })

    await bridge.files?.save({ suggestedName: '副本.md', text: 'new' })
    expect(calls).toEqual([
      {
        command: 'host_files_save',
        args: { suggestedName: '副本.md', text: 'new' },
      },
    ])
  })

  it('files.initialFile → host_files_initial；命令未注册（reject）时按「无自带文件」返回 null，不炸启动链路', async () => {
    const ok = fakeInvoke(() => FILE)
    await expect(createTauriHostBridge({ invoke: ok.invoke }).files?.initialFile()).resolves.toEqual(
      FILE,
    )
    expect(ok.calls).toEqual([{ command: 'host_files_initial', args: undefined }])

    const missing = fakeInvoke(() => {
      throw 'Command host_files_initial not found'
    })
    await expect(
      createTauriHostBridge({ invoke: missing.invoke }).files?.initialFile(),
    ).resolves.toBeNull()
  })

  it('files.setDirtyCount → host_files_set_dirty（{ count }）；失败静默（单向 command 不抛给 UI）', async () => {
    const { invoke, calls } = fakeInvoke(() => undefined)
    const bridge = createTauriHostBridge({ invoke })

    bridge.files?.setDirtyCount(3)
    expect(calls).toEqual([{ command: 'host_files_set_dirty', args: { count: 3 } }])

    const failing = fakeInvoke(() => {
      throw 'Command host_files_set_dirty not found'
    })
    const failingBridge = createTauriHostBridge({ invoke: failing.invoke })
    expect(() => failingBridge.files?.setDirtyCount(1)).not.toThrow()
    await Promise.resolve()
  })

  it('files.openExternal → host_open_external（{ url }）', async () => {
    const { invoke, calls } = fakeInvoke(() => undefined)
    const bridge = createTauriHostBridge({ invoke })

    await bridge.files?.openExternal('https://example.com')
    expect(calls).toEqual([
      { command: TAURI_HOST_COMMANDS.openExternal, args: { url: 'https://example.com' } },
    ])
  })

  it('outline.build → host_outline_build（{ tabId, text }），返回 OutlineData（R3-2 Rust 解析接线）', async () => {
    const outline = {
      tabId: 't1',
      roots: [{ key: 't1:甲', id: '甲', level: 1, text: '甲', from: 0, to: 3, depth: 0, children: [] }],
      flat: [{ key: 't1:甲', id: '甲', level: 1, text: '甲', from: 0, to: 3, depth: 0, children: [] }],
      empty: 'ready',
    }
    const { invoke, calls } = fakeInvoke(() => outline)
    const bridge = createTauriHostBridge({ invoke })

    await expect(bridge.outline?.build({ tabId: 't1', text: '# 甲\n' })).resolves.toEqual(outline)
    expect(calls).toEqual([
      { command: 'host_outline_build', args: { tabId: 't1', text: '# 甲\n' } },
    ])
  })

  it('其余分组保持 undefined（outline/settings/journal/shell 已接；其余走浏览器/无桥降级）', () => {
    const bridge = createTauriHostBridge({ invoke: fakeInvoke(() => undefined).invoke })

    expect(bridge.files).toBeTruthy()
    expect(bridge.describe).toBeTypeOf('function')
    expect(bridge.outline).toBeTruthy()
    expect(bridge.settings).toBeTruthy()
    expect(bridge.journal).toBeTruthy()
    expect(bridge.shell).toBeTruthy()
    expect(bridge.attachment).toBeTruthy()
    expect(bridge.assets).toBeTruthy()
    expect(bridge.search).toBeTruthy()
    expect(bridge.close).toBeTruthy()
    expect(bridge.appMenu).toBeTruthy()
    expect(bridge.contextMenu).toBeTruthy()
    expect(bridge.diag).toBeTruthy()
    expect(bridge.startup).toBeTruthy()
    expect(bridge.appInfo).toBeTruthy()
    expect(bridge.clipboard).toBeTruthy()
    expect(bridge.workspace).toBeTruthy()
    expect(bridge.remoteImage).toBeTruthy()
    expect(bridge.watch).toBeTruthy()
    // 无 boot（R4-1a）：platform 不设、snapshot null、mica false —— 走原 fallback
    expect(bridge.platform).toBeUndefined()
    expect(bridge.settings?.snapshot()).toBeNull()
    expect(bridge.shell?.mica).toBe(false)
  })
})

describe('Tauri 最小桥：files 事件订阅（10 条，名称与 crates/ipc/src/events.rs 一致）', () => {
  it('菜单/关闭意图事件 → listen 对应 host:// 事件；void payload 转调监听者；取消调用 unlisten', async () => {
    const { invoke } = fakeInvoke(() => undefined)
    const { listen, calls } = fakeListen()
    const bridge = createTauriHostBridge({ invoke, listen })
    const files = bridge.files

    const save = vi.fn()
    const off = files?.onSaveRequested(save)
    expect(calls[0]?.event).toBe(TAURI_HOST_EVENTS.saveRequested)
    await Promise.resolve()
    await Promise.resolve()
    calls[0]?.handler(null)
    expect(save).toHaveBeenCalledTimes(1)
    off?.()
    expect(calls[0]?.unlisten).toHaveBeenCalledTimes(1)

    const expected: ReadonlyArray<readonly [keyof typeof TAURI_HOST_EVENTS, (f: NonNullable<typeof files>) => () => void]> = [
      ['openDialogRequested', (f) => f.onOpenDialogRequested(() => undefined)],
      ['saveAsRequested', (f) => f.onSaveAsRequested(() => undefined)],
      ['exportRequested', (f) => f.onExportRequested(() => undefined)],
      ['exportPdfRequested', (f) => f.onExportPdfRequested(() => undefined)],
      ['searchRequested', (f) => f.onSearchRequested(() => undefined)],
      ['focusModeRequested', (f) => f.onFocusModeRequested(() => undefined)],
      ['typewriterModeRequested', (f) => f.onTypewriterModeRequested(() => undefined)],
      ['closeDiscarded', (f) => f.onCloseDiscarded(() => undefined)],
    ]
    for (const [key, subscribe] of expected) {
      const before = calls.length
      subscribe(files as NonNullable<typeof files>)
      expect(calls[before]?.event).toBe(TAURI_HOST_EVENTS[key])
    }
  })

  it('onOpenRequested 把 payload（HostFileContent）原样转给监听者', async () => {
    const { invoke } = fakeInvoke(() => undefined)
    const { listen, calls } = fakeListen()
    const bridge = createTauriHostBridge({ invoke, listen })
    const listener = vi.fn()

    bridge.files?.onOpenRequested(listener)
    expect(calls[0]?.event).toBe(TAURI_HOST_EVENTS.openRequested)
    await Promise.resolve()
    await Promise.resolve()
    calls[0]?.handler(FILE)
    expect(listener).toHaveBeenCalledWith(FILE)
  })
})

describe('readHostBridge：腿选择与 hasNativeFiles 语义', () => {
  it('无 Tauri 无 window.host → undefined（浏览器腿）', () => {
    expect(hasTauriHost()).toBe(false)
    expect(readHostBridge()).toBeUndefined()
    expect(hasNativeFiles()).toBe(false)
  })

  it('Tauri 在场 → 桥含 files/describe/outline/settings/journal/shell/close…；R4-1b2 起 hasNativeFiles()=true（Tauri close 桥在场 → 关窗走自绘框，beforeunload 兜底撤）', async () => {
    const outline = { tabId: 't1', roots: [], flat: [], empty: 'ready' }
    const fake = vi.fn(async (command: string, _args?: unknown) => {
      if (command === 'host_files_read') return FILE
      if (command === 'host_outline_build') return outline
      return null
    })
    setTauri(fake as unknown as (command: string, args?: InvokeArgs, options?: unknown) => unknown)

    const bridge = readHostBridge()
    expect(bridge?.files).toBeTruthy()
    expect(bridge?.describe).toBeTypeOf('function')
    expect(bridge?.outline).toBeTruthy()
    // R4-1a：settings/journal/shell 已接（无 boot：platform undefined / snapshot null / mica false）
    expect(bridge?.settings).toBeTruthy()
    expect(bridge?.journal).toBeTruthy()
    expect(bridge?.shell).toBeTruthy()
    expect(bridge?.platform).toBeUndefined()
    expect(bridge?.close).toBeTruthy()
    // R4-1b2：Tauri close 桥在场（Rust 802a995 已落 host://close/prompt + host_close_answer）→ 原生关窗确认在场
    expect(hasNativeFiles()).toBe(true)
    expect(hasTauriHost()).toBe(true)

    // 走真 `@tauri-apps/api/core.invoke` → window.__TAURI_INTERNALS__.invoke 的默认链路。
    await expect(bridge?.files?.readText('C:\\docs\\a.md')).resolves.toEqual(FILE)
    expect(fake).toHaveBeenCalledWith('host_files_read', { path: 'C:\\docs\\a.md' }, undefined)
    await expect(bridge?.outline?.build({ tabId: 't1', text: '# 甲\n' })).resolves.toEqual(outline)
    expect(fake).toHaveBeenCalledWith(
      'host_outline_build',
      { tabId: 't1', text: '# 甲\n' },
      undefined,
    )
  })

  it('Tauri 优先于 Electron（两者同时在场的混合场景）：读桥走 Tauri 最小桥', async () => {
    const fake = vi.fn(async () => ({ name: 'Tauri', version: '2.0.0-alpha.0', platform: 'win32' }))
    setTauri(fake as unknown as (command: string, args?: InvokeArgs, options?: unknown) => unknown)
    const electronDescribe = vi.fn(async () => ({ name: 'Electron', version: '1.12.2', platform: 'win32' }))
    setWindowHost({ describe: electronDescribe, files: {} } as unknown as HostApi)

    const bridge = readHostBridge()
    await expect(bridge?.describe()).resolves.toEqual({
      name: 'Tauri',
      version: '2.0.0-alpha.0',
      platform: 'win32',
    })
    expect(electronDescribe).not.toHaveBeenCalled()
    // 混合场景下 hasNativeFiles 仍只看 window.host.files（Electron 桥在场）——组合根先判 Tauri 再判它。
    expect(hasNativeFiles()).toBe(true)
  })

  it('仅 Electron（window.host）→ 原样返回 window.host（既有行为不变）', () => {
    const host = { describe: async () => ({ name: 'Electron', version: '1.12.2', platform: 'win32' }), files: {} } as unknown as HostApi
    setWindowHost(host)

    expect(readHostBridge()).toBe(host)
    expect(hasNativeFiles()).toBe(true)
    expect(hasTauriHost()).toBe(false)
  })
})

describe('R4-1b：attachment / assets 桥（host_attachment_* / host_assets_sync）', () => {
  it('attachment.save：host_attachment_save { input }（bytes→number[]）；importFromPath：host_attachment_import { input }；pathForFile 占位空串', async () => {
    const written = { kind: 'written', path: 'C:\\docs\\assets\\图-1.png', src: 'assets/图-1.png', byteLength: 3 }
    const { invoke, calls } = fakeInvoke((command) => {
      if (command === 'host_attachment_save') return written
      if (command === 'host_attachment_import') return written
      return null
    })
    const bridge = createTauriHostBridge({ invoke })

    await expect(
      bridge.attachment?.save({
        docPath: 'C:\\docs\\a.md',
        bytes: new Uint8Array([1, 2, 255]),
        mime: 'image/png',
      }),
    ).resolves.toEqual(written)
    await expect(
      bridge.attachment?.importFromPath({
        docPath: 'C:\\docs\\a.md',
        sourcePath: 'C:\\in\\图.png',
      }),
    ).resolves.toEqual(written)
    expect(bridge.attachment?.pathForFile(new File(['x'], 'a.png'))).toBe('')

    expect(calls).toEqual([
      {
        command: 'host_attachment_save',
        args: {
          input: { docPath: 'C:\\docs\\a.md', bytes: [1, 2, 255], mime: 'image/png' },
        },
      },
      {
        command: 'host_attachment_import',
        args: { input: { docPath: 'C:\\docs\\a.md', sourcePath: 'C:\\in\\图.png' } },
      },
    ])
  })

  it('attachment.readClipboardImage：无参 → host_attachment_read_clipboard_image；成功原样返回，Err → 静默 null（不抛）', async () => {
    const image = { bytes: [1, 2, 3], mime: 'image/png' }
    const ok = fakeInvoke((command) => (command === 'host_attachment_read_clipboard_image' ? image : null))
    const okBridge = createTauriHostBridge({ invoke: ok.invoke })
    await expect(okBridge.attachment?.readClipboardImage()).resolves.toEqual(image)
    expect(ok.calls).toEqual([{ command: 'host_attachment_read_clipboard_image', args: undefined }])

    const failing = fakeInvoke(() => {
      throw new Error('剪贴板图片读取尚未接线')
    })
    const failBridge = createTauriHostBridge({ invoke: failing.invoke })
    await expect(failBridge.attachment?.readClipboardImage()).resolves.toBeNull()
  })

  it('assets.sync：单向 host_assets_sync { docPaths }（失败静默不抛）', async () => {
    const { invoke, calls } = fakeInvoke(() => null)
    const bridge = createTauriHostBridge({ invoke })
    bridge.assets?.sync(['C:\\docs\\a.md', 'C:\\docs\\b.md'])
    expect(calls).toEqual([
      { command: 'host_assets_sync', args: { docPaths: ['C:\\docs\\a.md', 'C:\\docs\\b.md'] } },
    ])
    const failing = fakeInvoke(() => {
      throw new Error('未注册')
    })
    const failBridge = createTauriHostBridge({ invoke: failing.invoke })
    expect(() => failBridge.assets?.sync(['C:\\a.md'])).not.toThrow()
    await Promise.resolve()
  })
})

describe('R4-2b：search 桥（host_search_start 平铺 / host_search_cancel {generation} / host://search/batch）', () => {
  it('start：平铺 { generation, query, caseSensitive?, word?, regex?, root } → host_search_start（不是 { input } 包装）', async () => {
    const { invoke, calls } = fakeInvoke(() => null)
    const bridge = createTauriHostBridge({ invoke })
    const input = {
      generation: 3,
      query: 'alpha',
      caseSensitive: true,
      word: false,
      regex: false,
      root: 'C:\\work',
    }
    await expect(bridge.search?.start(input)).resolves.toBeUndefined()
    expect(calls).toEqual([{ command: 'host_search_start', args: input }])
  })

  it('cancel：host_search_cancel { generation } 单向；失败静默不抛', async () => {
    const { invoke, calls } = fakeInvoke(() => null)
    const bridge = createTauriHostBridge({ invoke })
    expect(() => bridge.search?.cancel(7)).not.toThrow()
    expect(calls).toEqual([{ command: 'host_search_cancel', args: { generation: 7 } }])
    const failing = fakeInvoke(() => {
      throw new Error('未注册')
    })
    const failBridge = createTauriHostBridge({ invoke: failing.invoke })
    expect(() => failBridge.search?.cancel(1)).not.toThrow()
    await Promise.resolve()
  })

  it('onEvent：订阅 host://search/batch，payload（SearchEvent 含 generation）原样转给监听者；取消调用 unlisten', async () => {
    const { invoke } = fakeInvoke(() => null)
    const { listen, calls } = fakeListen()
    const bridge = createTauriHostBridge({ invoke, listen })
    const seen: unknown[] = []
    const off = bridge.search?.onEvent((event) => seen.push(event)) ?? (() => undefined)
    expect(calls.map((e) => e.event)).toContain('host://search/batch')
    const payload = {
      type: 'batch',
      generation: 2,
      matches: [{ path: 'a.md', line: 1, from: 0, to: 5, preview: 'alpha', previewFrom: 0, previewTo: 5 }],
    }
    await Promise.resolve()
    await Promise.resolve()
    calls.find((e) => e.active && e.event === 'host://search/batch')?.handler(payload)
    expect(seen).toEqual([payload])
    off()
    expect(calls.find((e) => e.event === 'host://search/batch')?.unlisten).toHaveBeenCalledTimes(1)
  })
})

describe('R4-1c：close / appMenu / contextMenu / diag / startup / appInfo / clipboard 桥', () => {
  it('close：onPrompt 订阅 host://close/prompt（payload {unsaved}）；answer → host_close_answer { choice }', async () => {
    const { invoke, calls } = fakeInvoke(() => null)
    const { listen, calls: listens } = fakeListen()
    const bridge = createTauriHostBridge({ invoke, listen })
    const seen: unknown[] = []
    const off = bridge.close?.onPrompt((event) => seen.push(event)) ?? (() => undefined)
    expect(listens.map((e) => e.event)).toContain('host://close/prompt')
    await Promise.resolve()
    await Promise.resolve()
    listens.find((e) => e.active && e.event === 'host://close/prompt')?.handler({ unsaved: 3 })
    expect(seen).toEqual([{ unsaved: 3 }])
    off()
    await expect(bridge.close?.answer('save-all')).resolves.toBeUndefined()
    expect(calls).toEqual([{ command: 'host_close_answer', args: { choice: 'save-all' } }])
  })

  it('appMenu：invoke → host_appmenu_invoke（平铺 {id,path?}）；事件 requested/recent-missing/fullscreen-changed；isFullScreen → host_window_is_fullscreen', async () => {
    const { invoke, calls } = fakeInvoke((command) => {
      if (command === 'host_appmenu_invoke') return { ok: true }
      if (command === 'host_window_is_fullscreen') return true
      return null
    })
    const { listen, calls: listens } = fakeListen()
    const bridge = createTauriHostBridge({ invoke, listen })
    const requested: unknown[] = []
    const missing: string[] = []
    const full: boolean[] = []
    bridge.appMenu?.onRequested((r) => requested.push(r))
    bridge.appMenu?.onRecentMissing((p) => missing.push(p))
    bridge.appMenu?.onFullScreenChanged((f) => full.push(f))
    expect(listens.map((e) => e.event)).toEqual(
      expect.arrayContaining([
        'host://appmenu/requested',
        'host://appmenu/recent-missing',
        'host://window/fullscreen-changed',
      ]),
    )
    await Promise.resolve()
    await Promise.resolve()
    const active = (name: string): ((payload: unknown) => void) | undefined =>
      listens.find((e) => e.active && e.event === name)?.handler
    active('host://appmenu/requested')?.({ id: 'file.settings' })
    active('host://appmenu/recent-missing')?.({ path: 'C:\\gone.md' })
    active('host://window/fullscreen-changed')?.({ fullscreen: true })
    expect(requested).toEqual([{ id: 'file.settings' }])
    expect(missing).toEqual(['C:\\gone.md'])
    expect(full).toEqual([true])

    await expect(bridge.appMenu?.invoke({ id: 'recent.open', path: 'C:\\a.md' })).resolves.toEqual({
      ok: true,
    })
    await expect(bridge.appMenu?.isFullScreen()).resolves.toBe(true)
    expect(calls).toEqual([
      { command: 'host_appmenu_invoke', args: { id: 'recent.open', path: 'C:\\a.md' } },
      { command: 'host_window_is_fullscreen', args: undefined },
    ])
  })

  it('contextMenu 6 条：host_menu_popup {items} / copy_text {text} / open_path / show_item_in_folder / copy_image {path} / write_clipboard_html {html,text}', async () => {
    const { invoke, calls } = fakeInvoke((command) => (command === 'host_menu_popup' ? 'copy' : null))
    const bridge = createTauriHostBridge({ invoke })
    await expect(bridge.contextMenu?.popup([{ kind: 'item', id: 'copy', label: '复制' }])).resolves.toBe('copy')
    await expect(bridge.contextMenu?.copyText('文本')).resolves.toBeUndefined()
    await expect(bridge.contextMenu?.openPath('C:\\a.md')).resolves.toBeUndefined()
    await expect(bridge.contextMenu?.showItemInFolder('C:\\a.md')).resolves.toBeUndefined()
    await expect(bridge.contextMenu?.copyImageToClipboard('C:\\a.png')).resolves.toBeUndefined()
    await expect(bridge.contextMenu?.writeClipboardHtml('<b>x</b>', 'x')).resolves.toBeUndefined()
    expect(calls).toEqual([
      { command: 'host_menu_popup', args: { items: [{ kind: 'item', id: 'copy', label: '复制' }] } },
      { command: 'host_menu_copy_text', args: { text: '文本' } },
      { command: 'host_menu_open_path', args: { path: 'C:\\a.md' } },
      { command: 'host_menu_show_item_in_folder', args: { path: 'C:\\a.md' } },
      { command: 'host_menu_copy_image', args: { path: 'C:\\a.png' } },
      { command: 'host_menu_write_clipboard_html', args: { html: '<b>x</b>', text: 'x' } },
    ])
  })

  it('diag/startup/appInfo/clipboard：diag 单向 + open_logs/logs_path；startup firstFrame→first-frame；app_version；clipboard read_text 异步', async () => {
    const { invoke, calls } = fakeInvoke((command) => {
      if (command === 'host_diag_open_logs') return true
      if (command === 'host_diag_logs_path') return 'C:\\logs'
      if (command === 'host_app_version') return '2.0.0-beta.1'
      if (command === 'host_clipboard_read_text') return '剪贴板原文'
      return null
    })
    const bridge = createTauriHostBridge({ invoke })
    bridge.diag?.report({ level: 'error', event: 'unhandledrejection', message: 'boom' })
    bridge.diag?.reportMain?.({ level: 'info', event: 'keyprobe' })
    await expect(bridge.diag?.openLogsDir()).resolves.toBe(true)
    await expect(bridge.diag?.logsPath()).resolves.toBe('C:\\logs')
    bridge.startup?.mark('firstFrame')
    bridge.startup?.mark('document', { kind: 'file', name: 'a.md', bytes: 12 })
    await expect(bridge.appInfo?.version()).resolves.toBe('2.0.0-beta.1')
    expect(bridge.clipboard?.readTextSync()).toBe('')
    await expect((bridge.clipboard as { readText?: () => Promise<string> })?.readText?.()).resolves.toBe('剪贴板原文')
    expect(calls).toEqual([
      { command: 'host_diag_report', args: { level: 'error', event: 'unhandledrejection', message: 'boom' } },
      { command: 'host_diag_report_main', args: { level: 'info', event: 'keyprobe' } },
      { command: 'host_diag_open_logs', args: undefined },
      { command: 'host_diag_logs_path', args: undefined },
      { command: 'host_startup_mark', args: { mark: 'first-frame' } },
      { command: 'host_startup_mark', args: { mark: 'document', doc: { kind: 'file', name: 'a.md', bytes: 12 } } },
      { command: 'host_app_version', args: undefined },
      { command: 'host_clipboard_read_text', args: undefined },
    ])
  })
})

describe('R4-1b2：workspace 桥（9 命令，Rust f4f4ec3 平铺入参）', () => {
  it('choose/scan/readText/setRoot 命令名与入参（{defaultDir} / {root} / {path} / {root} 单向）', async () => {
    const scan = { root: 'C:\\w', entries: [], truncated: false }
    const file = { name: 'a.md', path: 'C:\\w\\a.md', text: '#', mtimeMs: 1 }
    const { invoke, calls } = fakeInvoke((command) => {
      if (command === 'host_workspace_choose') return 'C:\\w'
      if (command === 'host_workspace_scan') return scan
      if (command === 'host_workspace_read') return file
      return null
    })
    const bridge = createTauriHostBridge({ invoke })
    await expect(bridge.workspace?.choose('C:\\old')).resolves.toBe('C:\\w')
    await expect(bridge.workspace?.choose()).resolves.toBe('C:\\w')
    await expect(bridge.workspace?.scan('C:\\w')).resolves.toEqual(scan)
    await expect(bridge.workspace?.readText('C:\\w\\a.md')).resolves.toEqual(file)
    expect(() => bridge.workspace?.setRoot('C:\\w')).not.toThrow()
    expect(() => bridge.workspace?.setRoot(null)).not.toThrow()
    expect(calls).toEqual([
      { command: 'host_workspace_choose', args: { defaultDir: 'C:\\old' } },
      { command: 'host_workspace_choose', args: { defaultDir: null } },
      { command: 'host_workspace_scan', args: { root: 'C:\\w' } },
      { command: 'host_workspace_read', args: { path: 'C:\\w\\a.md' } },
      { command: 'host_workspace_set_root', args: { root: 'C:\\w' } },
      { command: 'host_workspace_set_root', args: { root: null } },
    ])
  })

  it('五条写通道：createFile/createFolder {dir,name,unique?} 平铺；rename {path,name}；trash/deleteHard {path}；七态原样返回', async () => {
    const results: Record<string, unknown> = {
      host_workspace_create_file: { kind: 'ok', path: 'C:\\w\\新.md' },
      host_workspace_create_folder: { kind: 'ok', path: 'C:\\w\\新夹' },
      host_workspace_rename: { kind: 'conflict' },
      host_workspace_trash: { kind: 'trash-failed', reason: '回收站不可用' },
      host_workspace_delete_hard: { kind: 'outside-root' },
    }
    const { invoke, calls } = fakeInvoke((command) => results[command] ?? null)
    const bridge = createTauriHostBridge({ invoke })
    await expect(
      bridge.workspace?.createFile({ dir: 'C:\\w', name: '新.md', unique: true }),
    ).resolves.toEqual({ kind: 'ok', path: 'C:\\w\\新.md' })
    await expect(
      bridge.workspace?.createFolder({ dir: 'C:\\w', name: '新夹' }),
    ).resolves.toEqual({ kind: 'ok', path: 'C:\\w\\新夹' })
    await expect(bridge.workspace?.rename('C:\\w\\a.md', 'b.md')).resolves.toEqual({ kind: 'conflict' })
    await expect(bridge.workspace?.trash('C:\\w\\a.md')).resolves.toEqual({
      kind: 'trash-failed',
      reason: '回收站不可用',
    })
    await expect(bridge.workspace?.deleteHard('C:\\w\\a.md')).resolves.toEqual({ kind: 'outside-root' })
    expect(calls).toEqual([
      { command: 'host_workspace_create_file', args: { dir: 'C:\\w', name: '新.md', unique: true } },
      { command: 'host_workspace_create_folder', args: { dir: 'C:\\w', name: '新夹' } },
      { command: 'host_workspace_rename', args: { path: 'C:\\w\\a.md', name: 'b.md' } },
      { command: 'host_workspace_trash', args: { path: 'C:\\w\\a.md' } },
      { command: 'host_workspace_delete_hard', args: { path: 'C:\\w\\a.md' } },
    ])
  })
})

describe('R4-2：remoteImage / watch 桥（host_remote_image_fetch / host_watch_sync + watch 事件）', () => {
  it('remoteImage.fetch：host_remote_image_fetch { url }；bytes number[] → Uint8Array；ok:false 原样返回不 reject', async () => {
    const okResult = { ok: true, status: 200, mime: 'image/png', bytes: [1, 2, 3] }
    const { invoke, calls } = fakeInvoke((command) =>
      command === 'host_remote_image_fetch' ? okResult : null,
    )
    const bridge = createTauriHostBridge({ invoke })
    const result = await bridge.remoteImage?.fetch('https://example.com/a.png')
    expect(calls).toEqual([
      { command: 'host_remote_image_fetch', args: { url: 'https://example.com/a.png' } },
    ])
    expect(result?.ok).toBe(true)
    expect(result?.status).toBe(200)
    expect(result?.mime).toBe('image/png')
    expect(result?.bytes).toBeInstanceOf(Uint8Array)
    expect(Array.from(result?.bytes ?? [])).toEqual([1, 2, 3])

    const denied = { ok: false, status: 403, reason: 'blocked-host' }
    const deniedBridge = createTauriHostBridge({
      invoke: fakeInvoke(() => denied).invoke,
    })
    await expect(deniedBridge.remoteImage?.fetch('https://blocked.example/a.png')).resolves.toEqual(denied)
  })

  it('watch：sync → host_watch_sync { targets: { root, files } } 单向；external-change/degraded 事件 payload 映射', async () => {
    const { invoke, calls } = fakeInvoke(() => null)
    const { listen, calls: listens } = fakeListen()
    const bridge = createTauriHostBridge({ invoke, listen })
    bridge.watch?.sync({ root: 'C:\\w', files: ['C:\\w\\a.md'] })
    expect(calls).toEqual([
      { command: 'host_watch_sync', args: { targets: { root: 'C:\\w', files: ['C:\\w\\a.md'] } } },
    ])
    const changes: unknown[] = []
    const degraded: string[] = []
    bridge.watch?.onExternalChange((e) => changes.push(e))
    bridge.watch?.onDegraded((r) => degraded.push(r))
    expect(listens.map((e) => e.event)).toEqual(
      expect.arrayContaining(['host://watch/external-change', 'host://watch/degraded']),
    )
    await Promise.resolve()
    await Promise.resolve()
    const active = (name: string): ((payload: unknown) => void) | undefined =>
      listens.find((e) => e.active && e.event === name)?.handler
    active('host://watch/external-change')?.({ path: 'C:\\w\\a.md', kind: 'change' })
    active('host://watch/degraded')?.('监听注册失败')
    expect(changes).toEqual([{ path: 'C:\\w\\a.md', kind: 'change' }])
    expect(degraded).toEqual(['监听注册失败'])
  })
})
