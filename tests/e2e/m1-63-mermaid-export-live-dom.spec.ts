import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { assertNoPageError, getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M1-63：导出后原文档 Mermaid 仍活着（浏览器腿回归，QA 写区）。
 *
 * 真机病根（#10824 / m1-63 票）：导出 HTML/PDF 后，编辑器里已渲染的 Mermaid 变空白，
 * 重开文件才恢复——导出与编辑同 key（同 `md-mermaid-<hash>` id）时，mermaid 11.17.2
 * 无 container 分支的 `removeExistingElements`（dist :1302→:1257）把**全文档**里同 id
 * 元素清掉，编辑期活 SVG 首当其冲。修复笔 `d11086c`：每次渲染进私有 container，
 * 走 mermaid 的 container 分支（不清全局），渲染完即摘容器、无 DOM 时 fail-loud。
 *
 * 红相取证不在本文件（修法落库后才写本 spec，装壳必空转；M1-54 同款口径）：
 * 单测腿红相由 Widgets 实测——`impl/mermaid.test.ts` 15 条中 ①③ 两条预期红
 * （红因＝活 SVG 被清成 null），EXIT=1；本文件是浏览器腿常驻回归钉。
 *
 * 两条钉的獠牙边界（如实记）：
 *   - 钉①有真獠牙：两张同码图同 key，修复前编辑期渲染第二张时
 *     `removeExistingElements` 会把第一张清空——setup 就红，不依赖导出腿。
 *   - 钉②现有完整獠牙（M1-68 装配补齐，实现笔 `7a06d2c`）：浏览器 dev 导出装配
 *     已注 `createDiagram`（两条浏览器腿收敛 `createBrowserExportHtml()` 一处，
 *     与 Electron 腿同一模块级引用，装配层断言在 services-assembly.test.ts），
 *     产物侧断言「导出物含 mermaid 内联 SVG＋无 DIAGRAM_FAILED 降级」已装回
 *     （钉②下载落盘后）。此前该缺口使导出腿根本不渲染 mermaid（walk.ts
 *     DIAGRAM_FAILED 降级），本文件一度只钉「导出动作不伤编辑期 DOM」——
 *     本段边界说明随 M1-68 收回。导出物 id 精确口径仍归单测 ②（渲染器原始
 *     输出层）＋真机腿（Electron 装配有图，M1-52 用户已证），e2e 只钉
 *     「含 SVG＋无降级」不抢单测口径。
 *
 * 同节点判据（`data-qa-m163` 标记）：导出前给每个活 SVG 打标记，导出后断言
 * 标记还在且 `isConnected`。这比「ready + svg 可见」多拦一类假绿：
 * 「清场后重画一张新的」在后者下照样绿。测试给 DOM 打标记不碰产品代码。
 *
 * 观察点（真机腿，不进本断言）：两张同码图的活 SVG 共享同一 id，图内
 * `url(#…)` 子引用跨节点解析在真机的表现归 `docs/parity/0.6.2-manual-retest.md`。
 *
 * 超时余量（放宽依据，3690c05 同款）：mermaid 懒加载约 3MB＋适配器串行队列，
 * 本文件单用例要过「3 图编辑态渲染」或「3 图渲染＋导出管线」，describe 级
 * 120s，断言口径未动。
 */
test.describe('M1-63：导出后原文档 Mermaid 仍活着', () => {
  test.setTimeout(120_000)

  /** 两张同码图（同 key）＋一张不同码对照图。光标落文档头，三块都非活动 → 全渲染。 */
  const DOC = [
    '# M1-63 导出污染守卫',
    '',
    '第一张图：',
    '',
    '```mermaid',
    'flowchart LR',
    '  A[开始] --> B{判断}',
    '  B -->|是| C[结束]',
    '```',
    '',
    '中间说明段。',
    '',
    '第二张图（与第一张同码，同 key 同 id）：',
    '',
    '```mermaid',
    'flowchart LR',
    '  A[开始] --> B{判断}',
    '  B -->|是| C[结束]',
    '```',
    '',
    '第三张图（不同码，对照）：',
    '',
    '```mermaid',
    'flowchart TD',
    '  X[单独] --> Y[对照]',
    '```',
    '',
  ].join('\n')

  /** 三张图都 ready 且带真 SVG（mermaid 懒加载＋串行队列，45s 上限）。 */
  async function waitAllDiagramsReady(page: Page): Promise<void> {
    // 卡片风内衬上 44／下 96 比平铺风多吃 100+px，第三张 `flowchart TD` 被推到
    // 折叠线以下；图块按视口挂载，不进视口就永远不 ready（全量首跑实测 45s 内
    // 只到 2）。先滚到文末把三块都带进视口再等——本屏装得下三张，断言口径不动。
    await page.evaluate(() => {
      const scroller = document.querySelector('.cm-scroller') as HTMLElement | null
      if (scroller !== null) scroller.scrollTop = scroller.scrollHeight
    })
    const ready = page.locator('.cm-content .md-diagram[data-md-state="ready"]')
    await expect(ready, '三张图都应渲染到 ready').toHaveCount(3, { timeout: 45_000 })
    for (let i = 0; i < 3; i++) {
      const svg = ready.nth(i).locator('svg')
      await expect(svg, `第 ${i + 1} 张图应有真 SVG`).toHaveCount(1)
      await expect(svg).toBeVisible()
    }
    // 出图成功后源码兜底不该在场；错误瓦片也不该有。
    await expect(page.locator('.cm-content .md-diagram__skeleton')).toHaveCount(0)
    await expect(page.locator('.cm-content .md-diagram--error')).toHaveCount(0)
  }

  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-63-same-key.md')
    await waitAllDiagramsReady(page)
  })

  test('钉①：同文档两张同码图互不清场，三图齐活', async ({ page }) => {
    // beforeEach 已断言 3 张 ready＋各 1 个可见 SVG——这里补「渲染不污染文档」。
    expect(await getMarkdown(page)).toBe(DOC)
    await assertNoPageError(page, '两张同码图并存')
  })

  test('钉②：导出 HTML 后不重开，活 SVG 仍是原节点', async ({ page }) => {
    // 导出前给每个活 SVG 打同节点标记。
    await page.evaluate(() => {
      document.querySelectorAll('.cm-content .md-diagram svg').forEach((svg, i) => {
        svg.setAttribute('data-qa-m163', String(i))
      })
    })

    // 真导出链路：点按钮 → 导出管线 → FileService 下载降级。
    // （浏览器 dev 腿已注 createDiagram——M1-68 `7a06d2c`；产物侧断言在下载落盘后。）
    const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
    await page.getByTestId('export-html').click()
    const download = await downloadPromise
    const savedPath = await download.path()
    expect(savedPath, '导出必须真的交付给 FileService（这里落成下载）').toBeTruthy()

    // 产物侧断言（M1-68 装回）：dev 腿已注 createDiagram，导出物应含 mermaid
    // 内联 SVG（md-mermaid-<hash> id，三张图），不再走 walk.ts DIAGRAM_FAILED 降级。
    const html = readFileSync(savedPath!, 'utf8')
    const svgTags = html.match(/<svg[\s>]/g)?.length ?? 0
    expect(svgTags, '产物应含三张 mermaid 内联 SVG').toBeGreaterThanOrEqual(3)
    expect(html, '产物应含 mermaid 渲染 id（md-mermaid- 前缀）').toContain('md-mermaid-')
    expect(html, '产物不得出现 DIAGRAM_FAILED 降级文案').not.toContain('本次导出未注入图表渲染器')

    // 核心：不重开，编辑期三张图仍是**原来那三个节点**——标记还在、仍连在真树上。
    const after = await page.evaluate(() => {
      const svgs = Array.from(document.querySelectorAll('.cm-content .md-diagram svg'))
      return svgs.map((svg) => ({
        marked: svg.hasAttribute('data-qa-m163'),
        connected: svg.isConnected,
        state: svg.closest<HTMLElement>('.md-diagram')?.dataset.mdState ?? null,
      }))
    })
    expect(after, '导出后编辑器里仍应是 3 个 SVG').toHaveLength(3)
    for (const [i, svg] of after.entries()) {
      expect(svg.marked, `第 ${i + 1} 张 SVG 应是导出前的原节点（若被清场重画则无标记）`).toBe(true)
      expect(svg.connected, `第 ${i + 1} 张 SVG 应仍连在文档树上`).toBe(true)
      expect(svg.state, `第 ${i + 1} 张图应保持 ready`).toBe('ready')
    }
    await expect(page.locator('.cm-content .md-diagram--error')).toHaveCount(0)
    expect(await getMarkdown(page)).toBe(DOC)
    await assertNoPageError(page, '导出后')
  })
})
