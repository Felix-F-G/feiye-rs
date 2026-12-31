/**
 * M1-1 右键菜单基础档：e2e 两条——菜单模型按上下文三档分派 / 复制为 Markdown 切片。
 * 原第三条「表格 cell 命中回落通用档」随 M1-2 升格：cell 命中自 M1-2 起出表格档九项
 * （见下方 M1-2 describe），「回落通用档」收窄为无 cell/link/image 命中时的行为，
 * 由第一条的 generic 段看住。
 *
 * 为什么桥直读而不是 DOM 右键触发：浏览器 runtime 下 App 不建 MenuHost
 * （`rendererHost.popupMenu` 不存在），真实 contextmenu 监听根本不挂——这是票面
 * 诚实边界第 1 条的容器侧形态。桥能力（`getContextMenuAt` / `runContextMenuItemAt`，
 * 签名冻结在 `bridge.ts`）按坐标在渲染层内部走与真实路径**同一批产品函数**
 * （resolveMenuTargetAt → buildContextMenu → executeMenuItem），只读或执行、绝不弹菜单；
 * 真实弹出手感走用户 Windows 真机清单（票面验收第 7 条）。
 *
 * 口径（Lead 2026-11-14 群内裁定）：图片档只斩 `copyImage` 一项置灰
 * （Electron-only、禁用不伪装），其余三项有 url 即可用，通过记录型 stub 的
 * `hostCalls` 断言分派正确。置灰断言双面：模型面 `disabled: true` + 执行面
 * `executed: false / reason: 'disabled'` / `hostCalls` 空。
 *
 * 桥能力未挂时（Host 段 test-bridge.ts 未落地）整条 skip 带 M1-1 票号，
 * 落地后自动变真断言（M0-11 三态门同款）；翻 ready-for-human 前按 Chief 关票
 * 条件全量复跑核对 0 skipped。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  editorText,
  getContextMenuAt,
  getMarkdown,
  loadMarkdown,
  openApp,
  requireContextMenuBridge,
  runContextMenuItemAt,
  toLf,
  type MdStudioTestBridgeMenuSpec,
  type MdStudioTestBridgeMenuSubmenu,
} from './bridge'

/** 1×1 PNG（与 images.spec.ts 同款），保证 `img.md-image` 真渲染出盒子可取坐标。 */
const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

/** 三档上下文一页备齐：普通段落 / 链接 / 图片。短文档整篇落在视口内（CM6 虚拟化）。 */
const DOC = [
  '# 菜单样例',
  '',
  '普通段落文字。',
  '',
  '链接到 [示例站点](https://x.example) 看看。',
  '',
  `![示例图](${PNG_1PX})`,
  '',
].join('\n')

// m1-288 起「粘贴为纯文本」紧跟「粘贴」（产品 `clipboardItems` 三档共用同一组）。
const CLIPBOARD_GROUP = ['cut', 'copy', 'paste', 'edit.pastePlainText', 'selectAll', '---', 'copyAsMarkdown', 'copyAsHtml']

/** 三档模型逐项对照票面清单（'---' 即分隔线；子菜单只占位，内部另断）。 */
const GENERIC_IDS = ['undo', 'redo', '---', ...CLIPBOARD_GROUP, '---', 'format', 'paragraph', 'insert']
const LINK_IDS = ['openLink', 'copyLinkAddress', 'removeLink', '---', ...CLIPBOARD_GROUP]
const IMAGE_IDS = ['openImage', 'copyImagePath', 'copyImage', 'showImageInFolder', '---', ...CLIPBOARD_GROUP]

