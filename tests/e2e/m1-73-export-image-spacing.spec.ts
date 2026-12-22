/**
 * M1-73 验收 1（QA 写区）：同文档对照钉——编辑期块图 tile `padding-block` 16/16
 * ↔ 导出壳 `p.md-image-block` `margin-block` 16/16（e2e/预览腿，computed style）。
 *
 * 码面已落库（Widgets `bbcb88e`，票面 `2ee13cf`），本文件是普通回归钉（无 `test.fail`，
 * 装壳必空转）；Widgets 单测腿已钉结构（export.test.ts 6 条 + tokens.test.ts 规则钉），
 * 本钉补渲染层：视觉层必须真的渲染出来——「DOM 正确但样式没渲染出来不算做完」
 * （M1-23 px 口径同款：机制归 computed，数值硬钉 16px，令牌换值由 tokens.test.ts 先红）。
 *
 * 机制差分（两端工具不同、数值同源 --md-block-gap＝16px，亮暗一致）：
 *   编辑期 tile ＝ `.md-widget--block` 壳 `padding-block: var(--md-block-gap)`
 *   （widgets.css:30-33，M1-23 高度图语义；margin 必须为 0——margin 回退＝高度图盲区回归）；
 *   导出壳     ＝ `p.md-image-block` `margin-block: var(--md-block-gap, 1em)`
 *   （base.css:145-147，塌缩在导出面本就是对的工具；padding 必须为 0——不搬编辑期
 *   padding 机制，M1-73 路线裁定）。
 *   行内对照（验收 2 的 e2e 半边）：行内图段保持纯 `<p>`（无 md-image-block 类），
 *   margin 0/16 ＝ 段落 margin 零变化。这条同时证明导出页样式表真生效——UA 默认
 *   p 是 16/16，0/16 只能来自 base.css 的 p 规则，排除「无 CSS 时 UA 兜出 16/16」假绿。
 *
 * 图片用 data: URL（M1-61 先例）：编辑器腿真渲染 `<img>`；导出链 assets.ts isInline
 * 对 `data:` 直接放行不 fetch（walk.ts「data: 已是内联，不必再读」），不碰页面 CSP
 * `connect-src 'self'`——同文档两腿、两腿真图，零 route、零 fixtures。
 *
 * 獠牙边界（如实记）：编辑期壳改回 margin（M1-23 回退）⇒ tile margin 0/0 断言红；
 * 导出壳改用 padding 机制 ⇒ padding 0/0 断言红；行内图被误升格 ⇒ md-image-block
 * 计数 2 红＋行内对照翻 16/16 红；导出物丢 `<style>` ⇒ 行内对照翻 UA 默认 16/16 红；
 * 任意一端数值漂离 --md-block-gap ⇒ 16px 断言红（同值钉兜两端漂移不同步）。
 *
 * 跑批纪律照群规 8/10：显式 spec 路径、锁、4173 跑前跑后验空、落日志单独取 EXIT、报收集数。
 */
import { readFileSync } from 'node:fs'

import { expect, test, type Locator } from '@playwright/test'

import { assertNoPageError, loadMarkdown, openApp, requireBridge } from './bridge'

/** 最小合法 PNG（1×1）的 data URL——编辑器真渲染、导出链免 fetch 直接透传。 */
const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

/** 同文档：独占段图（升格块 tile）＋行内图段（不升格对照）＋首尾正文。 */
const DOC = [
  '# M1-73 块图间距对照',
  '',
  `![块图](${PNG_1PX})`,
  '',
  `行前 看图 ![行内图](${PNG_1PX}) 行后`,
  '',
  '尾行',
].join('\n')

/** 盒模型四向逻辑属性（kebab 交给 getComputedStyle，回避 lib.dom 逻辑属性类型差）。 */
const BOX_PROPS = [
  'padding-block-start',
  'padding-block-end',
  'margin-block-start',
  'margin-block-end',
] as const
type BoxProp = (typeof BOX_PROPS)[number]
type Box = Record<BoxProp, string>

/** computed 逻辑盒四向值（px 计算值；无布局也能读，但本钉两端均有真实布局）。 */
function boxOf(locator: Locator): Promise<Box> {
  return locator.evaluate((el, names) => {
    const cs = getComputedStyle(el)
    const out = {} as Box
    for (const name of names) out[name as BoxProp] = cs.getPropertyValue(name)
    return out
  }, BOX_PROPS)
}

