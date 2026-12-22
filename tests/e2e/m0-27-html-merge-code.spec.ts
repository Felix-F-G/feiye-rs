import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-27 验证探针（QA 预埋，票 `docs/tickets/m0-27-html-block-merge-code.md`）：
 * 块级 HTML 里出现**同名标签的代码**（行内代码 / 围栏代码）时，`mergeFrom()` 把代码区
 * 里的标签当成真实开标签 → `unclosed` 清不掉 → 放弃合并 → 降级源码，
 * `</div>` / `</details>` 以文本漏进正文并留空胶囊。
 *
 * 票面要求「fixture 写死进用例，别依赖临时手敲」——复现 A/B 原文照抄票面，
 * 第四条来自票面验收 5（围栏里的**闭合**标签不得被当成真实闭合）。
 *
 * **实测更正（QA 2026-11-13，HEAD 542abdd）**：票面复现 A（块内无空行）按 CommonMark
 * type-6 本就是单个 html 块，`</div>` 被 widget 按真闭合标签消费——**不经过 mergeFrom**，
 * 现状即绿，留作回归钉（非绊线）；行内代码类真正触发「合并放弃」的是块内夹空行的
 * 变体（同一验收项 1/2/3），以它作绊线。票面注明「实现时以 QA 脚本为准」，以此文件为准。
 *
 * **绊线登记（QA 2026-11-13）**：原三条 `test.fail()`，已全部清零。行内夹空行变体、复现 B
 * 两条在实现 `6fcabbb` 后由 QA 干净 HEAD 实测「expected to fail, but passed」删壳，断言一字不改；
 * **验收 5 围栏闭合标签**四条断言过三条、卡在围栏标记可见性——Lead 2026-11-13 裁定：块界三条
 * 保留，「围栏标记不在 innerText」是渲染契约判据（净化后整体插入则围栏标记必为字面文本；忠实
 * 渲染成 code 元素则 `</div>` 以代码文本露出，两种渲染下自相矛盾），从 M0-27 移出、搬进 M0-37。
 * 按裁定撤该断言后第三条壳同删，全文件复测 4 passed（详见 `tests/e2e/README.md` 删壳记录）。
 *
 * 回归边界：M0-23 的 `html-blocks.spec.ts` 8 条与本文件并行存在，本文件不重复它的断言。
 */
const BLOCK_WIDGET = '.md-widget--block[data-md-kind="html"]'

/**
 * 票面复现 A（原文照抄）：行内代码里出现同名标签，块内无空行。
 * 行内用 String.raw 之外再拼一次没有意义——直接数组 join，反引号在字符串常量里是确定的。
 */
const REPRO_INLINE = ['<div>', '正文里写了 `<div>` 这个标签', '段落二', '</div>', '', '光标停在这一行'].join(
  '\n',
)

/** 行内代码类的绊线形态：同内容但块内夹空行——代码里的 `<div>` 才会进 mergeFrom 的合并循环。 */
const REPRO_INLINE_BLANK = [
  '<div>',
  '',
  '正文里写了 `<div>` 这个标签',
  '',
  '段落二',
  '',
  '</div>',
  '',
  '光标停在这一行',
].join('\n')

/** 票面复现 B：围栏代码里出现同名标签（`<details>` 未闭合跨空行，围栏内容里又是一个 `<details>`）。 */
const REPRO_FENCE = [
  '<details>',
  '',
  '```',
  '<details>',
  '```',
  '',
  '</details>',
  '',
  '光标停在这一行',
].join('\n')

/** 票面验收 5：围栏里出现**闭合**标签 `</div>`，不得被当成真实闭合提前截断合并区间。 */
const FENCE_CLOSING = [
  '<div>',
  '',
  '```',
  '</div>',
  '```',
  '',
  '围栏后的正文',
  '',
  '</div>',
  '',
  '光标停在这一行',
].join('\n')

