import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-33 验证探针（QA 预埋，票 `docs/tickets/m0-33-toc-inside-containers.md`）：
 * `isTocBlock` 不看嵌套深度，`> [TOC]` / `- [TOC]` 也整行被 nav 替换——
 * 行首的 `>` / `-` 一起被吃掉。裁定（Architect 2026-11-13）：**只认顶层段落**，
 * 容器内的 `[TOC]` 按普通段落渲染、源码可见、不产生 nav、不吞容器标记。
 *
 * 票面验收 ↔ 探针对应：
 *   验收 1（三种容器形式不渲染 nav、标记照常）→ 用例 1（quote）+ 用例 2（两种列表）
 *   验收 2（顶层 `[TOC]` 行为一字不变）→ 既有 `toc.spec.ts` 4 条 + Core `toc.test.ts`
 *     15 条兜底，不在这里重写（本票删壳后必须复跑那两组，零回归）
 *   验收 3（同时出现只有顶层渲染）→ 用例 3
 *   验收 4（单测：三种容器 + 顶层回归）→ Core 写区 `toc.test.ts`，不进 e2e
 *
 * **绊线登记（QA 2026-11-13）→ 删壳（QA 2026-11-13，实现 `d71a82c`）**：用例 1/2/3 原 `test.fail()`
 * 绊线，干净 HEAD 实测三条均「expected to fail, but passed」，删壳断言一字不改（提交消息引实现
 * hash）；删壳后按验收 2 复跑 `toc.spec.ts` 4 条，顶层 `[TOC]` 零回归。
 */

const QUOTE_ONLY = ['> [TOC]', '', '光标停在这一行'].join('\n')

const LIST_ONLY = ['- [TOC]', '', '1. [TOC]', '', '光标停在这一行'].join('\n')

const MIXED = [
  '# 一级标题',
  '',
  '[TOC]',
  '',
  '> [TOC]',
  '',
  '- [TOC]',
  '',
  '尾部段落，光标停在这一行',
].join('\n')

async function loadDoc(page: Page, doc: string, name: string, marker: string): Promise<void> {
  await loadMarkdown(page, doc, name)
  const content = page.locator('.cm-content')
  await content.locator('.cm-line', { hasText: marker }).click()
  await expect(content).toContainText(marker)
}

test.describe('m0-33: 容器内的 [TOC] 不渲染', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1200 })
    await openApp(page)
    await requireBridge(page)
  })

  test('引用内的 [TOC]：不渲染 nav，`>` 标记行为不变，源码可见（票面验收 1）', async ({
    page,
  }) => {
    await loadDoc(page, QUOTE_ONLY, 'm0-33-quote.md', '光标停在这一行')
    const content = page.locator('.cm-content')

    // 不产生 nav；[TOC] 按普通段落文本可见（不吞整行）。
    await expect(content.locator('nav.md-toc')).toHaveCount(0)
    const quoteLine = content.locator('.cm-line.cm-md-quote')
    await expect(quoteLine).toHaveCount(1)
    await expect(quoteLine).toContainText('[TOC]')
  })

  test('列表内的 [TOC]：不渲染 nav，`-` / `1.` 标记行为不变（票面验收 1）', async ({ page }) => {
    await loadDoc(page, LIST_ONLY, 'm0-33-list.md', '光标停在这一行')
    const content = page.locator('.cm-content')

    await expect(content.locator('nav.md-toc')).toHaveCount(0)
    // 无序：`-` 标记不可见（marker 行为不变），正文 [TOC] 可见；两处 [TOC] 都在。
    const text = await content.innerText()
    expect(text.match(/\[TOC\]/g)?.length).toBe(2)
    // 有序：编号是内容，必须保留（与 block-markers「有序编号保留原文」同口径）。
    expect(text).toMatch(/1\.\s+\[TOC\]/)
  })

  test('顶层与容器内同时出现：只有顶层那个渲染 nav（票面验收 3）', async ({ page }) => {
    await loadDoc(page, MIXED, 'm0-33-mixed.md', '尾部段落')
    const content = page.locator('.cm-content')

    // nav 恰 1 个，来自顶层 `[TOC]`；容器内的两行不产出 nav、文本可见。
    const nav = content.locator('nav.md-toc')
    await expect(nav).toHaveCount(1)
    await expect(nav).toHaveAttribute('data-md-toc', /.*/)
    const text = await content.innerText()
    expect(text.match(/\[TOC\]/g)?.length).toBe(2)
  })
})
