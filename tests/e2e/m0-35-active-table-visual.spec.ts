/**
 * M0-35 活动表格视觉锚点（Chief 2026-11-13 交付前检查，「DOM 正确但样式没渲染出来
 * 不算完」）：jsdom 单测（decorations.inline.test.ts ②④⑤）只能证明类名挂上了，
 * 这里在真浏览器里断言**计算样式**——
 *   - `.cm-md-strong` computed font-weight ≥ 600（正文基线 400，token 默认 600）；
 *   - `.cm-md-code-inline` computed background-color 非透明（token 默认 rgba(175,184,193,.2)）；
 *   - `.cm-md-strike` computed text-decoration 含 line-through。
 * 普通回归锚点（现状即绿），不是绊线：M0-35 无未完成项，不设 `test.fail`。
 *
 * 激活口径：`loadMarkdown` 后光标在文档头（M0-22 踩坑记录），表格作为**首个块**
 * `from=0`，光标 0 落在块区间内 → 表格天然活动、整块源码态；用行内文本断言前置
 * 钉住「确实在源码态」，不靠点击（点击 widget 的落点不确定）。
 *
 * 截图存 `/tmp`（test-results 会被下一轮全量跑清空），并 attach 进 Playwright 报告。
 *
 * CJK 字体（中文截图不出现「豆腐块」）：setup-container.sh 刻意只装 DejaVu
 * （见其内注释），跑本条前需一次性旁路装 noto-cjk 并让 FONTCONFIG_FILE 指向
 * 合并配置（DejaVu + Noto CJK 两个 <dir>），再在**同一个 shell** 里跑：
 *   ROOT=/tmp/pwdeps-cjk; mkdir -p $ROOT/cache $ROOT/dl && cd $ROOT/dl
 *   apt-get -o Dir::State=/tmp/apt/state -o Dir::Cache=/tmp/apt/cache \
 *     -o Dir::State::status=/dev/null download fonts-noto-cjk
 *   dpkg-deb -x fonts-noto-cjk_*.deb $ROOT/fonts
 *   # 写 $ROOT/fonts.conf：<dir>/tmp/pwdeps/fonts/usr/share/fonts</dir>
 *   #                 <dir>$ROOT/fonts/usr/share/fonts</dir><cachedir>$ROOT/cache</cachedir>
 *   eval "$(bash tests/e2e/setup-container.sh 2>/dev/null)"   # 先设 LD_LIBRARY_PATH
 *   export FONTCONFIG_FILE=/tmp/pwdeps-cjk/fonts.conf          # 再覆写为合并配置
 *   export PLAYWRIGHT_BROWSERS_PATH="$PWD/node_modules/.cache/ms-playwright"
 * 不设 CJK 时断言仍全绿（计算样式与字形无关），只有截图是豆腐块。
 */
import { expect, test } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

const DOC = ['| **粗体** | `代码` | ~~删除~~ |', '| --- | --- | --- |', '| a | b | c |', ''].join(
  '\n',
)

test.describe('M0-35 活动表格视觉锚点', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await openApp(page)
    await requireBridge(page)
  })

  test('活动表格 cell 形态类真渲染：strong 加重 / code 底片 / strike 划线（附截图）', async ({
    page,
  }, testInfo) => {
    await loadMarkdown(page, DOC, 'm0-35-visual.md')
    const content = page.locator('.cm-content')

    // 前置钉：表格在源码态（活动），标记符与结构字符都可见——不是 widget 渲染。
    const firstLine = content.locator('.cm-line').first()
    await expect(firstLine).toContainText('| **粗体** |')
    await expect(content.locator('.md-table')).toHaveCount(0)

    // 1. strong：计算 font-weight 真的加重（≥600；正文基线 400）。
    const strong = content.locator('.cm-md-strong', { hasText: '粗体' })
    await expect(strong).toHaveCount(1)
    const strongWeight = await strong.evaluate((el) => getComputedStyle(el).fontWeight)
    expect(Number.parseInt(strongWeight, 10), '活动表格 strong font-weight ≥ 600').toBeGreaterThanOrEqual(600)

    // 2. 行内代码：计算背景非透明（底片真的画出来了）。
    const code = content.locator('.cm-md-code-inline', { hasText: '代码' })
    await expect(code).toHaveCount(1)
    const codeBg = await code.evaluate((el) => getComputedStyle(el).backgroundColor)
    expect(codeBg, '活动表格行内代码有底片背景').not.toBe('rgba(0, 0, 0, 0)')

    // 3. 删除线：计算 text-decoration 含 line-through。
    const strike = content.locator('.cm-md-strike', { hasText: '删除' })
    await expect(strike).toHaveCount(1)
    const strikeDeco = await strike.evaluate((el) => getComputedStyle(el).textDecorationLine)
    expect(strikeDeco, '活动表格删除线 line-through').toContain('line-through')

    // 视觉存证：活动表格首屏截图（/tmp 稳定路径 + 报告附件各一份）。
    await page.screenshot({ path: '/tmp/m0-35-active-table-visual.png' })
    await testInfo.attach('m0-35-active-table-visual', {
      path: '/tmp/m0-35-active-table-visual.png',
    })
  })
})
