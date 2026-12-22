/**
 * M1-86 专注模式：产品入口 e2e（Host 接线草稿，提交权归 QA——草稿待 QA 审后入库）。
 *
 * 覆盖票面两条「容器 e2e 可测」的验收面，全部走真实产品入口，不碰测试桥内部：
 * ① **快捷键钉键序**：`F8` 开／再按关。这是本票唯一快捷键入口（菜单项
 *    「专注模式」无 accelerator，M1-5 同例：浏览器腿只能验快捷键那条）。1.12.0（m1-294）
 *    起 win 列从 `Ctrl+Shift+D` 拉回 Typora 官方表的 `F8`（mac 列本就是 `F8`），老键
 *    自本版起两列都不认——反向腿在文件末（老键不动＋`F8` 正控）。
 *    `F8` 不带修饰键，由 App 的 window keydown 在「必须带 Ctrl/⌘」早退之前先接。
 * ② **开关行为（主判据）**：开态非当前段落套 `.md-focus-dim`、当前段落全亮；
 *    点下一段后淡化跟着段落走；关闭后零残留（DOM 里类名清零，不是只改透明度）。
 * ③ 浏览器腿持久化旁证：开态刷新后仍淡化（浏览器适配器走 localStorage 后端；
 *    真实 userData 落盘那条腿在 `packages/host/src/settings.test.ts` 单测钉）。
 *
 * 装饰语义本体（段落边界、上限窗口模式、事务计数）在 Core 的
 * `packages/editor-core/src/focus-mode.test.ts`（13 条，含 `7b0f734` 缺口修复 5 条）；
 * jsdom 侧产品装配在
 * `apps/desktop/src/renderer/src/editor/markdown-editor-focus-mode.test.tsx`（6 条）。
 * 本 spec 只补「真浏览器 + 真键序 + 真布局」这条腿。
 */
import { expect, test, type Page } from '@playwright/test'

import { editorText, loadMarkdown, openApp, reloadApp, requireBridge } from './bridge'

const DOC = ['# 标题', '', '第一段。', '', '第二段。', ''].join('\n')

/** 被淡化的行文本（顺序即文档顺序）。 */
const dimLines = (page: Page): Promise<string[]> =>
  page.locator('.cm-line.md-focus-dim').allTextContents()

const headingLine = (page: Page) => page.locator('.cm-line').first()

test.describe('M1-86：专注模式（产品入口）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-86.md')
  })

  test('F8 开：非当前段落淡化、当前段（首行标题）不淡化', async ({ page }) => {
    // 开态前零淡化：默认关闭，不悄悄开（关闭态＝装饰为空，不是低透明度）
    expect(await dimLines(page)).toEqual([])

    await page.keyboard.press('F8')

    // 等装饰生效（派发是同步的，但 React effect 落 DOM 异步）
    await expect.poll(async () => (await dimLines(page)).length).toBeGreaterThan(0)
    const dimmed = await dimLines(page)
    expect(dimmed).toContain('第一段。')
    expect(dimmed).toContain('第二段。')
    // 光标初始在 doc 第 1 行（标题行）：它是「全亮」的对照面，不许被淡化
    await expect(headingLine(page)).toContainText('标题')
    await expect(headingLine(page)).not.toHaveClass(/md-focus-dim/)
  })

  test('光标移到下一段：淡化跟着段落走（旧段补淡化、新段撤淡化）', async ({ page }) => {
    await page.keyboard.press('F8')
    await expect.poll(async () => (await dimLines(page)).length).toBeGreaterThan(0)

    await editorText(page).getByText('第二段。').click()

    await expect.poll(async () => (await dimLines(page)).includes('第一段。')).toBe(true)
    await expect.poll(async () => (await dimLines(page)).includes('第二段。')).toBe(false)
  })

  test('再按 F8 关：装饰清零、全文全亮（不残留）', async ({ page }) => {
    await page.keyboard.press('F8')
    await expect.poll(async () => (await dimLines(page)).length).toBeGreaterThan(0)

    await page.keyboard.press('F8')
    await expect.poll(async () => (await dimLines(page)).length).toBe(0)
    // 文档没被这两下键改坏（快捷键不许吞字符或插字符）
    await expect(editorText(page)).toContainText('第一段。')
  })

  test('浏览器腿持久化旁证：开态刷新后仍淡化', async ({ page }) => {
    await page.keyboard.press('F8')
    await expect.poll(async () => (await dimLines(page)).length).toBeGreaterThan(0)

    await reloadApp(page)
    await requireBridge(page)
    // 刷新后文档面是空的（标签不跨刷新）——必须把同一份 doc 重新载入再判淡化，
    // 否则量的是「空文档没有行」，不是「开关没留住」。
    await loadMarkdown(page, DOC, 'm1-86.md')
    await expect.poll(async () => (await dimLines(page)).length).toBeGreaterThan(0)
    // 强断言：留住的必须是「开」而不是别的路径：关掉再验一次能在刷新后清掉
    await page.keyboard.press('F8')
    await expect.poll(async () => (await dimLines(page)).length).toBe(0)
  })

  // 1.12.0（m1-294）键位搬迁的反向腿：老键 `Ctrl+Shift+D` 两列都不认，按下去必须
  // 什么也不发生——且**不许被拦**（App 里那一支是空 `return`，不 preventDefault）。
  // 同测跑 `F8` 正控：先证这条量测尺对开关真有反应，否则「老键没反应」在开关接线
  // 全断的死装置上也会空过（M1-10／M1-95 对照组纪律）。
  test('反向腿：Ctrl+Shift+D 什么也不做（不拦键、不开专注），F8 正控仍能开', async ({ page }) => {
    expect(await dimLines(page)).toEqual([])

    // 产品监听器挂在 window 上且先注册，本监听器在其后跑，读到的是产品处理后的值。
    await page.evaluate(() => {
      const probe = window as unknown as { __w737DPrevented: boolean | null }
      probe.__w737DPrevented = null
      window.addEventListener('keydown', (event) => {
        if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'd') {
          probe.__w737DPrevented = event.defaultPrevented
        }
      })
    })

    await page.keyboard.press('Control+Shift+D')
    await page.waitForTimeout(300)

    expect(await dimLines(page), 'Ctrl+Shift+D 自 1.12.0 起不再开专注模式').toEqual([])
    expect(
      await page.evaluate(
        () => (window as unknown as { __w737DPrevented: boolean | null }).__w737DPrevented,
      ),
      'Ctrl+Shift+D 不许被 preventDefault（老键只拦不留入口，不是换个壳继续拦）',
    ).toBe(false)

    // 正控：真键 F8 同一条量测尺必须有反应
    await page.keyboard.press('F8')
    await expect.poll(async () => (await dimLines(page)).length).toBeGreaterThan(0)
  })
})
