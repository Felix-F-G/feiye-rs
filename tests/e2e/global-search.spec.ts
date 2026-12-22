/**
 * M1-5 全局搜索 e2e（QA；契约冻结 = Chief 2026-11-14 群内裁定 + QA 四点，逐条摘要落 M1-5 票尾）。
 *
 * 跑法前提：虚拟工作区经测试桥 `window.__mdstudioTest.search` 注入（仅浏览器 runtime 挂载），
 * 与真实磁盘零耦合——Chief 解耦裁定（引擎纯函数 `scanTexts` + 浏览器虚拟表跑同一引擎），
 * e2e 才测得到「分组/流式/取消/跳转」整条链。**不设 skip 门**：桥与能力同票落地，
 * `search` 组缺失是接线缺失，helpers 显式 throw 硬红（M1-3 先例、M1-9 假绿教训）。
 *
 * ⚠ 红窗声明：本 spec 随冻结契约先行入库，DOM/桥实现在 Host 后续笔——实现落地前
 * 13 条全部硬红属预期，谁在这个窗口跑全量 e2e 会吃到 13 红，不作任何失败定性。
 *
 * 钉面（13 条普通回归钉，无 test.fail）：
 * - 入口/生命周期：Ctrl+Shift+F 唯一入口、idle 态 Esc 单段关、关即 DOM 移除
 * - 结果面：组序 = 文件表扫描序（非字母序）、组内命中行升序、每命中一枚 mark.gs-mark
 * - 高亮继承：gs-mark 吃 M1-9 元素锚定规则（base.css `mark, .cm-md-highlight` 无作用域），
 *   与编辑态 `.cm-md-highlight` computed bg 同色 + UA 默认黄 tripwire，亮暗各一条
 * - 开关：case / word / regex 生效；非法正则 → done 0 结果、不崩（v1 无红字提示）
 * - 流式/取消：setDelay 注入读延迟，running 态 + cancel 按钮；取消后 data-state=cancelled、
 *   已收结果保留且不再增长（「终态事件后不再 emit」的 e2e 面）
 * - Esc 两段式：进行中先取消留结果，再按关面板
 * - 截断：命中超 1000 上限 → global-search-truncated 可见、结果恰好 1000
 * - 跳转：未开文件点 hit → 按路径打开 + 编辑器选区落命中区间（归一化 doc 坐标，
 *   getSelection 探针）；长行（>500 字符）截窗：hit 文本是窗内行段（不断整行原文），
 *   点击后选区仍落真实 doc 偏移——from/to 必须是 doc 坐标而非窗内相对值的构造钉
 * - setFiles(null) 清空后再搜 → 0 命中空态
 *
 * 浏览器测不到、进 parity §18 真机清单：Electron 菜单项「搜索工作区…」不挂 accelerator
 * （Ctrl+Shift+F 单入口双触发防线）、真 worker 读盘 / NUL 二进制判定 / size 短路。
 * 查询含换行的 invalid-query('newline') 路径单行 input 无法构造，归引擎单测（Host 写区）。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'

import {
  assertNoPageError,
  getEditorSelection,
  getMarkdown,
  loadMarkdown,
  openApp,
  reloadApp,
  requireBridge,
  setSearchDelay,
  setSearchFiles,
} from './bridge'

/** UA 默认黄：mark 没吃到主题规则时的浏览器缺省值（M1-9 同款 tripwire）。 */
const UA_MARK_YELLOW = 'rgb(255, 255, 0)'

const panel = (page: Page): Locator => page.getByTestId('global-search-panel')
const status = (page: Page): Locator => page.getByTestId('global-search-status')
const searchBox = (page: Page): Locator => page.getByTestId('global-search-input')
const groups = (page: Page): Locator => page.locator('.gs-group')
const hits = (page: Page): Locator => page.getByTestId('global-search-hit')

/** Ctrl+Shift+F 开面板（唯一入口，Chief 裁定）；返回已断言可见的面板 locator。 */
async function openPanel(page: Page): Promise<Locator> {
  await page.keyboard.press('Control+Shift+F')
  await expect(panel(page)).toBeVisible()
  return panel(page)
}

/** 输入查询并 Enter 发起（契约：输入框 Enter 发起）。 */
async function runSearch(page: Page, query: string): Promise<void> {
  const box = searchBox(page)
  await box.click()
  await box.fill(query)
  await box.press('Enter')
}

