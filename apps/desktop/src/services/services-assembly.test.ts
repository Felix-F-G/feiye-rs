// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HostApi } from '../shared/api'

/**
 * M1-68 装配层断言（Chief 硬要求，2026-11-16）：dev 腿与 Electron 腿注入的必须是
 * **同一个** `createExportDiagram` 函数引用——缺注（undefined/false）或两条腿各写
 * 一份都判红，防 M1-5 式「双运行时只装一条腿、e2e 只盖浏览器腿照样全绿」漂移。
 *
 * M1-70 扩展：`createAssetLoader` 两腿都注。loader 的 URL 解析按腿分岔（Electron
 * `md-asset://` / 浏览器 `window.location`），工厂引用**允许不同**，但必须是
 * export-assets.ts 同一模块的真实导出（机器同源的行为面交叉证在 export-assets.test.ts）；
 * Electron 腿相对路径仍走原协议也在装配面钉一份。
 *
 * 手法与 export-html-assets.test.ts 同源：拦 `./export-html` 的 `createHtmlExporter`
 * capture deps；`createExportDiagram`/两个 loader 工厂用**真实 import** 对比（M1-10 教训：
 * 外部契约禁虚构）。vitest 下 `__MD_STUDIO_PREVIEW__` define 为 false（vitest.config.ts:45），
 * dev server（DEV）腿在本环境不可达——但它与降级腿在 index.ts 已收敛到同一个
 * `createBrowserExportHtml()`，装配点只有一处，capture 到的引用即两腿共用引用。
 */

const createHtmlExporterMock = vi.hoisted(() => vi.fn())

vi.mock('./export-html', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./export-html')>()
  return {
    ...actual,
    createHtmlExporter: createHtmlExporterMock,
  }
})

import {
  createBrowserAssetLoader,
  createExportDiagram,
  createHostAssetLoader,
} from './export-assets'
import { createServices } from './index'

const noopExporter = async () => ({ kind: 'cancelled' as const })

function setHost(host: unknown): void {
  const win = window as { host?: unknown }
  if (host === undefined) delete win.host
  else win.host = host
}

function electronBridgeHost(): HostApi {
  return { files: {} } as unknown as HostApi
}

function capturedDeps(): { sink: unknown; createAssetLoader: unknown; createDiagram: unknown } {
  const deps = createHtmlExporterMock.mock.calls.at(-1)?.[0] as
    | { sink: unknown; createAssetLoader?: unknown; createDiagram?: unknown }
    | undefined
  expect(deps, 'createServices 应装配一个 HtmlExporter').toBeTruthy()
  return deps as { sink: unknown; createAssetLoader: unknown; createDiagram: unknown }
}

afterEach(() => {
  setHost(undefined)
  createHtmlExporterMock.mockClear()
})

describe('M1-68 装配层：两条腿注入同一个 createExportDiagram', () => {
  it('Electron 腿（window.host.files 在场）：createDiagram === 真实 createExportDiagram', () => {
    setHost(electronBridgeHost())
    createHtmlExporterMock.mockReturnValue(noopExporter)

    createServices(() => {})

    expect(capturedDeps().createDiagram).toBe(createExportDiagram)
  })

  it('浏览器降级腿（无文件桥）：createDiagram === 真实 createExportDiagram，不再是 undefined', () => {
    createHtmlExporterMock.mockReturnValue(noopExporter)

    createServices(() => {})

    expect(capturedDeps().createDiagram).toBe(createExportDiagram)
  })

  it('跨腿同源：两腿 capture 到的引用互等，且非 false/undefined（M1-5 漂移防线）', () => {
    createHtmlExporterMock.mockReturnValue(noopExporter)

    setHost(electronBridgeHost())
    createServices(() => {})
    const electronDeps = capturedDeps()

    setHost(undefined)
    createServices(() => {})
    const browserDeps = capturedDeps()

    expect(electronDeps.createDiagram).toBeTruthy()
    expect(browserDeps.createDiagram).toBeTruthy()
    expect(browserDeps.createDiagram).toBe(electronDeps.createDiagram)
  })
})

describe('M1-70 装配层：两腿注入同一模块的 createAssetLoader', () => {
  it('Electron 腿：createAssetLoader === 真实 createHostAssetLoader（同模块真实导出）', () => {
    setHost(electronBridgeHost())
    createHtmlExporterMock.mockReturnValue(noopExporter)

    createServices(() => {})

    const deps = capturedDeps()
    expect(deps.createAssetLoader).toBe(createHostAssetLoader)
  })

  it('浏览器腿：createAssetLoader 非空且 === 真实 createBrowserAssetLoader（M1-70 验收②）', () => {
    createHtmlExporterMock.mockReturnValue(noopExporter)

    createServices(() => {})

    const deps = capturedDeps()
    expect(deps.createAssetLoader).toBeTruthy()
    expect(deps.createAssetLoader).toBe(createBrowserAssetLoader)
  })

  it('Electron 腿相对路径仍走原协议不变（M1-70 验收③，装配面防外溢）', async () => {
    setHost(electronBridgeHost())
    createHtmlExporterMock.mockReturnValue(noopExporter)

    createServices(() => {})

    const factory = capturedDeps().createAssetLoader as typeof createHostAssetLoader
    const fetchImpl = vi.fn(async (_url: string) => new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47])))
    const loader = factory('C:\\docs\\a.md', fetchImpl)
    await loader.load('./shot.png')
    expect(fetchImpl).toHaveBeenCalledWith('md-asset:///c:/docs/shot.png')
  })

  it('浏览器腿相对路径走 window.location 基准，不经任何本地文件协议（装配面反向守卫）', async () => {
    createHtmlExporterMock.mockReturnValue(noopExporter)

    createServices(() => {})

    const factory = capturedDeps().createAssetLoader as typeof createBrowserAssetLoader
    const fetchImpl = vi.fn(async (_url: string) => new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47])))
    const loader = factory('C:\\docs\\a.md', fetchImpl)
    await loader.load('./shot.png')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(String(fetchImpl.mock.calls[0]?.[0])).toMatch(/^https?:\/\//)
    expect(String(fetchImpl.mock.calls[0]?.[0])).not.toContain('md-asset')
  })
})

