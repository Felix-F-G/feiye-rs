import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * 全语法样本的回归入口（对应 `docs/parity/syntax-coverage.md`）。
 *
 * 这份 fixture 覆盖 43 条语法（CB/CI/GF/TY 四组）。当前只钉三件事：
 *   1. 样本能被真实预览完整载入，且**文本零漂移**（load → getMarkdown 与文件一致）；
 *   2. 已经「已支持」的构造真的渲染出了 DOM（表格 / KaTeX / Mermaid / 图片 / 删除线）；
 *   3. 未支持构造先以 `test.fixme` 占位，避免把「露源码」当既成事实忘掉。
 *
 * 断言口径见 `test-strategy.md` §4.5：「已支持」= 定界符不可见 + 对应 DOM 存在。
 * 逐条落地（E2E-S01 … S15）在 M1a 按矩阵优先级展开，本文件只做冒烟与防回归。
 */
const FIXTURE = readFileSync(
  fileURLToPath(new URL('../fixtures/markdown/all-syntax.md', import.meta.url)),
  'utf8',
)
const MINI = readFileSync(
  fileURLToPath(new URL('../fixtures/markdown/all-syntax.min.md', import.meta.url)),
  'utf8',
)

test.describe('全语法样本（syntax-coverage.md 冒烟）', () => {
  test.beforeEach(async ({ page }) => {
    // 高视口让最小样本整篇落在视口内，避免 CM6 虚拟化把下方 widget 挂掉。
    await page.setViewportSize({ width: 1400, height: 1600 })
    await openApp(page)
    await requireBridge(page)
  })

  test('全量样本载入后文本零漂移，且没有 widget 报错', async ({ page }) => {
    await loadMarkdown(page, FIXTURE, 'all-syntax.md')

    // 文本零漂移：fixture 里的每一行（含围栏、front matter、脚注定义）都不能被装饰吞掉。
    expect(await getMarkdown(page)).toBe(FIXTURE.replace(/\r\n?/g, '\n'))

    // CM6 只挂视口内的 widget，滚动到底把整篇走一遍，再断言没有渲染错误态。
    const content = page.locator('.cm-content')
    await content.click()
    await page.keyboard.press('Control+Home')
    for (const key of ['ArrowDown', 'PageDown', 'PageDown', 'PageDown', 'PageDown', 'PageDown']) {
      await page.keyboard.press(key)
    }
    await expect(content.locator('.md-widget-error')).toHaveCount(0)
  })

  test('最小样本：已支持构造都渲染出 DOM（视口内，避免 CM6 虚拟化干扰）', async ({ page }) => {
    await loadMarkdown(page, MINI, 'all-syntax.min.md')
    expect(await getMarkdown(page)).toBe(MINI.replace(/\r\n?/g, '\n'))

    const content = page.locator('.cm-content')
    await content.click()
    await page.keyboard.press('Control+Home')

    // 表格 / KaTeX（行内 + 块级）/ Mermaid / 图片：四类 widget 各有产出。
    await expect(content.locator('.md-table')).toHaveCount(1)
    await expect(content.locator('.katex')).not.toHaveCount(0)
    await expect(content.locator('.md-diagram[data-md-state="ready"]')).toHaveCount(1, {
      timeout: 30_000,
    })

    // 图片在文末，滚到底再断言：CM6 只挂视口内的 widget。
    await page.keyboard.press('Control+End')
    await expect(content.locator('img.md-image')).toHaveCount(1)

    // 行内定界符确实被隐藏（挡住「装饰整体失效」的回归）。
    await expect(content).not.toContainText('**粗**')
    await expect(content).not.toContainText('~~删~~')
    await expect(content).toContainText('粗')
  })

  test('M0-20 实体：非活动块显示解码字符，`.md-entity` 只挂一层，未知实体原样保留', async ({
    page,
  }) => {
    const doc = 'A &amp; B and &notarealentity;\n\nsecond block\n'
    await loadMarkdown(page, doc, 'entities.md')
    expect(await getMarkdown(page)).toBe(doc)

    const content = page.locator('.cm-content')
    // 把光标放到第二块，让第一块处于非活动态（活动判定是「与选区相交」）。
    await content.getByText('second block').click()

    const line = content.locator('.cm-line').first()
    // 已知实体渲染成解码字符；未知实体不吞字，源码原样保留。
    await expect(line).toHaveText('A & B and &notarealentity;')
    await expect(line.locator('.md-entity')).toHaveCount(1)
    await expect(line.locator('.md-entity')).toHaveText('&')
    // 实体是文本替换、不是列表/引用标记：只挂 md-entity，不叠 md-marker。
    await expect(line.locator('.md-marker')).toHaveCount(0)
    // 文档本身零改动：复制与查找都按源码走（见 M0-20 票面裁定）。
    expect(await getMarkdown(page)).toBe(doc)
  })

  test('M0-21 引用式链接：非活动块定义行整行隐藏、引用可解析；光标进定义行即展开源码', async ({
    page,
  }) => {
    const doc = '[a]: https://x.example "T"\n\nsee [text][a] here\n\nthird block\n'
    await loadMarkdown(page, doc, 'link-refs.md')
    expect(await getMarkdown(page)).toBe(doc)

    const content = page.locator('.cm-content')
    // 光标放到第三块：定义行与引用所在块都处于非活动态（活动块显示源码，不能拿来断言装饰）。
    await content.getByText('third block').click()

    const defLine = content.locator('.cm-line').first()
    await expect(defLine).toHaveClass(/cm-md-link-def--hidden/)
    // 定义行整行不可见（不是只藏 URL），引用文字保留、外壳 `[`/`][a]` 不可见。
    await expect(defLine).toHaveText('')
    await expect(content).not.toContainText('[a]: https://x.example')

    const link = content.locator('.cm-md-link[data-href="https://x.example"]')
    await expect(link).toHaveCount(1)
    await expect(link).toHaveText('text')

    // 活动态：光标进定义行（Ctrl+Home 落在文档首）→ 源码可见可编辑，隐藏清零。
    await content.click()
    await page.keyboard.press('Control+Home')
    await expect(defLine).not.toHaveClass(/cm-md-link-def--hidden/)
    await expect(defLine).toHaveText('[a]: https://x.example "T"')
    // 装饰只读覆盖、文档零改动：进出活动态不影响 Markdown 文本。
    expect(await getMarkdown(page)).toBe(doc)
  })
})