/** 子菜单内部序位（Core 增补笔后的格式/段落子菜单票面序）。 */
// 1.7 起格式组随票加行：m1-275 高亮（Ctrl-e）、m1-276 清除格式（Ctrl-Shift-\）。
// 段落组随票加行：m1-277 正文（m1-282 起 Ctrl-0，组内首项、标题 1–6 之前）。
const FORMAT_IDS = [
  'format.bold',
  'format.italic',
  'format.strike',
  'format.inlineCode',
  'format.underline',
  'format.highlight',
  'format.superscript',
  'format.subscript',
  'format.clear',
  'format.selectFormatText',
  'format.comment',
  // R7-6 2.1.1：正文档格式子菜单末尾挂「字体」子菜单（选区字体；表格档不挂）。
  'format.font',
]
const PARAGRAPH_IDS = [
  'block.body',
  'block.heading1',
  'block.heading2',
  'block.heading3',
  'block.heading4',
  'block.heading5',
  'block.heading6',
  '---',
  'block.bulletList',
  'block.orderedList',
  'block.taskList',
  'block.quote',
  'block.codeBlock',
]
/** 插入子菜单：#W342（`05e6d73b`）由「链接」一项扩成八项＋一条分隔线，与产品
 *  `context-menu.ts` insertMenu（names 八项、`items.slice(0,5)` 后插 separator）及单测
 *  `context-menu.test.ts`「插入子菜单：八项顺序与分隔线位置」逐位同序。 */
const INSERT_IDS = [
  'insert.table',
  'block.codeBlock',
  'block.quote',
  'format.link',
  'insert.image',
  'insert.thematicBreak',
  '---',
  'format.inlineMath',
  'insert.mathBlock',
  'insert.mermaid',
]

/** 模型顶层的 id 序列（分隔线记 '---'）。 */
function specIds(items: MdStudioTestBridgeMenuSpec[]): string[] {
  return items.map((spec) => (spec.kind === 'separator' ? '---' : spec.id))
}

/** 取顶层子菜单（kind 窄化 helper）。 */
function submenuOf(
  items: MdStudioTestBridgeMenuSpec[],
  id: string,
): MdStudioTestBridgeMenuSubmenu | null {
  const found = items.find((spec) => spec.kind === 'submenu' && spec.id === id)
  return found && found.kind === 'submenu' ? found : null
}

/** 取顶层单项（kind 窄化 helper）。 */
function itemOf(items: MdStudioTestBridgeMenuSpec[], id: string) {
  const found = items.find((spec) => spec.kind === 'item' && spec.id === id)
  return found && found.kind === 'item' ? found : null
}

/** 元素中心（viewport 坐标，即 clientX/clientY；config 里 dsf=1，设备像素不掺和）。 */
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox()
  expect(box, '目标元素有布局盒（未渲染/不可见时 boundingBox 为 null）').not.toBeNull()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
}

/** 读系统剪贴板（config 已授 clipboard-read；不用 execCommand 绕）。 */
function clipboardText(page: Page): Promise<string> {
  return page.evaluate(() => navigator.clipboard.readText())
}

