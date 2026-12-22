/**
 * M1-3 查找/替换：e2e 行为面（票面验收 1/2/4/6 的 e2e 面；验收 3「每键不全篇重算」
 * 的性能主证据归 Core 单测 + tests/perf 既有护栏，本文件只钉行为面，Chief 2026-11-14 裁定）。
 *
 * 契约 v1（Core 2026-11-14 群内提交，Lead 冻结并补第⑤条；改动需 Lead 同意）：
 * ① DOM：div.md-find-panel > input.md-find-query + input.md-find-replace
 *    + span.md-find-count + button.md-find-prev/.md-find-next/.md-find-close
 *    + button.md-find-opt（regex/word 两枚）
 * ② aria/态：panel role=search；输入 aria-label=查找|替换；开关 aria-pressed；
 *    五态走 CSS 伪类（:hover/:active/:disabled/:focus-visible），不加态类名
 * ③ 高亮：命中 = .md-find-hit（CM6 装饰，落渲染文本）；当前命中额外加
 *    .md-find-current；普通命中类名恒不变
 * ④ 计数：.md-find-count 文本 x/y（1-based）；0 命中 = 0/0；非法正则 = 0/0
 *    且面板加 .md-find-invalid（红字提示、面板不关不崩）
 * ⑤（Lead 2026-11-14 修订裁定）计数分母 y 恒为全文档命中数；视口内已挂载的命中必须带
 *    .md-find-hit（当前命中再加 .md-find-current）；视口外与未挂载 widget 内的命中只计数、
 *    不要求元素（CM6 虚拟化下视口外本无 DOM）——本文件 fixture 全在视口内，两口径数值恒等
 *
 * 当前形态：18 条绊线全删净（16 条随 ee0a4f0 面板接线实测「expected to fail, but passed」；
 * 末 2 条经 Lead 2026-11-14 裁定 B 后随桥 getSelection 转 CM6 状态探针转绿，口径见下）。
 * 登记单一真相在 tests/e2e/README.md。
 *
 * Lead 裁定 B（2026-11-14）：替换后**不回焦编辑器**——连续替换要把焦点留在面板；v1.1④ 的
 * 塌缩/区间末端是 CM6 状态层语义，与 DOM 焦点无关。「替换后焦点仍在面板」已作正面断言钉死
 * （替换组两条按钮路径，expectFocusInPanel），防后人悄悄改回回焦方案弄坏连续替换手感。
 * 光标探针据此改读桥只读 `getSelection()`（CM6 state.selection.main 的 anchor/head，归一化
 * doc 坐标，与 hit 坐标同系，签名 2026-11-14 群内冻结）——不再读 DOM selection：面板持焦时
 * DOM 选区不在编辑器，测量对象选错正是「先查测量对象，再判失败归属」要防的坑。
 *
 * 替换组按契约 v1.1（Lead 2026-11-14 群内裁定五条，票尾存原文）落，要点：
 * 替换档（Ctrl+H）才渲染两枚替换钮；替换框 Enter=替换当前并跳下一个、Ctrl+Enter=全部替换；
 * 计数 aria-live=polite；单次替换选区塌缩到写入文本末尾；全部替换光标保持替换前位置
 * （不在被替换区间时原位不动——探针 = CM6 选区快照 anchor/head 前后相等，另钉「光标先于
 * 首个命中」前提；基线在面板打开后取，契约说的是「替换前」）；0 命中时全部替换真 disabled；
 * 撤销组先点回正文再 Ctrl+Z（焦点在面板钮上时键位不达编辑器，属确定性路径选择）。
 *
 * 契约 v1.2（Lead 2026-11-14 一句话裁定，票尾存原文）：两枚 opt 开关 aria-label =
 * 「正则表达式」「全词匹配」（依 v1①书写序 nth 定位），aria-pressed 与五态走 CSS 不变。
 * v1.1④「原位在被替换区间内 → 落该区间末端」分支单列一条（替换组第 7 条，首个命中探针）。
 *
 * 已知缺口（不入本批绊线，登记在 README）：
 * - 令牌五态组（验收 5）：契约未冻逐元素令牌映射，等实现落地按实物补
 *   computed-style 普通钉，不预写绊线（假绊线会在删壳时扯皮）。
 *
 * fixture：tests/fixtures/markdown/find-replace.md，token 间零子串冲突，
 * 预期命中数 delta×4 / boldmark×1 / mc×1 / cellhit×1 / codehit×1 /
 * word 关3开1 / item-\d×3 / replaceme×1 / omegatoken×4（全部替换留用）。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  assertNoPageError,
  editorText,
  getEditorSelection,
  getMarkdown,
  loadMarkdown,
  openApp,
  toLf,
  type MdStudioTestBridgeSelection,
} from './bridge'

const FIXTURE = readFileSync(
  fileURLToPath(new URL('../fixtures/markdown/find-replace.md', import.meta.url)),
  'utf8',
)

const panel = (page: Page): Locator => page.locator('.md-find-panel')
const queryBox = (page: Page): Locator => page.locator('input.md-find-query')
const replaceBox = (page: Page): Locator => page.locator('input.md-find-replace')
const countText = (page: Page): Locator => page.locator('.md-find-count')
const hits = (page: Page): Locator => page.locator('.md-find-hit')
const currentHit = (page: Page): Locator => page.locator('.md-find-hit.md-find-current')
const replaceOneBtn = (page: Page): Locator => page.locator('button.md-find-replace-one')
const replaceAllBtn = (page: Page): Locator => page.locator('button.md-find-replace-all')

/**
 * Ctrl+F 开面板 + 输入检索词。绊线期面板不存在——第一条断言必须是 expect
 * （5s auto-retry 后抛错结束测试），不能让失败落在 fill 的 30s test timeout 上，
 * 否则 11 条绊线把全量 e2e 拖慢五分钟。
 */
