import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import {
  armRemoteImageProxy,
  disarmRemoteImageProxy,
  loadMarkdown,
  openApp,
  requireBridge,
} from './bridge'

/**
 * M1-72 验收 1（Chief 订正版口径，浏览器腿）：远程 http(s) 图导出内联——e2e 注入
 * **测试假代取器**（`window.__mdstudioTest.remoteImage.arm()`，Host 实现笔），注入口
 * ＝浏览器腿导出链 `fetchImpl` seam（`export-proxy-seam.ts`）；取数走**同源 URL**
 * `/__mdstudio-remote-proxy?src=…`（`connect-src 'self'` 本就放行），bytes 由本 spec
 * `context.route` fulfill 供给。**不冒充真 IPC、不放开 CSP**：Electron 腿的
 * `window.host.remoteImage` 主进程代取由单测＋services-assembly 钉住（M1-72 实现
 * 笔），真机端到端挂人工验收（验收 7）；本 spec 不用 bypassCSP / test-only transform。
 *
 * 与 M1-70 的关系：远程图当年从 M1-70 移出（渲染页 CSP `connect-src 'self'` 拦跨源
 * fetch，QA console 两轮实证——本票要解的正是这条）；M1-70 的相对图断言不回归（其
 * spec 仍在跑批面）。本票 arm 后远程图与相对图同走同源 fetch→data URL 内联链。
 *
 * 图片不落 fixtures 文件：Vite server 根是 apps/desktop，fixtures 不在其服务树；
 * 用 `context.route` 在代理/DNS 之前 fulfill 真实 PNG bytes（M1-70 先例），bytes
 * 已知才能精确断言「内联 base64 ＝ 喂入 bytes」。同源代理 handler 校验 `src` 参数
 * 恰为远程 URL（防映射实现偷懒不带 src），计数只在校验通过后累加——计数 ≥1 即
 * 「以正确 src 走了同源代取通道」。
 *
 * 跑批纪律照群规 8/10：显式 spec 路径、锁、身份核验（playwright 自起自管不复用）、
 * 落日志取 EXIT、报收集数。
 */

/** 最小合法 PNG（1×1 红色像素）的 base64——route fulfill 与产物断言共用同一 bytes。 */
const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const REMOTE_URL = 'https://img.example/qa-m172-remote.png'

const DOC = [
  '# M1-72 远程图代取导出',
  '',
  '段落正文，导出观察点。',
  '',
  '![远程图](https://img.example/qa-m172-remote.png)',
  '',
].join('\n')

/** 同源代取通道命中计数（Node 侧 route handler 累加，页面无关）。 */
let proxyHits: number

/**
 * 两处 route：同源代理路径服务导出链 fetch（arm 后；src 校验不过 404 不计数），
 * 远程图本体服务编辑器渲染链 `<img>`（img-src https: 放行，M1-70 同款）。
 */
async function setupProxy(page: Page): Promise<void> {
  const png = Buffer.from(PNG_B64, 'base64')
  proxyHits = 0
  await page.context().route('**/__mdstudio-remote-proxy*', (route) => {
    const src = new URL(route.request().url()).searchParams.get('src')
    if (src !== REMOTE_URL) {
      void route.fulfill({ status: 404, contentType: 'text/plain', body: 'src mismatch' })
      return
    }
    proxyHits++
    void route.fulfill({ status: 200, contentType: 'image/png', body: png })
  })
  await page.context().route(REMOTE_URL, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: png }),
  )
}

test.describe('M1-72：远程图主进程代取导出内联（浏览器腿假代取器）', () => {
  test.beforeEach(async ({ page }) => {
    await setupProxy(page)
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-72-remote-image-proxy.md')
  })

  test.afterEach(async ({ page }) => {
    // 容错静默 disarm（M1-21 restore 同款）：还原通路不在红测阶段制造 hook 红。
    await disarmRemoteImageProxy(page)
  })

  test('arm 后导出 HTML：远程图经同源代取通道内联进产物', async ({ page }) => {
    // 前置自证（M0-16 既有语义）：编辑器渲染链远程图直接渲染成 img（img-src
    // https: 不受限，route 服务 bytes）——这不是环境坏；导出链是另一条 fetch 面。
    await expect(page.locator('.cm-content img.md-image')).toHaveCount(1)

    // 假代取器注入（组缺失硬红，M1-5 先例不设 skip 门）。
    await armRemoteImageProxy(page)

    // 真导出链路：点按钮 → 导出管线 → FileService 下载降级（m1-63 钉②同款）。
    const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
    await page.getByTestId('export-html').click()
    const download = await downloadPromise
    const savedPath = await download.path()
    expect(savedPath, '导出必须真的交付给 FileService（这里落成下载）').toBeTruthy()

    const html = readFileSync(savedPath!, 'utf8')

    // 断言 1：同源代取通道被真实调用（src 已在 handler 校验）。
    expect(proxyHits, '导出链应经同源代取通道取远程图').toBeGreaterThanOrEqual(1)

    // 断言 2：内联 bytes 等值——喂入 PNG 的 base64 在产物恰出现 1 次（M1-70 同款口径）。
    const inlined = html.split(PNG_B64).length - 1
    expect(inlined, '远程图的 base64 内联应与喂入 bytes 等值').toBe(1)
    expect(html, '内联形态应为 data URL（image/png）').toContain('data:image/png;base64,')

    // 断言 3：alt 文本保留（产物信息不静默丢失；票面「取不到留原位标记」的取到了形态）。
    expect(html, '远程图 alt 应保留').toContain('远程图')

    // 断言 4：md-asset:// 是 Electron 专属协议，浏览器腿产物出现即装配漂移（M1-70 同款守卫）。
    expect(html, '浏览器产物不得出现 md-asset:// 协议').not.toContain('md-asset://')
  })

  test('未 arm 对照：导出链不走代取通道，远程图不内联（0.6.4 行为不变）', async ({ page }) => {
    // 对照组不碰 arm（seam 未注入＝null＝零行为，M1-21 同款语义）：远程图导出仍被
    // 渲染页 CSP 拦（0.6.4 已交付行为），归 null → 原位标记，代理通道零命中。
    const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
    await page.getByTestId('export-html').click()
    const download = await downloadPromise
    const savedPath = await download.path()
    const html = readFileSync(savedPath!, 'utf8')

    expect(proxyHits, '未 arm 时导出链不得触碰同源代取通道').toBe(0)
    expect(html, '未 arm 时远程图不内联（现状行为）').not.toContain(PNG_B64)
    expect(html, '远程图 alt 仍应保留（不静默丢失）').toContain('远程图')
  })
})
