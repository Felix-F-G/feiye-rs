import { expect, test } from '@playwright/test'
import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-16 验收第 6 条（浏览器模式）：`data:` 图片链路不被协议改动破坏。
 *
 * 为什么需要这条：`md-asset://` 只在 Electron 主进程注册，容器里验不到；
 * 浏览器模式能验的是「图片 widget 仍然把可加载的 URL 原样交给 `<img>`，
 * 解析失败时老老实实出 `unresolved` 占位而不是破图或崩编辑器」。
 * 协议处理器本身的路径白名单 / 越界拒绝 / 编码往返由 host 单测覆盖。
 *
 * 桥未就绪时 `requireBridge` 自动 skip（约定见 tests/e2e/README.md）。
 */
const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

/** 非活动块里的图片：`data:` 可加载，相对路径在浏览器模式下不可解析。 */
const DOC = ['# 图片', '', '![数据图](PNG)', '', '![缺图](./imgs/missing.png)', '', ''].join('\n')

const MARKDOWN = DOC.replace('PNG', PNG_1PX)

test.describe('M0-16：本地图片资源链路（浏览器模式）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('`data:` 图片渲染成真 `<img>`，不是占位也不是源码', async ({ page }) => {
    await loadMarkdown(page, MARKDOWN, 'images.md')

    const img = page.locator('.cm-content img.md-image')
    await expect(img).toHaveCount(1)
    await expect(img).toHaveAttribute('src', PNG_1PX)
    await expect(img).toHaveAttribute('alt', '数据图')
    // `data:` 的图必须真的解码成功，宽度非 0 才算显示出来
    await expect
      .poll(async () => img.evaluate((node) => (node as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0)

    // 该图不该再有占位壳
    await expect(page.locator('.cm-content .md-image--unresolved')).toHaveCount(1)
    expect(await getMarkdown(page)).toBe(MARKDOWN)
  })

  test('解析不了的相对路径降级成 `unresolved` 占位，不吞字、不出破图', async ({ page }) => {
    await loadMarkdown(page, MARKDOWN, 'images.md')

    const placeholder = page.locator('.cm-content .md-image--unresolved')
    await expect(placeholder).toHaveCount(1)
    await expect(placeholder).toHaveAttribute('data-md-state', 'unresolved')
    // 占位里保留 alt 与原始地址（地址在「打开原图」链接的 href 上），用户能看出是哪个文件没加载
    await expect(placeholder).toContainText('缺图')
    await expect(placeholder.locator('a.md-image-src')).toHaveAttribute(
      'href',
      './imgs/missing.png',
    )
    // 只有一个真 `<img>`：失败的这张不许硬塞一个会破的 src
    await expect(page.locator('.cm-content img.md-image')).toHaveCount(1)
  })

  test('`javascript:` 图片地址不产出链接，不给注入面', async ({ page }) => {
    const hostile = ['# 图片', '', '![坏](javascript:alert(1))', '', ''].join('\n')
    await loadMarkdown(page, hostile, 'hostile.md')

    const placeholder = page.locator('.cm-content .md-image--unresolved')
    await expect(placeholder).toHaveCount(1)
    // 不安全协议连「打开原图」的链接都不许有
    await expect(page.locator('.cm-content a.md-image-src')).toHaveCount(0)
    await expect(page.locator('.cm-content img.md-image')).toHaveCount(0)
  })
})
