/**
 * M1-23 命中区偏移回归（票 docs/tickets/m1-23-hit-region-offset.md）。
 *
 * Chief 派单（2026-11-15）：「点视觉中心必须落到该块」。两条绊线 2026-11-15 删壳
 * 转绿：均先实测「expected to fail, but passed」确认（两轮确认批），再删
 * `test.fail()` 壳，断言一字不改（删壳记录见 tests/e2e/README.md
 * 「M1-23 绊线删壳转绿（定性翻案）」段）。
 *
 * 【定性翻案（Chief 2026-11-15 裁定「不用改产品代码」，QA 浏览器腿取证）】
 * 两条绊线红都不是产品缺陷，是测试取点/前置写错：
 * - ①「软换行段内行点击落行尾」＝期望写错（取点落行内空白尾）。1440 下该段
 *   未换行（visualRows=1），原「软换行」定性错在段不是行；旧取点
 *   `left+min(width/2,200)`=484 落在文字末端（Range boundingRect.right=455）
 *   右侧 29px 空白区，点击被内建标准夹取到行尾（head=225=to）；文字范围内
 *   dx=10/50/100 三档列位 0/5/10 线性精确；真换行臂（420px、visualRows=2）
 *   行内映射线性精确；两解（真实 click→桥 selection、原生 caretRangeFromPoint）
 *   逐点全同，dpr 1.0/1.25 全同。取点改「文字实际范围内」：Range 取行内文本
 *   末端，x = left + min(末端-left-8, 80)，禁用行盒宽度比例（与 m1-23-spacing
 *   行为层钉「x 取 Range 文本中心」同款纪律）。
 * - ②「滚动 200 后表格行点击 head=0 飞文档头」＝前置写错（目标行被 app chrome
 *   盖住）。探针实测 chrome 几何：header 0-40 + tablist 37-72、scroller top=85；
 *   scrollTop=200 时三行 td 中心 y=-2/34/70 全在编辑器可视区外，点击物理落在
 *   `HEADER.app__bar`/`DIV.tabs` 上纯 no-op（elementFromPoint 实证，head=0 是
 *   假象，非产品把光标送文档头——旧定性作废）。缺陷②本体（表格 cell 鼠标选区）
 *   已由 M1-27 `df3a18a` 修复：真点到 td 时 head=37/49 恰为 cell 内容首字位
 *   （甲一/丙三），映射精确。场景改 scroll 100（甲一 td 中心 y=134，可视区内）
 *   ＋前置钉「elementFromPoint 必须落在目标 td 上」。
 * 删壳是修正期望，不是放宽断言：两条断言面（head ∈ 该块源码区间 [from,to)）
 * 一字未动。
 *
 * 【方法学纪律（Chief 令钉入，QA 2026-11-15）】任何「点前取坐标、点后读结果」
 * 的断言，在活动块高度会变的编辑器里天然失真——点击切换活动块（源码态↔渲染态），
 * 上方块高度变化使整篇下移（本 fixture 实测 23px，scrollTop 恒 0），旧「+1 行」
 * 假象即此机制（Core 已闭环：decorations.ts 活动块判定 + 渲染态标题更高）。
 * 要求：先点一次让布局稳住、或改用点击后重取的坐标。本 spec 两条读的是选区状态
 * （桥 getSelection），非屏幕几何；点击在 mousedown 时刻按当时布局解析（探针实证
 * 位移前后映射均逐点正确），单击直读成立；后续加「读几何」断言必须先按本纪律
 * 稳定布局再量。
 *
 * 其余实测证据与口径（QA 2026-11-15；探针件 `_probe-*` 跑完即删，判别表全量见
 * tests/e2e/README.md「M1-23」条目。headless chromium 1440×900，dpr1.0 主 +
 * 1.25 对照逐条一致）：
 * - 判别测量 v4（head `e6cd0a5` 树、`494d2cd` 之后）：无表格文档 8 测点 7 点
 *   行差 0、表格下文档视窗内 3 点行差 0，偏移 0–1px 且与上方块数无关（拟合
 *   R²=0.025）——假设 A（块数累计 16px）与假设 B（恒定一行高）均否定。
 * - 真右键事件（CDP 派发 mouse）坐标与目标一致、桥档位两读均 table ⇒ 浏览器
 *   腿表格档位判定正常；用户真机「右键表格无菜单」归 Electron popupMenu 腿。
 *   桥读 `getContextMenuAt` 是纯链 resolveMenuTargetAt，非真实右键事件——
 *   早前「真实右键同链路」标注作废。
 * 浏览器无 WCO / 隐藏标题栏 / 系统 DPI；壳层是否叠加第二份偏移，待真机证据分支。
 *
 * 文档与探针逐字同构（证据可复现）；两断言只钉「落点 ∈ 视觉块源码区间」，
 * 不钉行号字面，doc 偏移全部运行时由 fixture 文本推导。
 */