async function openFind(page: Page, term: string): Promise<void> {
  await page.keyboard.press('ControlOrMeta+f')
  await expect(panel(page)).toBeVisible()
  await queryBox(page).fill(term)
}

/**
 * 光标移出首块（loadMarkdown 后光标在文档头，首块天然活动态，M0-22 踩坑先例）
 * 且视口停在文档中部——给「文档尾部命中滚入视口」的滚动断言留出目标在视口外的初始态
 * （Control+End 会把尾部滚进视口，毁掉滚动断言的区分度，故用中部点击）。
 */
async function caretToMiddle(page: Page): Promise<void> {
  await editorText(page).getByText('计数样本').click()
}

/** 命中元素完全在视口内（滚动定位可见判据；比 toBeVisible 严，防「在 DOM 但滚出视口」假绿）。 */
async function fullyInViewport(page: Page, loc: Locator): Promise<boolean> {
  const box = await loc.boundingBox()
  const vp = page.viewportSize()
  if (!box || !vp) return false
  return box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width && box.y + box.height <= vp.height
}

/**
 * CM6 选区快照（光标探针，契约 v1.1④；Lead 裁定 B 后改读状态层）。桥只读
 * `getSelection()` 返回 `state.selection.main` 的 anchor/head（归一化 doc 坐标，与 hit
 * 坐标同系）——面板持焦时编辑器失焦，DOM 选区不在编辑器内，状态层才是 v1.1④ 的
 * 测量对象。塌缩 = anchor === head；「写入文本末尾」「区间末端」按归一化 doc 的精确
 * 偏移断言（fixture 常量算出），不再比 DOM 文本前缀。基线一律在替换动作前取——
 * 契约④说的是「替换前位置」。
 */
async function caretProbe(page: Page): Promise<MdStudioTestBridgeSelection | null> {
  return getEditorSelection(page)
}

