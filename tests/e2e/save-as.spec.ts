import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import {
  getMarkdown,
  getTabs,
  loadMarkdown,
  openApp,
  openTab,
  requireBridge,
  saveAsViaBridge,
} from './bridge'

/**
 * W0-10：便携版说明第 2 节「保存用 Ctrl+S；另存为在『文件』菜单里」的自动化证据。
 *
 * 分两层（菜单是原生的，headless 容器点不到）：
 *   1. 菜单模板本身（「另存为…」标签、`CmdOrCtrl+Shift+S`、位置在「保存」之后）
 *      由 Host 写区的 `apps/desktop/src/main/menu-template.test.ts` 3 条锁住；
 *   2. 这里锁**另存为链路**：桥 `saveAs()` 与渲染层 `Ctrl+Shift+S` 都走
 *      `saveActiveAs()` = `saveById(id, { forceDialog: true })`，有路径也不原地覆盖。
 *
 * **浏览器模式的边界（不许写成「全绿」）**：
 *   - 没有系统保存对话框，也没有 `FileSystemFileHandle`：适配器
 *     `saveFileAs()` 在 `?e2e=1`（选择器被关掉）时降级成下载，
 *     所以断言落在「落盘内容 + 状态栏文案（含文件名）+ 标签状态」。
 *   - 「原文件字节不变」在浏览器模式**验不了**（下载分支没有原文件可写）：
 *     真机语义由 `apps/desktop/src/renderer/src/services/electron-file-service.test.ts`
 *     覆盖（不带 path 去 main、路径切换、旧句柄不再写回、状态文案）。
 *   - 菜单项被真点一次、系统对话框弹出来，这两件事只能 Windows 真机验。
 *
 * **环境事实（2026-11-12 实测）**：这里的 Chromium 对 blob 下载
 * `download.suggestedFilename()` **恒报 `"download"`**——用裸 anchor（`download="探测.md"`）
 * 单独探针复现过，是浏览器/容器行为，不是产品 bug。所以文件名断言走桥返回值与状态栏
 * 文案，下载只用来读回内容。谁要断言下载文件名，先看看这条。
 */
test.describe('W0-10 另存为：写新文件、不原地覆盖', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('桥 saveAs：内容是当前正文（含未保存的编辑），状态栏是「已另存为」', async ({ page }) => {
    await loadMarkdown(page, '# 原始标题\n\n原始正文。', '原始.md')
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('追加内容。')

    const expected = await getMarkdown(page)
    expect(expected, '编辑必须先真的进文档，否则后面测的是空操作').toContain('追加内容。')
    expect(
      (await getTabs(page)).find((tab) => tab.name === '原始.md')?.dirty,
      '编辑后标签应是脏的，另存为才有可观察的变化',
    ).toBe(true)

    const [download, returned] = await Promise.all([
      page.waitForEvent('download'),
      saveAsViaBridge(page),
    ])

    expect(returned, '桥返回交给 FileService 的文本（与 save() 同口径，不是文件名）').toBe(expected)
    const savedPath = await download.path()
    expect(savedPath, '下载必须真的落到临时目录才能读回内容').toBeTruthy()
    expect(readFileSync(savedPath as string, 'utf8'), '落盘内容 = 编辑器当前正文').toBe(expected)
    await expect(page.locator('.app__meta')).toContainText('已另存为 原始.md')
    expect(
      (await getTabs(page)).find((tab) => tab.name === '原始.md')?.dirty,
      '另存为成功后标签不再是脏的',
    ).toBe(false)
  })

  test('已有路径的标签：另存为仍走新文件出口，不原地覆盖', async ({ page }) => {
    await openTab(page, '既有.md', '既有正文。', '/docs/既有.md')
    // 标签的 title 就是 pathHint，用它证明「这条标签本来是有路径的」
    const label = page.locator('.tab__label', { hasText: '既有.md' })
    await expect(label).toHaveAttribute('title', '/docs/既有.md')

    const [download] = await Promise.all([page.waitForEvent('download'), saveAsViaBridge(page)])

    // 文件名不信 `download.suggestedFilename()`：headless Chromium + 容器里 blob 下载
    // 恒报 `"download"`（已用裸 anchor 单独探针复现，与产品无关，见文件头环境备注）。
    const savedPath = await download.path()
    expect(readFileSync(savedPath as string, 'utf8')).toBe(await getMarkdown(page))
    await expect(page.locator('.app__meta')).toContainText('已另存为 既有.md')
    // 边界：浏览器下载分支没有可写的「原文件」，pathHint 保持原样（上面注释里的
    // 单测才是真机路径切换的证据）。这里断言它没被悄悄改掉。
    await expect(label).toHaveAttribute('title', '/docs/既有.md')
  })

  test('Ctrl+Shift+S：浏览器预览没有原生菜单，快捷键必须走同一条另存为链', async ({ page }) => {
    await loadMarkdown(page, '快捷键正文。', '快捷键.md')
    await page.locator('.cm-content').click()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.keyboard.press('Control+Shift+S'),
    ])

    const savedPath = await download.path()
    expect(readFileSync(savedPath as string, 'utf8')).toBe(await getMarkdown(page))
    await expect(page.locator('.app__meta')).toContainText('已另存为 快捷键.md')
  })
})
