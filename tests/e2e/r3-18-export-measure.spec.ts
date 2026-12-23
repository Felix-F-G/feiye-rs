/**
 * R3-18 导出 HTML 屏幕态版心 e2e（浏览器腿，3 条；锋哥 2026-12-23 拍板选 B）。
 *
 * 现象（r2 真机格 4 备注）：「导出 HTML 能导出，但排版与 md 不一样——html 文字布局很宽」
 * （附件 `2.0.0-beta.1-r2-acceptance.html`：`<body class="md-export"><main class="md-document">`，
 * `--editor-measure: 40em` 在 `:root` 但 `.md-document` 未消费；屏幕态无 max-width/padding）。
 * 已核实旧 1.12.2 同款（`themes/base.css`/`compose-html.ts` 与旧仓逐字节相同）→ 不是 r2 回归。
 * 修法（R3-18 选 B，Frontend 落 `themes/base.css`）：
 *   `@media screen { .md-document { max-width: var(--editor-measure, 40em); margin-inline: auto;
 *    padding-block: 2em; padding-inline: 1.5em; } }`；打印/PDF 不变（`@media print` 的
 *   `.md-document { max-width: none }` + `@page` 仍在 `themes/print.css`）。
 *
 * 三条腿：
 * 1. 导出 HTML（`Ctrl+Shift+E` 下载）的 `<style>` 含屏幕态版心规则（`@media screen` 内
 *    `.md-document` 的 max-width/margin-inline/padding-block/padding-inline 逐条），且
 *    `@media print` 的 `.md-document { max-width: none }` 与 `@page` 仍在；
 * 2. 真实渲染：把**导出产物原样**用 `page.setContent` 加载（自包含：CSP 只放行 inline style，
 *    无脚本/外链，见 `EXPORT_CSP`），断 `main.md-document` 的 computed `max-width: 640px`
 *    （40em @16px）、`clientWidth ≈ 688±2`（640 内容 + 1.5em×2 padding = 688，无 border）、
 *    居中 `left ≈ (1400−688)/2 = 356±2`、左右对称、padding 24/24/32；再 `emulateMedia({media:'print'})`
 *    断同一份 HTML 的 `max-width: none` 且回到整幅宽（版心不渗进打印/PDF）；
 * 3. 不回归：导出内容仍含表格/代码（`md-table__grid`/`md-code` 结构与文字在，屏幕态版心不吞内容），
 *    且渲染后无横向页面溢出（宽内容在版心内自己滚，不撑破页面）；旧导出 spec（m1-17/m1-70/
 *    m1-73/m1-286/m1-287 等）在 run 19 全量复跑。
 *
 * 装置事实：
 * - 导出走真入口：腿①用真键路 `Ctrl+Shift+E`（App 窗口 keydown → `exportActive`；r3-14/15 腿③
 *   已同路绿），腿②③用命令栏 `export-html` 按钮（m1-286/m0-acceptance 场景 7 同链）；下载用
 *   `page.waitForEvent('download')` + `download.path()` 读字节，不拿 `suggestedFilename()` 断言。
 * - `page.setContent(html, { waitUntil: 'load' })`：导出的 HTML 是完整自包含文档（inline `<style>`，
 *   CSP `default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:` 只放行
 *   inline style），无脚本、无外链、无图片请求；本文件不注入产品代码、不改产品样式。
 * - `emulateMedia({ media: 'print' })` 是 Playwright 的媒体仿真，只让 `@media print` 生效（`@page`
 *   不参与屏幕布局），用来验证「打印/PDF 变体仍 max-width:none」这一条不变量；`md-export--print`
 *   是另一份产物（PDF 链路），本文件不渲染它，只静态断其 `@media print` 规则仍在（腿①）。
 * - 视口 1400×900：`body` 默认 margin 8px → 内容宽 1384；`.md-document` content-box 宽 688
 *   （640 + 48 padding）→ 居中 left = 8 + (1384−688)/2 = 356 = (1400−688)/2。
 */
import { readFileSync } from 'node:fs'

import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

/** 导出样例：标题 + 正文 + 表格 + 代码块 + 结尾段（表格/代码同时喂腿③的不回归）。 */
const DOC = [
  '# R3-18 版心样例',
  '',
  '正文一段，用来量版心。',
  '',
  '| 列 A | 列 B |',
  '| --- | --- |',
  '| 甲 | 乙 |',
  '',
  '```ts',
  'const answer = 42',
  '```',
  '',
  '结尾段落。',
  '',
].join('\n')

