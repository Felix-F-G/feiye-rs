import { expect, test, type Locator } from '@playwright/test'
import { assertNoPageError, loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M1-28 硬要求③「恶意 message 不产可执行 HTML」的 E2E 腿（浏览器真实 KaTeX 路径）。
 *
 * 分工（Chief 2026-11-15 路由）：单测腿在 `packages/widgets`（render.test.ts，stub classify）
 * 钉「转义不漏」；本腿喂**真载荷**走真路径——
 * `\begin{<img src=x onerror=alert(1)>}x\end` 让 KaTeX 抛真 ParseError，
 * `rawMessage` 原文携带载荷（`No such environment: <img src=x onerror=alert(1)>`，
 * /tmp 探针实测，position=6）。适配器 `classify` 把 rawMessage 原样交给摘要，
 * 面板若漏转义，载荷就从文本升级成真节点（img 加载失败即触发 onerror）。
 *
 * 「摘要含载荷原文」是双重断言：既是转义证据，也证明走的是真 classify 路径
 * （info 为 null 时摘要退化为「渲染失败」通用文案，本断言会立刻红）。
 */

const IMG_PAYLOAD = '<img src=x onerror=alert(1)>'
const SCRIPT_PAYLOAD = '<script>alert(1)</script>'

/** 块级公式 fixture：首行标题让光标落在非活动块外（活动块渲染源码、不渲染 widget）。 */
function doc(tex: string): string {
  return `# M1-28\n\n$$\n${tex}\n$$\n`
}

test.describe('M1-28：math 错误面板不产可执行 HTML（真实 KaTeX）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  // 面板契约（packages/widgets/src/render/math.ts）：块级根 div + p 摘要 + pre 源码；
  // 源码内唯一合法后代是位置标记 span.md-math-error__token。标签集收紧到白名单，
  // 任何新增标签（含 KaTeX 兜底 DOM）都会红——错误态面板不许可执行面扩大。
  async function auditPanel(panel: Locator) {
    return panel.evaluate((el) => {
      const tags = new Set<string>()
      const onAttrs: string[] = []
      for (const node of el.querySelectorAll('*')) {
        tags.add(node.tagName.toLowerCase())
        for (const attr of Array.from(node.attributes)) {
          if (attr.name.toLowerCase().startsWith('on')) {
            onAttrs.push(`${node.tagName.toLowerCase()}@${attr.name.toLowerCase()}`)
          }
        }
      }
      return { tags: [...tags].sort(), onAttrs, html: el.innerHTML }
    })
  }

  test('真 ParseError 携带 img/onerror 载荷：面板零脚本节点、零 on* 属性、零 pageerror', async ({
    page,
  }) => {
    const tex = `\\begin{${IMG_PAYLOAD}}x\\end`
    await loadMarkdown(page, doc(tex), 'm1-28-img-payload.md')

    const panel = page.locator('.cm-content .md-math--error')
    await expect(panel).toHaveCount(1)
    await expect(panel).toHaveAttribute('data-md-state', 'error')
    await expect(panel).toHaveAttribute('role', 'alert')

    // 真路径证据：摘要是 KaTeX rawMessage 原文，载荷只以文本形式骑在里面
    await expect(panel.locator('.md-math-error__summary')).toHaveText(
      `No such environment: ${IMG_PAYLOAD}`,
    )
    // 源码原文完整保留（textContent 不受转义影响）
    await expect(panel.locator('.md-math-error__source')).toHaveText(tex)

    const audit = await auditPanel(panel)
    expect(audit.tags).toEqual(['p', 'pre', 'span'])
    expect(audit.onAttrs).toEqual([])
    // innerHTML 里不许出现未转义载荷（转义后应为 &lt;img … &gt;，不会以标签形式出现）
    expect(audit.html).not.toContain('<img')
    expect(audit.html).not.toContain('<script')
    expect(audit.html).not.toContain('<iframe')

    await assertNoPageError(page, 'M1-28 img 载荷载入')
  })

  test('真 ParseError 携带 <script> 载荷：不产 script 节点、零 on* 属性、零 pageerror', async ({
    page,
  }) => {
    const tex = `\\begin{${SCRIPT_PAYLOAD}}x\\end`
    await loadMarkdown(page, doc(tex), 'm1-28-script-payload.md')

    const panel = page.locator('.cm-content .md-math--error')
    await expect(panel).toHaveCount(1)
    await expect(panel.locator('.md-math-error__summary')).toHaveText(
      `No such environment: ${SCRIPT_PAYLOAD}`,
    )
    await expect(panel.locator('.md-math-error__source')).toHaveText(tex)

    const audit = await auditPanel(panel)
    expect(audit.tags).toEqual(['p', 'pre', 'span'])
    expect(audit.onAttrs).toEqual([])
    expect(audit.html).not.toContain('<script')
    expect(audit.html).not.toContain('<img')

    await assertNoPageError(page, 'M1-28 script 载荷载入')
  })
})
