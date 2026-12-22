/**
 * m1-288 粘贴为纯文本 `Ctrl+Shift+V` e2e（五条腿：P1／P2／P3＋P4／P5／开关一次性）。
 *
 * 票面判据（`docs/tickets/m1-288-paste-as-plain-text.md` §验收判据）一条不许少：
 *   ① P1 编辑期：同一份剪贴板内容按 `Ctrl+Shift+V` 只取 `text/plain` 原文，产物零 `**`；
 *   ② P2 正对照：同一份剪贴板内容走普通粘贴（`Ctrl+V`）仍 html→Markdown，得 `**粗**`；
 *   ③ P3 多行：换行与缩进原样保留；P4 图片-only：不吞、不插字、不报错（让路机理归单测，
 *      见下方「P4 边界」——真键路径下图片根本到不了编辑器）；
 *   ④ P5 导出：纯文本一路贴进来的字导出 HTML 后是普通正文，无 `<strong>`／无链接；
 *   ⑤ 开关一次性：按键被消费后再发同形粘贴回到 html 腿（`paste-plain.ts` 的 250ms 兜底与
 *      「两世界只落一次字」契约的用户可见后果）。
 *
 * ── 装置选择（Chief #W584 令：先 (a) 再 (b)，(c) 仅备用）──
 * 用候选 (a)：`navigator.clipboard.write` 写真剪贴板（同一条 `ClipboardItem` 里同时放
 * `text/html`＋`text/plain`），再按**真键**，让 Chromium 原生粘贴自己把载荷带进来。
 * 一次通过，(b)（document 冒泡钩子挡原生 paste 再派发合成事件）与 (c) **未使用**，
 * 因此没有 (b) 层的失败原话可留；本文件不含任何 mock／合成 paste 事件。
 *
 * 实测读数原话（2026-12-06T03:56Z，`/tmp/w584-probe-20261206T035558Z`）：
 *   writeResult = WRITE-OK
 *   readBack    = READTEXT="*星号原样*"
 *   Ctrl+Shift+V → doc = "甲\n*星号原样*"（零 `**`，plain 腿生效）
 *   对照 Ctrl+V  → doc = "甲\n*星号原样***粗**"（增量 `**粗**`，html 腿确实进来）
 * 图片-only 原生 paste 事件（同窗后一轮 probe5，`/tmp/w584-probe5-20261206T035923Z`）：
 *   Ctrl+Shift+V → paste trusted=true types=[] files=0
 *   Ctrl+V       → paste trusted=true types=["Files"] files=1
 *
 * ── P4 边界（实测定性，别再按「图片腿照旧接管」写 e2e）──
 * `Ctrl+Shift+V` 就是 Chromium 的「粘贴为纯文本」，它**在原生层就把非文本载荷剥掉**：真键
 * 事件里 `types=[]`、`files=0`，图片根本到不了 `plainPasteHandler`。所以
 * 「plain 腿让路 → 图片腿接管」这个交汇在浏览器真键路径下**不可达**，不是产品缺陷，也不是
 * 装置没搭对（同一条剪贴板换 `Ctrl+V` 立刻就是 `files=1`）。
 * 因此 e2e 的 P4 只证真键路径能证的那三条：不插字、不吞（不 preventDefault 掉别的东西）、
 * 不报错；「让路」机理由 `packages/editor-core/src/paste-plain.test.ts:183`
 * （P4 图片-only：消费开关后返回 false、零 dispatch、不 preventDefault）钉住，
 * 图片腿自身由 `m1-82-paste-image.spec.ts` 钉住——两半各钉各的，不在这条腿上假装汇合。
 * 剪贴板里真的只有图片这件事在断言前自证（`image/png` 在场），否则「什么都没发生」
 * 可能是空剪贴板洗出来的假绿。
 *
 * ── 光标坐标（Chief #W584 令第三条）──
 * `Control+End` 落在**文末换行之后**，插入落在第二行：`甲\n` 的期望是 `甲\n<插入内容>`。
 * 初版把期望写成 `甲<插入内容>`（漏了换行）是**断言写错**，不是产品缺陷——实测
 * `甲\n**粗**` 正确，已按实测改正，产品面一个字没动。
 *
 * ── 装置事实（别再踩）──
 *   - 键名按硬件真值写 `Control+Shift+V`（大写）。小写 `Control+Shift+v` 是 Playwright 特有
 *     形态，发出去是 `{key:'v',shift:true}`；先例 `m1-278`／`m1-281` 头注已实测记录。
 *   - `playwright.config.ts` 已授 `clipboard-read`／`clipboard-write`（M1-1 派工口径：不
 *     `execCommand` 绕）。每次写入后都读回自证载荷，防空剪贴板把「按了没反应」洗成绿。
 *   - 浏览器预览包没有 `window.host`，`setPlainTextClipboardReader` 读回 null，250ms 兜底腿
 *     不插字。所以窗内只钉「事件腿」这一路；菜单路径（兜底读剪贴板）归单测
 *     `packages/editor-core/src/paste-plain.test.ts` 与真机腿。
 *   - P4 的「未保存文档」必须**不带 pathHint**（`loadMarkdown` 不传 name）：带 name 时
 *     `insertPastedImage` 走 `saveAttachment` 分支，文案是「当前运行时不支持…」，
 *     不是 `请先保存文档`——两条分支别混（`App.tsx` 的 `insertPastedImage` 同一处判）。
 *   - `getMarkdown()` 读的是桥的文档全文（归一化 `\n`），不拿 DOM 文本判。
 */
