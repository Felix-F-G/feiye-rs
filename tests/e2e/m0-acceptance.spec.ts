/**
 * M0-14：M0 端到端验收场景包（QA 写区 `tests/**`）。
 *
 * 这组用例是 **M0 的退出证据**，不是回归全集：每个场景对应票面一条验收，
 * 断言只覆盖「跨模块真的接上了」的部分；单模块细节由各自单测负责，这里不重复。
 *
 * 票面 8 个场景的落点（缺口逐条写明，不拿空断言凑数）：
 *   1. 工作区 → 文件树 → 混合预览    → 场景 1（注入假目录句柄，见 `installFakeWorkspace`）
 *   2. 光标进标题显示源码、改完再渲染 → 场景 2
 *   3. 图片与公式渲染 / 活动块回源码  → 场景 3
 *   4. 大纲点击跳转                  → 场景 4
 *   5. 多标签内容与光标独立          → 场景 5
 *   6. 自动保存                      → 场景 6（**只到「停顿后写盘 + 状态栏」**，见下）
 *   7. 导出 HTML                     → 场景 7（M0-28 接线，`7279592` 起；浏览器模式断言下载产物）
 *   8. 亮/暗主题切换、无布局崩坏      → 场景 8
 *
 * **缺口一（已关闭，留痕）：场景 7 导出 HTML 曾经没有可点入口。**
 * M0 中途核实过：`packages/export` 的 `exportHtml()` 是纯函数包，`apps/desktop` 里
 * 没有任何 `@md-studio/export` 的 import，渲染层也没有导出按钮——当时只记缺口、
 * 不写假绿空壳。M0-28 补了真实入口（菜单 + 快捷键 + 按钮，走 typed IPC / 浏览器下载降级），
 * 场景 7 现在断言的是**产物内容**：标题、表格、公式、Shiki 高亮、零脚本、无 front matter 泄漏。
 *
 * **缺口二：场景 6 的「重载后内容仍在」在浏览器模式验不了。**
 * 浏览器适配器没有 `FileSystemFileHandle`，有 `pathHint` 也只是降级成下载，
 * 没有可写回的磁盘目标；崩溃恢复的 journal 桥只在 Electron 主进程存在
 * （`journalBridge === null` 时整条链路关掉）。所以这里断到「停顿后真的交给
 * FileService 写盘 + 状态栏『已自动保存』+ 落盘内容等于当前正文」，
 * 「重载后仍在」由 `journal.test.ts` / `autosave.test.ts` / `electron-file-service.test.ts`
 * 覆盖，真机证据等 Electron 窗口能起的时候补。
 *
 * 失败时留证据由 `tests/playwright.config.ts` 负责：`screenshot: 'only-on-failure'`、
 * `trace: 'retain-on-failure'`（本地 `retries: 0`，用 first-retry 会一条 trace 都不留）。
 */
import { expect, test, type Page } from '@playwright/test'

import { readFileSync } from 'node:fs'

import {
  activateTab,
  getMarkdown,
  getTabs,
  loadMarkdown,
  openApp,
  openTab,
  requireBridge,
} from './bridge'

/** 场景 1 的工作区内容：标题 + 段落（含行内加粗）+ 列表，覆盖票面那三类块。 */
const WORKSPACE_MD = '# 场景一标题\n\n第一段正文，含 **加粗**。\n\n- 列表甲\n- 列表乙\n'

/**
 * 场景三专用真图（SVG intrinsic 300×114）。
 *
 * M1-180（Chief 2026-11-23T10:31Z 判 B 案）：夹具图片真高必须 **≥114，勿换回 1px**。
 * 机理：M1-164 给块级图占位补了 114px 下限（内容区 3 行盒约 82px＋上下各 16px）。1px 图
 * `load` 后 tile 从 114 塌到约 59px，而短文档下 `contentHeight == scrollerScrollHeight`
 * 让 CM6 的 `measureContent` 恒 false、整轮跳过 `measureVisibleLineHeights`——高度表停在
 * 114 估高，图下方各块模型 top 比真实 DOM 偏约 47px，点「末段活动行」的落点被映射到上方
 * 块级公式上（签名 `.katex` 2→1）。真高 ≥114 的图 tile 不塌，高度表与 DOM 不再分叉。
 * 1px 图下点击映射下偏 55–89px 是产品 bug，归 M1-181（widget 异步改高后未置重测）。
 */
const PNG_REAL =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMDAiIGhlaWdodD0iMTE0Ij48cmVjdCB3aWR0aD0iMzAwIiBoZWlnaHQ9IjExNCIgZmlsbD0iI2NmZDhlMyIvPjwvc3ZnPg=='

