import { expect, test } from '@playwright/test'
import { openApp, openTab, requireBridge } from './bridge'

/**
 * M1-90（浏览器腿 asset URL 契约）：由 Host 起草，QA 审后提交。
 *
 * 判据只认**页面内实测**（Chief 契约第 4 条）：这里不复制一份实现，而是在 Chromium 里
 * 动态 import **产品同一份模块**（`/src/services/renderer-host.ts`，Vite dev server 直供
 * 源码），跑的就是拖图链上那个 `toAssetUrl`。跨运行时解析行为不许外推：Node 对
 * `C:\…` 形态 base 抛 ERR_INVALID_URL，Chromium 不抛并产出反斜杠 opaque path
 * （2026-11-17 探针实录），所以「Chromium 里到底吐什么」只能在这里问。
 *
 * 红线（Chief 判死）：任何环境都不许出现 `c:\` 形态 src、不许 CSP 拦 src；
 * 解析不出来就落 `.md-image--unresolved` 占位——这是期望行为，不是缺陷。
 */

/** 渲染层源码模块（Vite dev server root = `apps/desktop/src/renderer`）。 */
const MODULE_PATH = '/src/services/renderer-host.ts'

/** 拖图失败现场的同款入参（QA 探针 v2 第 3 条记录，逐字）。 */
const FAILED_SRC = 'assets/image-20261117-215207-1.png'
const FAILED_DOC_PATH = 'C:\\docs\\drag.md'

type ResolveAssetUrl = (src: string, docPath: string | null) => string | null

/** 在页面里跑产品同一份模块；返回每个用例的原始返回值（抛错也照原样带出来）。 */
async function resolveInPage(
  page: import('@playwright/test').Page,
  cases: ReadonlyArray<readonly [string, string | null]>,
): Promise<(string | null)[]> {
  return page.evaluate(
    async ([modulePath, entries]: [string, ReadonlyArray<readonly [string, string | null]>]) => {
      const loaded = (await import(/* @vite-ignore */ modulePath)) as {
        readonly resolveAssetUrl: ResolveAssetUrl
      }
      return entries.map(([src, docPath]) => {
        try {
          return loaded.resolveAssetUrl(src, docPath)
        } catch (error) {
          return `THREW: ${String(error)}`
        }
      })
    },
    [MODULE_PATH, cases] as [string, ReadonlyArray<readonly [string, string | null]>],
  )
}

test.describe('M1-90：浏览器腿 asset URL 契约（页面内实测）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  /**
   * ① 页面内直调：盘符路径 / 无 scheme 相对路径当 docPath，一律 null。
   * 活性对照在前：远程地址必须原样透传，证明模块真的加载并执行了（不是空壳、不是全 null）。
   */
  test('① 盘符 docPath 返回 null（永不返回带盘符反斜杠的伪 URL）', async ({ page }) => {
    const results = await resolveInPage(page, [
      ['https://example.com/a.png', null],
      [FAILED_SRC, FAILED_DOC_PATH],
      ['img/a.png', 'c:/docs/drag.md'],
      ['img/a.png', 'docs/drag.md'],
      ['img/a.png', 'C:'],
      ['img/a.png', ''],
    ])

    // 活性对照：函数真的跑起来了
    expect(results[0]).toBe('https://example.com/a.png')
    // 契约③：非合法 URL 的 docPath 一律 null（落 unresolved 占位＝期望行为）
    expect(results.slice(1)).toEqual([null, null, null, null, null])
    // 契约①：任何返回值都不许带反斜杠
    for (const value of results) {
      if (value !== null) expect(value).not.toContain('\\')
    }
  })

  /** ② 合法 URL 形态的 docPath：base 取 dirname（文档名不许当目录用）。 */
  test('② 合法 URL 的 docPath 取 dirname 解析', async ({ page }) => {
    const results = await resolveInPage(page, [
      ['img/a.png', 'file:///C:/docs/a.md'],
      ['img/a.png', 'md-asset:///c:/docs/a.md'],
      ['img\\a.png', 'file:///C:/docs/a.md'],
    ])

    expect(results[0]).toBe('file:///C:/docs/img/a.png')
    expect(results[1]).toBe('md-asset:///c:/docs/img/a.png')
    // 写侧可能漏出反斜杠相对地址：转成 `/` 再解析，别让它在 Chromium 里再贼成 opaque path
    expect(results[2]).toBe('file:///C:/docs/img/a.png')
  })

  /** ③ 盘符绝对地址不是 URL：浏览器读不到本地文件（ADR-0006），降级为 null。 */
  test('③ 盘符绝对 src 不透传', async ({ page }) => {
    const results = await resolveInPage(page, [
      ['C:\\docs\\x.png', null],
      ['C:\\docs\\x.png', 'file:///C:/docs/a.md'],
    ])
    expect(results).toEqual([null, null])
  })

  /**
   * ④ DOM 腿（守卫，不是修复证明）：拖图失败现场同款形态（文档同目录相对图片 + Windows
   * 盘符 docPath）走到真页面里，最终必须落 `--unresolved` 占位、不残留坏 src 的 img。
   * 注意：M1-92 降级落地后，坏 src 的 img 挂载 → 加载失败 → error → 降级占位，本条在
   * 修复前也会绿（红跑实录：④ passed、①②③ failed，/tmp/m190-e2e-red.log）——修复证明
   * 在 ①②③ 的页面内直调断言，本条钉的是「最终 DOM 形态」这条底线。
   */
  test('④ 解析不出的图片落 unresolved 占位，不出现坏 src 的 img', async ({ page }) => {
    await openTab(page, 'drag.md', '# 拖图\n\n![](assets/x.png)\n\n正文。\n', FAILED_DOC_PATH)
    const content = page.locator('.cm-content')
    await expect(content).toBeVisible()
    // 光标移开图片行，让它按预览态渲染
    await content.click()
    await page.keyboard.press('ControlOrMeta+Home')

    const placeholder = page.locator('.cm-content .md-image--unresolved')
    await expect(placeholder).toHaveCount(1)
    await expect(placeholder).toHaveAttribute('data-md-state', 'unresolved')
    await expect(page.locator('.cm-content img.md-image')).toHaveCount(0)
  })
})
