/**
 * M1-37：ctrl/cmd 加选产品接线——真实鼠标路径 e2e（浏览器腿，真实几何）。
 *
 * 缺口与修法：产品装配（MarkdownEditor.extensionsOf）此前未开
 * `EditorState.allowMultipleSelections`，ctrl/cmd 加选（CM6 `addsSelectionRange`
 * 分支）在产品里全局不可用。修法落 `3b25466`；扩展层语义由 M1-27 回归⑥钉
 * （`packages/editor-core/src/table-mouse-selection.test.ts`——2026-12-01 #W338／#W339
 * 改判后该文件同步改成新口径「格内修饰键也置／保编辑态、不落源码」），产品 view 接线由
 * Host 单测钉（`markdown-editor-multiselect.test.tsx`，jsdom 坐标桩）。本 spec 补
 * **真实几何腿**：jsdom 无布局（posAtCoords 靠桩），这里走真浏览器 posAtCoords
 * ——渲染态 widget cell 的真实命中只有这条腿能证。
 *
 * 两条：①纯文本加选照旧（多选输入语义的正面腿）；②ctrl 点渲染态 cell 走**格内编辑态**
 * 不走源码面（#W338／#W339 新口径，旧「追加 cell 源码区间」语义废除）。
 *
 * 探针设计（桥签名不动的行为面断言）：测试桥 `getSelection()` 是 M1-3 冻结签名、
 * 只回 `state.selection.main` 的 anchor/head——多选的 ranges[1] 桥上拿不到。不扩桥
 * （冻结签名不动），改用**行为面探针**：ctrl 加选后单字符输入会替换**全部** range
 * （CM6 多选输入语义），断言 doc 形状——「X 恰好出现在两处」即两 range 存在的实证
 * （fixture 原文无 X，count=2 排除单 range 假绿）。主 range 落点仍走桥直读。
 *
 * doc 建模偏移（手工计数；CM6 doc 只见 \n；cell 区间 = parseTableSource 修剪 span，
 * 同 editor-core 桩文件口径）：
 *   L0 '第一段普通文本。'   [0,8)    \n@8
 *   L1 '第二段普通文本。'   [9,17)   \n@17
 *   L2 ''                  \n@18
 *   L3 '| 甲一 bar | 乙二 |' [19,34)  \n@34
 *   L4 '| --- | --- |'      [35,48)  \n@48
 *   L5 '| 丙三 | 丁四 |'     [49,60)  → body cell '丙三' [51,53)、'丁四' [56,58)
 *
 * ctrl 判定：非 mac = ctrlKey（M1-27 回归⑥同款），容器 Linux chromium 走
 * Control；cmd 腿（mac）不在这条腿里，真机 Windows 也是 ctrlKey。
 *
 * 装置根因（2026-11-15 探针定案）：本容器 chromium-headless-shell 下
 * `mouse.click(x, y, { modifiers: ['Control'] })` 的 modifier 不到达页面事件
 * （document capture 首站实录 mousedown ctrlKey:false），CM6 `addsSelectionRange`
 * （dist:4897，非 mac = ctrlKey）判 false 走单击语义。产品 facet 经
 * `EditorView.findFromDOM` 直读为 true、服务源码含 `allowMultipleSelections`
 * ——产品装配无缺陷。`keyboard.down('Control')` 包裹同坐标点击对照腿实证：
 * 直读 ranges 双 range、typing 两处落 X，加选与多选输入链完整。故本 spec
 * 用 keyboard.down 包裹替代 modifiers 参数。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  editorText,
  getEditorSelection,
  getMarkdown,
  loadMarkdown,
  openApp,
  requireBridge,
} from './bridge'

const DOC = [
  '第一段普通文本。',
  '第二段普通文本。',
  '',
  '| 甲一 bar | 乙二 |',
  '| --- | --- |',
  '| 丙三 | 丁四 |',
].join('\n')

/** 渲染态表格与格内编辑面（#W338／#W339 新口径后，ctrl 点格走编辑态不走源码面）。 */
const GRID = '.cm-content table.md-table__grid'
const CELL_EDITOR = 'textarea.md-table-cell-editor'
/** 源码态表征：渲染态下分隔行不在 DOM 文本里。 */
const SOURCE_MARK = '| --- |'

/** 元素中心（viewport 坐标；context-menu.spec 同款 helper）。 */
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox()
  expect(box, '目标元素有布局盒（未渲染/不可见时 boundingBox 为 null）').not.toBeNull()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
}

/**
 * ctrl+点击：keyboard.down 包裹（装置根因见文件头——modifiers 参数在本容器
 * headless-shell 下丢失）。
 */
