/**
 * M1-233 Ctrl+P 快速打开 e2e（QA 写区：Host 起草的三条由 QA 认领、补齐判据后入库）。
 *
 * 七条钉面（判据源＝Chief #W129 的八条判据落到浏览器腿的六条机读面，＋ #W131 点的
 * 「焦点离开输入框后 Esc 仍能关」一条）：
 * 1. Ctrl+P 开面板、焦点在输入框；键入过滤后 Enter 打开所选文件（标签 + 内容）；
 * 2. 已开文件再次 Ctrl+P 打开 → 只激活原标签，标签数与 id 不变（不重开第二个）；
 * 3. 无匹配时面板给一句人话；Esc 关面板、不新增标签、焦点回编辑器；
 * 4. ↑↓ 换选中项（选中态机读）、Enter 打开的是**当前选中那条**，不是永远第一条；
 * 5. 空查询列「最近打开」：最近优先、条数不超过 host 的 `RECENT_FILES_LIMIT`（10）；
 * 6. 面板只是导航：无匹配时回车／Esc 后标签 id 集合、盘面（虚拟工作区表）、正文一字不变。
 * 7. 焦点被 Tab 移出输入框之后，Esc 仍能关面板（窗口级监听，`8d886fd7`）——第 3 条只覆盖
 *    「输入框还聚焦着」的那条路，这一条专门挡「焦点一离开就关不掉」那处窄面的回归。
 *
 * 装置事实（先读再改）：
 *   - 浏览器腿没有真盘：工作区＝测试桥虚拟表（`setSearchFiles` 注入，同一张表同时喂
 *     文件树、快速打开候选与打开时的读档）。本 spec 钉的是「键位 → 面板 → 既有打开链路」
 *     整条渲染层接线；真盘路径、Windows 大小写折叠归真机清单，不在这里冒充。
 *   - 「最近打开」的记账发生在既有开档链路里（`openWithReread` → `pushRecentFile`），
 *     所以第 5 条用**点文件树行**打开文件，而不是桥的 `openTab`——那样才走真用户路径。
 *   - 选中态用产品真实属性 `data-selected="true|false"`（`QuickOpenPanel.tsx:182`），
 *     另有 `aria-selected` 同值；两个都断，防只改其一。
 *   - 上限不在本 spec 里造数：只断「列表项数 ≤ 10」，上限值本身归 host
 *     `RECENT_FILES_LIMIT`（`packages/host/src/recent-files.ts:15`），spec 不复制常数。
 *   - 文件树子目录默认折叠（`FileTree` 的 `visibleRows` 只渲染已展开目录的子项，
 *     `m0-acceptance.spec.ts` 场景一钉过）——所以 `openViaTree` 搭台先逐级展开祖先目录，
 *     再点文件行；行不在 DOM 就去展开，不用 `force` 硬点。
 *   - 一律真实键盘；等条件用 `expect.poll`，不设 `waitForTimeout`。
 *
 * 门槛口径：0 failed／0 skipped，不设 `test.fail()` 绊线——桥面缺成员由 `bridge.ts`
 * 的 helpers 直接 throw（硬红），不走登记表。本 spec 不含任何 pending 票号的未完成项。
 *
 * 跑法（e2e 单跑道；锁与窗由 Chief 点，本文件不自己开窗）：
 *   bash tests/e2e/lock.sh acquire --window "Chief | <群原话> | <时刻>" QA-m1-233
 *   export E2E_HOLDER=QA-m1-233
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm exec playwright test -c tests/playwright.config.ts \
 *     tests/e2e/m1-233-quick-open.spec.ts --workers=1
 */
import { expect, test, type Page } from '@playwright/test'

import {
  assertNoPageError,
  getMarkdown,
  getTabs,
  getWorkspaceTable,
  openApp,
  requireBridge,
  setSearchFiles,
  workspaceTablePaths,
} from './bridge'

const FILES = [
  { path: 'editor/co.md', text: '# co' },
  { path: 'notes/alpha.md', text: '# alpha' },
  { path: 'notes/beta.md', text: '# beta' },
] as const

const panel = (page: Page) => page.getByTestId('quick-open')
const input = (page: Page) => page.getByTestId('quick-open-input')
const items = (page: Page) => page.getByTestId('quick-open-item')
const empty = (page: Page) => page.getByTestId('quick-open-empty')

