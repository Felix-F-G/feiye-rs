// @vitest-environment jsdom
// M1-63 波及修正（Widgets `d11086c` 后适配器渲染时无 window 即抛，fail-loud 不回退）：
// 本文件经公开 loader seam 注假 mermaid api 在装配层跑真包 exportHtml，需 jsdom 提供
// window（先例 ErrorBoundary.test.tsx）；断言一字未改，仅环境从 node 换 jsdom。
// M1-70 起本文件同时锁两条腿：createHostAssetLoader（Electron）与
// createBrowserAssetLoader（浏览器 dev 腿），两腿共用 fetch/MIME/base64 机器。
import { describe, expect, it, vi } from 'vitest'
import { exportHtml } from '@md-studio/export'
import { tokensFor } from '@md-studio/themes'
import { createBrowserAssetLoader, createExportDiagram, createHostAssetLoader } from './export-assets'
import { armExportProxyFetch, disarmExportProxyFetch } from './export-proxy-seam'

/**
 * M1-52 装配侧：导出资源读取器（Host 写区）。
 *
 * 锁四件事：
 * ① 相对地址经 `resolveLocalAssetUrl` 解析成 `md-asset://` 再 fetch（真实 URL 形态取证，
 *   编码段/盘符小写照 asset-url.ts 既有口径，不另造一套）；
 * ② 远程 http(s) 原样读**一次**内联，产物零回连（Chief 硬验收②）；
 * ③ 拿不到一律返回 `null` 不抛——warning 由 walk.ts 的三态分支记（loader 在场）；
 * ④ mime 按扩展名优先，其次 content-type，最后魔数兜底。
 */

function okResponse(body: readonly number[], contentType?: string): Response {
  return new Response(new Uint8Array(body), {
    status: 200,
    ...(contentType === undefined ? {} : { headers: { 'content-type': contentType } }),
  })
}

