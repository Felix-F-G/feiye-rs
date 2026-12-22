import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-26 脚注：编号排序 / 定义收集 / 文末脚注区。
 * 第四条「导出同步」是纯函数，落在 `tests/unit/footnotes-export.test.ts`（Vitest），
 * 不放在这里——它不需要浏览器，放 E2E 只会拖慢门禁。
 *
 * 2026-11-13 编辑期落地后（实现 `177f07f`）删掉了三条 `test.fail` 壳。
 * 删壳时发现两条断言比票面严：票面「重复定义首个胜，**后续定义保留源码**、不进索引」，
 * 所以重复定义的第二行按普通段落可见，不是漏隐藏。断言改成「可见定义行恰为那一行」，
 * 其余不动（`tests/**` 是 QA 写区，实现方不改这个文件）。
 *
 * 依赖 M0-21 的文档级定义索引（脚注与引用式链接共用）。
 */
const FIXTURE = readFileSync(
  fileURLToPath(new URL('../fixtures/markdown/footnotes.md', import.meta.url)),
  'utf8',
)

/**
 * 光标停在文末的「活动行」上，使它上方所有块（含引用行、定义行）都处于非活动态。
 * 外壳没挂 `highlightActiveLine()`，没有 `.cm-activeLine` 可断言，所以点中末段文本
 * 本身就是「光标落在这里」的确定性证据（同 S1 的 `parkCursorAtEnd`）。
 */
async function parkCursorAtEnd(page: Page, marker = '光标停在这一行'): Promise<void> {
  const content = page.locator('.cm-content')
  await content.locator('.cm-line', { hasText: marker }).click()
  await expect(content).toContainText(marker)
}

/** 只有定义、没有引用：文末脚注区一个都不该渲染（空索引不出空区）。 */
const UNREFERENCED_ONLY = ['只有定义没有引用。', '', '[^orphan]: 这条没人引用。', '', '光标停在这一行'].join(
  '\n',
)

/** 引用没有对应定义：上标照常出现，正文不能吞字（票面：warning，不静默吞字）。 */
const MISSING_DEF = ['正文引用 [^missing]，字不能丢。', '', '光标停在这一行'].join('\n')

test.describe('M0-26 脚注', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1200 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, FIXTURE, 'footnotes.md')
    await parkCursorAtEnd(page)
  })

  test('编号排序：按首次引用顺序，定义写在前面不影响编号', async ({ page }) => {
    const content = page.locator('.cm-content')
    const text = await content.innerText()

    // 引用标记（`[^a]` 后面不带冒号的形态）在非活动块不可见。唯一例外是重复定义的第二行——
    // 票面「重复定义首个胜，后续定义保留源码、不进索引」，所以它按普通段落可见。
    expect(text).not.toMatch(/\[\^[^\]]*\](?!:)/)
    const visibleDefinitionLines = text
      .split('\n')
      .filter((line) => /\[\^[^\]]*\]:/.test(line))
    expect(visibleDefinitionLines).toEqual([
      '[^a]: 重复定义，第一个胜出；这一行保留源码但不进索引。',
    ])

    // 三处引用：a、b、a → 上标依次 1、2、1。
    // 定义顺序是 b 在前，若按定义顺序编号会得到 b=1/a=2，这条断言专门钉死这个错法。
    const refs = content.locator('sup.md-footnote-ref')
    await expect(refs).toHaveCount(3)
    await expect(refs.nth(0)).toHaveText('1')
    await expect(refs.nth(1)).toHaveText('2')
    await expect(refs.nth(2)).toHaveText('1')

    // 编号同时挂在 data 属性上（导出与跳转都读它，DOM 文本只是表现层）。
    await expect(refs.nth(0)).toHaveAttribute('data-md-footnote-index', '1')
    await expect(refs.nth(1)).toHaveAttribute('data-md-footnote-index', '2')
  })

  test('定义收集：多段定义完整、重复取首个、未引用不进区、缺失定义不吞字', async ({ page }) => {
    const content = page.locator('.cm-content')
    const text = await content.innerText()

    // 定义行（含缩进续行）在非活动块里整块不可见；缩进续行不能漏成普通段落。
    // 例外同票面：重复定义的第二行保留源码可见，只是不进索引、不进文末区。
    const visibleDefinitionLines = text
      .split('\n')
      .filter((line) => /\[\^[^\]]*\]:/.test(line))
    expect(visibleDefinitionLines).toEqual([
      '[^a]: 重复定义，第一个胜出；这一行保留源码但不进索引。',
    ])
    expect(text).toContain('正文先引用')

    const section = page.locator('section.md-footnotes')
    await expect(section).toBeVisible()
    const sectionText = await section.innerText()

    // 多段定义：缩进续行必须跟着定义一起进区。
    expect(sectionText).toContain('续行段落')
    // 重复定义：取第一个，后者既不进区也不额外占编号。
    expect(sectionText).toContain('第一号脚注')
    expect(sectionText).not.toContain('重复定义')
    // 未引用定义：不进区（但定义行仍按非活动块隐藏，源码不丢——由上面的 not.toMatch 保证）。
    expect(sectionText).not.toContain('未被引用的定义')

    // 只有定义没有引用 → 不渲染空区。
    await loadMarkdown(page, UNREFERENCED_ONLY, 'footnote-orphan.md')
    await parkCursorAtEnd(page)
    await expect(page.locator('section.md-footnotes')).toHaveCount(0)

    // 引用无定义 → 上标照出、正文不吞字（编号不因缺定义而断档）。
    await loadMarkdown(page, MISSING_DEF, 'footnote-missing.md')
    await parkCursorAtEnd(page)
    await expect(page.locator('.cm-content')).toContainText('字不能丢')
    await expect(page.locator('.cm-content sup.md-footnote-ref')).toHaveCount(1)
  })

  test('文末脚注区：只列被引用项、按编号排序、每项有返回链接', async ({ page }) => {
    const section = page.locator('section.md-footnotes')
    await expect(section).toBeVisible()

    // 结构与票面冻结契约一致：<hr> + <ol>，每项带编号。
    await expect(section.locator('hr')).toHaveCount(1)
    const items = section.locator('ol > li')
    await expect(items).toHaveCount(2)

    // 顺序按编号，不按定义出现顺序（定义 b 在前，区里仍是 a=1 / b=2）。
    await expect(items.nth(0)).toHaveAttribute('data-md-footnote-index', '1')
    await expect(items.nth(1)).toHaveAttribute('data-md-footnote-index', '2')
    await expect(items.nth(0)).toContainText('第一号脚注')
    await expect(items.nth(1)).toContainText('第二号脚注')

    // 双向链接：每项都有返回引用处的箭头（编辑期只要可点，导出期才校验 href 字面量）。
    await expect(items.nth(0).locator('a.md-footnote-back')).toHaveCount(1)
    await expect(items.nth(1).locator('a.md-footnote-back')).toHaveCount(1)
  })
})