async function loadDoc(page: Page, doc: string, name: string): Promise<void> {
  await loadMarkdown(page, doc, name)
  const content = page.locator('.cm-content')
  await content.locator('.cm-line', { hasText: '光标停在这一行' }).click()
  await expect(content).toContainText('光标停在这一行')
}

test.describe('m0-27: 块内同名标签的代码不破坏 HTML 块合并', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1200 })
    await openApp(page)
    await requireBridge(page)
  })

  test('复现 A（票面原文）：行内代码里的 `<div>` 不阻断合并，`</div>` 不漏正文', async ({ page }) => {
    // 非绊线：现状即绿的回归钉（机理见文件头「实测更正」），修复后不许退化。
    await loadDoc(page, REPRO_INLINE, 'm0-27-inline.md')
    const content = page.locator('.cm-content')

    // 合并成一个块级 HTML widget，内容完整落在 widget 里（不做假绿：非空断言在前）。
    await expect(content.locator(BLOCK_WIDGET)).toHaveCount(1)
    await expect(content.locator(BLOCK_WIDGET)).toContainText('正文里写了')
    await expect(content.locator(BLOCK_WIDGET)).toContainText('段落二')

    // 闭合标签不得以文本形式出现在正文（票面验收 2，与 M0-23 验收第 3 条同口径）。
    expect(await content.innerText()).not.toContain('</div>')
  })

  test('行内代码变体（块内夹空行）：合并不因代码里的同名标签放弃', async ({ page }) => {
    await loadDoc(page, REPRO_INLINE_BLANK, 'm0-27-inline-blank.md')
    const content = page.locator('.cm-content')

    // 修复后：代码区遮罩让 unclosed 清得掉，整块合并成单个 widget（现状：合并放弃 →
    // `</div>` 落成独立块 → 出现第二个块级 widget）。
    await expect(content.locator(BLOCK_WIDGET)).toHaveCount(1)
    await expect(content.locator(BLOCK_WIDGET)).toContainText('正文里写了')
    await expect(content.locator(BLOCK_WIDGET)).toContainText('段落二')
    expect(await content.innerText()).not.toContain('</div>')
  })

  test('复现 B：围栏代码里的 `<details>` 不阻断合并，`</details>` 不漏正文', async ({ page }) => {
    await loadDoc(page, REPRO_FENCE, 'm0-27-fence.md')
    const content = page.locator('.cm-content')

    await expect(content.locator(BLOCK_WIDGET)).toHaveCount(1)
    // 围栏标记本身也不许漏（合并成功 = 围栏行被吞进块区间，不是按源码降级）。
    expect(await content.innerText()).not.toContain('```')
    expect(await content.innerText()).not.toContain('</details>')
    // 偶然绿机理（Lead 2026-11-13 要求如实记录）：details widget 默认闭合、innerText 为空，
    // 上面两条 not.toContain 在「内容被折叠隐藏」时也恰好过——别把它们当合并成立的证明；
    // 合并的证明是第一条（widget 数 1）与 Core 探针的区间完整性（`</details>` 被按真闭合消费）。
  })

  test('围栏里的闭合标签 `</div>` 不被当成真实闭合，合并区间完整', async ({ page }) => {
    await loadDoc(page, FENCE_CLOSING, 'm0-27-fence-closing.md')
    const content = page.locator('.cm-content')

    // 修复后：遮罩让 `htmlUnclosedTags` 只看到真实标签，合并到真正的 `</div>` 为止，
    // 围栏与「围栏后的正文」都在同一个 widget 里。
    await expect(content.locator(BLOCK_WIDGET)).toHaveCount(1)
    await expect(content.locator(BLOCK_WIDGET)).toContainText('围栏后的正文')
    // `</div>` 全文档 innerText 断言已按 M0-37 新口径改写（QA 2026-11-14，票面验收 11 授权）：
    // M0-37 落地后围栏内容里的 `</div>` 以代码文本露出是**期望行为**，本断言与渲染契约自相矛盾。
    // 渲染契约（标记不外露、代码区之外无游离标签）归 m0-37-html-fence-code.spec.ts；本条只钉块界。
  })
})