test.describe('M1-73：块图导出壳 ↔ 编辑期 tile 间距对照（验收 1）', () => {
  test('同文档对照：编辑期 tile padding-block 16/16 ↔ 导出 p.md-image-block margin-block 16/16，行内图零变化', async ({
    page,
  }) => {
    // —— 编辑器腿：块 tile 壳 padding 16/16、margin 0/0（M1-23 机制）——
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-73-export-image-spacing.md')

    const blockTile = page.locator('.cm-content [data-md-kind="image"].md-widget--block')
    const inlineTile = page.locator('.cm-content [data-md-kind="image"].md-widget--inline')
    await expect(blockTile, '独占段图升格块 tile（M1-69 契约，前提自证）').toHaveCount(1)
    await expect(inlineTile, '行内图不升格（M1-73 对照前提）').toHaveCount(1)
    for (const [label, img] of [
      ['块图', blockTile.locator('img.md-image')],
      ['行内图', inlineTile.locator('img.md-image')],
    ] as const) {
      await expect
        .poll(async () => img.evaluate((node) => (node as HTMLImageElement).naturalWidth), {
          message: `${label}必须真解码（data: 直渲染，不是占位壳）`,
        })
        .toBeGreaterThan(0)
    }

    const tile = await boxOf(blockTile)
    expect(tile['padding-block-start'], '编辑期 tile paddingBlockStart（--md-block-gap）').toBe('16px')
    expect(tile['padding-block-end'], '编辑期 tile paddingBlockEnd（--md-block-gap）').toBe('16px')
    expect(
      tile['margin-block-start'],
      '编辑期 tile marginBlockStart 必须 0（M1-23：margin 回退＝高度图盲区回归）',
    ).toBe('0px')
    expect(tile['margin-block-end'], '编辑期 tile marginBlockEnd 必须 0（同上）').toBe('0px')

    // —— 导出腿：同一文档真导出（M1-70 下载通道）→ 独立页面载入产物量 computed ——
    const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
    await page.getByTestId('export-html').click()
    const download = await downloadPromise
    const html = readFileSync((await download.path())!, 'utf8')
    expect(html, '导出物带 <style>（computed 断言的 CSS 载体前提）').toContain('<style>')
    expect(
      (html.match(/class="md-image-block"/g) ?? []).length,
      '块图壳恰 1 个（行内段不得误升格）',
    ).toBe(1)

    const exportPage = await page.context().newPage()
    await exportPage.setContent(html)

    const shell = exportPage.locator('main.md-document p.md-image-block')
    await expect(shell, '导出壳恰 1 个').toHaveCount(1)
    await expect(shell.locator('img.md-image'), '块图在导出物里是真 img（data: 透传）').toHaveCount(1)
    const shellBox = await boxOf(shell)
    expect(shellBox['margin-block-start'], '导出壳 marginBlockStart（--md-block-gap）').toBe('16px')
    expect(shellBox['margin-block-end'], '导出壳 marginBlockEnd（--md-block-gap）').toBe('16px')
    expect(
      shellBox['padding-block-start'],
      '导出壳走 margin 不搬 padding 机制（M1-73 路线裁定：编辑期 padding 化是 CM6 高度图语义）',
    ).toBe('0px')
    expect(shellBox['padding-block-end'], '导出壳 paddingBlockEnd 必须 0（同上）').toBe('0px')

    const inlineP = exportPage.locator('main.md-document > p:not(.md-image-block):has(img.md-image)')
    await expect(inlineP, '行内图段恰 1 个').toHaveCount(1)
    const inlineBox = await boxOf(inlineP)
    expect(
      inlineBox['margin-block-start'],
      '行内对照 marginBlockStart 0（段落 margin 零变化；UA 默认 16 会红＝样式表未生效）',
    ).toBe('0px')
    expect(inlineBox['margin-block-end'], '行内对照 marginBlockEnd 16（段落 margin 零变化）').toBe('16px')

    // —— 同值钉：两端数值同源 --md-block-gap，不许各漂各的 ——
    expect(
      [shellBox['margin-block-start'], shellBox['margin-block-end']],
      '导出壳 margin-block ≡ 编辑期 tile padding-block（同值 16/16）',
    ).toEqual([tile['padding-block-start'], tile['padding-block-end']])

    await exportPage.close()
    await assertNoPageError(page, 'M1-73 对照钉（导出后编辑器无伤）')
  })
})