/** 文件树行（`ul[role="tree"]` 作用域：面板行也带 `data-path`，不许串）。 */
function treeRow(page: Page, path: string) {
  return page.locator('ul[role="tree"]').locator(`[data-path="${path}"]`)
}

/** 面板列表当前路径序列（顺序即"最近优先"／命中的排序结果）。 */
async function itemPaths(page: Page): Promise<string[]> {
  return items(page).evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('data-path') ?? ''),
  )
}

/** 开应用 + 注入虚拟工作区，等文件树真的扫出来（面板候选才有源）。 */
async function boot(page: Page): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await setSearchFiles(page, [...FILES])
  await expect(page.locator('.tree [role="treeitem"]').first()).toBeVisible()
}

/**
 * 用文件树行打开文件（真用户路径，会写「最近打开」记账）。
 *
 * 子目录默认折叠：`FileTree` 只给已展开目录渲染子项，折叠目录里的文件行**不在 DOM**
 * （`m0-acceptance.spec.ts` 场景一钉的同一件事）。所以先把路径上每一级祖先目录点开，
 * 文件行才点得到——不是绕过，走的就是用户那两下。
 */
async function openViaTree(page: Page, path: string): Promise<void> {
  const segments = path.split('/')
  // 祖先前缀：`notes/alpha.md` → `notes`；`a/b/c.md` → `a`、`a/b`。最后一段是文件本身。
  for (let depth = 1; depth < segments.length; depth += 1) {
    const dir = segments.slice(0, depth).join('/')
    const row = treeRow(page, dir)
    // 已展开就跳过：再点一下会折回去，子项反而更摸不到。
    if ((await row.getAttribute('aria-expanded')) === 'true') continue
    await row.click()
    await expect(row).toHaveAttribute('aria-expanded', 'true')
  }
  await treeRow(page, path).click()
  const name = segments.at(-1) ?? path
  await expect.poll(async () => (await getTabs(page)).find((tab) => tab.active)?.name).toBe(name)
}

/** 面板内键入（真实键盘，不塞 DOM 值）。 */
async function typeQuery(page: Page, query: string): Promise<void> {
  await expect(input(page)).toBeFocused()
  await page.keyboard.type(query)
}

/** 焦点是否回到了编辑器内部（Esc 后的「焦点归宿」机读面）。 */
async function editorFocused(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const active = document.activeElement
    return active !== null && active.closest('.cm-editor') !== null
  })
}

test('Ctrl+P：开面板 → 键入过滤 → Enter 打开文件', async ({ page }) => {
  await boot(page)

  await page.keyboard.press('Control+P')
  await expect(panel(page)).toBeVisible()
  await expect(input(page)).toBeFocused()

  await typeQuery(page, 'co')
  // 子串命中：editor/co.md 必须出现，且排第一（子串档高于模糊档）
  await expect(items(page).first()).toHaveAttribute('data-path', 'editor/co.md')
  // QA 加严（2026-11-28）：必须证明「不匹配的候选被排除」。三份注入文件里只有 co.md 含 `co`，
  // 若过滤退化成「全量按分数排序」，co.md 仍排第一（子串 1000 档），上一行照样绿——这条把那个口子钉死。
  await expect(items(page)).toHaveCount(1)

  await page.keyboard.press('Enter')
  await expect(panel(page)).toHaveCount(0)

  const tabs = await getTabs(page)
  expect(tabs.map((tab) => tab.name)).toContain('co.md')
  expect(tabs.find((tab) => tab.name === 'co.md')?.active).toBe(true)
  expect(await getMarkdown(page)).toBe('# co')

  await assertNoPageError(page, 'Ctrl+P 打开文件')
})

test('已开文件再走 Ctrl+P：只激活原标签，不重开第二个', async ({ page }) => {
  await boot(page)

  await page.keyboard.press('Control+P')
  await typeQuery(page, 'co')
  await page.keyboard.press('Enter')
  await expect(panel(page)).toHaveCount(0)

  const afterFirst = await getTabs(page)
  const first = afterFirst.find((tab) => tab.name === 'co.md')
  expect(first).toBeDefined()

  await page.keyboard.press('Control+P')
  await expect(panel(page)).toBeVisible()
  await typeQuery(page, 'co')
  await expect(items(page).first()).toHaveAttribute('data-path', 'editor/co.md')
  // 同一路径在「工作区候选」与「最近打开」里各有一份，去重后列表只该剩一条（QA 加严）。
  await expect(items(page)).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(panel(page)).toHaveCount(0)

  const afterSecond = await getTabs(page)
  expect(afterSecond).toHaveLength(afterFirst.length)
  expect(afterSecond.filter((tab) => tab.name === 'co.md')).toHaveLength(1)
  expect(afterSecond.find((tab) => tab.name === 'co.md')?.id).toBe(first?.id)
  expect(afterSecond.find((tab) => tab.name === 'co.md')?.active).toBe(true)

  await assertNoPageError(page, 'Ctrl+P 重复打开')
})