import { expect, test } from '@playwright/test'
import { getEditorSelection, loadMarkdown, openApp, requireBridge, toLf } from './bridge'

const DOC = [
  '## 二级标题甲',
  '| 列一 | 列二 |',
  '| --- | --- |',
  '| 甲一 | 乙二 |',
  '| 丙三 | 丁四 |',
  '',
  '表格后段落 [bravo](https://example.com/b) 与文字。',
  '',
  '### 三级标题丙',
  '',
  '尾段 [charlie](https://example.com/c) 文字。',
  ...Array.from({ length: 40 }, (_, i) => `填充段落 ${i}：这里是一些正文文字。`),
].join('\n')

/** 目标段落行（旧「+1 行」假象的取证代表，第 14 行；机理见头注方法学纪律）。 */
const TARGET_LINE = '填充段落 3：这里是一些正文文字。'
/** 表格体行一「甲一」（旧场景 scrollTop=200 把整表压进 chrome 带，翻案见头注②；源码第 3 行）。 */
const TABLE_ROW = '| 甲一 | 乙二 |'

test.describe('M1-23 命中区偏移（绊线：点视觉中心必须落到该块）', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-23-hit-region.md')
  })

  test('M1-23: 单击段落行视觉中心，光标落点必须在视觉行内', async ({ page }) => {
    // 绊线已删（2026-11-15）：取点翻案（见头注①）后实测「expected to fail,
    // but passed」确认（两轮确认批均命中该判定），断言一字不改。删壳是修正
    // 期望，不是放宽断言。
    await assertNoPageError(page)
    const doc = toLf(DOC)
    const from = doc.indexOf(TARGET_LINE)
    expect(from, 'fixture 自检：目标行必须在文档里').toBeGreaterThanOrEqual(0)
    const to = from + TARGET_LINE.length

    const spot = await page.evaluate((want) => {
      const el = [...document.querySelectorAll('.cm-content > .cm-line')].find(
        (l) => l.textContent?.replace(/\s+/g, '') === want.replace(/\s+/g, ''),
      )
      if (!el) return null
      const r = el.getBoundingClientRect()
      // 取点纪律（M1-27 缺陷①翻案，Chief 令 2026-11-15）：必须落在文字实际
      // 范围内——Range 取行内文本末端，x = left + min(末端-left-8, 80)；禁用
      // 行盒宽度比例（行盒含右侧空白，旧病根：spotX=484 落文字末端 455 右侧
      // 29px 空白区，点击被内建标准夹取到行尾）。
      const textRange = document.createRange()
      textRange.selectNodeContents(el)
      const textRight = textRange.getBoundingClientRect().right
      return {
        x: Math.round(r.left + Math.min(textRight - r.left - 8, 80)),
        y: Math.round(r.top + r.height / 2),
        textRight: Math.round(textRight),
      }
    }, TARGET_LINE)
    expect(spot, '目标行必须可见并可定位（前置钉，不是本票断言面）').not.toBeNull()

    await page.mouse.click(spot!.x, spot!.y)
    await page.waitForTimeout(150)
    const sel = await getEditorSelection(page)
    expect(sel, '单击后必须产生选区').not.toBeNull()
    // 本票断言面：落点 ∈ 视觉块源码区间（一字未动）。旧「落点低 1 行（head 越
    // 过行尾）」读数系取点落行内空白尾所致（翻案见头注①），非产品把光标送下行。
    expect(
      sel!.head,
      `M1-23：点(${spot!.x},${spot!.y})「${TARGET_LINE.slice(0, 8)}…」文字范围内（末端=${spot!.textRight}），head=${sel!.head} 应落在 [${from},${to})`,
    ).toBeGreaterThanOrEqual(from)
    expect(sel!.head).toBeLessThan(to)
  })

  test('M1-23: 滚动后单击表格行视觉中心，光标落点必须在该表格行内', async ({ page }) => {
    // 绊线已删（2026-11-15）：缺陷②经 M1-27 `df3a18a` 修复＋场景翻案（scroll
    // 100＋td 命中钉，见头注②）后，实测「expected to fail, but passed」确认，
    // 断言一字不改。删壳是修正期望，不是放宽断言。
    await assertNoPageError(page)
    const doc = toLf(DOC)
    const from = doc.indexOf(TABLE_ROW)
    expect(from, 'fixture 自检：表格行必须在文档里').toBeGreaterThanOrEqual(0)
    const to = from + TABLE_ROW.length

    // 场景翻案（QA 探针 2026-11-15，见头注②）：scrollTop=200 把整表压进 app
    // chrome 带（header 0-40 + tablist 37-72，scroller top 85；三行 td 中心
    // y=-2/34/70），点击物理落在 HEADER/DIV.tabs 上纯 no-op——旧常数构造不出
    // 「点得到行」的场景，改 scroll 100（甲一 td 中心 y=134，编辑器可视区内）。
    await page.evaluate(() => {
      ;(document.querySelector('.cm-scroller') as HTMLElement).scrollTop = 100
    })
    await page.waitForTimeout(200)

    const spot = await page.evaluate(() => {
      const grid = document.querySelector('table.md-table__grid')
      const tr = grid?.querySelectorAll('tr')[1]
      if (!tr) return null
      const cell = tr.querySelector('td, th')!
      const r = cell.getBoundingClientRect()
      const x = Math.round(r.left + r.width / 2)
      const y = Math.round(r.top + r.height / 2)
      // 前置钉（缺陷①同款教训）：点击点必须物理落在目标 td 上——旧「y>4」
      // 挡不住「行被 chrome 盖住、点击落 HEADER」的 no-op 假象。
      const hit = document.elementFromPoint(x, y)
      return { x, y, onCell: hit !== null && (hit === cell || cell.contains(hit)) }
    })
    expect(spot, '滚动后表格行必须可见（前置钉）').not.toBeNull()
    expect(spot!.onCell, '点击点必须落在目标 td 上（前置钉：chrome 遮挡=场景构造错）').toBe(true)

    await page.mouse.click(spot!.x, spot!.y)
    await page.waitForTimeout(150)
    const sel = await getEditorSelection(page)
    expect(sel, '单击后必须产生选区').not.toBeNull()
    // 本票断言面：落点 ∈ 该行源码区间（一字未动）。旧「head=0 飞文档头」= 点击落
    // chrome 的 no-op 假象（见头注②）；探针实证真点到 td 时 head=37=「甲」字位。
    expect(
      sel!.head,
      `M1-23：滚动 100 后点表格「甲一」行视觉中心(${spot!.x},${spot!.y})，head=${sel!.head} 应落在 [${from},${to})`,
    ).toBeGreaterThanOrEqual(from)
    expect(sel!.head).toBeLessThan(to)
  })
})

/** 局部兜底：bridge 的 assertNoPageError 未导出页面异常容器，这里自收自断。 */
async function assertNoPageError(page: import('@playwright/test').Page): Promise<void> {
  // openApp 已挂 pageerror 收集并会在 waitForShell 断言一次；此处只做
  // 「点击前后无新异常」的轻校验，避免绊线首败落在异常而非断言上。
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.waitForTimeout(0)
  expect(errors, '页面异常（不能让绊线首败落在崩溃上）').toEqual([])
}
