/**
 * M1-11 缩进代码块纳入查找/替换：e2e 行为面（票面 :31/:32/:33/:34 的 e2e 面；
 * 实现 Core `b60c7d3`，单测红 7+2 → 绿 308/308、579/579，本文件补真实 DOM 面）。
 *
 * 视口口径（决定项 3，QA 2026-11-14 定案，群内报备 Chief）：**沿 M1-3 契约⑤冻接口径**——
 * 计数分母 y 恒为全文档命中数，视口内已挂载命中必须带 .md-find-hit；本票 fixture 短小
 * 全视口内，hits() 元素数恒等分母（M1-3 find.spec 同判据）。本票新增钉面：**光标两态
 * （块外渲染态 / 块内活动源码态）下分母恒等**——「伪直搜与模型命中不双计」是该恒等在
 * 缩进块上的特例（Core find.test.ts 守卫用例 total=2→1 的 DOM 侧同型；机理 = find.ts
 * computeModel 活动块去重改区间相交：缩进块 lezer from=首个内容字符 ≠ remark position
 * 行首含缩进，「from 相等」旧判定在块内态双计）。
 *
 * doc 形状对齐 Core 单测（find.test.ts「find：缩进代码块（M1-11）」4 空格缩进块），
 * fixture 另含：对照围栏块（票面 :33 围栏零回归的 e2e 面）、tab 伪围栏行（fenceRe
 * `\s{0,3}` → ` {0,3}` 对齐 parse.ts isFenced 的顺带修正——修复前 tab 前缀被误判
 * 围栏开头致内容不可搜，票尾实现笔第 2 条）。
 *
 * 已知边缘（票尾 `f8ea19b`，不修不钉）：光标在缩进块内时纯前导缩进区的命中不被伪直搜
 * 覆盖——本文件搜的全是内容词，不触发该边缘；正则匹配纯缩进区的用例不在本票 e2e 面。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editorText, getMarkdown, loadMarkdown, openApp, toLf } from './bridge'

const FIXTURE = readFileSync(
  fileURLToPath(new URL('../fixtures/markdown/indented-code-find.md', import.meta.url)),
  'utf8',
)

const panel = (page: Page): Locator => page.locator('.md-find-panel')
const queryBox = (page: Page): Locator => page.locator('input.md-find-query')
const replaceBox = (page: Page): Locator => page.locator('input.md-find-replace')
const countText = (page: Page): Locator => page.locator('.md-find-count')
const hits = (page: Page): Locator => page.locator('.md-find-hit')
const replaceOneBtn = (page: Page): Locator => page.locator('button.md-find-replace-one')

/** Ctrl+F 开面板 + 输入检索词（find.spec 同款：首断言必须 expect 5s 重试，不吃 fill 超时）。 */
async function openFind(page: Page, term: string): Promise<void> {
  await page.keyboard.press('ControlOrMeta+f')
  await expect(panel(page)).toBeVisible()
  await queryBox(page).fill(term)
}

test.describe('M1-11：缩进代码块查找/替换', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await loadMarkdown(page, FIXTURE, 'indented-code-find.md')
    // 光标落首段（块外）：文档头默认光标会让首块活动，先移到与缩进块无关的段落
    await editorText(page).getByText('caret-anchor').click()
  })

  test('块外态：缩进块内词命中计数与高亮（契约⑤元素=分母），命中落代码块渲染容器', async ({
    page,
  }) => {
    await openFind(page, 'indenthit')
    await expect(countText(page)).toHaveText('1/2')
    await expect(hits(page)).toHaveCount(2)
    const inCode = await hits(page).evaluateAll((els) =>
      els.every((el) => el.closest('.cm-md-code-block') !== null),
    )
    // 渲染容器判据按 M1-3 codehit 先例（m0-37/本套 m0-40 双证）：编辑器内代码块渲染为
    // .cm-line.cm-md-code-block 行容器，无 <pre>——缩进块与围栏块同型
    expect(inCode, '缩进块命中应落在代码块渲染行容器内').toBe(true)
  })

  test('对照围栏块零回归：内容行照常命中（票面 :33 的 e2e 面）', async ({ page }) => {
    await openFind(page, 'fenceplain')
    await expect(countText(page)).toHaveText('1/1')
    await expect(hits(page)).toHaveCount(1)
  })

  test('块内态（活动源码）分母恒等：伪直搜与模型命中不双计', async ({ page }) => {
    // 点进块内 → 缩进块翻活动态显源码 → 伪直搜覆盖源码行；修复前「from 相等」去重
    // 失效，直搜（2）与模型命中（2）双计 total=4——本断言 1/2 即守卫的 DOM 侧同型
    await editorText(page).getByText('indenthit').first().click()
    await openFind(page, 'indenthit')
    await expect(countText(page)).toHaveText('1/2')
    await expect(hits(page)).toHaveCount(2)
  })

  test('替换保缩进与块结构，一步撤销回原态（票面 :32 + Core 单测的 DOM 侧）', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+h')
    await expect(panel(page)).toBeVisible()
    await queryBox(page).fill('indenthit')
    await expect(countText(page)).toHaveText('1/2')
    await replaceBox(page).fill('renamed')
    await replaceOneBtn(page).click()
    // 替换后选区塌缩到写入文本末尾（块内）→ 块翻活动态显源码，第二处命中仍计（1/1）
    await expect(countText(page)).toHaveText('1/1')
    await expect(hits(page)).toHaveCount(1)
    // 前导缩进逐字保持 + 第二行原样（块没被替换打断成普通段落——票面 :32）
    await expect.poll(() => getMarkdown(page)).toBe(toLf(FIXTURE).replace('indenthit', 'renamed'))
    // 焦点在面板钮时 Ctrl+Z 不达编辑器（M1-3 裁定 B 同款路径选择）：点回正文再撤销
    await editorText(page).getByText('caret-anchor').click()
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => getMarkdown(page)).toBe(toLf(FIXTURE))
  })

  test('tab 伪围栏行内容可搜（fenceRe {0,3} 对齐 isFenced 的顺带修正面）', async ({ page }) => {
    // fixture 末行 = tab + ```js + 文本：remark 判缩进块（isFenced spaces-only），
    // 内容含「```js」字样——修复前被误剥围栏致不可搜（0/0），现按缩进块原样可搜
    await openFind(page, 'tabjsfence')
    await expect(countText(page)).toHaveText('1/1')
    await expect(hits(page)).toHaveCount(1)
  })
})