/** 按扫描序取全部分组的 data-path（组序 = 文件表扫描序，非字母序）。 */
async function groupPaths(page: Page): Promise<(string | null)[]> {
  return groups(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-path')))
}

/** 切主题走真实 UI 路径（M1-9 同款：设置面板 → 主题按钮 → 重载保持）。 */
async function setTheme(page: Page, mode: 'light' | 'dark'): Promise<void> {
  await page.getByTestId('open-settings').click()
  await expect(page.getByTestId('settings-panel')).toBeVisible()
  await page.getByTestId(`theme-${mode}`).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', mode)
  await reloadApp(page)
  await requireBridge(page)
  await expect(page.locator('html')).toHaveAttribute('data-theme', mode)
}

/** gs-mark 与编辑态高亮装饰的 computed bg（路径精确取，不用文档序第一个 mark）。 */
async function markBgs(page: Page): Promise<{ gs: string | null; editor: string | null }> {
  return page.evaluate(() => {
    const bg = (sel: string): string | null => {
      const el = document.querySelector(sel)
      return el ? getComputedStyle(el).backgroundColor : null
    }
    return {
      gs: bg('[data-testid="global-search-results"] mark.gs-mark'),
      editor: bg('.cm-md-highlight'),
    }
  })
}

test.describe('M1-5：全局搜索（浏览器虚拟工作区，契约冻结 2026-11-14）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('入口与生命周期：Ctrl+Shift+F 开、idle Esc 单段关、关即 DOM 移除', async ({ page }) => {
    await expect(panel(page)).toHaveCount(0)
    await openPanel(page)
    await expect(status(page)).toHaveAttribute('data-state', 'idle')
    await page.keyboard.press('Escape')
    await expect(panel(page), '关闭即移除 DOM，不留常驻空容器').toHaveCount(0)
    await assertNoPageError(page, '开关面板')
  })

  test('基本搜索：组序=扫描序（非字母序）、组内行升序、每命中一枚 mark', async ({ page }) => {
    await setSearchFiles(page, [
      { path: 'notes/zeta.md', text: 'zeta needle 第一行\nneedle 第二行\n这行没有' },
      { path: 'alpha.md', text: 'alpha needle 开头\n结尾又见 needle' },
    ])
    await openPanel(page)
    await runSearch(page, 'needle')
    await expect(status(page)).toHaveAttribute('data-state', 'done')
    expect(await groupPaths(page), '组序必须=文件表扫描序').toEqual([
      'notes/zeta.md',
      'alpha.md',
    ])
    expect(await hits(page).count()).toBe(4)
    const zetaLines = await page
      .locator('.gs-group[data-path="notes/zeta.md"]')
      .getByTestId('global-search-hit')
      .evaluateAll((els) => els.map((el) => Number(el.getAttribute('data-line'))))
    expect(zetaLines, '组内命中按行升序（data-line 1 基）').toEqual([1, 2])
    for (const hit of await hits(page).all()) {
      expect(await hit.locator('mark.gs-mark').count(), '每命中一枚行内 mark').toBe(1)
    }
    await expect(page.getByTestId('global-search-empty')).toHaveCount(0)
    await expect(page.getByTestId('global-search-truncated')).toHaveCount(0)
  })

  for (const mode of ['light', 'dark'] as const) {
    test(`gs-mark 继承 M1-9 元素锚定规则（与编辑态高亮同色）· ${mode}`, async ({ page }) => {
      // 主题先切再注入：reload 会重建渲染层，虚拟表不过 reload（冻结语义：桥状态仅内存）。
      await setTheme(page, mode)
      // 编辑器活动判定是段粒度（decorations.ts「与选区相交的块全部算活动」，ADR-0002 口径）：
      // 两行必须空行分段成两个块——同段时光标落进去整段显源码，==高亮== 行出不了
      // .cm-md-highlight（2026-11-14 探针实证，前提曾按行粒度写错一轮）。
      await loadMarkdown(
        page,
        '==高亮== 对照行\n\n停光标用的普通长行，保证上一块保持非活动渲染态。',
        'gs-对照.md',
      )
      await page.locator('.cm-content').getByText('停光标').click()
      await setSearchFiles(page, [{ path: 'gs.md', text: 'gs needle 行' }])
      await openPanel(page)
      await runSearch(page, 'needle')
      await expect(status(page)).toHaveAttribute('data-state', 'done')
      const bgs = await markBgs(page)
      expect(bgs.gs, '结果面板应出 mark.gs-mark').toBeTruthy()
      expect(bgs.editor, '编辑器应出 .cm-md-highlight 装饰').toBeTruthy()
      expect(bgs.gs, 'gs-mark 不得是 UA 默认黄（漏染特征）').not.toBe(UA_MARK_YELLOW)
      expect(bgs.gs, 'gs-mark 与编辑态 .cm-md-highlight 同色（同一元素锚定规则）').toBe(
        bgs.editor,
      )
    })
  }

  test('case 开关：关=不敏感 3 命中、开=敏感 1 命中', async ({ page }) => {
    await setSearchFiles(page, [{ path: 'c.md', text: 'Todo TODO todo' }])
    await openPanel(page)
    await runSearch(page, 'TODO')
    await expect(status(page)).toHaveAttribute('data-state', 'done')
    expect(await hits(page).count(), 'case 关（默认）应大小写不敏感').toBe(3)
    await page.getByTestId('global-search-case').check()
    await runSearch(page, 'TODO')
    await expect(status(page)).toHaveAttribute('data-state', 'done')
    expect(await hits(page).count(), 'case 开后只留精确大小写命中').toBe(1)
  })

  test('word 开关：关=子串 3 命中、开=整词 1 命中', async ({ page }) => {
    await setSearchFiles(page, [{ path: 'w.md', text: 'needle needles needleless' }])
    await openPanel(page)
    await runSearch(page, 'needle')
    await expect(status(page)).toHaveAttribute('data-state', 'done')
    expect(await hits(page).count(), 'word 关（默认）按子串命中').toBe(3)
    await page.getByTestId('global-search-word').check()
    await runSearch(page, 'needle')
    await expect(status(page)).toHaveAttribute('data-state', 'done')
    expect(await hits(page).count(), 'word 开后只留整词命中').toBe(1)
  })

  test('regex 开关与非法正则：\\d+ 命中 3；非法 [ → done 0 结果、不崩', async ({ page }) => {
    await setSearchFiles(page, [{ path: 'r.md', text: 'n1 n22 n333' }])
    await openPanel(page)
    await page.getByTestId('global-search-regex').check()
    await runSearch(page, 'n\\d+')
    await expect(status(page)).toHaveAttribute('data-state', 'done')
    expect(await hits(page).count(), '正则模式按模式命中').toBe(3)
    await runSearch(page, '[')
    await expect(status(page)).toHaveAttribute('data-state', 'done')
    expect(await hits(page).count(), '非法正则按 0 结果处理（契约：v1 无红字提示）').toBe(0)
    await expect(page.getByTestId('global-search-empty')).toBeVisible()
    await assertNoPageError(page, '非法正则')
  })

  test('流式与取消：running 态可见、cancel 点击后结果冻结不再增长', async ({ page }) => {
    // 确定性慢源（M1-67，Chief 打回令后改）：60ms 慢源下全量 4 worker 争抢时取消点击的
    // 动作链可慢过剩余批次 flush——首跑 214 绿 1 红实证（点在流完之后，前提不可控）。
    // 300ms/文件 × 8 文件 ≈ 3s 总时长，首批可见（约 0.3s+）后点取消，剩余 ≥2.5s 远大于
    // 动作链抖动上限：「点击时仍在 running」从赌变成可控前提，cancelled 单值断言才站得住。
    // 8 文件 × 60 命中 > batchSize 50：首批必在取消前推出（首批可见后再点取消）。
    await setSearchDelay(page, 300)
    await setSearchFiles(
      page,
      Array.from({ length: 8 }, (_, i) => ({
        path: `f${i}.md`,
        text: Array.from({ length: 60 }, (_, j) => `needle ${i}-${j}`).join('\n'),
      })),
    )
    await openPanel(page)
    await runSearch(page, 'needle')
    await expect(status(page)).toHaveAttribute('data-state', 'running')
    await expect(page.getByTestId('global-search-cancel'), '运行中才渲染取消按钮').toBeVisible()
    await expect(hits(page).first()).toBeVisible()
    await page.getByTestId('global-search-cancel').click()
    // 慢源保证点击发生在流式中：终态必须是被取消的 cancelled，不接 done 兜底——
    // done 兜底会让取消腿在「点在流完之后」时一帧未验（M1-34 红线，Chief 2026-11-16 打回令）。
    await expect(status(page)).toHaveAttribute('data-state', 'cancelled')
    await expect(page.getByTestId('global-search-cancel')).toHaveCount(0)
    const settled = await hits(page).count()
    expect(settled, '取消前应已收到至少一批结果（取消留结果）').toBeGreaterThan(0)
    await page.waitForTimeout(400)
    expect(await hits(page).count(), '终态后不再 emit：结果冻结').toBe(settled)
    await expect(page.getByTestId('global-search-truncated')).toHaveCount(0)
  })

  test('Esc 两段式：进行中先取消留结果，再按关面板', async ({ page }) => {
    await setSearchDelay(page, 60)
    await setSearchFiles(
      page,
      Array.from({ length: 8 }, (_, i) => ({
        path: `e${i}.md`,
        text: Array.from({ length: 60 }, (_, j) => `needle ${i}-${j}`).join('\n'),
      })),
    )
    await openPanel(page)
    await runSearch(page, 'needle')
    await expect(status(page)).toHaveAttribute('data-state', 'running')
    await expect(hits(page).first()).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(status(page)).toHaveAttribute('data-state', 'cancelled')
    await expect(hits(page).first(), '第一段：取消并留结果').toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel(page), '第二段：再按关面板').toHaveCount(0)
  })

  test('截断：命中超 1000 上限 → truncated 条可见、结果恰好 1000', async ({ page }) => {
    const lines = Array.from({ length: 1001 }, (_, i) => `needle 第${i}行`)
    await setSearchFiles(page, [{ path: 'big.md', text: lines.join('\n') }])
    await openPanel(page)
    await runSearch(page, 'needle')
    await expect(status(page)).toHaveAttribute('data-state', 'done')
    await expect(
      page.getByTestId('global-search-truncated'),
      '「还有更多」必须有 DOM（硬指标的测试面）',
    ).toBeVisible()
    expect(await hits(page).count()).toBe(1000)
  })

  test('跳转：未开文件点 hit → 按路径打开 + 选区落命中区间', async ({ page }) => {
    const target = '第一行\n目标 needle 在这\n第三行'
    await setSearchFiles(page, [
      { path: 'docs/target.md', text: target },
      { path: 'docs/other.md', text: 'other needle here' },
    ])
    await openPanel(page)
    await runSearch(page, 'needle')
    await expect(status(page)).toHaveAttribute('data-state', 'done')
    await page
      .locator('.gs-group[data-path="docs/target.md"]')
      .getByTestId('global-search-hit')
      .first()
      .click()
    await expect
      .poll(() => getMarkdown(page), 'hit 点击应按路径打开未开文件')
      .toBe(target)
    // 'needle' 在归一化 doc 中的偏移：'第一行\n'=4 + '目标 '=3 → [7, 13)
    const sel = await getEditorSelection(page)
    expect(sel, '跳转后编辑器应选中命中区间').toBeTruthy()
    expect([sel!.anchor, sel!.head].sort((a, b) => a - b), '选区=命中区间 doc 坐标').toEqual([
      7, 13,
    ])
  })

  test('长行截窗：hit 是窗内行段；点击后选区仍落真实 doc 偏移', async ({ page }) => {
    const line = 'x'.repeat(600) + 'needle' + 'y'.repeat(300)
    await setSearchFiles(page, [{ path: 'long.md', text: line }])
    await openPanel(page)
    await runSearch(page, 'needle')
    await expect(status(page)).toHaveAttribute('data-state', 'done')
    const hit = hits(page).first()
    await expect(hit.locator('mark.gs-mark')).toHaveCount(1)
    const snippet = await hit.textContent()
    expect(
      snippet?.length ?? 0,
      'hit 文本应是截窗后的行段，不是整行 906 字符（契约：勿断整行原文）',
    ).toBeLessThan(line.length)
    await hit.click()
    await expect.poll(() => getMarkdown(page)).toBe(line)
    const sel = await getEditorSelection(page)
    expect(sel, '截窗不得让跳转失准：选区应落真实 doc 偏移').toBeTruthy()
    expect([sel!.anchor, sel!.head].sort((a, b) => a - b)).toEqual([600, 606])
  })

  test('setFiles(null) 清空虚拟表：再搜 → 0 命中空态', async ({ page }) => {
    await setSearchFiles(page, [{ path: 'a.md', text: 'needle here' }])
    await openPanel(page)
    await runSearch(page, 'needle')
    await expect(status(page)).toHaveAttribute('data-state', 'done')
    expect(await hits(page).count()).toBe(1)
    await setSearchFiles(page, null)
    await runSearch(page, 'needle')
    await expect(status(page)).toHaveAttribute('data-state', 'done')
    expect(await hits(page).count(), '清空后同一查询 0 命中').toBe(0)
    await expect(page.getByTestId('global-search-empty')).toBeVisible()
  })
})