/**
 * 给页面注入一个假的 `showDirectoryPicker`：浏览器工作区服务只认这个 API，
 * 而 headless 里真选择器弹不出来（也没有用户手势）。注入后 `available` 才为 true，
 * 「选择文件夹」按钮才会亮。
 *
 * 目录树故意放三样东西，各验一件事：
 *   - `笔记/场景一.md`：子目录要先展开才能点到（折叠状态是默认）；
 *   - `README.md`：根目录里的 md 直接可见；
 *   - `图.png`：非 Markdown 必须被过滤掉（`MARKDOWN` 正则在工作区服务里）。
 */
async function installFakeWorkspace(page: Page): Promise<void> {
  await page.addInitScript((markdown: string) => {
    interface FakeFile {
      readonly name: string
      readonly kind: 'file'
      getFile(): Promise<{ text(): Promise<string> }>
    }
    interface FakeDir {
      readonly name: string
      readonly kind: 'directory'
      values(): AsyncIterable<FakeFile | FakeDir>
    }

    const file = (name: string, text: string): FakeFile => ({
      name,
      kind: 'file',
      getFile: async () => ({ text: async () => text }),
    })

    const dir = (name: string, children: readonly (FakeFile | FakeDir)[]): FakeDir => ({
      name,
      kind: 'directory',
      // 工作区服务用 `for await (… of handle.values())` 遍历，必须是异步可迭代
      values: async function* values() {
        for (const child of children) yield child
      },
    })

    const tree = dir('验收工作区', [
      dir('笔记', [file('场景一.md', markdown)]),
      file('README.md', '# 自述\n'),
      file('图.png', 'not markdown'),
    ])

    const scope = window as unknown as { showDirectoryPicker?: () => Promise<unknown> }
    scope.showDirectoryPicker = async () => tree
  }, WORKSPACE_MD)
}

/** 侧栏文件树里的某一项（按可见名字取，不猜 DOM 层级）。 */
const treeItem = (page: Page, name: string) =>
  page.locator('.tree__item').filter({ hasText: name }).first()

/**
 * 光标所在的 `.cm-line` 在 `.cm-content` 里的行号（0 基）；没有选区返回 -1。
 *
 * 不用 `.cm-activeLine`：本编辑器没装 `highlightActiveLine()`，混合预览自己管活动块，
 * 那个类根本不会出现（M0-6 实测踩过）。
 */
async function selectionLineIndex(page: Page): Promise<number> {
  return page.evaluate(() => {
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0) return -1
    const anchor = selection.anchorNode
    const element = anchor instanceof Element ? anchor : anchor?.parentElement
    const line = element?.closest('.cm-line')
    const content = line?.closest('.cm-content')
    if (!line || !content) return -1
    return Array.from(content.querySelectorAll('.cm-line')).indexOf(line)
  })
}

/**
 * 按可见顺序取第 N 行（0 基）。**只对短文档用**：CM6 只渲染视口内的行，
 * 长文档里 DOM 行号 ≠ 文档行号（场景 4 踩过，40 变成了 14）。
 */
const line = (page: Page, index: number) => page.locator('.cm-content .cm-line').nth(index)

/** 光标所在行的可见文本（长文档也能用：它走的是真实选区，不是 DOM 行号）。 */
async function selectionLineText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const selection = window.getSelection()
    const anchor = selection?.anchorNode
    const element = anchor instanceof Element ? anchor : anchor?.parentElement
    return element?.closest('.cm-line')?.textContent ?? ''
  })
}