/**
 * 焦点钉（Lead 裁定 B，2026-11-14）：替换动作后面板持有焦点、不回焦编辑器——连续替换
 * （按 Enter/点按钮接着换下一个）的手感靠它。正面断言钉死，防后人改回回焦方案。
 * 适用边界：命中尚存、按钮可用时（如单次替换后仍 1/1）。0 命中时替换钮按契约自禁用不能
 * 聚焦，产品把焦点落回查找框（Lead 令 2026-11-14，Host `ae9cfc9`：Esc/Ctrl+F 操作流不断，
 * 仍是裁定 B 口径——焦点留面板、不回编辑器）——0 命中路径的正面钉在「原位在被替换区间内」条。
 */
async function expectFocusInPanel(page: Page): Promise<void> {
  const inPanel = await page.evaluate(
    () => document.activeElement?.closest('.md-find-panel') !== null,
  )
  expect(inPanel, '替换后焦点应留在面板（Lead 裁定 B：连续替换不回焦编辑器）').toBe(true)
}

test.describe('M1-3：查找/替换面板（契约 v1 已冻结）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await loadMarkdown(page, FIXTURE, 'find-replace.md')
    await caretToMiddle(page)
  })

  test('键盘路径 Ctrl+F/Esc：开面板、焦点落查找框、Esc 关、重开恢复', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+f')
    await expect(panel(page)).toBeVisible()
    await expect(panel(page)).toHaveAttribute('role', 'search')
    const onQuery = await page.evaluate(
      () => document.activeElement?.classList.contains('md-find-query') ?? false,
    )
    expect(onQuery, 'Ctrl+F 后焦点应已落在查找输入框（键盘路径第一落点）').toBe(true)
    await page.keyboard.press('Escape')
    await expect(panel(page)).not.toBeVisible()
    await page.keyboard.press('ControlOrMeta+f')
    await expect(panel(page)).toBeVisible()
  })

  test('键盘路径 Ctrl+H：开替换档，替换框可见且 aria-label 五态名字对上', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+h')
    await expect(panel(page)).toBeVisible()
    await expect(replaceBox(page)).toBeVisible()
    await expect(queryBox(page)).toHaveAttribute('aria-label', '查找')
    await expect(replaceBox(page)).toHaveAttribute('aria-label', '替换')
    await page.keyboard.press('Escape')
    await expect(panel(page)).not.toBeVisible()
  })

  test('面板聚焦态切档：Ctrl+H 切替换档（替换钮现、计数不变）、Ctrl+F 切回查找档（替换钮隐、焦点回查找框）', async ({
    page,
  }) => {
    // Host 修「只判一半」后的行为钉（Chief 令 2026-11-14）：面板 keydown 双向判 mode，
    // 防重构改回单方向；切档不改查询，计数文案恒不变
    await openFind(page, 'delta')
    await expect(countText(page)).toHaveText('1/4')
    await page.keyboard.press('ControlOrMeta+h') // 查找档（焦点在查找框）→ 替换档
    await expect(replaceBox(page)).toBeVisible()
    await expect(replaceOneBtn(page)).toBeVisible()
    await expect(countText(page)).toHaveText('1/4') // 计数文案不变
    await page.keyboard.press('ControlOrMeta+f') // 替换档 → 查找档
    await expect(replaceOneBtn(page)).toHaveCount(0) // 替换钮随之消失（v1.1①）
    await expect(replaceAllBtn(page)).toHaveCount(0)
    const onQuery = await page.evaluate(
      () => document.activeElement?.classList.contains('md-find-query') ?? false,
    )
    expect(onQuery, '切回查找档后焦点应回查找框').toBe(true)
    await expect(countText(page)).toHaveText('1/4')
  })

  test('查找上/下：Enter 下一个、Shift+Enter 上一个，计数 x/y 联动、当前命中唯一', async ({ page }) => {
    await openFind(page, 'delta')
    // 键入后当前命中落首个（x/y 1-based 的通行语义；光标停在中部段落、首个 delta
    // 就在光标后方——票面口径「活动块同样可搜，无特判」）
    await expect(countText(page)).toHaveText('1/4')
    await expect(hits(page)).toHaveCount(4) // 契约⑤：元素数恒等于分母
    await expect(currentHit(page)).toHaveCount(1) // 契约③：当前命中唯一
    await page.keyboard.press('Enter')
    await expect(countText(page)).toHaveText('2/4')
    await expect(currentHit(page)).toHaveCount(1)
    await page.keyboard.press('Enter')
    await expect(countText(page)).toHaveText('3/4')
    await page.keyboard.press('Shift+Enter')
    await expect(countText(page)).toHaveText('2/4')
  })

  test('全词开关：关 1/3 → 开 1/1，aria-pressed 翻转且命中数跟分母走', async ({ page }) => {
    await openFind(page, 'word')
    await expect(countText(page)).toHaveText('1/3') // word / wordly / sword，键入落首个
    await expect(hits(page)).toHaveCount(3)
    // 契约①书写序 regex/word → word 开关是第二枚；aria-label 依 v1.2 定名「全词匹配」
    const wordToggle = page.locator('button.md-find-opt').nth(1)
    await expect(wordToggle).toHaveAttribute('aria-label', '全词匹配') // v1.2
    await wordToggle.click()
    await expect(wordToggle).toHaveAttribute('aria-pressed', 'true')
    await expect(countText(page)).toHaveText('1/1')
    await expect(hits(page)).toHaveCount(1)
  })

  test('正则开关与非法正则：1/3 → 0/0 + .md-find-invalid，面板不关、页面无 pageerror', async ({
    page,
  }) => {
    // 先开面板再点开关：开关长在面板里，绊线期首败必须落在 expect(5s) 上，
    // 不能落在面板外元素的 click 30s 超时上（本文件头部的自耗守则）
    await page.keyboard.press('ControlOrMeta+f')
    await expect(panel(page)).toBeVisible()
    // 契约①书写序 regex/word → regex 是第一枚；aria-label 依 v1.2 定名「正则表达式」
    const regexToggle = page.locator('button.md-find-opt').first()
    await expect(regexToggle).toHaveAttribute('aria-label', '正则表达式') // v1.2
    await regexToggle.click()
    await expect(regexToggle).toHaveAttribute('aria-pressed', 'true')
    await queryBox(page).fill('item-\\d')
    await expect(countText(page)).toHaveText('1/3')
    await expect(hits(page)).toHaveCount(3)
    await queryBox(page).fill('item-[')
    await expect(countText(page)).toHaveText('0/0')
    await expect(hits(page)).toHaveCount(0) // 契约⑤在 0/0 侧同样成立
    await expect(panel(page)).toHaveClass(/md-find-invalid/)
    await expect(panel(page)).toBeVisible() // 面板不关不崩
    await assertNoPageError(page, '非法正则输入')
  })

  test('渲染判别（粗体）：按渲染文本命中，搜源码形态 0/0', async ({ page }) => {
    await openFind(page, 'boldmark')
    await expect(countText(page)).toHaveText('1/1')
    await expect(currentHit(page)).toHaveText('boldmark') // 渲染态，无 ** 星号
    await openFind(page, '**boldmark**') // 源码形态不可搜（所见即所搜判别）
    await expect(countText(page)).toHaveText('0/0')
    await expect(hits(page)).toHaveCount(0)
  })

  test('块内可达：表格 cell 命中落渲染投影内且滚动定位可见', async ({ page }) => {
    await openFind(page, 'cellhit')
    await expect(countText(page)).toHaveText('1/1')
    const inCell = await currentHit(page).evaluate((el) => el.closest('td') !== null)
    expect(inCell, '命中元素应落在表格 cell 的渲染投影内').toBe(true)
    expect(await fullyInViewport(page, currentHit(page)), '命中应滚动定位到视口内').toBe(true)
  })

  test('块内可达：代码块内容命中', async ({ page }) => {
    await openFind(page, 'codehit')
    await expect(countText(page)).toHaveText('1/1')
    // 编辑器内独立围栏代码块渲染为行容器 div.cm-line.cm-md-code-block，无 <pre>
    // （<pre><code> 是导出/预览管线形状，m0-37）——判据按实物选容器（Core 探针注记 1，
    // M1-3 票尾；本套 m0-40 :258 已钉同类名，双证）。
    const inCodeBlock = await currentHit(page).evaluate(
      (el) => el.closest('.cm-md-code-block') !== null,
    )
    expect(inCodeBlock, '命中元素应落在代码块渲染内').toBe(true)
  })

  test('块内可达：KaTeX 渲染文本命中、源码形态 0/0', async ({ page }) => {
    await openFind(page, 'mc')
    await expect(countText(page)).toHaveText('1/1')
    const inKatex = await currentHit(page).evaluate((el) => el.closest('.katex') !== null)
    expect(inKatex, '命中应落在 KaTeX 渲染容器内（.katex 依 M0-3 实物，契约未冻此类名）').toBe(true)
    await openFind(page, 'mc^2') // 源码形态不可搜
    await expect(countText(page)).toHaveText('0/0')
    await expect(hits(page)).toHaveCount(0)
  })

  test('滚动定位：文档尾部命中滚入视口（完全可见）', async ({ page }) => {
    await openFind(page, 'replaceme')
    await expect(countText(page)).toHaveText('1/1')
    expect(await fullyInViewport(page, currentHit(page)), '文档尾部命中应滚入视口').toBe(true)
  })

  test('面板五态（焦点）：控件 :focus-visible 出 2px 焦点圈', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+f')
    await expect(panel(page)).toBeVisible()
    // 真实 Tab 触发 :focus-visible 启发式（脚本 focus 不触发，M1-0 先例）；
    // CSSOM 辅证口径——像素级主证已由 M1-0 钉在全局规则上，这里钉面板控件也吃到规则
    await page.keyboard.press('Tab')
    const ringWidth = await page.evaluate(() => {
      const el = document.activeElement
      return el ? getComputedStyle(el).outlineWidth : ''
    })
    expect(ringWidth, '面板控件焦点圈应为 2px（--shell-focus-ring 全局规则）').toBe('2px')
  })
})