import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { assertNoPageError, getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

/** 硬件真值大写；见头注。 */
const PLAIN_KEY = 'Control+Shift+V'

/** 可区分的双腿载荷：plain 腿该得星号字面，html 腿该得 `**粗**`。 */
const HTML_PAYLOAD = '<b>粗</b>'
const PLAIN_PAYLOAD = '*星号原样*'

/** 1×1 透明 PNG（与 `m1-82-paste-image.spec.ts`／`images.spec.ts` 同一枚）。 */
const PNG_1PX_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const editor = (page: Page) => page.locator('.cm-content')

async function openWithDoc(page: Page, doc: string, name: string): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, doc, name)
}

/** 光标落到文末（键序，不点坐标）；见头注「光标坐标」。 */
async function caretToEnd(page: Page): Promise<void> {
  await editor(page).click()
  await page.keyboard.press('Control+End')
}

/**
 * 写真剪贴板：同一条 `ClipboardItem` 里放 `text/html`。读回 `text/plain` 自证载荷落地
 * （防「写入没成功 → 按键没反应 → 空文档恰好符合某个弱断言」的假绿）。
 */
async function writeRichClipboard(page: Page, html: string, plain: string): Promise<void> {
  const written = await page.evaluate(
    async ([htmlText, plainText]) => {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([htmlText], { type: 'text/html' }),
            'text/plain': new Blob([plainText], { type: 'text/plain' }),
          }),
        ])
        return true
      } catch {
        return false
      }
    },
    [html, plain] as const,
  )
  expect(written, '真剪贴板写入失败（候选 (a) 起不来）').toBe(true)
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(plain)
}

/** 写「只有图片」的剪贴板，并自证 `image/png` 真在里面（P4 边界）。 */
async function writeImageClipboard(page: Page, base64: string): Promise<void> {
  const written = await page.evaluate(async (encoded) => {
    try {
      const binary = atob(encoded)
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) }),
      ])
      return true
    } catch {
      return false
    }
  }, base64)
  expect(written, '真剪贴板写图片失败（P4 边界起不来）').toBe(true)
  const types = await page.evaluate(async () =>
    (await navigator.clipboard.read()).flatMap((entry) => entry.types),
  )
  expect(types, '剪贴板里必须真有一张 image/png').toContain('image/png')
}

/** 走真实导出入口拿 HTML 字节（按钮 → download → 读产物），与 m1-285／m1-287 同一条链路。 */
async function exportHtml(page: Page): Promise<string> {
  const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByTestId('export-html').click()
  const download = await downloadPromise
  const savedPath = await download.path()
  expect(savedPath, '导出必须真的交付给 FileService（浏览器适配器落成下载）').toBeTruthy()
  return readFileSync(savedPath as string, 'utf8')
}

/** 导出产物的 `<body>` 段（`<head>` 的样式表不算）。 */
function bodyOf(html: string): string {
  const start = html.indexOf('<body')
  const end = html.indexOf('</body>')
  expect(start, '导出产物必须有 <body>').toBeGreaterThanOrEqual(0)
  expect(end, '导出产物必须有 </body>').toBeGreaterThan(start)
  return html.slice(start, end)
}