test.describe('M0-14 验收场景包', () => {
  test('场景 1：打开工作区 → 文件树选文件 → 混合预览渲染标题/段落/列表', async ({ page }) => {
    await installFakeWorkspace(page)
    await openApp(page)
    await requireBridge(page)

    // 「选择文件夹」在浏览器里本来不可用；注入假选择器后才该可用（别让 disabled 混过去）
    const openFolder = page.getByTestId('open-folder')
    await expect(openFolder).toBeEnabled()
    await openFolder.click()

    // 侧栏根部显示工作区名，说明 `choose()` → `scan()` 这条链真的走完了
    await expect(page.locator('.app__sidebar-root')).toHaveText('验收工作区')

    // 非 Markdown 被过滤：树里没有「图.png」
    await expect(page.locator('.tree__item', { hasText: '图.png' })).toHaveCount(0)

    // 子目录默认折叠，点开才出现里面的文件（扫描不预取内容）
    const notes = treeItem(page, '笔记')
    await expect(notes).toHaveAttribute('aria-expanded', 'false')
    await notes.click()
    await expect(notes).toHaveAttribute('aria-expanded', 'true')

    await treeItem(page, '场景一.md').click()

    // 打开后成为活动标签，编辑器里是文件内容
    await expect(page.locator('.tab__label', { hasText: '场景一.md' })).toHaveCount(1)
    await expect.poll(() => getMarkdown(page)).toBe(WORKSPACE_MD)

    // 列表与段落是非活动块：定界符（`- `）不出现，文字在
    await expect(page.locator('.cm-md-li--bullet')).toHaveCount(2)
    await expect(page.locator('.cm-content')).toContainText('第一段正文')

    // 标题默认是活动块（光标在文档开头），点正文让它转为非活动块后再看渲染结果
    await page.locator('.cm-content .cm-line', { hasText: '第一段正文' }).click()
    await expect(page.locator('.cm-md-h1').first()).toHaveText('场景一标题')
    await expect(line(page, 0)).not.toContainText('#')
  })

  test('场景 2：光标进标题显示源码，修改后非活动块重新渲染', async ({ page }) => {
    const doc = '# 标题甲\n\n正文乙。\n\n## 标题丙\n'
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, doc, '场景二.md')

    // 光标停在末行，上面两个标题都是非活动块：`#` 被隐藏
    await page.locator('.cm-content .cm-line', { hasText: '标题丙' }).click()
    await expect(line(page, 0)).toHaveText('标题甲')

    // 点第一行：活动块回到源码，`#` 重新可见
    await page.locator('.cm-content .cm-line', { hasText: '标题甲' }).click()
    await expect.poll(() => selectionLineIndex(page)).toBe(0)
    await expect(line(page, 0)).toContainText('# 标题甲')

    // 在活动块里改字：文档变，且光标移到别处后新内容按渲染态显示
    await page.keyboard.press('End')
    await page.keyboard.type('改')
    await expect.poll(() => getMarkdown(page)).toContain('# 标题甲改')

    await page.locator('.cm-content .cm-line', { hasText: '正文乙' }).click()
    await expect(line(page, 0)).toHaveText('标题甲改')
    await expect(line(page, 0)).not.toContainText('#')
    // 正文块自己现在也是非活动块，仍在
    await expect(page.locator('.cm-content')).toContainText('正文乙')
  })

  test('场景 3：图片与公式在非活动块渲染，活动块回到源码', async ({ page }) => {
    const doc = [
      '# 场景三',
      '',
      `![数据图](${PNG_REAL})`,
      '',
      '行内 $a^2 + b^2 = c^2$ 公式。',
      '',
      '$$',
      String.raw`\frac{a}{b}`,
      '$$',
      '',
      '末段活动行。',
      '',
    ].join('\n')

    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, doc, '场景三.md')
    await page.locator('.cm-content .cm-line', { hasText: '末段活动行' }).click()

    // 图片：真的解码成功（naturalWidth > 0），不是占位也不是源码
    const image = page.locator('.cm-content img.md-image')
    await expect(image).toHaveCount(1)
    await expect
      .poll(async () => image.evaluate((node) => (node as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0)

    // 公式：行内一个、块级一个，都是真 KaTeX 结构（占位表产不出 `.katex`）
    await expect(page.locator('.cm-content .katex')).toHaveCount(2)
    await expect(page.locator('.cm-content .md-widget--math-inline')).toHaveCount(1)
    await expect(page.locator('.cm-content .md-widget--math-block')).toHaveCount(1)
    // M1-74 迁移（探针 P0 实证 2026-11-16）：独占段图经 M1-69 升格块级 widget——
    // 该行的 .cm-line 被 widget 元素整行替换（探针 topChildren：widget 是 .cm-content
    // 直接子元素），.cm-line DOM 序号整体移位，旧 locator line(page,2) 实点图下方空行
    // ＝断言收 "" 的机理。非活动态改钉「渲染为块级 tile、不露源码」：
    await expect(page.locator('.cm-content [data-md-kind="image"]')).toHaveCount(1)
    await expect(page.locator('.cm-content')).not.toContainText('![')

    // 点图片块本体：该块回到源码（探针 P1/P2/P3：tile 中心/左缘/右缘三点均回源码），
    // 公式仍是渲染态（活动性按块算，不按整篇——math-block widget 不受牵动）
    await page.locator('.cm-content [data-md-kind="image"]').click()
    await expect(page.locator('.cm-content [data-md-kind="image"]')).toHaveCount(0)
    await expect(page.locator('.cm-content')).toContainText('![')
    await expect(page.locator('.cm-content .katex')).toHaveCount(2)

    // 渲染不污染文档：桥取回的仍是原文
    expect(await getMarkdown(page)).toBe(doc)
  })

  test('场景 4：大纲点击跳转到对应标题', async ({ page }) => {
    const long = Array.from({ length: 50 }, (_, i) => `# H${String(i + 1).padStart(2, '0')}`).join(
      '\n',
    )
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, long, '场景四.md')

    const items = page.locator('[data-outline-key]')
    await expect(items).toHaveCount(50)

    const scroller = page.locator('.cm-scroller')
    const before = await scroller.evaluate((el) => el.scrollTop)

    await items.nth(40).click()
    // 三个可见完成点：高亮、光标真的落在该行、编辑区真的滚了
    await expect(items.nth(40)).toHaveAttribute('aria-current', 'location')
    // 长文档不能用 DOM 行号（只渲染视口内的行），这里断「光标所在行的文字是该标题」
    await expect.poll(() => selectionLineText(page)).toContain('H41')
    await expect.poll(async () => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(before)
  })

  test('场景 5：多标签切换后各自内容与光标独立', async ({ page }) => {
    const docA = ['# 甲文档', '', '甲一', '', '甲二', '', '甲三', ''].join('\n')
    const docB = ['# 乙文档', '', '乙一', '', '乙二', '', '乙三', ''].join('\n')

    await openApp(page)
    await requireBridge(page)
    await openTab(page, '甲.md', docA)
    await openTab(page, '乙.md', docB)

    // 甲：光标停在第 3 行
    expect(await activateTab(page, '甲.md')).toBe(true)
    await expect.poll(() => getMarkdown(page)).toBe(docA)
    await page.locator('.cm-content .cm-line', { hasText: '甲二' }).click()
    await expect.poll(() => selectionLineIndex(page)).toBe(4)
    // 改一个字：证明改动只落在甲（先 End，避免点击落点让断言依赖字形宽度）
    await page.keyboard.press('End')
    await page.keyboard.type('X')
    await expect.poll(() => getMarkdown(page)).toContain('甲二X')

    // 乙：内容与光标都是自己的
    expect(await activateTab(page, '乙.md')).toBe(true)
    await expect.poll(() => getMarkdown(page)).toBe(docB)
    await page.locator('.cm-content .cm-line', { hasText: '乙一' }).click()
    await expect.poll(() => selectionLineIndex(page)).toBe(2)

    // 切回甲：内容仍是改过的甲，光标回到甲原来的行（不是乙的行）
    expect(await activateTab(page, '甲.md')).toBe(true)
    await expect.poll(() => getMarkdown(page)).toContain('甲二X')
    await expect.poll(() => selectionLineIndex(page)).toBe(4)

    const tabs = await getTabs(page)
    const mine = tabs.filter((tab) => tab.name === '甲.md' || tab.name === '乙.md')
    expect(mine.map((tab) => tab.dirty)).toEqual([true, false])
  })

  test('场景 6：改动触发自动保存 → 停顿后真的写盘，状态栏报「已自动保存」', async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    // 有 `pathHint` 才会被自动保存排进队列（未命名文档由 journal 兜底，浏览器没有 journal）
    await openTab(page, '自动.md', '# 自动保存\n\n原正文。\n', '/docs/自动.md')

    // 把间隔调到最小值（这是产品暴露的输入框，不是内部 hack）
    await page.getByTestId('open-settings').click()
    await page.getByTestId('autosave-toggle').check()
    await page.getByTestId('autosave-interval').fill('0.5')
    await page.getByRole('button', { name: '关闭设置' }).click()

    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('追加。')

    // 写盘证据：浏览器适配器没有句柄时降级成下载，等的就是这次「保存链路真的跑了」
    const download = await page.waitForEvent('download', { timeout: 15_000 })
    const expected = await getMarkdown(page)
    expect(expected).toContain('追加。')
    const savedPath = await download.path()
    expect(savedPath, '自动保存必须真的交付给 FileService（这里落成下载）').toBeTruthy()
    expect(readFileSync(savedPath as string, 'utf8')).toBe(expected)

    await expect(page.locator('.app__meta')).toContainText('已自动保存 自动.md')
  })

  test('场景 7：导出 HTML → 下载产物含标题/表格/公式/高亮，零脚本且无 front matter 泄漏', async ({
    page,
  }) => {
    await openApp(page)
    await requireBridge(page)

    // 同时压四件事：front matter 的 `title` 优先于正文标题、表格、行内公式、围栏代码块。
    const doc = [
      '---',
      'title: 导出标题',
      '---',
      '',
      '# 正文标题',
      '',
      '| 列甲 | 列乙 |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '行内公式 $a^2+b^2=c^2$。',
      '',
      '```ts',
      'const answer = 42',
      '```',
      '',
    ].join('\n')
    await loadMarkdown(page, doc, '导出样例.md')

    // 导出要真的跑完整条链路：点按钮 → 渲染 → 经 FileService 交付。
    // 浏览器适配器降级成下载（没有另存为对话框），所以等下载事件、再读回字节。
    const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
    await page.getByTestId('export-html').click()
    const download = await downloadPromise
    // 本容器 Chromium 的 `suggestedFilename()` 恒为 "download"（实测），不拿它断言；
    // 文件名看状态栏，内容看下载文件本身。
    const savedPath = await download.path()
    expect(savedPath, '导出必须真的交付给 FileService（这里落成下载）').toBeTruthy()
    const html = readFileSync(savedPath as string, 'utf8')

    // 标题：front matter 的 `title` 赢了正文的 `# 正文标题`
    expect(html).toContain('<title>导出标题</title>')
    // 表格：GFM 表格真的渲染成 <table>，不是源码
    expect(html).toMatch(/<table\b/)
    expect(html).toContain('<td')
    // 公式：KaTeX 产物（`$…$` 已被渲染，源码里的 `$` 不该出现在正文）
    expect(html).toContain('class="katex"')
    // 代码高亮：Shiki 的类名与内联色（dev 模式走真实动态 import，不是降级纯文本）
    expect(html).toMatch(/class="shiki[^"]*"/)
    expect(html).toContain('color:#')
    // 零脚本：导出产物不许带 <script>（CSP ≥ 5 项、零脚本是票面红线）
    expect(html).not.toMatch(/<script\b/i)
    // front matter 不泄漏：YAML 原文与两条 `---` 都不该进正文
    expect(html).not.toContain('title: 导出标题')
    expect(html).not.toMatch(/<p>\s*---\s*<\/p>/)

    // 状态栏反馈：下载降级路径要报出文件名（不是一句无声的成功）
    await expect(page.locator('.app__meta')).toContainText('已下载到默认下载目录：导出样例.html')
  })

  test('场景 8：亮/暗主题切换 → 关键颜色变量变化且无布局崩坏', async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, '# 主题\n\n正文一段。\n\n- 列表\n', '场景八.md')
    await page.getByTestId('open-settings').click()

    /** 取四个关键位置的已计算颜色，用来证明「token 真的接上了」而不只是切了属性。 */
    const colors = (): Promise<Record<string, string>> =>
      page.evaluate(() => {
        const style = (selector: string): string => {
          const element = document.querySelector(selector)
          return element ? getComputedStyle(element).color : ''
        }
        const bg = (selector: string): string => {
          const element = document.querySelector(selector)
          return element ? getComputedStyle(element).backgroundColor : ''
        }
        return {
          body: bg('body'),
          text: style('.cm-content'),
          heading: style('.cm-md-h1'),
          panel: bg('.settings__panel, [data-testid="settings-panel"]'),
        }
      })

    await page.getByTestId('theme-light').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    const light = await colors()

    const boxBefore = await page
      .locator('.cm-content')
      .evaluate((el) => el.getBoundingClientRect().toJSON())

    await page.getByTestId('theme-dark').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    const dark = await colors()

    // 「换过色了」：正文与标题颜色必须真的变
    expect(dark.text).not.toBe(light.text)
    expect(dark.heading).not.toBe(light.heading)
    // 「换对了色」：正文背景比浅色主题暗一倍以上（只断言 != 白 拦不住「属性切了但样式没接」）
    const mean = (color: string): number => {
      const channels = (color.match(/\d+(?:\.\d+)?/g) ?? []).slice(0, 3).map(Number)
      return channels.reduce((sum, value) => sum + value, 0) / channels.length
    }
    expect(mean(dark.body)).toBeLessThan(mean(light.body) / 2)

    // 无布局崩坏：编辑区几何不变、编辑器与工具栏仍可见、页面没抛错（pageerror 由 openApp 收集）
    const boxAfter = await page
      .locator('.cm-content')
      .evaluate((el) => el.getBoundingClientRect().toJSON())
    expect(Math.abs(boxAfter.width - boxBefore.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(boxAfter.left - boxBefore.left)).toBeLessThanOrEqual(1)
    expect(boxAfter.height).toBeGreaterThan(0)
    await expect(page.locator('.cm-editor')).toBeVisible()
    await expect(page.getByTestId('open-settings')).toBeVisible()
  })
})