test.describe('M1-1：右键菜单基础档（浏览器模式，桥直读产品判定链）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireContextMenuBridge(page)
  })

  test('菜单模型按上下文三档分派：通用 / 链接 / 图片（诚实边界只斩 copyImage）', async ({
    page,
  }) => {
    await loadMarkdown(page, DOC, 'menu-context.md')

    // —— 通用档：普通段落 → 完整通用菜单（撤销重做｜剪贴板组｜复制为 MD/HTML｜三个子菜单）
    const para = await centerOf(editorText(page).getByText('普通段落文字。'))
    const generic = await getContextMenuAt(page, para.x, para.y)
    expect(generic?.hit).toEqual({ tier: 'generic' })
    expect(specIds(generic?.items ?? [])).toEqual(GENERIC_IDS)
    expect(specIds(submenuOf(generic?.items ?? [], 'format')?.items ?? [])).toEqual(FORMAT_IDS)
    expect(specIds(submenuOf(generic?.items ?? [], 'paragraph')?.items ?? [])).toEqual(PARAGRAPH_IDS)
    expect(specIds(submenuOf(generic?.items ?? [], 'insert')?.items ?? [])).toEqual(INSERT_IDS)
    // 无默认键的项不显示 accelerator（键盘路径 = 菜单内方向键+Enter，票面键盘路径对照表）
    expect(itemOf(generic?.items ?? [], 'copyAsMarkdown')?.shortcut).toBeUndefined()
    expect(itemOf(generic?.items ?? [], 'undo')?.shortcut).toBe('Ctrl+Z')

    // —— 链接档：链接上下文 → 链接三动作 + 剪贴板组；url 是源码原文、区间可剥
    const linkLoc = page.locator('.cm-md-link[data-href="https://x.example"]')
    await expect(linkLoc).toBeVisible()
    const linkPos = await centerOf(linkLoc)
    const link = await getContextMenuAt(page, linkPos.x, linkPos.y)
    expect(link?.hit.tier).toBe('link')
    expect(link?.hit.url).toBe('https://x.example')
    expect(link?.hit.from).not.toBeNull()
    expect(link?.hit.removable).toBe(true)
    expect(specIds(link?.items ?? [])).toEqual(LINK_IDS)
    // 分派执行（记录型 stub）：打开链接 / 复制链接地址
    const open = await runContextMenuItemAt(page, linkPos.x, linkPos.y, 'openLink')
    expect(open).toEqual({
      executed: true,
      hostCalls: [{ method: 'openExternal', url: 'https://x.example' }],
    })
    const copyAddr = await runContextMenuItemAt(page, linkPos.x, linkPos.y, 'copyLinkAddress')
    expect(copyAddr?.executed).toBe(true)
    expect(copyAddr?.hostCalls).toEqual([{ method: 'copyText', text: 'https://x.example' }])
    await expect.poll(() => clipboardText(page)).toBe('https://x.example')

    // —— 图片档：四动作 + 剪贴板组；置灰只斩 copyImage（浏览器 runtime 无剪贴板图片通道）
    const imgLoc = page.locator('.cm-content img.md-image')
    await expect(imgLoc).toHaveCount(1)
    const imgPos = await centerOf(imgLoc)
    const image = await getContextMenuAt(page, imgPos.x, imgPos.y)
    expect(image?.hit.tier).toBe('image')
    expect(image?.hit.url).toBe(PNG_1PX)
    expect(specIds(image?.items ?? [])).toEqual(IMAGE_IDS)
    expect(itemOf(image?.items ?? [], 'copyImage')?.disabled).toBe(true)
    expect(itemOf(image?.items ?? [], 'openImage')?.disabled).toBe(false)
    expect(itemOf(image?.items ?? [], 'copyImagePath')?.disabled).toBe(false)
    expect(itemOf(image?.items ?? [], 'showImageInFolder')?.disabled).toBe(false)
    // 置灰不伪装：执行面也被拒——executed=false / reason='item-disabled' / 零 host 调用
    const denied = await runContextMenuItemAt(page, imgPos.x, imgPos.y, 'copyImage')
    expect(denied).toEqual({ executed: false, reason: 'item-disabled', hostCalls: [] })
    // 可用三项分派正确（stub 记录型；url 记源码原文，路径解析是 electron 适配层的事）
    const copyPath = await runContextMenuItemAt(page, imgPos.x, imgPos.y, 'copyImagePath')
    expect(copyPath?.executed).toBe(true)
    expect(copyPath?.hostCalls).toEqual([{ method: 'copyText', text: PNG_1PX }])
    const openImg = await runContextMenuItemAt(page, imgPos.x, imgPos.y, 'openImage')
    expect(openImg?.hostCalls).toEqual([{ method: 'openPath', path: PNG_1PX }])
    const showInFolder = await runContextMenuItemAt(page, imgPos.x, imgPos.y, 'showImageInFolder')
    expect(showInFolder?.hostCalls).toEqual([{ method: 'showItemInFolder', path: PNG_1PX }])
  })

  test('复制为 Markdown：剪贴板内容 = 选区源码切片原文', async ({ page }) => {
    await loadMarkdown(page, DOC, 'menu-copy-md.md')

    // 全选是「选区切片」的最确定形态：整篇源码就是切片，无 word 边界/标记包裹的歧义
    await editorText(page).click()
    await page.keyboard.press('ControlOrMeta+a')
    const center = await centerOf(editorText(page))
    const execAll = await runContextMenuItemAt(page, center.x, center.y, 'copyAsMarkdown')
    expect(execAll?.executed).toBe(true)
    expect(execAll?.hostCalls).toEqual([{ method: 'copyText', text: toLf(DOC) }])
    await expect.poll(() => clipboardText(page)).toBe(toLf(DOC))

    // 局部选区：整行普通段落（无标记行，可见字符 = 源码字符）——渲染选区映射回源码切片
    await editorText(page).getByText('普通段落文字。').click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    const execLine = await runContextMenuItemAt(page, center.x, center.y, 'copyAsMarkdown')
    expect(execLine?.executed).toBe(true)
    expect(execLine?.hostCalls).toEqual([{ method: 'copyText', text: '普通段落文字。' }])
    await expect.poll(() => clipboardText(page)).toBe('普通段落文字。')
  })

})

