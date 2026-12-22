import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M1-70 验收 5（QA 产物断言，QA 写区）：dev 腿（浏览器两条导出腿）注入
 * `createAssetLoader`（Host 实现笔 `21b6476`）后，**相对图**（root-relative src，
 * 对 `window.location` origin 解析，Chief 定基准）→ http(s) fetch → data URL
 * 内联进产物 `<img src="data:image/png;base64,…">`。
 *
 * **远程绝对 http(s) 图移出本票**（Chief 2026-11-16 令）：导出链 fetch 被渲染页 CSP
 * `connect-src 'self'`（`apps/desktop/src/renderer/index.html:13`，ADR-0011 白名单）
 * 在页面层拦截——控制台实证两条（QA console 捕获，2026-11-16）：
 *   «Connecting to 'https://img.example/…' violates … "connect-src 'self'"»、
 *   «Fetch API cannot load … Refused to connect because it violates the document's
 *   Content Security Policy»——route.fulfill 加 ACAO 头也不可达网络层（ACAO 复跑仍红）。
 * 修法方向＝主进程代取（Chief 定），另立票排 0.6.4 之后（ADR-0004 §48「远程图已内嵌」
 * 的既有欠账，非本票引入）。本 spec 保留远程图在文档里：编辑器渲染链 `<img>` 走
 * `img-src https:` 不受限（route 仍需服务它），产物侧只断其 alt 不静默丢失。
 *
 * 图片不落 fixtures 文件：Vite server 根是 apps/desktop，fixtures 不在其服务树；
 * 用 `context.route` 在代理/DNS 之前 fulfill 真实 PNG bytes（M1-65 先例：route 拦截
 * 对页面请求同样生效、容器内连不出外网也能 200），bytes 已知才能精确断言
 * 「内联 base64 ＝ 原图 bytes」。
 *
 * 反向对照（M1-68 边界实测，本票立票证据）：注入前 dev 腿产物**连 `<img` 都没有**
 * （图片链整条缺失）。本 spec 是注入后的常驻回归钉：
 *   - 相对图内联进产物（恰 1 个 `<img>`，src 为 data URL）；
 *   - 内联 base64 与喂入 bytes 等值（恰 1 次，fetch→MIME→base64 全链真实）；
 *   - 两图 alt 均不静默丢失；
 *   - `md-asset://` 协议是 Electron 专属，浏览器产物出现即装配漂移，禁。
 *
 * 跑批纪律照群规 8/10：显式 spec 路径、锁、身份核验（playwright 自起自管不复用）、
 * 落日志取 EXIT、报收集数。
 */

/** 最小合法 PNG（1×1 红色像素）的 base64——route fulfill 与产物断言共用同一 bytes。 */
const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const DOC = [
  '# M1-70 导出图片链',
  '',
  '段落正文，导出观察点。',
  '',
  '![相对图](/qa-m170-rel.png)',
  '',
  '![远程图](https://img.example/qa-m170-remote.png)',
  '',
].join('\n')

/**
 * 两张图都被 route fulfill 成同一 PNG：相对图服务导出链 fetch（同源），
 * 远程图服务编辑器渲染链 `<img>`（img-src https: 放行；导出链 fetch 被 CSP 拦，
 * 见头注——所以这条 route 对导出链不起作用，只为编辑器端态服务）。
 */
async function setupImages(page: Page): Promise<void> {
  const png = Buffer.from(PNG_B64, 'base64')
  await page.context().route('**/qa-m170-rel.png', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: png }),
  )
  await page.context().route('https://img.example/qa-m170-remote.png', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: png }),
  )
}

test.describe('M1-70：dev 腿导出产物图片链（验收 5）', () => {
  test.beforeEach(async ({ page }) => {
    await setupImages(page)
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-70-image-export.md')
  })

  test('导出 HTML：相对图以 data URL 内联进产物，两图 alt 均不丢失', async ({ page }) => {
    // 前置自证（两条链分工，M0-16 既有语义）：编辑器渲染链里只有远程 http 图直接
    // 渲染成 img（浏览器腿无文件系统），相对图本就是 unresolved 占位＋保留原始地址的
    // 链接——这不是环境坏。导出链是另一条：loader（本票注入）对相对图按 window.location
    // 解析后独立 fetch，产物里相对图应内联（远程图被 CSP 拦、归另立票，见头注）。
    await expect(page.locator('.cm-content img.md-image')).toHaveCount(1)
    const unresolved = page.locator('.cm-content .md-image--unresolved')
    await expect(unresolved).toHaveCount(1)
    await expect(unresolved).toHaveAttribute('data-md-state', 'unresolved')
    await expect(unresolved.locator('a.md-image-src')).toHaveAttribute('href', '/qa-m170-rel.png')

    // 真导出链路：点按钮 → 导出管线 → FileService 下载降级（m1-63 钉②同款）。
    const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
    await page.getByTestId('export-html').click()
    const download = await downloadPromise
    const savedPath = await download.path()
    expect(savedPath, '导出必须真的交付给 FileService（这里落成下载）').toBeTruthy()

    const html = readFileSync(savedPath!, 'utf8')

    // 断言 1：相对图内联进产物（恰 1 个 <img>）。注入前此处为 0（M1-68 边界实测读数）。
    const imgTags = html.match(/<img[\s>]/g)?.length ?? 0
    expect(imgTags, '相对图应内联进产物（恰 1 个 <img>）').toBe(1)

    // 断言 2：内联 bytes 等值——喂入 PNG 的 base64 在产物恰出现 1 次（相对图），
    // 证明 fetch→MIME→base64 机器真实跑过，不是占位或外链透传。
    const inlined = html.split(PNG_B64).length - 1
    expect(inlined, '相对图的 base64 内联应与喂入 bytes 等值').toBe(1)
    expect(html, '内联形态应为 data URL（image/png）').toContain('data:image/png;base64,')

    // 断言 3：alt 文本保留（产物信息不静默丢失）。
    expect(html, '相对图 alt 应保留').toContain('相对图')
    expect(html, '远程图 alt 应保留').toContain('远程图')

    // 断言 4：md-asset:// 是 Electron 专属协议，浏览器腿产物出现即装配漂移。
    expect(html, '浏览器产物不得出现 md-asset:// 协议').not.toContain('md-asset://')
  })
})