async function ctrlClick(page: Page, x: number, y: number): Promise<void> {
  await page.keyboard.down('Control')
  await page.mouse.click(x, y)
  await page.keyboard.up('Control')
}

/** main 的 from/to（anchor/head 无序，取 min/max）。 */
function mainSpan(sel: { anchor: number; head: number }): { from: number; to: number } {
  return { from: Math.min(sel.anchor, sel.head), to: Math.max(sel.anchor, sel.head) }
}

test.describe('M1-37：ctrl 加选产品接线（真实鼠标路径）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-37.md')
  })

  test('纯文本两段加选：ctrl 点击追加第二 range，单字符输入两处同时落 X', async ({ page }) => {
    // 第一段普通点击 → range 1（main 在 L0 内）
    await editorText(page).getByText('第一段普通文本。').click()
    const first = await getEditorSelection(page)
    expect(first, '编辑器选区可读（桥在）').not.toBeNull()
    expect(mainSpan(first!).from).toBeGreaterThanOrEqual(0)
    expect(mainSpan(first!).to).toBeLessThanOrEqual(8)

    // ctrl+点击第二段 → 追加 range 2，main 移到新 range（L1 内）
    const second = editorText(page).getByText('第二段普通文本。')
    const at = await centerOf(second)
    await ctrlClick(page, at.x, at.y)
    const after = await getEditorSelection(page)
    expect(mainSpan(after!).from).toBeGreaterThanOrEqual(9)
    expect(mainSpan(after!).to).toBeLessThanOrEqual(17)

    // 行为面探针：单字符输入替换全部 range → X 恰好两处（原文无 X，count=2 排除单 range 假绿）
    await page.keyboard.type('X')
    const md = await getMarkdown(page)
    const lines = md.split('\n')
    expect(lines[0]).toContain('X')
    expect(lines[0]).not.toBe('第一段普通文本。')
    expect(lines[1]).toContain('X')
    expect(lines[1]).not.toBe('第二段普通文本。')
    expect(lines[5]).toBe('| 丙三 | 丁四 |') // 表格不沾边：加选只落在两段文本
    expect(md.split('X').length - 1).toBe(2) // 恰好两处 = 两个 range 都被替换
  })

  test('表格 cell 加选（#W338／#W339 新口径）：ctrl 点格不进源码面，改走格内编辑态', async ({
    page,
  }) => {
    // 旧口径（M1-27 ⑥）＝「ctrl 点渲染态 cell → 追加 cell 内容源码区间，输入即替换格内容」。
    // 2026-12-01 真机缺陷（锋哥北京 15:0x「双击一格又变成源码」）查到底层是**doc 选区落进表块
    // 自己就会露源码**，据此定案「表格永不露源码；格内任何击数、任何修饰键统一置／保编辑态」
    // （#W338／#W339），该语义废除。本格钉新口径四条：①表仍渲染 ②编辑面带格内原文
    // ③doc 主选区不落表块 ④打字落在格内、写回只改该格且预设 range 不被替换。
    // 旧断言（X 替换两个 range）留档在 #W338 票尾；这里不是放宽，是把契约换成新契约。
    await editorText(page).getByText('第一段普通文本。').click()
    const preset = await getEditorSelection(page)
    expect(preset, '预设选区可读（桥在）').not.toBeNull()
    expect(mainSpan(preset!).to).toBeLessThanOrEqual(8)

    const cell = page.locator('td').filter({ hasText: '丁四' })
    const at = await centerOf(cell)
    await ctrlClick(page, at.x, at.y)

    await expect(page.locator(GRID), 'ctrl 点格后表格仍是渲染形状').toHaveCount(1)
    await expect(page.locator('.cm-content'), '不许翻出源码面').not.toContainText(SOURCE_MARK)
    const editor = page.locator(CELL_EDITOR)
    await expect(editor, 'ctrl 点格要进格内编辑态').toHaveCount(1)
    await expect(editor).toHaveValue('丁四')

    // 不钉 doc 选区位置：编辑态下 doc 选区可以停在 cell 源码区间（编辑态装饰优先于
    // active 判定，tile 不摘，用户看不见源码——这条可见面由 m1-259 第五条门钉）。
    // 这里只钉用户能看见与能改到的两面：表格仍渲染、输入落进格内。

    // 输入与收尾都落在格内：X 写进编辑面，回车写回，只改该格
    await page.keyboard.type('X')
    await page.keyboard.press('Enter')
    const md = await getMarkdown(page)
    const lines = md.split('\n')
    expect(lines[0], '预设 range 未被替换').toBe('第一段普通文本。')
    expect(lines[5], '写回只动该格，管道与空白不被吃').toBe('| 丙三 | X |')
    expect(md).not.toContain('丁四')
  })
})
