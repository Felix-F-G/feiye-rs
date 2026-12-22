import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-24 目录（`[TOC]`）：结构、几何、颜色与点击。
 *
 * 语义（项数 / 层级 / 文本 / 偏移）在 `packages/editor-core/src/toc.test.ts` 与
 * `tests/unit` 侧锁；这里只做浏览器才能验的部分：块替换后 nav 真的占位、
 * 缩进由嵌套列表 padding 提供而不是 `data-level`、颜色取自 token、点击定位。
 */
const DOC = [
  '# 一级标题',
  '',
  '[TOC]',
  '',
  '## 二级标题',
  '',
  '### 三级标题',
  '',
  '尾部段落，光标停在这一行',
].join('\n')

async function parkAtTail(page: Page): Promise<void> {
  const content = page.locator('.cm-content')
  await content.locator('.cm-line', { hasText: '尾部段落' }).click()
  await expect(content).toContainText('尾部段落')
}

test.describe('M0-24 目录', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1200 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'toc.md')
    await parkAtTail(page)
  })

  test('非活动态整块换成 nav，源码 [TOC] 不可见', async ({ page }) => {
    const nav = page.locator('.cm-content nav.md-toc')
    await expect(nav).toHaveCount(1)
    await expect(nav).toHaveAttribute('data-md-toc', /.*/)
    await expect(nav).toHaveAttribute('data-md-toc-source', /^\d+$/)
    await expect(page.locator('.cm-content')).not.toContainText('[TOC]')
    const items = await nav.evaluate((el) =>
      [...el.querySelectorAll('li')].map((li) => [
        li.dataset.level,
        li.querySelector(':scope > .md-toc__link')?.textContent ?? '',
      ]),
    )
    expect(items).toEqual([
      ['1', '一级标题'],
      ['2', '二级标题'],
      ['3', '三级标题'],
    ])
  })

  test('缩进只由嵌套列表 padding 提供，data-level 不参与布局', async ({ page }) => {
    const nav = page.locator('.cm-content nav.md-toc')
    const outer = nav.locator('> .md-toc__list')
    const nested = nav.locator('.md-toc__list .md-toc__list').first()
    await expect(outer).toHaveCount(1)
    await expect(nested).toHaveCount(1)

    const outerPadding = await outer.evaluate((el) => getComputedStyle(el).paddingLeft)
    const nestedPadding = await nested.evaluate((el) => getComputedStyle(el).paddingLeft)
    expect(outerPadding).toBe('0px')
    expect(parseFloat(nestedPadding)).toBeGreaterThan(0)

    // li 上没有按 data-level 再叠一层的缩进/外边距；否则第 2 级会跑偏。
    const liInset = await nav.locator('li').evaluateAll((els) =>
      els.map((el) => {
        const s = getComputedStyle(el)
        return [s.paddingLeft, s.marginLeft, s.paddingRight, s.marginRight]
      }),
    )
    for (const row of liInset) expect(row).toEqual(['0px', '0px', '0px', '0px'])
  })

  test('链接颜色与文字颜色取自主题 token', async ({ page }) => {
    const nav = page.locator('.cm-content nav.md-toc')
    const link = nav.locator('.md-toc__link').first()
    await expect(link).toHaveCount(1)

    const colors = await nav.evaluate((el) => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--md-link-fg)'
      const probeFg = document.createElement('span')
      probeFg.style.color = 'var(--md-fg)'
      el.appendChild(probe)
      el.appendChild(probeFg)
      const link = el.querySelector('.md-toc__link') as HTMLElement
      const out = {
        nav: getComputedStyle(el).color,
        link: getComputedStyle(link).color,
        tokenLink: getComputedStyle(probe).color,
        tokenFg: getComputedStyle(probeFg).color,
      }
      probe.remove()
      probeFg.remove()
      return out
    })
    expect(colors.link).toBe(colors.tokenLink)
    expect(colors.nav).toBe(colors.tokenFg)
  })

  test('点击目录项把光标定位到对应标题行（源码可见）', async ({ page }) => {
    const nav = page.locator('.cm-content nav.md-toc')
    await nav.locator('.md-toc__link', { hasText: '二级标题' }).click()
    const content = page.locator('.cm-content')
    await expect(content.locator('.cm-line', { hasText: '## 二级标题' })).toHaveCount(1)
    await expect(nav).toHaveCount(1)
  })
})