const VIEWPORT = { width: 1400, height: 900 } as const
/** 40em @16px = 640px；1.5em×2 = 48px → 版心外宽 688；居中 left = (1400−688)/2 = 356。 */
const MEASURE_PX = 640
const OUTER_PX = 688
const CENTER_LEFT_PX = 356

/** 走命令栏 `export-html` 按钮导出，读回下载的 HTML 字节（m1-286/m0-acceptance 同链）。 */
async function exportViaButton(page: Page): Promise<string> {
  const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByTestId('export-html').click()
  const download = await downloadPromise
  const savedPath = await download.path()
  expect(savedPath, '导出必须真的交付给 FileService（浏览器适配器落成下载）').toBeTruthy()
  return readFileSync(savedPath as string, 'utf8')
}

/** 走真键路 `Ctrl+Shift+E` 导出（App 窗口 keydown → `exportActive`；r3-14/15 腿③同路）。 */
async function exportViaShortcut(page: Page): Promise<string> {
  await page.locator('.cm-content').click()
  const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
  await page.keyboard.press('Control+Shift+E')
  const download = await downloadPromise
  const savedPath = await download.path()
  expect(savedPath, '导出必须真的交付给 FileService（浏览器适配器落成下载）').toBeTruthy()
  return readFileSync(savedPath as string, 'utf8')
}

/** 导出 HTML 的 `<style>` 全文（compose-html 只写一个 style 元素）。 */
function styleOf(html: string): string {
  const matched = /<style>([\s\S]*?)<\/style>/.exec(html)
  expect(matched, '导出产物必须有内联 <style>').not.toBeNull()
  return matched![1] ?? ''
}

/** 去掉 CSS 注释（base.css/print.css 的注释里写着 `@media screen`/`@media print` 字样，
 *  不剥会把注释里的示例当成真媒体块；本文件只读导出 `<style>` 文本，不写回产物）。 */
function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

/**
 * 取出某个 `@media <media>` 块的内容（按花括号配平；一个文件里可有多个同名块）。
 * 只用于读导出 `<style>` 文本，不做通用 CSS 解析。
 */
function mediaBlocks(css: string, media: 'screen' | 'print'): string[] {
  const blocks: string[] = []
  const re = new RegExp(`@media\\s+${media}\\b`, 'g')
  let matched: RegExpExecArray | null
  while ((matched = re.exec(css)) !== null) {
    const open = css.indexOf('{', matched.index + matched[0].length)
    if (open < 0) continue
    let depth = 0
    let index = open
    for (; index < css.length; index += 1) {
      if (css[index] === '{') depth += 1
      else if (css[index] === '}') {
        depth -= 1
        if (depth === 0) break
      }
    }
    blocks.push(css.slice(open + 1, index))
    re.lastIndex = index + 1
  }
  return blocks
}

interface DeclBlock {
  readonly selector: string
  readonly body: string
}

/** 把一段 CSS 文本里的「选择器 { 声明 }」平铺出来（块内不再嵌套，够读媒体块内的规则）。 */
function declBlocks(css: string): DeclBlock[] {
  const out: DeclBlock[] = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let matched: RegExpExecArray | null
  while ((matched = re.exec(css)) !== null) {
    out.push({ selector: (matched[1] ?? '').trim(), body: matched[2] ?? '' })
  }
  return out
}

/** 选择器列表里是否有裸 `.md-document`（容 `.md-document, .md-export` 这类并列写法）。 */
function targetsMdDocument(selector: string): boolean {
  return selector
    .split(',')
    .map((part) => part.trim())
    .includes('.md-document')
}

/** 声明块 → 属性表（名小写、值归一化空白与逗号间距，便于逐字断言）。 */
function declarationsOf(body: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of body.split(';')) {
    const index = part.indexOf(':')
    if (index < 0) continue
    const name = part.slice(0, index).trim().toLowerCase()
    const value = part
      .slice(index + 1)
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/\s*,\s*/g, ',')
    if (name !== '') out[name] = value
  }
  return out
}

