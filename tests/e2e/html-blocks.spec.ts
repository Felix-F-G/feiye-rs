import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getEditorSelection, loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * S07 绊线（`docs/parity/test-strategy.md` §4.5）：HTML 块 / 行内 HTML / 注释，
 * 对应矩阵 CB-13、CI-6、TY-15（票 M0-23）。
 *
 * 分两类：
 *   - **预期失败**（`test.fail`）：**本文件已清零**（2026-11-12）。details 块内空行这条
 *     在 Core 的 `3b95aac`（`parseFragment` 与 `parseDocument` 同口径合并未闭合块级 HTML）
 *     之后实测「expected to fail, but passed」，已按规矩删掉 `.fail`，断言未改。
 *     行内 HTML 与注释两条更早在 `01fe55f` 翻真、`9b366d9` 删壳。
 *   - **常绿**：details 交互、script 不执行、空行两段互不吞并、数量断言、行内 HTML、注释、
 *     块内空行不切断 details——全部普通断言当回归锁，将来谁改坏了会真红。
 *
 * 票面原验收第 3 条（非活动块 `innerText` 不含 `<script`）与第 5 条（script 块
 * 「整块按源码显示」）互斥——源码显示出来必然含 `<script`。**Chief 2026-11-12 裁定**
 * 改写为：DOM 里不存在 `<script>` 元素、没有 `on*` 事件属性、没有 `iframe` /
 * `svg onload`、没有 `javascript:` 可执行 URL；`<script` 只允许作为转义后的文本出现。
 * 本文件按这个口径断言（证据由 QA 提出，票面 M0-23 由 Widgets 同步）。
 */
const FIXTURE = readFileSync(
  fileURLToPath(new URL('../fixtures/markdown/html-blocks.md', import.meta.url)),
  'utf8',
)

const WIDGET = '.md-widget[data-md-kind="html"]'

/**
 * 数量断言必须按块容器取：行内 HTML（kbd/sup/video 降级）也带 `data-md-kind="html"`，
 * 用 `WIDGET` 会把行内 widget 一起数进去（实测 6 块 / 10 个整体 widget）。
 */
const BLOCK_WIDGET = '.md-widget--block[data-md-kind="html"]'

/**
 * 光标停在文末活动行，使它上方所有块处于非活动态（活动块按选区跳过隐藏）。
 * 直接点那一行而不是 `Control+End`：外壳没挂 `highlightActiveLine()`，没有活动行类可断言。
 */
async function parkCursorAtEnd(page: Page, marker = '光标停在这一行'): Promise<void> {
  const content = page.locator('.cm-content')
  await content.locator('.cm-line', { hasText: marker }).click()
  await expect(content).toContainText(marker)
}

async function loadFixture(page: Page): Promise<void> {
  await loadMarkdown(page, FIXTURE, 'html-blocks.md')
  await parkCursorAtEnd(page)
}