test.describe('m1-288 粘贴为纯文本 edit.pastePlainText', () => {
  test('① P1 键路：Ctrl+Shift+V 后同一份剪贴板只取 text/plain 原文，产物零 **', async ({ page }) => {
    await openWithDoc(page, '甲\n', 'm1-288-plain.md')
    await caretToEnd(page)

    await writeRichClipboard(page, HTML_PAYLOAD, PLAIN_PAYLOAD)
    // 真键置一次性开关＋原生 paste（键不达会落到 html 腿，下面断言立刻红）
    await page.keyboard.press(PLAIN_KEY)

    await expect.poll(async () => await getMarkdown(page)).toBe('甲\n*星号原样*')
    const markdown = await getMarkdown(page)
    // P1 的硬要求：plain 原文原样，零转换痕迹
    expect(markdown).not.toContain('**')
    expect(markdown, 'html 载荷的内容不许漏进来').not.toContain('粗')

    // 事件腿消费开关后，250ms 兜底腿不许再插一次（「两世界只落一次字」）
    await page.waitForTimeout(400)
    expect(await getMarkdown(page)).toBe('甲\n*星号原样*')
  })

  test('② P2 正对照：同一份剪贴板走普通粘贴（Ctrl+V）仍 html→Markdown，得 **粗**', async ({ page }) => {
    await openWithDoc(page, '甲\n', 'm1-288-html.md')
    await caretToEnd(page)

    await writeRichClipboard(page, HTML_PAYLOAD, PLAIN_PAYLOAD)
    await page.keyboard.press('Control+V')

    // turndown 在变体内动态 import，首用有加载延迟，用 poll 等到转换完成
    await expect.poll(async () => await getMarkdown(page)).toBe('甲\n**粗**')
    expect(await getMarkdown(page), '普通粘贴不该取 text/plain').not.toContain('星号原样')
  })

  test('③ P3 多行纯文本换行与缩进原样；P4 图片-only 不吞不插不报错', async ({ page }) => {
    await openWithDoc(page, '甲\n', 'm1-288-multiline.md')
    const multiline = '第一行\n\n  缩进两格\n第三行'
    await caretToEnd(page)

    await writeRichClipboard(page, HTML_PAYLOAD, multiline)
    await page.keyboard.press(PLAIN_KEY)

    // P3：空行与行首两个空格都在（不许被合成一段、不许 trim）
    await expect.poll(async () => await getMarkdown(page)).toBe(`甲\n${multiline}`)
    const afterPlain = await getMarkdown(page)
    expect(afterPlain).not.toContain('**')
    expect(afterPlain.split('\n')).toHaveLength(5) // 甲／第一行／空行／缩进两格／第三行

    // P4：剪贴板只有图片（无 text/plain）→ 真键下 Chromium 把 Files 剥光（见头注），
    // 编辑器什么也收不到。能证的是「不吞、不插字、不报错」，让路机理归单测。
    // 不带 pathHint＝未保存文档：万一图片腿真接管，`.app__meta` 会出「请先保存文档」，
    // 这条腿会以「多插了字／多了一句提示」的方向暴露出来。
    await loadMarkdown(page, '乙\n')
    await caretToEnd(page)
    await writeImageClipboard(page, PNG_1PX_BASE64) // 自证 image/png 真在剪贴板里
    await page.keyboard.press(PLAIN_KEY)

    expect(await getMarkdown(page), 'plain 腿不许在图片-only 时插字').toBe('乙\n')
    expect(await getMarkdown(page), '图片腿也不许在真键路径插出图片链接').not.toContain('![](')
    await expect(page.locator('.diag-fallback'), '不许把这次按键弄成错误边界').toHaveCount(0)
    await assertNoPageError(page, 'P4 图片-only 按 Ctrl+Shift+V')
  })

  test('④ P5 导出 HTML：纯文本一路贴进来的字是普通正文，无加粗、无链接', async ({ page }) => {
    await openWithDoc(page, '甲\n', 'm1-288-export.md')
    await caretToEnd(page)

    const plain = '纯文字段落'
    await writeRichClipboard(page, '<b>加粗</b><a href="https://example.com/">跳转</a>', plain)
    await page.keyboard.press(PLAIN_KEY)
    await expect.poll(async () => await getMarkdown(page)).toBe(`甲\n${plain}`)

    const body = bodyOf(await exportHtml(page))
    expect(body).toContain(plain)
    expect(body, '纯文本一路不该带出加粗').not.toContain('<strong')
    expect(body, '纯文本一路不该带出链接').not.toContain('<a ')
    expect(body).not.toContain('加粗')
    expect(body).not.toContain('跳转')
  })

  test('⑤ 开关一次性：消费后再走普通粘贴回到 html 腿', async ({ page }) => {
    await openWithDoc(page, '甲\n', 'm1-288-once.md')
    await caretToEnd(page)

    await writeRichClipboard(page, HTML_PAYLOAD, '原样')
    await page.keyboard.press(PLAIN_KEY)
    await expect.poll(async () => await getMarkdown(page)).toBe('甲\n原样')

    // 不再按 Ctrl+Shift+V：开关已被上一次 paste 取走，普通粘贴必须回到 html 腿
    await page.keyboard.press('Control+V')
    await expect.poll(async () => await getMarkdown(page)).toBe('甲\n原样**粗**')
    // 第二次粘贴的 text/plain 不许再被取（取走开关＝一次性）
    expect((await getMarkdown(page)).split('原样')).toHaveLength(2)
  })
})