/** 媒体块内所有 `.md-document` 规则的声明合并（Frontend 可写成一个块或并列选择器）。 */
function mdDocumentDecls(css: string, media: 'screen' | 'print'): Record<string, string> {
  const merged: Record<string, string> = {}
  for (const block of mediaBlocks(stripComments(css), media)) {
    for (const rule of declBlocks(block)) {
      if (!targetsMdDocument(rule.selector)) continue
      Object.assign(merged, declarationsOf(rule.body))
    }
  }
  return merged
}

interface RenderedMeasure {
  readonly maxWidth: string
  readonly clientWidth: number
  readonly left: number
  readonly right: number
  readonly viewport: number
  readonly paddingTop: string
  readonly paddingRight: string
  readonly paddingBottom: string
  readonly paddingLeft: string
}

/** 读 `main.md-document` 的版心几何（computed + rect + clientWidth）。 */
function readMeasure(page: Page): Promise<RenderedMeasure> {
  return page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('main.md-document')
    if (el === null) throw new Error('导出的 main.md-document 不在 DOM 里')
    const cs = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    return {
      maxWidth: cs.maxWidth,
      clientWidth: el.clientWidth,
      left: rect.left,
      right: rect.right,
      viewport: window.innerWidth,
      paddingTop: cs.paddingTop,
      paddingRight: cs.paddingRight,
      paddingBottom: cs.paddingBottom,
      paddingLeft: cs.paddingLeft,
    }
  })
}