// ---------------------------------------------------------------------------
// M1-72 装配层（验收 2）：Electron 腿默认 fetchImpl 必须命中 IPC 桥——工厂引用
// 同一性（M1-70 段）只证明「装配没包层没覆写」，再钉一条行为面：带 remoteImage
// 桥的 host 下、不传 fetchImpl 调工厂，https 远程图必须命中 window.host.remoteImage
// （防默认参漏接成 M1-5 类静默断线：引用在、默认参断线，e2e 只盖浏览器腿照样绿）。
// ---------------------------------------------------------------------------

function electronBridgeHostWithRemoteImage(fetchRemote: unknown): HostApi {
  return { files: {}, remoteImage: { fetch: fetchRemote } } as unknown as HostApi
}

describe('M1-72 装配层：Electron 腿默认 fetch 命中 IPC 桥', () => {
  it('装配传出的工厂不传 fetchImpl 时，https 远程图 load 命中 window.host.remoteImage.fetch', async () => {
    const fetchRemote = vi.fn(async () => ({
      ok: true,
      status: 200,
      mime: 'image/png',
      bytes: new Uint8Array([1, 2, 3]),
    }))
    setHost(electronBridgeHostWithRemoteImage(fetchRemote))
    createHtmlExporterMock.mockReturnValue(noopExporter)

    createServices(() => {})

    const factory = capturedDeps().createAssetLoader as typeof createHostAssetLoader
    const loader = factory('C:\\docs\\a.md')
    const data = await loader.load('https://example.com/pic.png')

    expect(fetchRemote).toHaveBeenCalledTimes(1)
    expect(fetchRemote).toHaveBeenCalledWith('https://example.com/pic.png')
    expect(data).toEqual({ dataUri: 'data:image/png;base64,AQID', bytes: 3 })
  })

  it('带 remoteImage 桥的装配下工厂引用仍未被包层（防为接桥而包层的漂移）', () => {
    setHost(electronBridgeHostWithRemoteImage(vi.fn()))
    createHtmlExporterMock.mockReturnValue(noopExporter)

    createServices(() => {})

    expect(capturedDeps().createAssetLoader).toBe(createHostAssetLoader)
  })
})

/**
 * M1-144 装配层：浏览器腿 `fileService.readText` 必须真的接到组合根那张虚拟工作区表
 * （`services.search.virtual` 同一个 store 引用，喂文件树的也是它），不许另建一张表。
 */
describe('M1-144 装配层：浏览器腿 readText 与虚拟表同源', () => {
  it('浏览器降级腿：readText 在场，且读的是 search.virtual 注入的表', async () => {
    createHtmlExporterMock.mockReturnValue(noopExporter)
    setHost(undefined)

    const services = createServices(() => {})
    const virtual = services.search?.virtual ?? null
    expect(virtual, '浏览器腿必须有虚拟表（M1-5 既有装置）').toBeTruthy()
    virtual?.setFiles([{ path: 'docs/a.md', text: '组合根注入的正文。' }])

    const readText = services.fileService.readText
    expect(readText, '浏览器腿必须暴露 readText（M1-144 验收①）').toBeTruthy()
    const content = await readText?.('C:\\work\\docs\\a.md')
    expect(content?.text).toBe('组合根注入的正文。')
  })

  it('Electron 腿：readText 仍由 Electron 适配器提供（本票不动其语义，装配不串腿）', () => {
    setHost(electronBridgeHost())
    createHtmlExporterMock.mockReturnValue(noopExporter)

    const services = createServices(() => {})

    expect(services.runtime).toBe('electron')
    expect(services.fileService.readText).toBeTruthy()
  })
})

/**
 * M1-152 装配层：关窗确认端口两条腿各自钉死。
 *
 * 浏览器腿必须不可用（没有 main 就没有 close 事件，生产路径不许假装能关窗）；
 * Electron 腿按 preload 桥在不在分岔——缺桥降级成不可用，不崩。L2 的弹窗不靠这条
 * 端口（测试桥 `closeConfirm.open` 直接拉起），所以这里只钉装配，不钉交互。
 */
describe('M1-152 装配层：closeConfirm 端口按腿分岔', () => {
  it('浏览器腿：available=false，订阅与回话都是 no-op', async () => {
    const services = createServices(() => {})
    expect(services.runtime).toBe('browser')
    expect(services.closeConfirm.available).toBe(false)
    expect(typeof services.closeConfirm.onPrompt(() => {})).toBe('function')
    await expect(services.closeConfirm.answer('cancel')).resolves.toBeUndefined()
  })

  it('Electron 腿：preload 有 close 桥才可用，缺桥降级成不可用', () => {
    createHtmlExporterMock.mockReturnValue(noopExporter)
    setHost({
      files: {},
      close: { onPrompt: () => () => {}, answer: () => Promise.resolve() },
    } as unknown as HostApi)
    expect(createServices(() => {}).closeConfirm.available).toBe(true)

    createHtmlExporterMock.mockReturnValue(noopExporter)
    setHost(electronBridgeHost())
    expect(createServices(() => {}).closeConfirm.available).toBe(false)
  })
})