// ---------------------------------------------------------------------------
// M1-2 表格档（浏览器模式，桥直读产品判定链；实现 Core a135e05、桥类型 Host b32cfc2）
// ---------------------------------------------------------------------------

/** 手术样例：三列两体行 + 前置段落。无尾随空行——删表格的「连行收口」才有确定形状。 */
const TABLE_DOC = [
  '# 手术样例',
  '',
  '上面的段落。',
  '',
  '| 列一 | 列二 | 列三 |',
  '| --- | --- | --- |',
  '| a1 | b1 | c1 |',
  '| a2 | b2 | c2 |',
].join('\n')

/** 单列表格：删列置灰边界（columns <= 1）。带前置段落——loadMarkdown 后光标落在
 *  文档头 = 表格首行，表格即活动块渲染成源码（无 td；README「loadMarkdown 后光标
 *  在文档开头」踩坑记录同款），先点段落让表格脱离活动态。 */
const TABLE_1COL = ['前置段落。', '', '| 只列 |', '| --- |', '| x |'].join('\n')

/** 表格档九项 + 三条分组分隔线（插入 4｜删行删列 2｜对齐 3｜删表格 1），与 Core tableMenu 逐项对照。 */
const TABLE_IDS = [
  'format',
  '---',
  'tableInsertRowAbove',
  'tableInsertRowBelow',
  'tableInsertColumnLeft',
  'tableInsertColumnRight',
  '---',
  'tableDeleteRow',
  'tableDeleteColumn',
  '---',
  'tableAlignLeft',
  'tableAlignCenter',
  'tableAlignRight',
  '---',
  'tableDelete',
]

/** 体部 cell 定位（tbody 第 row 行第 col 列；tbody row 0 = 源码 row 2，分隔行不渲染）。 */
function bodyCell(page: Page, row: number, col: number): Locator {
  return page
    .locator('.cm-content table.md-table__grid tbody tr')
    .nth(row)
    .locator('td')
    .nth(col)
}

/** 表头 cell 定位（thead 只有一行）。 */
function headCell(page: Page, col: number): Locator {
  return page.locator('.cm-content table.md-table__grid thead th').nth(col)
}

/** 原生 selection 光标探针：所在行文本 / 行内偏移 / 行序（CM6 原生绘选，m0-40 先例）。
 *  活动块露源码（M0-35 口径），手术落光标进表格后表格是源码态——行文本即源码行，
 *  探针的 (lineText, offsetInLine) 足以钉死落点规则；lineIndex 用于在两条同文空行间辨位。 */
interface CaretProbe {
  lineText: string
  offsetInLine: number
  lineIndex: number
}

function caretProbe(page: Page): Promise<CaretProbe | null> {
  return page.evaluate(() => {
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null
    const range = sel.getRangeAt(0)
    const anchor = range.startContainer
    const el = anchor.nodeType === Node.ELEMENT_NODE ? (anchor as Element) : anchor.parentElement
    const line = el?.closest('.cm-line')
    if (!line) return null
    const pre = document.createRange()
    pre.selectNodeContents(line)
    pre.setEnd(anchor, range.startOffset)
    return {
      lineText: line.textContent ?? '',
      offsetInLine: pre.toString().length,
      lineIndex: Array.prototype.indexOf.call(document.querySelectorAll('.cm-line'), line),
    }
  })
}

/** 光标停进段落行首：编辑器拿焦点 + 表格脱离活动态渲染成 widget（td 才存在）。
 *  text/lineIndex 可参：TABLE_DOC 段落在行 2，TABLE_1COL 段落在行 0。 */