describe('createHostAssetLoader', () => {
  it('相对地址解析成 md-asset:// 再读，产物是 base64 data URI，bytes 记原始字节数', async () => {
    const fetchImpl = vi.fn(async () => okResponse([0x89, 0x50, 0x4e, 0x47], 'image/png'))
    const loader = createHostAssetLoader('C:\\docs\\笔记.md', fetchImpl)

    const data = await loader.load('./shot.png')

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledWith('md-asset:///c:/docs/shot.png')
    expect(data).toEqual({ dataUri: 'data:image/png;base64,iVBORw==', bytes: 4 })
  })

  it('中文路径段按 md-asset 形态编码后取回（真实 URL 全程，不碰文件系统）', async () => {
    const fetchImpl = vi.fn(async () => okResponse([1, 2, 3], 'image/png'))
    const loader = createHostAssetLoader('C:\\Users\\锋\\文档\\a.md', fetchImpl)

    await loader.load('assets/图片.png')

    expect(fetchImpl).toHaveBeenCalledWith(
      'md-asset:///c:/Users/%E9%94%8B/%E6%96%87%E6%A1%A3/assets/%E5%9B%BE%E7%89%87.png',
    )
  })

  it('远程 http(s) 原样读一次内联：产物零回连（Chief 硬验收②）', async () => {
    const fetchImpl = vi.fn(async () => okResponse([1, 2, 3], 'image/png'))
    const loader = createHostAssetLoader('C:\\docs\\a.md', fetchImpl)

    const data = await loader.load('https://example.com/pic.png')

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledWith('https://example.com/pic.png')
    expect(data?.dataUri).toBe('data:image/png;base64,AQID')
  })

  it('URL 没有扩展名时按 content-type 兜底 mime', async () => {
    const fetchImpl = vi.fn(async () => okResponse([1], 'image/webp'))
    const loader = createHostAssetLoader('C:\\docs\\a.md', fetchImpl)

    const data = await loader.load('https://example.com/pic?id=1')

    expect(data?.dataUri.startsWith('data:image/webp;base64,')).toBe(true)
  })

  it('mime 扩展名优先于 content-type（URL 扩展名是文档作者的口径）', async () => {
    const fetchImpl = vi.fn(async () => okResponse([1], 'text/plain'))
    const loader = createHostAssetLoader('C:\\docs\\a.md', fetchImpl)

    const data = await loader.load('./shot.png')

    expect(data?.dataUri.startsWith('data:image/png;base64,')).toBe(true)
  })

  it('无扩展名且 content-type 非 image/*：魔数兜底，认不出退 octet-stream', async () => {
    const sniffLoader = createHostAssetLoader(
      'C:\\docs\\a.md',
      async () => okResponse([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'application/octet-stream'),
    )
    const sniffed = await sniffLoader.load('https://example.com/asset?id=1')
    expect(sniffed?.dataUri.startsWith('data:image/png;base64,')).toBe(true)

    const opaqueLoader = createHostAssetLoader(
      'C:\\docs\\a.md',
      async () => okResponse([9, 9], 'application/octet-stream'),
    )
    const unknown = await opaqueLoader.load('https://example.com/blob?id=2')
    expect(unknown?.dataUri.startsWith('data:application/octet-stream;base64,')).toBe(true)
  })

  it('目录外相对地址拒绝，不发起 fetch', async () => {
    const fetchImpl = vi.fn(async () => okResponse([1]))
    const loader = createHostAssetLoader('C:\\docs\\a.md', fetchImpl)

    await expect(loader.load('../outside.png')).resolves.toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('未保存文档（docPath null）拿不到基准，返回 null 不抛', async () => {
    const fetchImpl = vi.fn(async () => okResponse([1]))
    const loader = createHostAssetLoader(null, fetchImpl)

    await expect(loader.load('./shot.png')).resolves.toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('404 / 网络错误 / 空文件都归 null，不抛（warning 由 walk.ts 记）', async () => {
    const missing = createHostAssetLoader('C:\\docs\\a.md', async () =>
      new Response(null, { status: 404 }),
    )
    await expect(missing.load('./gone.png')).resolves.toBeNull()

    const broken = createHostAssetLoader('C:\\docs\\a.md', async () => {
      throw new Error('net down')
    })
    await expect(broken.load('./shot.png')).resolves.toBeNull()

    const empty = createHostAssetLoader('C:\\docs\\a.md', async () => okResponse([]))
    await expect(empty.load('./shot.png')).resolves.toBeNull()
  })

  it('data: 源原样返回不重复取（防御行：已内联的图不许报「读取失败」假警）；blob: 返回 null', async () => {
    const fetchImpl = vi.fn(async () => okResponse([1]))
    const loader = createHostAssetLoader('C:\\docs\\a.md', fetchImpl)

    await expect(loader.load('data:image/png;base64,AQID')).resolves.toEqual({
      dataUri: 'data:image/png;base64,AQID',
      bytes: 3,
    })
    await expect(loader.load('data:image/svg+xml,%3Csvg/%3E')).resolves.toEqual({
      dataUri: 'data:image/svg+xml,%3Csvg/%3E',
      bytes: 10,
    })
    await expect(loader.load('blob:file:///x')).resolves.toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('装配端到端（真包 exportHtml，容器可证层）', () => {
  it('装配 loader 后产物图片内联 data:，不再有原相对路径 src（Chief 验收：图片腿必须出 data:）', async () => {
    const fetchImpl = vi.fn(async () => okResponse([0x89, 0x50, 0x4e, 0x47], 'image/png'))
    const result = await exportHtml({
      markdown: '![图](./shot.png)\n',
      docPath: 'C:\\docs\\a.md',
      theme: { id: 'light', mode: 'light', tokens: tokensFor('light') },
      assetLoader: createHostAssetLoader('C:\\docs\\a.md', fetchImpl),
    })

    expect(result.ok).toBe(true)
    const html = result.ok ? result.value.html : ''
    expect(html).toContain('data:image/png;base64,iVBORw==')
    expect(html).not.toContain('src="./shot.png"')
    expect(result.ok ? result.value.warnings : []).toEqual([])
  })

  it('装配后远程图同样内联（产物零回连）', async () => {
    const fetchImpl = vi.fn(async () => okResponse([1, 2, 3], 'image/png'))
    const result = await exportHtml({
      markdown: '![远](https://example.com/pic.png)\n',
      docPath: 'C:\\docs\\a.md',
      theme: { id: 'light', mode: 'light', tokens: tokensFor('light') },
      assetLoader: createHostAssetLoader('C:\\docs\\a.md', fetchImpl),
    })

    expect(result.ok).toBe(true)
    const html = result.ok ? result.value.html : ''
    expect(html).toContain('data:image/png;base64,AQID')
    expect(html).not.toContain('https://example.com/pic.png')
  })

  it('同一份「本地相对图＋mermaid」文档：img 是 data:，mermaid 是 <svg>（Chief 证据①）', async () => {
    const fetchImpl = vi.fn(async () => okResponse([0x89, 0x50, 0x4e, 0x47], 'image/png'))
    // mermaid 本体需要 DOM，容器可证层经公开 loader seam 注假 api（widgets 测试同口径）；
    // 净化是渲染层的 DOMPurify（node 无 window），注入恒等并在此注明。
    const fakeMermaid = {
      initialize: () => undefined,
      render: async () => ({ svg: '<svg width="10" height="10"><g id="a"/></svg>' }),
    }
    const result = await exportHtml({
      markdown: '![图](./shot.png)\n\n```mermaid\ngraph TD\nA-->B\n```\n',
      docPath: 'C:\\docs\\a.md',
      theme: { id: 'light', mode: 'light', tokens: tokensFor('light') },
      assetLoader: createHostAssetLoader('C:\\docs\\a.md', fetchImpl),
      diagram: createExportDiagram({
        loader: async () => fakeMermaid,
        sanitizeSvg: (svg) => svg,
      }),
    })

    expect(result.ok).toBe(true)
    const html = result.ok ? result.value.html : ''
    expect(html).toContain('data:image/png;base64,iVBORw==')
    expect(html).toContain('<svg')
    expect(html).not.toContain('src="./shot.png"')
    expect(result.ok ? result.value.warnings : []).toEqual([])
  })

  it('loader 缺席对照组：一张文档一条 IMAGE_NOT_EMBEDDED，不逐图刷屏，产物无原相对 src（Chief 证据②）', async () => {
    // 对照组留在壳外：不接 assetLoader，钉住 Widgets dab4ef3 的文档级一条警告行为。
    const result = await exportHtml({
      markdown: '![甲](./x.png)\n\n![乙](./y.png)\n',
      docPath: 'C:\\docs\\a.md',
      theme: { id: 'light', mode: 'light', tokens: tokensFor('light') },
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.warnings).toHaveLength(1)
    expect(result.value.warnings[0]?.code).toBe('IMAGE_NOT_EMBEDDED')
    expect(result.value.html).not.toContain('src="./x.png"')
    expect(result.value.html).not.toContain('src="./y.png"')
  })
})

/**
 * M1-70：浏览器腿 loader。相对图基准＝`window.location`（Chief 口径：dev server origin，
 * 等价语义：Electron 腿相对文档路径 ↔ dev 腿相对 dev server 根）；与 Electron 腿共用
 * fetch/MIME/base64 机器（同模块 `fetchAsAssetData`），只换 URL 解析。
 * 验收：①机器同源（同输入同产物）；②dev 腿可驱动；③反向守卫——非 http(s) 一律不取
 * （本地文件协议是 Electron 专属，dev 腿出现即装配漂移）。
 */
describe('createBrowserAssetLoader（M1-70 浏览器腿）', () => {
  it('相对地址以 window.location 为基准解析（docPath 形参在浏览器腿不消费）', async () => {
    const fetchImpl = vi.fn(async (_url: string) => okResponse([0x89, 0x50, 0x4e, 0x47], 'image/png'))
    const loader = createBrowserAssetLoader('C:\\docs\\a.md', fetchImpl)

    const data = await loader.load('./shot.png')

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledWith(new URL('./shot.png', window.location.href).toString())
    expect(String(fetchImpl.mock.calls[0]?.[0]).startsWith(`${window.location.origin}/`)).toBe(true)
    expect(data).toEqual({ dataUri: 'data:image/png;base64,iVBORw==', bytes: 4 })
  })

  it('绝对 http(s) URL 原样读一次内联（与 Electron 腿同语义，产物零回连）', async () => {
    const fetchImpl = vi.fn(async () => okResponse([1, 2, 3], 'image/png'))
    const loader = createBrowserAssetLoader(null, fetchImpl)

    const data = await loader.load('https://example.com/pic.png?id=1')

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledWith('https://example.com/pic.png?id=1')
    expect(data?.dataUri).toBe('data:image/png;base64,AQID')
  })

  it('机器同源交叉证：同一 http 源，两腿 loader 产出完全一致的 data URI 与 bytes', async () => {
    const shared = vi.fn(async () => okResponse([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a], 'image/png'))
    const host = createHostAssetLoader('C:\\docs\\a.md', shared)
    const browser = createBrowserAssetLoader(null, shared)

    const fromHost = await host.load('https://example.com/pic.png')
    const fromBrowser = await browser.load('https://example.com/pic.png')

    expect(fromBrowser).toEqual(fromHost)
    expect(fromBrowser?.dataUri.startsWith('data:image/png;base64,')).toBe(true)
  })

  it('data: 原样返回不重复取（与 Electron 腿共用防御行）', async () => {
    const fetchImpl = vi.fn(async () => okResponse([1]))
    const loader = createBrowserAssetLoader(null, fetchImpl)

    await expect(loader.load('data:image/png;base64,AQID')).resolves.toEqual({
      dataUri: 'data:image/png;base64,AQID',
      bytes: 3,
    })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('反向守卫（行为面）：非 http(s) 一律不取不发请求——本地文件协议、blob、file 全拒', async () => {
    const fetchImpl = vi.fn(async () => okResponse([1]))
    const loader = createBrowserAssetLoader(null, fetchImpl)

    await expect(loader.load('md-asset:///c:/docs/shot.png')).resolves.toBeNull()
    await expect(loader.load('blob:file:///x')).resolves.toBeNull()
    await expect(loader.load('file:///etc/passwd')).resolves.toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('404 / 网络错误 / 空文件都归 null 不抛（与 Electron 腿同一尾段机器）', async () => {
    const missing = createBrowserAssetLoader(null, async () => new Response(null, { status: 404 }))
    await expect(missing.load('./gone.png')).resolves.toBeNull()

    const broken = createBrowserAssetLoader(null, async () => {
      throw new Error('net down')
    })
    await expect(broken.load('./shot.png')).resolves.toBeNull()

    const empty = createBrowserAssetLoader(null, async () => okResponse([]))
    await expect(empty.load('./shot.png')).resolves.toBeNull()
  })
  // 反向守卫只留行为面（上一条）：Chief 2026-11-16 否掉「源码禁字面量」字面检查——
  // 注释提一句协议字面量就会假红，且行为断言（非 http(s) 不发请求）已足咬。
})

// ---------------------------------------------------------------------------
// M1-72（ADR-0014）：默认 fetch 分岔——Electron 腿 IPC 桥 / 浏览器腿测试 seam。
// 验收 2 的单测面：装配传工厂引用（services-assembly 另钉），工厂默认参在本层
// 解析成 IPC 桥而非裸全局 fetch；md-asset:// 同源协议不过 IPC。
// ---------------------------------------------------------------------------

type WindowWithHost = Window & { host?: { remoteImage?: unknown } }

function installBridge(remoteImage: unknown): void {
  ;(window as WindowWithHost).host = { remoteImage }
}

function removeBridge(): void {
  delete (window as WindowWithHost).host
}

describe('createHostAssetLoader：默认 fetch 分岔（M1-72 IPC 桥）', () => {
  it('window.host.remoteImage 在场且不传 fetchImpl：https 远程图走 IPC 桥，bytes 内联', async () => {
    const fetchRemote = vi.fn(async () => ({
      ok: true,
      status: 200,
      mime: 'image/png',
      bytes: new Uint8Array([1, 2, 3]),
    }))
    installBridge({ fetch: fetchRemote })

    const loader = createHostAssetLoader('C:\\docs\\a.md')
    const data = await loader.load('https://example.com/pic.png')

    expect(fetchRemote).toHaveBeenCalledTimes(1)
    expect(fetchRemote).toHaveBeenCalledWith('https://example.com/pic.png')
    expect(data).toEqual({ dataUri: 'data:image/png;base64,AQID', bytes: 3 })
    removeBridge()
  })

  it('md-asset:// 同源协议不过 IPC：仍走页面 fetch（M1-70 相对图链路零改动）', async () => {
    const fetchRemote = vi.fn()
    installBridge({ fetch: fetchRemote })
    const pageFetch = vi.fn(async () => okResponse([9, 9], 'image/png'))
    vi.stubGlobal('fetch', pageFetch)

    const loader = createHostAssetLoader('C:\\docs\\a.md')
    await loader.load('./shot.png')

    expect(pageFetch).toHaveBeenCalledWith('md-asset:///c:/docs/shot.png')
    expect(fetchRemote).not.toHaveBeenCalled()
    removeBridge()
    vi.unstubAllGlobals()
  })

  it('桥面 ok:false → 包成非 ok Response → load 归 null，不抛（失败语义不变）', async () => {
    installBridge({ fetch: vi.fn(async () => ({ ok: false, status: 0, reason: 'loopback' })) })

    const loader = createHostAssetLoader('C:\\docs\\a.md')
    await expect(loader.load('https://example.com/pic.png')).resolves.toBeNull()
    removeBridge()
  })

  it('桥缺席（浏览器语境误用 Electron 工厂）回落页面 fetch，行为与旧一致', async () => {
    const pageFetch = vi.fn(async () => okResponse([1, 2], 'image/png'))
    vi.stubGlobal('fetch', pageFetch)

    const loader = createHostAssetLoader('C:\\docs\\a.md')
    const data = await loader.load('https://example.com/pic.png')

    expect(pageFetch).toHaveBeenCalledWith('https://example.com/pic.png')
    expect(data?.bytes).toBe(2)
    vi.unstubAllGlobals()
  })
})

describe('createBrowserAssetLoader：测试 seam（M1-72 假代取器注入口）', () => {
  it('seam 未注入：默认页面 fetch（产品路径零行为变化）', async () => {
    const pageFetch = vi.fn(async () => okResponse([1], 'image/png'))
    vi.stubGlobal('fetch', pageFetch)

    const loader = createBrowserAssetLoader(null)
    await loader.load('https://example.com/pic.png')

    expect(pageFetch).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })

  it('arm 后：假代取器被调（同源映射由注入方负责），disarm 恢复页面 fetch', async () => {
    const pageFetch = vi.fn(async () => okResponse([7, 7, 7], 'image/png'))
    vi.stubGlobal('fetch', pageFetch)
    const fakeProxy = vi.fn(async () => okResponse([5, 5], 'image/png'))
    armExportProxyFetch(fakeProxy)

    const armed = createBrowserAssetLoader(null)
    const data = await armed.load('https://img.example/remote.png')
    expect(fakeProxy).toHaveBeenCalledTimes(1)
    expect(fakeProxy).toHaveBeenCalledWith('https://img.example/remote.png')
    expect(pageFetch).not.toHaveBeenCalled()
    expect(data?.bytes).toBe(2)

    disarmExportProxyFetch()
    const disarmed = createBrowserAssetLoader(null)
    await disarmed.load('https://img.example/remote.png')
    expect(pageFetch).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
})