test.describe('S07 HTML 沙箱', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1200 })
    await openApp(page)
    await requireBridge(page)
  })

  test('块级：块内空行不切断 details，闭合标签不漏正文', async ({ page }) => {
    await loadFixture(page)
    const content = page.locator('.cm-content')
    const text = await content.innerText()

    // 判据是「看不到源码定界符」，不是「类名挂上了」。
    expect(text).not.toContain('</details>')
    expect(text).not.toContain('</div>')
    expect(text).not.toContain('</table>')
    // 块内两个段落都必须落在 details 里（否则就是被空行切断了）。
    await expect(content.locator(WIDGET, { hasText: '折叠段落二' })).toHaveCount(1)
    await expect(content.locator(WIDGET, { hasText: '点我展开' })).toContainText('折叠段落一')
  })

  test('块级：每段恰好一个 widget（数量断言，不是 ≥1）', async ({ page }) => {
    await loadFixture(page)
    const content = page.locator('.cm-content')

    // 目标块数：details / 单行 div / table / 空行两段 div / script 源码兜底 = 6。
    // `<video>` 是段落里的行内 HTML（一行两个标签，不构成 HTML flow），不算块级；
    // 纯注释块净化后为空，按票面「不占视觉高度」整块不渲染，也不产 widget。
    // 取块容器 `BLOCK_WIDGET`：行内 widget 也带 `data-md-kind="html"`，按整体取会数成 10。
    await expect(content.locator(BLOCK_WIDGET)).toHaveCount(6)
    await expect(content.locator(BLOCK_WIDGET, { hasText: '第一段 div' })).toHaveCount(1)
    await expect(content.locator(BLOCK_WIDGET, { hasText: '第二段 div' })).toHaveCount(1)
  })

  test('details：summary 可见，点击可展开、再点可折叠（M1-65：native 全链不认领）', async ({
    page,
  }) => {
    await loadFixture(page)
    const content = page.locator('.cm-content')

    const details = content.locator('details')
    await expect(details.locator('summary')).toBeVisible()
    // 前置自证：native 盖标到位（戳缺失时这里先红并指名，不许红在 toggle 断言上）。
    await expect(details.locator('summary')).toHaveAttribute('data-md-action', 'native')
    await expect(details).not.toHaveAttribute('open', '')

    const before = await getEditorSelection(page)
    expect(before).not.toBeNull()

    await details.locator('summary').click()
    await expect(details).toHaveAttribute('open', '')
    // 块仍渲染态：widget 在场、details 源码不露出、光标一字未动（native 吞链，
    // Core 红测「单击 summary 光标 30→0」的真 e2e 面）。
    await expect(content.locator(BLOCK_WIDGET, { hasText: '点我展开' })).toHaveCount(1)
    expect(await content.innerText()).not.toContain('<details')
    expect(await getEditorSelection(page)).toEqual(before)

    await details.locator('summary').click()
    await expect(details).not.toHaveAttribute('open', '')
    await expect(content.locator(BLOCK_WIDGET, { hasText: '点我展开' })).toHaveCount(1)
    expect(await content.innerText()).not.toContain('<details')
    expect(await getEditorSelection(page)).toEqual(before)
  })

  test('html 块内 <a>：plain 单击不导航不进源码；Ctrl+单击恰好一次经 host 通道打开（M1-65）', async ({
    page,
  }) => {
    // 独立文档，不动共享 fixture（避免牵连上面 toHaveCount(6) 的数量断言）。浏览器腿
    // openExternal＝window.open（renderer-host.ts），popup 是 host 通道的唯一可观测
    // 出口。
    const doc = [
      '段落一',
      '',
      '<div class="anchor-box">',
      '<a href="https://x.example/target">外链文字</a>',
      '</div>',
      '',
      '光标停在这一行',
    ].join('\n')
    await loadMarkdown(page, doc, 'html-anchor.md')
    await parkCursorAtEnd(page)
    const before = await getEditorSelection(page)
    const content = page.locator('.cm-content')
    const anchor = content.locator('a[data-md-action="open-link"]')

    // 前置自证：盖标到位（open-link 戳＋data-href＝href 原文；缺失时先红并指名）。
    await expect(anchor).toBeVisible()
    await expect(anchor).toHaveAttribute('data-href', 'https://x.example/target')

    const popups: Page[] = []
    page.on('popup', (p) => void popups.push(p))
    const urlBefore = page.url()

    // plain 单击：主页面不被导航接管（Electron「原生整页导航永不进窗口」的浏览器腿
    // 替身）、widget 不摘除、源码不露出；光标一字不动——Chief 终裁（2026-11-16）：
    // open-link plain mousedown 归吞链，与 details native 吞链同机理（ADR-0013 补丁
    // 订正 3：「光标不动，不落块内、亦不落块边界」）。「光标落块边界」正是本次修掉
    // 的病相，断言钉死不放宽，不给病相留退路。
    await anchor.click()
    expect(page.url()).toBe(urlBefore)
    await expect(anchor).toBeVisible()
    expect(await content.innerText()).not.toContain('<a href')
    const sel = await getEditorSelection(page)
    expect(sel).toEqual(before)

    // Ctrl+单击：links handler（Ctrl+mousedown→openLink）是唯一开链通道，必须恰好
    // 一个 popup（双开即红）；主页面 URL 仍不变、widget 仍在、光标不再动。
    //
    // 环境适配（Chief 批 2026-11-16；把环境噪声从断言里摘掉，非放松断言）：href 的
    // `.example` 是 RFC 2606 保留 TLD，容器内代理隧道连不出——popup trace 实证请求
    // URL＝href 原文（host 通道传参无误）、失败 net::ERR_TUNNEL_CONNECTION_FAILED、
    // 落 chrome-error://chromewebdata/；本断言在真实导航下从未绿过（此前每轮 plain
    // 腿先红，此处没执行到）。context.route 拦截在代理/DNS 之前生效，fulfill 让
    // popup 真正落到目标 URL；只拦这一个 href，期望值钉到完整路径。
    await page.context().route(
      (u) => u.href === 'https://x.example/target',
      (route) => route.fulfill({ status: 200, body: '' }),
    )
    await anchor.click({ modifiers: ['Control'] })
    await expect.poll(() => popups.length).toBe(1)
    await expect.poll(() => popups[0]!.url()).toContain('x.example/target')
    expect(page.url()).toBe(urlBefore)
    await expect(anchor).toBeVisible()
    expect(await getEditorSelection(page)).toEqual(sel)
  })

  /**
   * M1-71 等价性护栏（Chief 令 2026-11-16）：html 块 tile 的**非交互区**（非 a/summary，
   * 无 native 认领的普通文本处）plain 单击 → 露源码、光标落块内。
   *
   * 机理（Chief/Core 订正链 2026-11-16）：真机 html 块 tile 无 `data-md-widget-block` 戳
   * （registry 升格只写实例层 `create(ctx)`，不回写 descriptor；adapter 盖戳按声明位
   * `placement:'inline'`），映射（preview.ts `blockSourceEdit`）对它永不命中；plain 单击
   * 走 M1-55 放行 → CM6 内建落点（widget tile 区间两端之一）→ M0-17 活动块摘 tile 露源码。
   *
   * 本腿只钉**端态**，不钉戳的有无：M1-71 改 `stampWidget` 按实际布局盖戳后映射路径
   * 变真，其端态（blockContentStartOf＝内容首，块区间 [5,49] 内）与本兜底端态等价，
   * 腿必须仍绿——两条机理、一个端态，改戳不许改行为。
   *
   * 注意与上一条腿的口径分工：anchor（open-link）plain 单击归吞链、光标不动（M1-65/ADR-0013
   * 订正 3）；本腿点非交互区、走放行，光标必须动。两个口径并存，都钉死。
   */
  test('html 块非交互区：plain 单击露源码、光标落块内（M1-71 等价性护栏）', async ({ page }) => {
    // 独立文档，不动共享 fixture（避免牵连 toHaveCount(6) 数量断言）。
    // doc 归一化坐标：行2 `<div class="plain-box">` 起点 5，行4 `</div>` 止于 49
    // ——块源码区间 [5,49]；兜底落区间两端之一，M1-71 后映射落内容首（5）。
    const doc = [
      '段落一',
      '',
      '<div class="plain-box">',
      '<p>块内普通文字</p>',
      '</div>',
      '',
      '光标停在这一行',
    ].join('\n')
    await loadMarkdown(page, doc, 'html-plain-box.md')
    await parkCursorAtEnd(page)
    const before = await getEditorSelection(page)
    expect(before).not.toBeNull()
    const content = page.locator('.cm-content')
    const tile = content.locator(BLOCK_WIDGET, { hasText: '块内普通文字' })

    // 前置自证：tile 在场（渲染态）。不钉「无块戳」——M1-71 改戳后此断言必翻，
    // 前置只证被点击面存在。
    await expect(tile).toHaveCount(1)

    // plain 单击块内普通文本（非交互区）。
    await tile.locator('p').click()

    // 端态一：源码露出、tile 摘除（M0-17 活动块）。
    await expect(content.locator(BLOCK_WIDGET)).toHaveCount(0)
    expect(await content.innerText()).toContain('<div class="plain-box">')
    // 端态二：光标落块源码区间内，且确已离开文末停泊位。
    const sel = await getEditorSelection(page)
    expect(sel).not.toBeNull()
    expect(sel!.head).toBeGreaterThanOrEqual(5)
    expect(sel!.head).toBeLessThanOrEqual(49)
    expect(sel).not.toEqual(before)

    // 可逆：光标移回停泊行，活动块收起，渲染态恢复（tile 回场、源码不露）。
    await parkCursorAtEnd(page)
    await expect(tile).toHaveCount(1)
    expect(await content.innerText()).not.toContain('<div')
  })

  test('script 块：不执行，整块按源码显示', async ({ page }) => {
    const scriptsBefore = await page.evaluate(() => document.scripts.length)
    await loadFixture(page)
    const content = page.locator('.cm-content')

    // 安全口径：不新增 script 元素、没有任何事件属性注入面。
    expect(await page.evaluate(() => document.scripts.length)).toBe(scriptsBefore)
    await expect(content.locator('script')).toHaveCount(0)
    await expect(content.locator('[onerror], [onload], [onclick]')).toHaveCount(0)
    await expect(content.locator('iframe')).toHaveCount(0)
    // Chief 裁定的其余两条：没有 svg（连 onload 注入面一起封），没有 javascript: 可执行 URL。
    await expect(content.locator('svg')).toHaveCount(0)
    const executableUrl = await content.evaluate((el) =>
      [...el.querySelectorAll('[href], [src]')].some((node) => {
        const value = `${node.getAttribute('href') ?? ''} ${node.getAttribute('src') ?? ''}`
        return /^\s*javascript:/i.test(value.trim())
      }),
    )
    expect(executableUrl).toBe(false)

    // 内容不静默消失：整块按源码显示，用户能看见自己写了什么、也能编辑。
    await expect(content).toContainText('document.body.dataset.injected')
  })

  test('行内 HTML：段落内渲染 kbd/sup，不整段变块 widget', async ({ page }) => {
    await loadFixture(page)
    const content = page.locator('.cm-content')

    await expect(content.locator('kbd')).toHaveCount(2)
    await expect(content.locator('sup')).toHaveCount(1)
    await expect(content.locator('sup')).toHaveText('2')

    const line = content.locator('.cm-line', { hasText: '是快捷键' })
    await expect(line).toContainText('Ctrl+B')
    // innerText 里不该看到尖括号定界符，也不该有块级 widget 把整段吞掉。
    expect(await line.innerText()).not.toContain('<kbd')
    await expect(line.locator('.md-widget--block')).toHaveCount(0)
  })

  test('注释：块级注释不占高度，行内注释不影响段落文本', async ({ page }) => {
    await loadFixture(page)
    const content = page.locator('.cm-content')
    const text = await content.innerText()

    expect(text).not.toContain('note: 这一行')
    expect(text).not.toContain('inline: 夹在句中')
    // 块级注释不占视觉高度：它的源码行不存在于渲染后的行结构里。
    await expect(content.locator('.cm-line', { hasText: 'note: 这一行' })).toHaveCount(0)

    // 行内注释前后文本仍在同一段，光标位置不受影响（两边文本都在）。
    const line = content.locator('.cm-line', { hasText: '两端文本与光标位置' })
    await expect(line).toContainText('是上标')
    await expect(line).toContainText('都不受影响')
    await expect(line.locator('.md-widget--block')).toHaveCount(0)
  })

  test('空行分隔的两段 HTML：各自成块、互不吞并', async ({ page }) => {
    await loadFixture(page)
    const content = page.locator('.cm-content')

    await expect(content.locator(WIDGET, { hasText: '第一段 div' })).toHaveCount(1)
    await expect(content.locator(WIDGET, { hasText: '第二段 div' })).toHaveCount(1)
    // 两段各自独立：第一个 widget 里不该出现第二段的文本。
    await expect(content.locator(WIDGET, { hasText: '第一段 div' })).not.toContainText('第二段 div')
  })

  test('白名单外的 video：整段按源码显示，不执行、不产可执行元素', async ({ page }) => {
    await loadFixture(page)
    const content = page.locator('.cm-content')

    // `<video controls …></video>` 一行两个标签，属段落内行内 HTML；白名单不收 video，
    // 所以按源码降级（v1 不扩白名单）。判据是「原文可见 + 没有可执行的 video 元素」。
    await expect(content).toContainText('missing.mp4')
    await expect(content.locator('video')).toHaveCount(0)
  })
})