test.describe('R3-18 导出 HTML 屏幕态版心', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(VIEWPORT)
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'r3-18-export-measure.md')
    await expect(page.locator('.cm-content')).toBeVisible()
    expect(await getMarkdown(page)).toBe(DOC)
  })

  test('① 导出 HTML 的 <style> 含 @media screen 版心规则；@media print 的 max-width:none 与 @page 仍在', async ({
    page,
  }) => {
    const html = await exportViaShortcut(page)

    // 产物结构不变：屏幕态（body 只挂 md-export，不是打印变体）的 body/main 根
    expect(html).toContain('<body class="md-export">')
    expect(html).not.toContain('<body class="md-export md-export--print">')
    expect(html).toContain('<main class="md-document" data-md-mode="export">')

    const css = styleOf(html)

    // 屏幕态版心（R3-18 选 B）：@media screen 内 .md-document 的四条声明逐条钉住
    const screen = mdDocumentDecls(css, 'screen')
    expect(screen['max-width'], '屏幕态版心 = --editor-measure（40em 兜底）').toBe(
      'var(--editor-measure,40em)',
    )
    expect(screen['margin-inline'], '版心水平居中（margin-inline: auto）').toBe('auto')
    expect(screen['padding-block'], '上下留白（padding-block: 2em）').toBe('2em')
    expect(screen['padding-inline'], '左右留白（padding-inline: 1.5em）').toBe('1.5em')

    // 打印/PDF 不变：@media print 的 .md-document { max-width: none } 与 @page 仍在
    const print = mdDocumentDecls(css, 'print')
    expect(print['max-width'], '打印态 max-width: none（版心交给 @page）').toBe('none')
    expect(css, '打印页边距 @page 仍在（print.css 原样）').toContain('@page')
    expect(css, '@page 仍消费 --md-print-margin').toContain('--md-print-margin')
  })

  test('② 真实渲染：屏幕态版心 640px/外宽 688 居中；打印媒体下 max-width:none 且回整幅宽', async ({
    page,
  }) => {
    const html = await exportViaButton(page)
    // 导出产物自包含：inline <style> 由 CSP style-src 'unsafe-inline' 放行，无脚本/外链
    await page.setContent(html, { waitUntil: 'load' })
    await expect(page.locator('main.md-document')).toHaveCount(1)

    const screen = await readMeasure(page)
    expect(screen.maxWidth, 'computed max-width = 40em @16px = 640px').toBe(`${MEASURE_PX}px`)
    expect(
      screen.clientWidth,
      `版心外宽 = 640 内容 + 1.5em×2 padding = ${OUTER_PX}（实测 ${screen.clientWidth}）`,
    ).toBeGreaterThanOrEqual(OUTER_PX - 2)
    expect(screen.clientWidth).toBeLessThanOrEqual(OUTER_PX + 2)
    expect(
      Math.abs(screen.left - CENTER_LEFT_PX),
      `居中：left 应≈(1400−688)/2=356（实测 ${screen.left}）`,
    ).toBeLessThanOrEqual(2)
    expect(
      Math.abs(screen.left - (screen.viewport - screen.right)),
      '左右留白对称（margin-inline: auto 生效）',
    ).toBeLessThanOrEqual(2)
    expect(screen.paddingLeft, 'padding-inline: 1.5em = 24px').toBe('24px')
    expect(screen.paddingRight, 'padding-inline: 1.5em = 24px').toBe('24px')
    expect(screen.paddingTop, 'padding-block: 2em = 32px').toBe('32px')
    expect(screen.paddingBottom, 'padding-block: 2em = 32px').toBe('32px')

    // 打印媒体：同一份导出 HTML 在 @media print 下 max-width:none（屏幕态版心不渗进打印/PDF）
    await page.emulateMedia({ media: 'print' })
    const print = await readMeasure(page)
    expect(print.maxWidth, '打印媒体下 max-width: none（print.css 原样）').toBe('none')
    expect(
      print.clientWidth,
      `打印媒体下回到整幅宽（body 1400−16 边距 = 1384；实测 ${print.clientWidth}）`,
    ).toBeGreaterThanOrEqual(1382)
    expect(print.clientWidth).toBeLessThanOrEqual(1386)
    await page.emulateMedia({ media: null })
  })

  test('③ 不回归：导出仍含表格/代码结构与文字，渲染后无横向页面溢出', async ({ page }) => {
    const html = await exportViaButton(page)

    // 导出内容没被版心规则吞掉：表格/代码结构 + 文字都在
    expect(html, '表格仍按 md-table 结构导出').toContain('md-table__grid')
    expect(html, '表格滚动容器仍在').toContain('md-table--scroll')
    // 代码块导出形态两种：带语言（ts）走 Shiki 高亮 → `<pre class="shiki …">`；无语言/无高亮走
    // `<pre class="md-code">`（packages/export/src/print.ts:34 注释：导出 DOM 的代码块是
    // pre.md-code / pre.shiki；`.md-code-block` 是死类名）。二者其一即合规（run 19 红因＝只认 md-code）。
    expect(html, '代码块仍按 pre.md-code 或 pre.shiki 导出').toMatch(/<pre class="(?:md-code|shiki)(?:[" ])/)
    expect(html, '表格文字在').toContain('甲')
    expect(html, '标题文字在').toContain('R3-18 版心样例')
    // 高亮后 `const`/`answer`/`42` 拆在 span 里，原文不连续；逐字文字在渲染后断（见下 codeText）
    expect(html, '代码文字片段在（高亮后拆 span）').toContain('answer')

    // 渲染后：内容都在版心里，宽内容不把页面撑出横向滚动
    await page.setContent(html, { waitUntil: 'load' })
    const rendered = await page.evaluate(() => {
      const main = document.querySelector<HTMLElement>('main.md-document')
      if (main === null) throw new Error('导出的 main.md-document 不在 DOM 里')
      const table = main.querySelector<HTMLElement>('table.md-table__grid')
      const code = main.querySelector<HTMLElement>('pre.md-code, pre.shiki')
      return {
        hasTable: table !== null,
        hasCode: code !== null,
        codeText: code?.textContent ?? '',
        docScrollWidth: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
        mainScrollWidth: main.scrollWidth,
        mainClientWidth: main.clientWidth,
      }
    })
    expect(rendered.hasTable, '渲染后表格在').toBe(true)
    expect(rendered.hasCode, '渲染后代码块在（pre.md-code 或 pre.shiki）').toBe(true)
    expect(rendered.codeText, '渲染后代码文字逐字在（const answer = 42）').toContain('const answer = 42')
    expect(
      rendered.docScrollWidth,
      `版心内宽内容不撑破页面（docScrollWidth ≤ 视口；实测 ${rendered.docScrollWidth} vs ${rendered.viewport}）`,
    ).toBeLessThanOrEqual(rendered.viewport)
    expect(
      rendered.mainScrollWidth,
      '版心自身不横向溢出（宽内容由 md-table--scroll/代码块自己滚）',
    ).toBeLessThanOrEqual(rendered.mainClientWidth + 1)
  })
})