test('无匹配给一句话；Esc 关面板、不新增标签、焦点回编辑器', async ({ page }) => {
  await boot(page)
  const before = await getTabs(page)

  await page.keyboard.press('Control+P')
  await typeQuery(page, '不存在的文件')
  await expect(empty(page)).toBeVisible()
  // 钉整句人话（产品原文 `没有匹配「<query>」的文件`），不是只断言回显了输入串；同时列表不许留旧行。
  await expect(empty(page)).toContainText('没有匹配「不存在的文件」')
  await expect(items(page)).toHaveCount(0)

  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)

  expect(await getTabs(page)).toHaveLength(before.length)
  await expect.poll(() => editorFocused(page)).toBe(true)

  await assertNoPageError(page, 'Ctrl+P 取消')
})

test('↑↓ 换选中项：选中态机读换行，Enter 打开的是选中的那条', async ({ page }) => {
  await boot(page)

  await page.keyboard.press('Control+P')
  await expect(input(page)).toBeFocused()
  // `.md` 三条都命中（注入的三份文件全带这个后缀），列表长度给「换行」留出空间。
  await typeQuery(page, '.md')
  await expect(items(page)).toHaveCount(3)

  const paths = await itemPaths(page)
  const second = paths[1]
  if (second === undefined) throw new Error(`面板命中不足两条，无法验 ↑↓：${paths.join(',')}`)

  // 默认选中第一条。
  await expect(items(page).nth(0)).toHaveAttribute('data-selected', 'true')
  await expect(items(page).nth(0)).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('ArrowDown')
  await expect(items(page).nth(1)).toHaveAttribute('data-selected', 'true')
  await expect(items(page).nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(items(page).nth(0)).toHaveAttribute('data-selected', 'false')
  await expect(items(page).nth(0)).toHaveAttribute('aria-selected', 'false')

  // ↑ 回到第一条：证明方向键两头都接上了，不是只有 ↓。
  await page.keyboard.press('ArrowUp')
  await expect(items(page).nth(0)).toHaveAttribute('data-selected', 'true')
  await expect(items(page).nth(1)).toHaveAttribute('data-selected', 'false')

  // 再 ↓ 回第二条，回车必须开**第二条**（不是永远第一条）。
  await page.keyboard.press('ArrowDown')
  await expect(items(page).nth(1)).toHaveAttribute('data-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(panel(page)).toHaveCount(0)

  const openedName = second.split('/').at(-1) ?? second
  const expectedText = FILES.find((file) => file.path === second)?.text
  expect(expectedText, `选中的 ${second} 必须是注入过的文件`).toBeDefined()

  const tabs = await getTabs(page)
  const opened = tabs.find((tab) => tab.name === openedName)
  expect(opened, `回车后应打开选中的 ${openedName}`).toBeDefined()
  expect(opened?.active).toBe(true)
  expect(tabs.filter((tab) => tab.active)).toHaveLength(1)
  expect(await getMarkdown(page)).toBe(expectedText)

  await assertNoPageError(page, 'Ctrl+P ↑↓ 选择后打开')
})

test('空查询列最近打开：最近优先，条数不超过上限 10', async ({ page }) => {
  await boot(page)

  // 走真用户路径开两篇：最近打开记账在开档链路里（面板自己不另存一份）。
  await openViaTree(page, 'notes/alpha.md')
  await openViaTree(page, 'notes/beta.md')

  await page.keyboard.press('Control+P')
  await expect(panel(page)).toBeVisible()
  await expect(input(page)).toBeFocused()
  // 不键入任何字：面板直接列「最近打开」。
  await expect(input(page)).toHaveValue('')

  await expect(items(page).first()).toHaveAttribute('data-path', 'notes/beta.md')
  await expect.poll(() => itemPaths(page)).toHaveLength(2)
  const paths = await itemPaths(page)
  expect(paths.slice(0, 2)).toEqual(['notes/beta.md', 'notes/alpha.md'])

  // 上限口径只断「不超过 10」：数值真相源是 host 的 RECENT_FILES_LIMIT，spec 不复制常数。
  expect(paths.length).toBeLessThanOrEqual(10)

  // 最近打开那一行也是「回车就开」：选第一条回车，打开的就是最新那篇。
  await page.keyboard.press('Enter')
  await expect(panel(page)).toHaveCount(0)
  const active = (await getTabs(page)).find((tab) => tab.active)
  expect(active?.name).toBe('beta.md')
  expect(await getMarkdown(page)).toBe('# beta')

  await assertNoPageError(page, 'Ctrl+P 最近打开')
})

test('面板只是导航：无匹配 Enter／Esc 后标签、盘面、正文一字不变', async ({ page }) => {
  await boot(page)
  await openViaTree(page, 'notes/alpha.md')

  const tabsBefore = await getTabs(page)
  const markdownBefore = await getMarkdown(page)
  const tableBefore = workspaceTablePaths(await getWorkspaceTable(page))

  await page.keyboard.press('Control+P')
  await expect(input(page)).toBeFocused()
  await typeQuery(page, '不存在的文件')
  await expect(empty(page)).toBeVisible()

  // 无匹配时回车：没有可打开的条目，标签不许变。
  await page.keyboard.press('Enter')
  expect((await getTabs(page)).map((tab) => tab.id)).toEqual(tabsBefore.map((tab) => tab.id))

  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)

  const tabsAfter = await getTabs(page)
  // id 集合逐一致：多一个标签、少一个标签、换了 id 都抓得住。
  expect(tabsAfter.map((tab) => tab.id)).toEqual(tabsBefore.map((tab) => tab.id))
  expect(tabsAfter.map((tab) => tab.name)).toEqual(tabsBefore.map((tab) => tab.name))
  expect(tabsAfter.find((tab) => tab.active)?.id).toBe(tabsBefore.find((tab) => tab.active)?.id)
  // 盘面（虚拟工作区表）逐条不变：Ctrl+P 不新建、不写盘。
  expect(workspaceTablePaths(await getWorkspaceTable(page))).toEqual(tableBefore)
  // 正文一字不变：既有打开链路没被顺手重读／覆盖。
  expect(await getMarkdown(page)).toBe(markdownBefore)
  await expect.poll(() => editorFocused(page)).toBe(true)

  await assertNoPageError(page, 'Ctrl+P 不新建不写盘')
})

test('焦点被 Tab 移出输入框后，Esc 仍能关面板且不打开文件', async ({ page }) => {
  await boot(page)
  // 先开一篇：标签集合非空，「Esc 是取消」才有可比的基线。
  await openViaTree(page, 'notes/alpha.md')

  const tabsBefore = await getTabs(page)
  const markdownBefore = await getMarkdown(page)

  await page.keyboard.press('Control+P')
  await expect(panel(page)).toBeVisible()
  await expect(input(page)).toBeFocused()

  // 真键盘 Tab：这一格盯的就是「焦点不在输入框 → 面板还关不关得掉」。
  await page.keyboard.press('Tab')
  // 不假设焦点去哪——先机读确认它确实离开了输入框（`8d886fd7` 之前，Esc 只挂输入框那支）。
  await expect(input(page)).not.toBeFocused()
  const focusAfterTab = await page.evaluate(() => {
    const active = document.activeElement
    if (active === null) return '(null)'
    const testId = active.getAttribute('data-testid')
    const where = active.closest('.cm-editor') === null ? '' : '（在 .cm-editor 内）'
    return `${active.tagName.toLowerCase()}${testId === null ? '' : `[${testId}]`}${where}`
  })

  // Tab 只挪焦点：面板必须还开着，否则下面那一下 Esc 什么也证明不了。
  await expect(panel(page)).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)

  // Esc 是取消：一个文件都不许打开，标签 id 集合与打开前逐一致。
  const tabsAfter = await getTabs(page)
  expect(
    tabsAfter.map((tab) => tab.id),
    `焦点在 ${focusAfterTab} 时按的 Esc`,
  ).toEqual(tabsBefore.map((tab) => tab.id))
  expect(await getMarkdown(page)).toBe(markdownBefore)
  await expect.poll(() => editorFocused(page)).toBe(true)

  await assertNoPageError(page, 'Ctrl+P 焦点移出输入框后 Esc 关闭')
})