async function parkCursorInParagraph(page: Page, text = '上面的段落。', lineIndex = 2): Promise<void> {
  await editorText(page).getByText(text).click()
  await page.keyboard.press('Home')
  await expect
    .poll(() => caretProbe(page), '光标应停在段落行首（探针基线）')
    .toEqual({ lineText: text, offsetInLine: 0, lineIndex })
}

test.describe('M1-2：右键菜单表格档（浏览器模式，桥直读产品判定链）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireContextMenuBridge(page)
  })

  test('表格档菜单模型：cell 命中出九项四组，置灰边界表头删行/单列删列（置灰不伪装）', async ({
    page,
  }) => {
    await loadMarkdown(page, TABLE_DOC, 'menu-table.md')
    await parkCursorInParagraph(page)

    // —— 体部 cell a1（tbody row 0 → 源码 row 2，col 0）：九项全量、四组分隔
    const cell = bodyCell(page, 0, 0)
    await expect(cell).toBeVisible()
    const pos = await centerOf(cell)
    const model = await getContextMenuAt(page, pos.x, pos.y)
    // domHit 带真 td 元素，但过 evaluate 序列化缩水（Element 无可枚举字段）——只断 kind
    expect(model?.domHit?.kind).toBe('cell')
    expect(model?.hit).toMatchObject({ tier: 'table', row: 2, col: 0, columns: 3 })
    expect(typeof model?.hit.from).toBe('number')
    expect(typeof model?.hit.to).toBe('number')
    expect(specIds(model?.items ?? [])).toEqual(TABLE_IDS)
    for (const id of TABLE_IDS) {
      if (id === '---' || id === 'format') continue
      expect(itemOf(model?.items ?? [], id)?.disabled, `体部 cell 的 ${id} 应可用`).toBe(false)
    }

    // —— 置灰边界 1：表头 cell → 删行灰（row < 2），删列可用（三列）；置灰不伪装：执行面同样拒绝
    const th = headCell(page, 0)
    await expect(th).toBeVisible()
    const thPos = await centerOf(th)
    const headModel = await getContextMenuAt(page, thPos.x, thPos.y)
    expect(headModel?.hit).toMatchObject({ tier: 'table', row: 0, col: 0, columns: 3 })
    expect(itemOf(headModel?.items ?? [], 'tableDeleteRow')?.disabled).toBe(true)
    expect(itemOf(headModel?.items ?? [], 'tableDeleteColumn')?.disabled).toBe(false)
    const denied = await runContextMenuItemAt(page, thPos.x, thPos.y, 'tableDeleteRow')
    expect(denied).toEqual({ executed: false, reason: 'item-disabled', hostCalls: [] })

    // —— 置灰边界 2：单列表格 → 删列灰（columns <= 1），删行仍可用（有体行）
    await loadMarkdown(page, TABLE_1COL, 'menu-table-1col.md')
    await parkCursorInParagraph(page, '前置段落。', 0)
    const only = bodyCell(page, 0, 0)
    await expect(only).toBeVisible()
    const onlyPos = await centerOf(only)
    const onlyModel = await getContextMenuAt(page, onlyPos.x, onlyPos.y)
    expect(onlyModel?.hit).toMatchObject({ tier: 'table', row: 2, col: 0, columns: 1 })
    expect(itemOf(onlyModel?.items ?? [], 'tableDeleteColumn')?.disabled).toBe(true)
    expect(itemOf(onlyModel?.items ?? [], 'tableDeleteRow')?.disabled).toBe(false)
  })

  test('手术命令源码断言：六手术输出逐字 + 幂等对齐零改写 + 表格手术零 MenuHost 调用', async ({
    page,
  }) => {
    // 每刀前重载样例 + 光标停段落（表格渲染态），断言互不污染
    // ① 下插行（a1）：空行渲染 `|  |  |  |`，插在 a1 与 a2 之间
    await loadMarkdown(page, TABLE_DOC, 'surgery-insert-row.md')
    await parkCursorInParagraph(page)
    let pos = await centerOf(bodyCell(page, 0, 0))
    expect(await runContextMenuItemAt(page, pos.x, pos.y, 'tableInsertRowBelow')).toEqual({
      executed: true,
      hostCalls: [],
    })
    await expect
      .poll(() => getMarkdown(page))
      .toBe(
        [
          '# 手术样例',
          '',
          '上面的段落。',
          '',
          '| 列一 | 列二 | 列三 |',
          '| --- | --- | --- |',
          '| a1 | b1 | c1 |',
          '|  |  |  |',
          '| a2 | b2 | c2 |',
        ].join('\n'),
      )

    // ② 左插列（b2）：每行新插空 cell、分隔行插 `---`；旧 cell 原文逐字保留
    await loadMarkdown(page, TABLE_DOC, 'surgery-insert-col.md')
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 1, 1))
    expect(await runContextMenuItemAt(page, pos.x, pos.y, 'tableInsertColumnLeft')).toEqual({
      executed: true,
      hostCalls: [],
    })
    await expect
      .poll(() => getMarkdown(page))
      .toBe(
        [
          '# 手术样例',
          '',
          '上面的段落。',
          '',
          '| 列一 |  | 列二 | 列三 |',
          '| --- | --- | --- | --- |',
          '| a1 |  | b1 | c1 |',
          '| a2 |  | b2 | c2 |',
        ].join('\n'),
      )

    // ③ 删行（a1）：整行移除，其余行列逐字不变
    await loadMarkdown(page, TABLE_DOC, 'surgery-delete-row.md')
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 0, 0))
    expect(await runContextMenuItemAt(page, pos.x, pos.y, 'tableDeleteRow')).toEqual({
      executed: true,
      hostCalls: [],
    })
    await expect
      .poll(() => getMarkdown(page))
      .toBe(
        [
          '# 手术样例',
          '',
          '上面的段落。',
          '',
          '| 列一 | 列二 | 列三 |',
          '| --- | --- | --- |',
          '| a2 | b2 | c2 |',
        ].join('\n'),
      )

    // ④ 删列（b1）：每行各少一列，分隔行 `---` 不改写成对齐标记
    await loadMarkdown(page, TABLE_DOC, 'surgery-delete-col.md')
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 0, 1))
    expect(await runContextMenuItemAt(page, pos.x, pos.y, 'tableDeleteColumn')).toEqual({
      executed: true,
      hostCalls: [],
    })
    await expect
      .poll(() => getMarkdown(page))
      .toBe(
        [
          '# 手术样例',
          '',
          '上面的段落。',
          '',
          '| 列一 | 列三 |',
          '| --- | --- |',
          '| a1 | c1 |',
          '| a2 | c2 |',
        ].join('\n'),
      )

    // ⑤ 对齐（b1 居中 + c2 右对齐）：只写回分隔行对应 cell，其余行列逐字不变
    await loadMarkdown(page, TABLE_DOC, 'surgery-align.md')
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 0, 1))
    expect(await runContextMenuItemAt(page, pos.x, pos.y, 'tableAlignCenter')).toEqual({
      executed: true,
      hostCalls: [],
    })
    pos = await centerOf(bodyCell(page, 1, 2))
    expect(await runContextMenuItemAt(page, pos.x, pos.y, 'tableAlignRight')).toEqual({
      executed: true,
      hostCalls: [],
    })
    await expect
      .poll(() => getMarkdown(page))
      .toBe(
        [
          '# 手术样例',
          '',
          '上面的段落。',
          '',
          '| 列一 | 列二 | 列三 |',
          '| --- | :---: | ---: |',
          '| a1 | b1 | c1 |',
          '| a2 | b2 | c2 |',
        ].join('\n'),
      )

    // ⑥ 幂等对齐：已是目标对齐再执行，executed 照报 true 但零改写
    const before = await getMarkdown(page)
    pos = await centerOf(bodyCell(page, 0, 1))
    expect(await runContextMenuItemAt(page, pos.x, pos.y, 'tableAlignCenter')).toEqual({
      executed: true,
      hostCalls: [],
    })
    expect(await getMarkdown(page)).toBe(before)

    // ⑦ 删表格（Chief 2026-11-14 定论口径 + 粘连语义裁定）：删掉表格自身的行
    // （含各行终止符）后吞掉紧邻的一行空行——优先吞表格**后面**的空行；表格在
    // 文档末尾（后面没有空行）则吞**前面**的空行。目标态：段落之间恰好留一行
    // 空行、文末不悬空行。定论的「表后紧跟正文行不吞」经 QA 双探针（remark +
    // lezer）修正：无空行时该行在 GFM 语义下并入表格成单 cell 行，该分支在解析
    // 器层面不可达（并档到文末吞前）；Chief 同日裁定接受 GFM 现状——不做渲染
    // 特判、删表连删粘连行，输入侧辅助排 Wave 2 backlog。实现或裁定再翻转则
    // 本组断言随之修改（Core 修复 hash 见票尾/登记清单）。
    // ⑦-a 表格后有空行 → 吞后面的空行，两段正文间恰好留一行空行
    await loadMarkdown(page, TABLE_DOC + '\n\n后面的段落。', 'surgery-del-table-blank.md')
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 0, 0))
    expect(await runContextMenuItemAt(page, pos.x, pos.y, 'tableDelete')).toEqual({
      executed: true,
      hostCalls: [],
    })
    await expect
      .poll(() => getMarkdown(page))
      .toBe(['# 手术样例', '', '上面的段落。', '', '后面的段落。'].join('\n'))

    // ⑦-b 表后紧跟正文行（无空行）：GFM 粘连语义——QA 双探针实测 remark 与 lezer 一致，
    // 无空行时该行并入表格成单 cell 行（表格只在空行处断开），定论口径的「紧跟正文不吞」
    // 在解析器语义下不可达，并档到 ⑦-c：删表连粘连行一起移除、吞表前空行。
    // Chief 2026-11-14 裁定：接受 GFM 现状（不特判渲染、删表连删粘连行），断言定稿。
    await loadMarkdown(page, TABLE_DOC + '\n紧跟正文。', 'surgery-del-table-text.md')
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 0, 0))
    expect(await runContextMenuItemAt(page, pos.x, pos.y, 'tableDelete')).toEqual({
      executed: true,
      hostCalls: [],
    })
    await expect
      .poll(() => getMarkdown(page))
      .toBe(['# 手术样例', '', '上面的段落。', ''].join('\n'))

    // ⑦-c 表格在文档末尾（后面没有空行）→ 吞前面的空行，文末不悬空行
    await loadMarkdown(page, TABLE_DOC, 'surgery-delete-table.md')
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 0, 0))
    expect(await runContextMenuItemAt(page, pos.x, pos.y, 'tableDelete')).toEqual({
      executed: true,
      hostCalls: [],
    })
    await expect
      .poll(() => getMarkdown(page))
      .toBe(['# 手术样例', '', '上面的段落。', ''].join('\n'))
  })

  test('光标回落：四条落点规则逐条 + 删末列取前一列 + 对齐光标不动 + 连续插行不重新定位', async ({
    page,
  }) => {
    // ① 插行 → 新 cell 文本起点（col 0 → `| ` 之后，行内偏移 2；新空行 = 源码行 3）
    await loadMarkdown(page, TABLE_DOC, 'focus-insert-row.md')
    await parkCursorInParagraph(page)
    let pos = await centerOf(bodyCell(page, 0, 0))
    await runContextMenuItemAt(page, pos.x, pos.y, 'tableInsertRowBelow')
    await expect
      .poll(() => caretProbe(page), '插行光标应落新行首个 cell 文本起点')
      .toEqual({ lineText: '|  |  |  |', offsetInLine: 2, lineIndex: 7 })

    // ② 插列 → 新 cell 文本起点（b2 左插列，a2 行内偏移 7 = 新空 cell 内容位）
    await loadMarkdown(page, TABLE_DOC, 'focus-insert-col.md')
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 1, 1))
    await runContextMenuItemAt(page, pos.x, pos.y, 'tableInsertColumnLeft')
    await expect
      .poll(() => caretProbe(page), '插列光标应落新列 cell 文本起点')
      .toEqual({ lineText: '| a2 |  | b2 | c2 |', offsetInLine: 7, lineIndex: 7 })

    // ③ 删行 → 原行起始夹到剩余范围（被删行位置 = 上移后的 a2 行行首，偏移 0）
    await loadMarkdown(page, TABLE_DOC, 'focus-delete-row.md')
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 0, 0))
    await runContextMenuItemAt(page, pos.x, pos.y, 'tableDeleteRow')
    await expect
      .poll(() => caretProbe(page), '删行光标应夹回原行起始')
      .toEqual({ lineText: '| a2 | b2 | c2 |', offsetInLine: 0, lineIndex: 6 })

    // ④ 删列 → 同行下一列（删 b1 → 光标落 c1 起点）
    await loadMarkdown(page, TABLE_DOC, 'focus-delete-col.md')
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 0, 1))
    await runContextMenuItemAt(page, pos.x, pos.y, 'tableDeleteColumn')
    await expect
      .poll(() => caretProbe(page), '删列光标应落同行下一列')
      .toEqual({ lineText: '| a1 | c1 |', offsetInLine: 7, lineIndex: 6 })

    // ⑤ 删末列 → 取前一列（删 c1 → 光标落 b1 起点）
    await loadMarkdown(page, TABLE_DOC, 'focus-delete-col-last.md')
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 0, 2))
    await runContextMenuItemAt(page, pos.x, pos.y, 'tableDeleteColumn')
    await expect
      .poll(() => caretProbe(page), '删末列光标应落前一列')
      .toEqual({ lineText: '| a1 | b1 |', offsetInLine: 7, lineIndex: 6 })

    // ⑥ 对齐改写 → 光标不动：对齐前停段落行首，对齐后探针逐字全等
    await loadMarkdown(page, TABLE_DOC, 'focus-align.md')
    await parkCursorInParagraph(page)
    const base = await caretProbe(page)
    expect(base, '对齐前基线：段落行首').toEqual({ lineText: '上面的段落。', offsetInLine: 0, lineIndex: 2 })
    pos = await centerOf(bodyCell(page, 0, 1))
    expect(await runContextMenuItemAt(page, pos.x, pos.y, 'tableAlignCenter')).toEqual({
      executed: true,
      hostCalls: [],
    })
    await expect.poll(() => caretProbe(page), '对齐不改光标').toEqual(base!)
    await expect
      .poll(() => getMarkdown(page))
      .toBe(
        [
          '# 手术样例',
          '',
          '上面的段落。',
          '',
          '| 列一 | 列二 | 列三 |',
          '| --- | :---: | --- |',
          '| a1 | b1 | c1 |',
          '| a2 | b2 | c2 |',
        ].join('\n'),
      )

    // ⑦ 连续插行：上一刀落点即下一刀命中点。手术落光标进表格后表格翻活动源码态
    // （M0-35 口径，td 消失）——两刀之间先点段落让表格重新渲染，再右键**上一刀
    // 落进的那个 cell**（新空行 col 0），不另找位置；「表格保持渲染可连续右键」
    // 的手感属真机清单核对项（票面验收「连续插行手感」）。
    await loadMarkdown(page, TABLE_DOC, 'focus-continuous.md')
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 0, 0))
    await runContextMenuItemAt(page, pos.x, pos.y, 'tableInsertRowBelow')
    await expect
      .poll(() => caretProbe(page), '第一刀：光标落新空行 cell 起点')
      .toEqual({ lineText: '|  |  |  |', offsetInLine: 2, lineIndex: 7 })
    await parkCursorInParagraph(page)
    pos = await centerOf(bodyCell(page, 1, 0))
    await runContextMenuItemAt(page, pos.x, pos.y, 'tableInsertRowBelow')
    await expect
      .poll(() => caretProbe(page), '第二刀：光标落第一刀落点之下的新行')
      .toEqual({ lineText: '|  |  |  |', offsetInLine: 2, lineIndex: 8 })
    await expect
      .poll(() => getMarkdown(page))
      .toBe(
        [
          '# 手术样例',
          '',
          '上面的段落。',
          '',
          '| 列一 | 列二 | 列三 |',
          '| --- | --- | --- |',
          '| a1 | b1 | c1 |',
          '|  |  |  |',
          '|  |  |  |',
          '| a2 | b2 | c2 |',
        ].join('\n'),
      )
  })
})
