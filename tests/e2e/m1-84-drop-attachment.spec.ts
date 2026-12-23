import { expect, test } from '@playwright/test'
import { getMarkdown, getTabs, loadMarkdown, openApp, openTab, requireBridge } from './bridge'

/**
 * M1-84 拖入非图片文件 → `assets/` + `[原名](assets/原名)`：浏览器腿草稿
 * （由 Host 起草，QA 审后提交到 tests/e2e/）。
 *
 * 容器里能验什么、不能验什么：
 * - 能验：drop 三分类分流（图片→图片腿、md 家族→外层打开、其余→附件腿）、保留原名、
 *   重名递增、中文名与空格名的转义、插入语法恰一次、未保存不插入、外层/内层**各收几次**
 *   （用标签列表与状态栏文案当机读证据，不用 defaultPrevented——CM6 自带 drop 会
 *   preventDefault 但不停冒泡，只测它会把「处理两遍」洗成绿）。
 * - 不能验：真复制（浏览器腿没有 `pathForFile`，走 `saveAttachment` 虚拟盘，文件没真
 *   落到盘上）、`assets/` 里真有文件、重名递增在真盘上的表现。这三条归真机腿。
 *
 * 文档路径用 Windows 绝对路径：附件策略要求写在文档同目录，非 Windows 绝对路径在规划
 * 阶段就按「未保存」处理（M1-82/M1-83 spec 同约定）。
 */
const DOC_PATH = 'C:\\docs\\drop.md'

interface DropFile {
  readonly name: string
  readonly type: string
  readonly text?: string
}

/** 在 `.cm-content` 上派发 dragover + drop（编辑器内通道）。 */
async function dropInsideEditor(
  page: import('@playwright/test').Page,
  files: readonly DropFile[],
): Promise<void> {
  await page.evaluate((entries) => {
    const transfer = new DataTransfer()
    for (const entry of entries) {
      transfer.items.add(new File([entry.text ?? ''], entry.name, { type: entry.type }))
    }
    const target = document.querySelector('.cm-content')
    if (!target) throw new Error('编辑区没渲染出来')
    for (const type of ['dragover', 'drop'] as const) {
      target.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }),
      )
    }
  }, files)
}

/** 在 `<main class="app__main">` 上派发 drop（编辑器**外**通道，验证外层兜底）。 */
async function dropOutsideEditor(
  page: import('@playwright/test').Page,
  files: readonly DropFile[],
): Promise<void> {
  await page.evaluate((entries) => {
    const transfer = new DataTransfer()
    for (const entry of entries) {
      transfer.items.add(new File([entry.text ?? ''], entry.name, { type: entry.type }))
    }
    const target = document.querySelector('.app__main')
    if (!target) throw new Error('外层 main 没渲染出来')
    for (const type of ['dragover', 'drop'] as const) {
      target.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }),
      )
    }
  }, files)
}

