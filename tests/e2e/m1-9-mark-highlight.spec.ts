/**
 * M1-9 高亮令牌色永久钉（QA；Chief 令 2026-11-14：「漏染过一次的地方必须有长期守护」）。
 *
 * 守的是表格 widget 路径漏染回归：base.css 曾用 `:is(.md-document,.md-html)` 枚举容器类名，
 * 编辑器内容区与表格 widget 两度漏染（mark 吃 UA 默认黄），`784c19a` 按裁定收窄为
 * `mark, .cm-md-highlight` + `color: inherit`（ADR-0010「样式只锚定元素」）。本钉断言编辑态
 * 三路 computed backgroundColor 两两相等 + UA 默认黄 tripwire——任何一路漏染都会翻红。
 *
 * 取值路径照搬已删临时存证（四场景 8/8 @ `784c19a`，产物 test-results/m1-9-visual/）：
 * selector 按路径精确取，不用「文档序第一个 mark」——表格在 fixture 前部会截胡（M1-9 实证）。
 * 导出面手打 raw HTML 按 ADR-0003 净化降级为转义文本、不渲染成元素（ADR-0010 表述收窄记录、
 * parity B16 P2 观察项），故本钉只钉编辑态三路，不含导出。
 */
import { expect, test, type Page } from '@playwright/test'

import { loadMarkdown, openApp, reloadApp, requireBridge } from './bridge'

/** 存证 fixture（与临时存证同文：正文/列表/表格 cell/手打四路 + 停光标长段）。 */
const FIXTURE = [
  '# 高亮存证样例',
  '',
  '首段对照：本行没有高亮语法，普通渲染。',
  '',
  '==编辑态高亮样例==：非活动行整段进 mark。',
  '',
  '下面是一段足够长的普通文字，专门用来停光标——混合实时预览只让光标所在行显源码，其余行全渲染，光标停在这里时上面两个高亮行都保持非活动态，装饰照常出。',
  '',
  '- 列表项：==列表内高亮== 与正文同形。',
  '',
  '| 列 A | 列 B |',
  '| --- | --- |',
  '| ==表格内高亮== | 乙 |',
  '',
  '手打 HTML：<mark>手打 mark 元素</mark> 与 ==语法高亮== 应同色。',
  '',
  '结尾行：光标停这行时上面的手打 mark 行保持渲染态。',
  '',
].join('\n')

/** UA 默认黄：mark 没吃到主题规则时的浏览器缺省值，出现即漏染（M1-9 实证）。 */
const UA_MARK_YELLOW = 'rgb(255, 255, 0)'

/** 编辑态三路高亮 computed bg 的路径精确取值。 */
interface EditorMarkBgs {
  syntax: string | null
  tableCell: string | null
  manual: string | null
}

/**
 * 编辑态三路：①==语法== → 装饰 span.cm-md-highlight；②表格 cell 内 ==x== →
 * widget 渲染的真 mark（.md-table__cell 内）；③手打 <mark> → md-html--inline
 * widget 内真 mark。不取「文档序第一个 mark」——表格在 fixture 前部会截胡。
 */
async function editorMarkBgs(page: Page): Promise<EditorMarkBgs> {
  return page.evaluate(() => {
    const bg = (sel: string): string | null => {
      const el = document.querySelector(sel)
      return el ? getComputedStyle(el).backgroundColor : null
    }
    return {
      syntax: bg('.cm-md-highlight'),
      tableCell: bg('.cm-content .md-table__cell mark'),
      manual: bg('.cm-content .md-html--inline mark'),
    }
  })
}

/** 切主题走真实 UI 路径（m1-0 同款：设置面板 → 主题按钮 → 重载保持）。 */
async function setTheme(page: Page, mode: 'light' | 'dark'): Promise<void> {
  await page.getByTestId('open-settings').click()
  await expect(page.getByTestId('settings-panel')).toBeVisible()
  await page.getByTestId(`theme-${mode}`).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', mode)
  await reloadApp(page)
  await requireBridge(page)
  await expect(page.locator('html')).toHaveAttribute('data-theme', mode)
}

for (const mode of ['light', 'dark'] as const) {
  test(`M1-9 高亮令牌色钉：编辑态三路同色 · ${mode}`, async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await setTheme(page, mode)
    await loadMarkdown(page, FIXTURE, '高亮存证.md')
    // 光标停长段中部：高亮行全为非活动渲染态（三路都出 mark / 装饰）
    await page.locator('.cm-content').getByText('专门用来停光标').click()
    const bgs = await editorMarkBgs(page)
    expect(bgs.syntax, '==语法== 应出 .cm-md-highlight 装饰').toBeTruthy()
    expect(bgs.tableCell, '表格 cell 内 ==x== 应渲染为真 mark（widget 路径）').toBeTruthy()
    expect(bgs.manual, '手打 <mark> 应渲染为真实元素（widget 路径）').toBeTruthy()
    for (const [path, value] of Object.entries(bgs)) {
      expect(
        value,
        `${path} 不得是 UA 默认黄（漏染特征，表格 widget 路径曾中招）`,
      ).not.toBe(UA_MARK_YELLOW)
    }
    expect(bgs.syntax, '三路同色：语法装饰 vs 表格 cell mark').toBe(bgs.tableCell)
    expect(bgs.syntax, '三路同色：语法装饰 vs 手打 mark').toBe(bgs.manual)
  })
}