test.describe('M1-3：替换组（契约 v1.1 = Lead 2026-11-14 群内裁定五条）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await loadMarkdown(page, FIXTURE, 'find-replace.md')
    await caretToMiddle(page)
  })

  test('v1.1①③：替换档（Ctrl+H）才渲染两枚替换钮（文本/aria-label 逐字），查找档不渲染；计数 aria-live=polite', async ({
    page,
  }) => {
    await page.keyboard.press('ControlOrMeta+h')
    await expect(panel(page)).toBeVisible()
    await expect(countText(page)).toHaveAttribute('aria-live', 'polite') // v1.1③
    await expect(replaceOneBtn(page)).toHaveText('替换')
    await expect(replaceOneBtn(page)).toHaveAttribute('aria-label', '替换当前命中')
    await expect(replaceAllBtn(page)).toHaveText('全部替换')
    await expect(replaceAllBtn(page)).toHaveAttribute('aria-label', '全部替换')
    await page.keyboard.press('Escape')
    await expect(panel(page)).not.toBeVisible()
    await page.keyboard.press('ControlOrMeta+f')
    await expect(panel(page)).toBeVisible()
    await expect(replaceOneBtn(page)).toHaveCount(0) // 查找档不渲染替换钮（v1.1①）
    await expect(replaceAllBtn(page)).toHaveCount(0)
  })

  test('v1.1④⑤：单次替换——计数重算不归零（替换串含查询串仍 1/1），选区塌缩到写入文本末尾', async ({
    page,
  }) => {
    await page.keyboard.press('ControlOrMeta+h')
    await expect(panel(page)).toBeVisible()
    await queryBox(page).fill('replaceme')
    await expect(countText(page)).toHaveText('1/1')
    await replaceBox(page).fill('replaceme2') // 替换串仍含查询串 → 计数不许归零（v1.1⑤）
    await replaceOneBtn(page).click()
    await expectFocusInPanel(page) // 焦点钉（裁定 B）
    await expect(countText(page)).toHaveText('1/1')
    await expect(hits(page)).toHaveCount(1) // 契约⑤：两侧一致
    // v1.1④ 是状态层语义（裁定 B）：塌缩点 = 写入文本末尾（find.ts replaceOne 落
    // anchor = hit.from + replacement.length），按归一化 doc 精确偏移断言
    const end = toLf(FIXTURE).indexOf('replaceme') + 'replaceme2'.length
    const caret = await caretProbe(page)
    expect(caret, '替换后 CM6 选区应存在').not.toBeNull()
    expect(caret!.anchor, '塌缩点应=写入文本末尾').toBe(end)
    expect(caret!.head, '单次替换后选区塌缩（head=anchor）').toBe(end)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(FIXTURE).replace('replaceme', 'replaceme2'))
  })

  test('v1.1②：替换框 Enter=替换当前并跳下一个、Ctrl+Enter=全部替换', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+h')
    await expect(panel(page)).toBeVisible()
    await queryBox(page).fill('delta')
    await expect(countText(page)).toHaveText('1/4')
    await replaceBox(page).fill('D')
    await replaceBox(page).press('Enter') // 替换当前 + 跳下一个
    await expect(countText(page)).toHaveText('1/3')
    await expect.poll(() => getMarkdown(page)).toBe(toLf(FIXTURE).replace('delta', 'D'))
    await replaceBox(page).press('ControlOrMeta+Enter') // 全部替换
    await expect(countText(page)).toHaveText('0/0')
    await expect(hits(page)).toHaveCount(0)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(FIXTURE).replace(/delta/g, 'D'))
  })

  test('v1.1④：全部替换——光标保持替换前位置（原位不在被替换区间 → 快照原样），计数 0/0', async ({
    page,
  }) => {
    await page.keyboard.press('ControlOrMeta+h')
    await expect(panel(page)).toBeVisible()
    await queryBox(page).fill('omegatoken')
    await expect(countText(page)).toHaveText('1/4')
    await expect(hits(page)).toHaveCount(4) // 跨段落/加粗/表格/代码四类块
    const before = await caretProbe(page) // 光标停中部段落（beforeEach caretToMiddle）
    expect(before, '探针前提：编辑器选区应存在').not.toBeNull()
    // 前提钉（Chief 令，2026-11-14）：光标必须先于首个命中——fixture 四个 omegatoken 全在
    // 「计数样本」行之后，replaceAll 的 mapPos 才数值恒等；无此前提，「原样」断言会假通过
    // （偏移真变了也比对不出）。教训：DOM 探针期本条 before/after 恒等但零信息（空转绿）。
    expect(before!.anchor, '前提：光标先于首个命中区间').toBeLessThan(
      toLf(FIXTURE).indexOf('omegatoken'),
    )
    await replaceBox(page).fill('OMEGA')
    await replaceAllBtn(page).click()
    await expect(countText(page)).toHaveText('0/0')
    await expect(hits(page)).toHaveCount(0)
    const after = await caretProbe(page)
    expect(after, '光标应保持替换前位置').toEqual(before)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(FIXTURE).replace(/omegatoken/g, 'OMEGA'))
  })

  test('v1.1④：原位在被替换区间内——全部替换后落该区间末端（非末个命中）', async ({ page }) => {
    // 点进文档序首个命中（加粗样本的 token 元素——getByText 取最小含词元素，元素边界即
    // token，中心点击必落区间内）→ 该行翻活动态显源码，原位落在被替换区间内。
    // v1.1④：此时应落「该区间」（首个）末端，不是末个命中的末端。
    await editorText(page).getByText('omegatoken').first().click()
    // 基线在开面板前取（旧 DOM 探针期的自伤取点已随裁定 B 修正）：CM6 状态探针面板开合
    // 都能读，但「点进命中后、面板开之前」离替换动作最近、口径最干净——契约④「替换前」
    const before = await caretProbe(page)
    const first = toLf(FIXTURE).indexOf('omegatoken')
    expect(before, '探针前提：编辑器选区应存在').not.toBeNull()
    expect(before!.anchor, '前提：原位在首个命中区间内（严格内部）').toBeGreaterThan(first)
    expect(before!.anchor, '前提：原位在首个命中区间内（严格内部）').toBeLessThan(
      first + 'omegatoken'.length,
    )
    await page.keyboard.press('ControlOrMeta+h')
    await expect(panel(page)).toBeVisible()
    await queryBox(page).fill('omegatoken')
    await expect(countText(page)).toHaveText('1/4')
    await expect(hits(page)).toHaveCount(4) // 契约⑤：活动行源码态里的命中同样计入分母
    await replaceBox(page).fill('OMEGA')
    await replaceAllBtn(page).click()
    // 焦点钉（裁定 B + Lead 令 2026-11-14）：替换后焦点留面板不回编辑器。0 命中时替换钮按
    // 契约自禁用不能聚焦，产品把焦点落回查找框（Host `ae9cfc9`）——Esc/Ctrl+F 操作流不断。
    // 比旧「不回编辑器」红线更强更准：直接钉 activeElement 的正面身份。
    const onQueryInPanel = await page.evaluate(
      () =>
        document.activeElement?.classList.contains('md-find-query') === true &&
        document.activeElement?.closest('.md-find-panel') !== null,
    )
    expect(
      onQueryInPanel,
      '全部替换到 0 命中后焦点应落回面板内查找框（Lead 令 2026-11-14）',
    ).toBe(true)
    await expect(countText(page)).toHaveText('0/0')
    await expect(hits(page)).toHaveCount(0)
    const after = await caretProbe(page)
    // 落点判别（归一化 doc 坐标）：原位在首个区间内 → mapPos 映到写入文本末端 =
    // first + 'OMEGA'.length（find.ts replaceAll 落 changes.mapPos(anchor, 1)）。若错落
    // 末个命中（尾部裸 token 行）或按旧偏移硬留（落在 OMEGA 中间），断言翻红。
    expect(after, '替换后 CM6 选区应存在').not.toBeNull()
    expect(after!.anchor, '应落原位（首个）区间末端').toBe(first + 'OMEGA'.length)
    expect(after!.head, '替换后选区塌缩（head=anchor）').toBe(after!.anchor)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(FIXTURE).replace(/omegatoken/g, 'OMEGA'))
  })

  test('v1.1⑤：0 命中时全部替换真 disabled（disabled 五态的真实用例）', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+h')
    await expect(panel(page)).toBeVisible()
    await queryBox(page).fill('absenttoken')
    await expect(countText(page)).toHaveText('0/0')
    await expect(replaceAllBtn(page)).toBeDisabled()
  })

  test('v1.1④：撤销一次回滚一步（单次替换后 Ctrl+Z 还原原文）', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+h')
    await expect(panel(page)).toBeVisible()
    await queryBox(page).fill('replaceme')
    await expect(countText(page)).toHaveText('1/1')
    await replaceBox(page).fill('REPL')
    await replaceOneBtn(page).click()
    await expect(countText(page)).toHaveText('0/0') // REPL 不含查询串
    // 焦点回正文再撤销：面板钮持有焦点时 Ctrl+Z 不达编辑器——点回正文是确定性路径
    await editorText(page).getByText('计数样本').click()
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => getMarkdown(page)).toBe(toLf(FIXTURE))
  })
})
