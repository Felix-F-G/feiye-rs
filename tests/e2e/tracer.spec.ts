import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  editorText,
  getMarkdown,
  loadMarkdown,
  openApp,
  requireBridge,
  saveViaBridge,
} from './bridge'

/**
 * W0-7 用例 1–4：`渲染 → 展开 → 编辑 → 保存` 的 tracer 回归。
 *
 * 前置是 W0-5 的测试桥与 W0-4 的混合预览；任一未就绪时用 `requireBridge` 自动 skip，
 * 不制造「红着等依赖」的假失败。桥契约见 `./bridge.ts` 头注释。
 */
const FIXTURE = readFileSync(fileURLToPath(new URL('../fixtures/basic.md', import.meta.url)), 'utf8')

const TITLE = 'md-studio 冒烟文档'
const H2 = '第二级标题'
const EMPHASIS = '强调文本'

test.describe('W0-7 tracer：渲染 → 展开 → 编辑 → 保存', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('用例 1：载入 fixture 后非活动块不显示源码，标题与文本可见', async ({ page }) => {
    await loadMarkdown(page, FIXTURE, 'basic.md')

    const text = editorText(page)
    await expect(text).toContainText(TITLE)
    await expect(text).toContainText(H2)
    await expect(text).toContainText(EMPHASIS)

    // 非活动块：`##` 与 `**` 定界符被渲染隐藏，不应出现在可见文本里
    await expect(text).not.toContainText('## ')
    await expect(text).not.toContainText('**')

    // 桥取回的是原文，不是渲染文本
    expect(await getMarkdown(page)).toBe(FIXTURE)
  })

  test('用例 2：聚焦标题块后 `#` 可见，输入后取回的 Markdown 含新文本', async ({ page }) => {
    await loadMarkdown(page, FIXTURE, 'basic.md')

    // 点击标题文本 → 该块回到源码态
    await page.locator('.cm-content').getByText(TITLE).click()
    await expect(page.locator('.cm-content')).toContainText('# ')

    await page.keyboard.press('End')
    await page.keyboard.type('X')

    await expect.poll(async () => (await getMarkdown(page)).includes('X')).toBe(true)
    expect(await getMarkdown(page)).toContain(`# ${TITLE}X`)
  })

  test('用例 3：编辑后触发保存，桥收到的内容等于当前 Markdown（round-trip）', async ({ page }) => {
    await loadMarkdown(page, FIXTURE, 'basic.md')

    await page.locator('.cm-content').getByText(TITLE).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' 保存测试')

    const current = await getMarkdown(page)
    expect(current).toContain('保存测试')

    const saved = await saveViaBridge(page)
    expect(saved).toBe(current)
  })

  test('用例 4（可选）：刷新后重新载入同一文本，渲染结果一致', async ({ page }) => {
    await loadMarkdown(page, FIXTURE, 'basic.md')
    await page.locator('.cm-content').getByText(TITLE).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' reload')

    const before = await getMarkdown(page)
    const saved = await saveViaBridge(page)
    expect(saved).toBe(before)

    await page.reload()
    await requireBridge(page)
    await loadMarkdown(page, saved ?? before, 'basic.md')

    // 渲染一致：标题仍可见，非活动块仍不露源码
    await expect(editorText(page)).toContainText(TITLE)
    await expect(editorText(page)).not.toContainText('**')
  })
})
