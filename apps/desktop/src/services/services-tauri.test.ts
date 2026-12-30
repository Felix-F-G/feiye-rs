// @vitest-environment jsdom
import type { InvokeArgs } from '@tauri-apps/api/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HostApi } from '../shared/api'
import { hasNativeFiles, readHostBridge } from './electron-file-service'
import { createServices } from './index'
import { createSettingsRuntime } from '../settings/settings-runtime'
import { createHostAssetLoader } from './export-assets'
import { hasTauriHost, type TauriFileServiceDeps } from './tauri-file-service'
import { resetTauriHostBridge } from './tauri-host-bridge'

// R3-7：Tauri 导出 HTML 的真实渲染走动态 import('@md-studio/export')；单测只验「sink 走
// host_files_save_html」这条接线，用假 exportHtml 固定产物，避免在 jsdom 里跑 KaTeX/Shiki/Mermaid。
vi.mock('@md-studio/export', () => ({
  exportHtml: vi.fn(async () => ({
    ok: true,
    value: { html: '<!doctype html><p>导出正文</p>', title: '笔记', warnings: [] },
  })),
}))

/**
 * R1-2 / R1-9：组合根三腿选择（Tauri 优先于 Electron，浏览器兜底）。
 *
 * 不启真壳（Pod 无 GUI）：Tauri 腿用 `createServices(showMessage, { tauri: { invoke } })`
 * 注入 invoke 假件；`window.__TAURI_INTERNALS__` 只作「在 Tauri webview 里」的探测信号。
 * 不破坏既有腿：Electron（window.host 在场）与浏览器（无桥）两条断言照旧。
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

const FILE = { name: 'a.md', path: 'C:\\docs\\a.md', text: '# 标题\n', mtimeMs: 111 }

function setTauri(present: boolean): void {
  if (present) {
    ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  } else {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  }
}

function setWindowHost(host: unknown): void {
  const win = window as { host?: unknown }
  if (host === undefined) delete win.host
  else win.host = host
}

beforeEach(() => {
  setTauri(false)
  setWindowHost(undefined)
  delete (window as unknown as Record<string, unknown>).__FEIYE_BOOT__
  resetTauriHostBridge()
})

afterEach(() => {
  setTauri(false)
  setWindowHost(undefined)
  delete (window as unknown as Record<string, unknown>).__FEIYE_BOOT__
  resetTauriHostBridge()
})

describe('R1-9：Tauri 腿装配（hasTauriHost 优先于 hasNativeFiles）', () => {
  it('Tauri 在场：runtime=tauri、rendererHost.runtime=tauri、FileService 走注入 invoke 的 open/save/read', async () => {
    setTauri(true)
    const { invoke, calls } = fakeInvoke((command) => {
      if (command === 'host_files_open') return FILE
      if (command === 'host_files_save') {
        return { kind: 'saved', file: { name: 'a.md', path: 'C:\\docs\\a.md', mtimeMs: 222 } }
      }
      if (command === 'host_files_read') return FILE
      return null
    })

    const services = createServices(() => {}, { tauri: { invoke } })

    expect(services.runtime).toBe('tauri')
    expect(services.rendererHost.runtime).toBe('tauri')
    expect(hasTauriHost()).toBe(true)
    // R4-1b2：Tauri close 桥在场（Rust R4-1c 已落 host://close/prompt + host_close_answer）
    // → hasNativeFiles()=true：App 走自绘关窗框 + host_close_answer，beforeunload 兜底撤掉（不双确认）。
    expect(hasNativeFiles()).toBe(true)

    const opened = await services.fileService.openFile('C:\\docs')
    expect(opened).toEqual({
      name: 'a.md',
      pathHint: 'C:\\docs\\a.md',
      text: '# 标题\n',
      mtimeMs: 111,
    })
    const saved = await services.fileService.saveFile(
      { name: 'a.md', pathHint: 'C:\\docs\\a.md', text: '# 标题\n', mtimeMs: 111 },
      '# 新标题\n',
    )
    expect(saved).toEqual({
      mode: 'handle',
      name: 'a.md',
      pathHint: 'C:\\docs\\a.md',
      mtimeMs: 222,
    })
    const readText = services.fileService.readText
    expect(readText, 'Tauri FileService 必须实现 readText').toBeTruthy()
    const read = await readText?.('C:\\docs\\a.md')
    expect(read).toEqual({ text: '# 标题\n', mtimeMs: 111 })

    expect(calls.map((call) => call.command)).toEqual([
      'host_files_open',
      'host_files_save',
      'host_files_read',
    ])
    expect(calls[0]?.args).toEqual({ defaultDir: 'C:\\docs' })
  })

  it('readHostBridge() 在 Tauri 下返回最小桥，且与组合根共用注入的 invoke（initialFile → host_files_initial）', async () => {
    setTauri(true)
    const { invoke, calls } = fakeInvoke(() => FILE)

    createServices(() => {}, { tauri: { invoke } })
    const bridge = readHostBridge()
    expect(bridge?.files).toBeTruthy()
    expect(bridge?.describe).toBeTypeOf('function')
    // R4-1a：settings/journal/shell 已接（无 boot：snapshot null / mica false / platform undefined）
    expect(bridge?.settings).toBeTruthy()
    expect(bridge?.journal).toBeTruthy()
    expect(bridge?.shell).toBeTruthy()
    expect(bridge?.settings?.snapshot()).toBeNull()
    expect(bridge?.shell?.mica).toBe(false)
    // R4-1c：appMenu/contextMenu/diag/startup/appInfo/clipboard/close 已接（桥在场）
    expect(bridge?.appMenu).toBeTruthy()
    expect(bridge?.contextMenu).toBeTruthy()
    expect(bridge?.diag).toBeTruthy()
    expect(bridge?.startup).toBeTruthy()
    expect(bridge?.appInfo).toBeTruthy()
    expect(bridge?.clipboard).toBeTruthy()
    expect(bridge?.close).toBeTruthy()
    // 未实现分组保持 undefined：走既有「无桥」降级
    expect(bridge?.platform).toBeUndefined()

    await expect(bridge?.files?.initialFile()).resolves.toEqual(FILE)
    expect(calls).toEqual([{ command: 'host_files_initial', args: undefined }])
  })

  it('R3-2：Tauri 下 outline.build 走注入 invoke 的 host_outline_build（App 的 readHostBridge()?.outline 自动选 Rust 解析）', async () => {
    setTauri(true)
    const outline = { tabId: 't1', roots: [], flat: [], empty: 'ready' }
    const { invoke, calls } = fakeInvoke(() => outline)

    createServices(() => {}, { tauri: { invoke } })
    const bridge = readHostBridge()
    expect(bridge?.outline).toBeTruthy()
    await expect(bridge?.outline?.build({ tabId: 't1', text: '# 甲\n' })).resolves.toEqual(outline)
    expect(calls).toEqual([
      { command: 'host_outline_build', args: { tabId: 't1', text: '# 甲\n' } },
    ])
  })

  it('R4-1a：Tauri+boot → 桥暴露 platform/settings/journal/shell；settings-runtime 走 userData（不落 localStorage）', async () => {
    setTauri(true)
    const raw = JSON.stringify({ version: 3, style: 'settings', theme: 'light' })
    ;(window as unknown as Record<string, unknown>).__FEIYE_BOOT__ = {
      platform: 'darwin',
      settings: raw,
      mica: true,
    }
    const { invoke, calls } = fakeInvoke((command) => {
      if (command === 'host_settings_read') return { raw, problem: 'ok' }
      return null
    })
    const services = createServices(() => {}, { tauri: { invoke } })
    const bridge = readHostBridge()
    expect(bridge?.platform).toBe('darwin')
    expect(bridge?.settings?.snapshot()).toBe(raw)
    expect(bridge?.shell?.mica).toBe(true)
    expect(bridge?.journal).toBeTruthy()
    // settings-runtime 自动探测到 Tauri settings 桥 → userData 后端（不再落 localStorage 兜底）
    const runtime = createSettingsRuntime()
    expect(runtime.backend).toBe('userData')
    expect(runtime.store.get().style).toBe('settings')
    await expect(runtime.diagnose()).resolves.toBe('ok')
    expect(calls.map((call) => call.command)).toContain('host_settings_read')
    // 平台/窗口壳也按 boot 走：App 的 readHostPlatform() 同源
    expect(services.runtime).toBe('tauri')
  })

  it('R4-1b：Tauri 腿 attachment/assets——saveAttachment/importAttachment 走 host_attachment_*；rendererHost 取图兜底；assets.sync 走 host_assets_sync', async () => {
    setTauri(true)
    const written = { kind: 'written', path: 'C:\\docs\\assets\\图-1.png', src: 'assets/图-1.png', byteLength: 2 }
    const image = { bytes: [1, 2], mime: 'image/png' }
    const { invoke, calls } = fakeInvoke((command) => {
      if (command === 'host_attachment_save') return written
      if (command === 'host_attachment_import') return written
      if (command === 'host_attachment_read_clipboard_image') return image
      return null
    })
    const services = createServices(() => {}, { tauri: { invoke } })
    const bridge = readHostBridge()
    expect(bridge?.attachment).toBeTruthy()
    expect(bridge?.assets).toBeTruthy()
    // 写盘走 FileService（已有调用，Rust 已注册）：bytes → number[]
    await expect(
      services.fileService.saveAttachment?.({
        docPath: 'C:\\docs\\a.md',
        bytes: new Uint8Array([1, 2]),
        mime: 'image/png',
      }),
    ).resolves.toEqual(written)
    await expect(
      services.fileService.importAttachment?.({
        docPath: 'C:\\docs\\a.md',
        sourcePath: 'C:\\in\\图.png',
      }),
    ).resolves.toEqual(written)
    // 剪贴板取图兜底走 rendererHost.readClipboardImage（Rust 平台未接 Err → 桥静默 null）
    await expect(services.rendererHost.readClipboardImage?.()).resolves.toEqual(image)
    // 白名单同步：过滤 null/空串后平铺 { docPaths }
    services.assets.sync(['C:\\docs\\a.md', null, ''])
    expect(calls.map((call) => call.command)).toEqual([
      'host_attachment_save',
      'host_attachment_import',
      'host_attachment_read_clipboard_image',
      'host_assets_sync',
    ])
    expect(calls[0]?.args).toEqual({
      input: { docPath: 'C:\\docs\\a.md', bytes: [1, 2], mime: 'image/png' },
    })
    expect(calls[1]?.args).toEqual({
      input: { docPath: 'C:\\docs\\a.md', sourcePath: 'C:\\in\\图.png' },
    })
    expect(calls[2]?.args).toBeUndefined()
    expect(calls[3]?.args).toEqual({ docPaths: ['C:\\docs\\a.md'] })
  })

  it('R4-1c：Tauri 腿 close/contextMenu/openExternal/diag/startup/appInfo/clipboard 接线（服务层）', async () => {
    setTauri(true)
    const { invoke, calls } = fakeInvoke((command) => {
      if (command === 'host_menu_popup') return 'copy'
      if (command === 'host_diag_open_logs') return true
      if (command === 'host_app_version') return '2.0.0-beta.1'
      if (command === 'host_window_is_fullscreen') return false
      return null
    })
    const services = createServices(() => {}, { tauri: { invoke } })
    const bridge = readHostBridge()
    // closeConfirm：close 桥在场 → 端口 available（App 既有自绘框状态机；Rust 未落时不会来 prompt）
    expect(services.closeConfirm.available).toBe(true)
    // 右键菜单 6 条挂到 rendererHost（menuHost 装配条件 App.tsx 本次未改——Tauri 自绘/原生待 Rust）
    expect(services.rendererHost.popupMenu).toBeTypeOf('function')
    expect(services.rendererHost.copyText).toBeTypeOf('function')
    expect(services.rendererHost.openPath).toBeTypeOf('function')
    expect(services.rendererHost.showItemInFolder).toBeTypeOf('function')
    expect(services.rendererHost.copyImageToClipboard).toBeTypeOf('function')
    expect(services.rendererHost.writeClipboardHtml).toBeTypeOf('function')
    // 外链走 host_open_external（files.openExternal 桥）
    await services.rendererHost.openExternal('https://example.com')
    await services.rendererHost.popupMenu?.([{ kind: 'item', id: 'copy', label: '复制' }])
    await services.rendererHost.copyText?.('文本')
    await expect(services.rendererHost.openPath?.('C:\\a.md')).resolves.toBeUndefined()
    await expect(services.rendererHost.showItemInFolder?.('C:\\a.md')).resolves.toBeUndefined()
    await expect(services.rendererHost.copyImageToClipboard?.('C:\\a.png')).resolves.toBeUndefined()
    await expect(services.rendererHost.writeClipboardHtml?.('<b>x</b>', 'x')).resolves.toBeUndefined()
    // App 直接读的桥组：appInfo / appMenu / diag / startup / clipboard
    await expect(bridge?.appInfo?.version()).resolves.toBe('2.0.0-beta.1')
    await expect(bridge?.appMenu?.isFullScreen()).resolves.toBe(false)
    await expect(bridge?.diag?.openLogsDir()).resolves.toBe(true)
    expect(() => bridge?.startup?.mark('firstFrame')).not.toThrow()
    expect(bridge?.clipboard?.readTextSync()).toBe('')
    expect(calls.map((c) => c.command)).toEqual([
      'host_open_external',
      'host_menu_popup',
      'host_menu_copy_text',
      'host_menu_open_path',
      'host_menu_show_item_in_folder',
      'host_menu_copy_image',
      'host_menu_write_clipboard_html',
      'host_app_version',
      'host_window_is_fullscreen',
      'host_diag_open_logs',
      'host_startup_mark',
    ])
    expect(calls[0]?.args).toEqual({ url: 'https://example.com' })
    expect(calls[1]?.args).toEqual({ items: [{ kind: 'item', id: 'copy', label: '复制' }] })
    expect(calls[2]?.args).toEqual({ text: '文本' })
    expect(calls[6]?.args).toEqual({ html: '<b>x</b>', text: 'x' })
    expect(calls[10]?.args).toEqual({ mark: 'first-frame' })
  })

  it('R4-2：Tauri 腿 watch（host_watch_sync + 事件）与 remoteImage（host_remote_image_fetch + 导出远程图走 host 桥）', async () => {
    setTauri(true)
    const events: { event: string; handler: (payload: unknown) => void }[] = []
    const listen = (async (event: string, handler: (payload: unknown) => void) => {
      events.push({ event, handler })
      return vi.fn()
    }) as unknown as TauriFileServiceDeps['listen']
    const { invoke, calls } = fakeInvoke((command) => {
      if (command === 'host_remote_image_fetch') {
        return { ok: true, status: 200, mime: 'image/png', bytes: [1, 2, 3] }
      }
      return null
    })
    const services = createServices(() => {}, { tauri: { invoke, listen } })
    const bridge = readHostBridge()
    expect(bridge?.remoteImage).toBeTruthy()
    expect(bridge?.watch).toBeTruthy()

    // watch：App 走 services.fileService.watchDocs/onWatchEvent/onWatchDegraded（tauri-file-service 已接）
    const changes: unknown[] = []
    const degraded: string[] = []
    const offEvent = services.fileService.onWatchEvent?.((event) => changes.push(event))
    const offDegraded = services.fileService.onWatchDegraded?.((reason) => degraded.push(reason))
    services.fileService.watchDocs?.({
      root: 'C:\\w',
      files: ['C:\\w\\a.md'],
    })
    expect(calls).toEqual([
      {
        command: 'host_watch_sync',
        args: { targets: { root: 'C:\\w', files: ['C:\\w\\a.md'] } },
      },
    ])
    expect(events.map((e) => e.event)).toEqual(
      expect.arrayContaining(['host://watch/external-change', 'host://watch/degraded']),
    )
    events.find((e) => e.event === 'host://watch/external-change')?.handler({
      path: 'C:\\w\\a.md',
      kind: 'change',
    })
    events.find((e) => e.event === 'host://watch/degraded')?.handler('监听注册失败')
    expect(changes).toEqual([{ path: 'C:\\w\\a.md', kind: 'change' }])
    expect(degraded).toEqual(['监听注册失败'])
    offEvent?.()
    offDegraded?.()

    // remoteImage：导出远程图走 host 桥（createHostAssetLoader 的 createIpcProxyFetch → readHostBridge().remoteImage）
    const loader = createHostAssetLoader(null)
    const asset = await loader.load('https://example.com/a.png')
    expect(asset?.dataUri).toBe('data:image/png;base64,AQID')
    expect(asset?.bytes).toBe(3)
    expect(calls.at(-1)).toEqual({
      command: 'host_remote_image_fetch',
      args: { url: 'https://example.com/a.png' },
    })
  })

  it('Tauri 腿能力：exportPdf 已接（R7-1 2.0.8 打印对话框）、saveFault 为 null、closeConfirm 可用、workspace 无 picker；search 已接（R4-2b）', () => {
    setTauri(true)
    const { invoke } = fakeInvoke(() => null)

    const services = createServices(() => {}, { tauri: { invoke } })

    // R7-1 2.0.8：Tauri 导出 PDF 已接（隐藏 iframe 打印版 HTML → window.print 系统打印对话框；
    // 可直接打印或选 PDF 打印机另存；不再为 null）
    expect(services.exportPdf).not.toBeNull()
    // R4-2b：Tauri 搜索服务已接（global-search 入口出现；空 root/无工作区本地 done 0）
    expect(services.search).not.toBeNull()
    expect(services.search?.virtual).toBeNull()
    expect(services.saveFault).toBeNull()
    // R4-1c：close 桥在场 → closeConfirm.available 为 true（Rust 未落时不会来 prompt；beforeunload 兜底仍在）
    expect(services.closeConfirm.available).toBe(true)
    // 导出 HTML 走宿主原生另存为（R3-7；非 null，但不再是浏览器下载降级）
    expect(services.exportHtml).not.toBeNull()
    // R4-1b2：Tauri 腿工作区从浏览器实现切到 host workspace（available=true；choose 走 Rust 目录框）
    expect(services.workspace.available).toBe(true)
  })

  it('R4-1b2：Tauri 腿 workspace 走 host 9 命令（choose/scan/readFile/setRoot/五写通道）而非浏览器实现', async () => {
    setTauri(true)
    const scan = { root: 'C:\\w', entries: [{ name: 'a.md', path: 'C:\\w\\a.md', kind: 'file' }], truncated: false }
    const file = { name: 'a.md', path: 'C:\\w\\a.md', text: '# 甲\n', mtimeMs: 7 }
    const { invoke, calls } = fakeInvoke((command) => {
      if (command === 'host_workspace_choose') return 'C:\\w'
      if (command === 'host_workspace_scan') return scan
      if (command === 'host_workspace_read') return file
      if (command === 'host_workspace_create_file') return { kind: 'ok', path: 'C:\\w\\新.md' }
      if (command === 'host_workspace_rename') return { kind: 'not-found' }
      return null
    })
    const services = createServices(() => {}, { tauri: { invoke } })
    expect(services.workspace.available).toBe(true)
    await expect(services.workspace.choose('C:\\old')).resolves.toBe('C:\\w')
    await expect(services.workspace.scan('C:\\w')).resolves.toEqual(scan)
    await expect(services.workspace.readFile('C:\\w\\a.md')).resolves.toEqual({
      name: 'a.md',
      pathHint: 'C:\\w\\a.md',
      text: '# 甲\n',
      mtimeMs: 7,
    })
    services.workspace.setRoot('C:\\w')
    await expect(
      services.workspace.createFile({ dir: 'C:\\w', name: '新.md', unique: true }),
    ).resolves.toEqual({ kind: 'ok', path: 'C:\\w\\新.md' })
    await expect(services.workspace.rename('C:\\w\\a.md', 'b.md')).resolves.toEqual({ kind: 'not-found' })
    expect(calls.map((c) => c.command)).toEqual([
      'host_workspace_choose',
      'host_workspace_scan',
      'host_workspace_read',
      'host_workspace_set_root',
      'host_workspace_create_file',
      'host_workspace_rename',
    ])
    expect(calls[0]?.args).toEqual({ defaultDir: 'C:\\old' })
    expect(calls[1]?.args).toEqual({ root: 'C:\\w' })
    expect(calls[2]?.args).toEqual({ path: 'C:\\w\\a.md' })
    expect(calls[3]?.args).toEqual({ root: 'C:\\w' })
    expect(calls[4]?.args).toEqual({ dir: 'C:\\w', name: '新.md', unique: true })
    expect(calls[5]?.args).toEqual({ path: 'C:\\w\\a.md', name: 'b.md' })
  })
})

describe('R3-7：Tauri 导出 HTML 切原生另存为（host_files_save_html）', () => {
  const REQUEST = { markdown: '# 笔记', docName: '笔记.md', theme: 'light' as const }
  const HTML = '<!doctype html><p>导出正文</p>'

  it('成功：走 files.saveHtml → host_files_save_html（{ input: { suggestedName, html } }），不触发浏览器下载', async () => {
    setTauri(true)
    const saved = { name: '笔记.html', path: 'C:\\docs\\笔记.html' }
    const { invoke, calls } = fakeInvoke((command) =>
      command === 'host_files_save_html' ? saved : null,
    )
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    try {
      const services = createServices(() => {}, { tauri: { invoke } })

      const outcome = await services.exportHtml?.(REQUEST)

      expect(outcome).toEqual({
        kind: 'saved',
        write: { name: '笔记.html', mode: 'saved' },
        warnings: [],
      })
      expect(calls).toEqual([
        {
          command: 'host_files_save_html',
          args: { input: { suggestedName: '笔记.html', html: HTML } },
        },
      ])
      // 不再走浏览器下载降级（triggerDownload 会 anchor.click + createObjectURL）
      expect(clickSpy).not.toHaveBeenCalled()
    } finally {
      clickSpy.mockRestore()
    }
  })

  it('取消：host_files_save_html 返回 null → outcome cancelled（不报红、不写盘）', async () => {
    setTauri(true)
    const { invoke, calls } = fakeInvoke(() => null)
    const services = createServices(() => {}, { tauri: { invoke } })

    await expect(services.exportHtml?.(REQUEST)).resolves.toEqual({ kind: 'cancelled' })
    expect(calls.map((call) => call.command)).toEqual(['host_files_save_html'])
    expect(calls[0]?.args).toEqual({ input: { suggestedName: '笔记.html', html: HTML } })
  })

  it('失败：host_files_save_html reject → outcome failed（中文短句，不抛）', async () => {
    setTauri(true)
    const { invoke } = fakeInvoke(() => {
      throw new Error('磁盘已满')
    })
    const services = createServices(() => {}, { tauri: { invoke } })

    await expect(services.exportHtml?.(REQUEST)).resolves.toEqual({
      kind: 'failed',
      message: '导出失败：磁盘已满',
    })
  })
})

describe('R1-9：腿优先级与既有腿不回退', () => {
  it('Tauri 与 Electron 同时在场：组合根选 Tauri（hasTauriHost 优先），文件操作走 Tauri invoke', async () => {
    setTauri(true)
    const electronOpen = vi.fn(async () => FILE)
    setWindowHost({ files: { open: electronOpen } } as unknown as HostApi)
    const { invoke, calls } = fakeInvoke(() => FILE)

    const services = createServices(() => {}, { tauri: { invoke } })

    expect(services.runtime).toBe('tauri')
    await services.fileService.openFile()
    expect(calls.map((call) => call.command)).toEqual(['host_files_open'])
    expect(electronOpen).not.toHaveBeenCalled()
    // 混合场景下 hasNativeFiles 仍只反映 window.host.files（组合根已先判 Tauri）
    expect(hasNativeFiles()).toBe(true)
  })

  it('仅 Electron（window.host 在场，无 Tauri）：仍选 electron 腿（既有行为不变）', () => {
    setWindowHost({ files: {} } as unknown as HostApi)

    const services = createServices(() => {})

    expect(services.runtime).toBe('electron')
    expect(services.rendererHost.runtime).toBe('electron')
    expect(hasNativeFiles()).toBe(true)
    expect(hasTauriHost()).toBe(false)
  })

  it('无任何桥：仍选浏览器腿（既有行为不变）', () => {
    const services = createServices(() => {})

    expect(services.runtime).toBe('browser')
    expect(services.rendererHost.runtime).toBe('browser')
    expect(services.exportHtml).not.toBeNull()
    expect(services.exportPdf).toBeNull()
    expect(services.closeConfirm.available).toBe(false)
    expect(hasNativeFiles()).toBe(false)
  })
})