test.describe('M1-84：拖入非图片文件（浏览器模式）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  /**
   * ① 已保存文档 + `.txt`：内层接管、外层 0 次、插入 `[notes.txt](assets/notes.txt)` 恰一次。
   * 外层 0 次的证据＝标签列表没多出标签 + 状态栏不是外层那句「已拖入」。
   */
  test('拖 .txt 进编辑器：内层接管一次、外层 0 次、插入链接语法', async ({ page }) => {
    await openTab(page, 'drop.md', '# 附件\n\n正文。\n', DOC_PATH)
    await expect(page.locator('.cm-content')).toBeVisible()

    const tabsBefore = (await getTabs(page)).map((tab) => tab.name)
    await dropInsideEditor(page, [{ name: 'notes.txt', type: 'text/plain', text: '备注' }])

    await expect
      .poll(async () => getMarkdown(page))
      .toContain('[notes.txt](assets/notes.txt)')
    const markdown = await getMarkdown(page)
    // 恰好一次（防冒泡到外层处理两遍）
    expect(markdown.match(/\[notes\.txt\]\(assets\/notes\.txt\)/g)).toHaveLength(1)
    // 附件语法不许写成图片语法，也不许出盘符/反斜杠
    expect(markdown).not.toContain('![](')
    expect(markdown).not.toMatch(/[A-Za-z]:\\|assets\\/)

    // 外层 0 次：标签列表与 drop 前全等（App 起始自带「未命名.md」标签，不写死清单）
    expect((await getTabs(page)).map((tab) => tab.name)).toEqual(tabsBefore)
    await expect(page.locator('.app__meta')).toContainText('已插入附件')
  })

  /**
   * ② md 家族：内层**不**接管，外层收 1 次并打开文档；不复制、不插链接、原文档逐字不变。
   * 对照组与 ① 互补：同一套装置下两种类分的去向必须不同，只有一边红才是真接线。
   */
  test('拖 .md 进编辑器：内层不接管、外层打开文档、不产生附件语法', async ({ page }) => {
    await openTab(page, 'drop.md', '# 附件\n\n正文。\n', DOC_PATH)
    await expect(page.locator('.cm-content')).toBeVisible()

    await dropInsideEditor(page, [{ name: 'other.md', type: 'text/markdown', text: '# 另一篇\n' }])

    await expect.poll(async () => (await getTabs(page)).map((tab) => tab.name)).toContain('other.md')
    // 外层只该收 1 次：标签列表里 other.md 恰好一个（收两次会重复开同名的两个标签）
    expect((await getTabs(page)).filter((tab) => tab.name === 'other.md')).toHaveLength(1)
    // 原文档没被当附件处理：没有 assets 链接、也没有被 md 的内容顶替（内层不该插文本）
    const dropped = await getMarkdown(page) // 当前活动标签＝刚打开的 other.md
    expect(dropped).toBe('# 另一篇\n')
    await page.getByRole('tab', { name: /drop\.md/ }).click()
    const original = await getMarkdown(page)
    expect(original).toBe('# 附件\n\n正文。\n')
  })

  /**
   * ③ 中文名 + 空格 + 重名：链接文字保留原名，目标按 URL 语义转义，重名 `-2` 起递增。
   *
   * 「预览渲染为链接」本 spec 不钉（QA 探针 2026-11-17 实证：附件链接在混合预览里
   * 无链接渲染形态——非活动行也是纯源码文本行，零 a 元素、零 link 类）——渲染与
   * 点击归 B3a 线（票面「点击链路」项已记账），此处只钉语法面，不装已渲染。
   *
   * **（2026-12-23 QA 注：M1-114 已在旧仓 `ef962a8` 修掉、票 done；本段是立票时口径，留作沿革。
   * run 17 红因经查是装置只等第一条链接、另两条异步插入还在飞 → 已改等完成信号「已插入 3 个
   * 附件」再读正文；断言一字未改，回滚若复发照旧红。见用例内注。）**
   *
   * **已知红（M1-114；Chief 2026-11-20 13:40 北京／05:40 UTC 令：随包放行、红必须有票号）**：
   * 本用例会随机红——三件连插时 `MarkdownEditor.tsx:503` 同标签分支可能拿**滞后一拍**的
   * `props.value` 整篇覆盖编辑器，把「React 提交↔passive effect 落盘」窗口内刚插入的那条
   * 链接打掉；整篇替换又把光标按映射（assoc −1）送回 0，于是下一条变成前置＝顺序反转。
   * 机理证据＝QA 探针 v3 逐笔时间线（`# 附件`→`[pdf]# 附件`→`[pdf][notes.txt]# 附件`→
   * 41ms **回滚**→`[notes-2][pdf]# 附件`，30/32 红），非 0.12.0 回归（`:503` blame
   * `1993414b` 2026-11-12，0.11.0 基线 `12d2704:433` 逐字相同）。**断言一字不放宽**：
   * 修好前不许删壳、不许改成「至少一条」、不许加等待凑绿。
   */
  test('中文名带空格：链接文字保留原名、目标转义；同名两个 → 第二个 `-2`', async ({ page }) => {
    await openTab(page, 'drop.md', '# 附件\n\n', DOC_PATH)
    await expect(page.locator('.cm-content')).toBeVisible()

    await dropInsideEditor(page, [
      { name: '季度 报告.pdf', type: 'application/pdf', text: '%PDF-1.4' },
      { name: 'notes.txt', type: 'text/plain', text: 'a' },
      { name: 'notes.txt', type: 'text/plain', text: 'b' },
    ])

    // 装置同步（run 17 红因）：附件插入是异步链（每个文件 `await saveAttachment → insertText`），
    // 只轮询「第一条 pdf 链接」会在另外两条还在飞时读到中间态（`[pdf]# 附件`，notes 两条未进
    // doc）。改等完成信号「已插入 3 个附件」（`dropAttachmentFiles` 三条全跑完才落状态栏）再读。
    // 断言一字未改（三条链接、重名 `-2`、状态栏文案原样保留）；若 M1-114 的「滞后一拍整篇
    // 覆盖」复发，poll 与文档断言照旧红（不靠等待掩盖）。
    await expect(page.locator('.app__meta')).toContainText('已插入 3 个附件')
    await expect
      .poll(async () => getMarkdown(page))
      .toContain('[季度 报告.pdf](assets/季度%20报告.pdf)')
    const markdown = await getMarkdown(page)
    expect(markdown).toContain('[notes.txt](assets/notes.txt)')
    // 重名递增：第二个同名附件落到 -2，绝不覆盖第一个
    expect(markdown).toContain('[notes.txt](assets/notes-2.txt)')
    await expect(page.locator('.app__meta')).toContainText('已插入 3 个附件')
  })

  /** ④ 未保存文档：不落盘、不插入、提示先保存（不出游离文件、不出死链）。 */
  test('未保存文档：不插入任何内容，状态栏提示先保存', async ({ page }) => {
    await loadMarkdown(page, '# 还没保存\n\n')
    await expect(page.locator('.cm-content')).toBeVisible()

    await dropInsideEditor(page, [{ name: 'notes.txt', type: 'text/plain', text: '备注' }])

    await expect(page.locator('.app__meta')).toContainText('请先保存文档')
    const markdown = await getMarkdown(page)
    expect(markdown).toBe('# 还没保存\n\n')
    expect(markdown).not.toContain('assets/')
  })

  /**
   * ⑤ 外层通道口径（Chief 2026-11-17 裁定 ①，票面「预期行为补充」）：编辑器**外**
   * 只保留「图片拖拽通道＋md 家族打开」；txt / pdf / zip 拖到窗口空白＝**不响应**
   * （不插链接、不打开、不给提示）。理由：编辑器外没有光标位置。
   */
  test('拖到编辑器外：.txt 与 .zip 一律不响应（不插入、不提示）', async ({ page }) => {
    await openTab(page, 'drop.md', '# 外层\n\n', DOC_PATH)
    await expect(page.locator('.cm-content')).toBeVisible()

    await dropOutsideEditor(page, [
      { name: '外部 备注.txt', type: 'text/plain', text: '备注' },
      { name: '外部 附件.zip', type: 'application/zip', text: 'PK' },
    ])
    // 不响应是「负向行为」，没有可轮询的正向信号：给一个短观测窗再断言零变化。
    await page.waitForTimeout(600)

    expect(await getMarkdown(page)).toBe('# 外层\n\n')
    await expect(page.locator('.app__meta')).not.toContainText('已插入')
  })
})
