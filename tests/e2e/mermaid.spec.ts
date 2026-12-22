import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-4 验收第 1 条（` ```mermaid ` 块非活动渲染 SVG）的浏览器链路回归。
 *
 * 为什么需要这条：`widgets` 侧单测全部注入假适配器 / 假加载器，测不到
 * 「组合根注入了 `createMermaidRenderer()`」与「真 mermaid 在真浏览器里出图」。
 * 假实现产不出 `<svg>` + `<style>` 这套结构，所以它能拦住
 * 「diagram 换回空实现」「mermaid 被当作普通代码块降级」两类回归。
 *
 * 容器内渲染依赖 DejaVu 字体（`tests/e2e/setup-container.sh`），
 * 但本用例只断言 SVG 结构，不做像素比对，字体缺失不会造成假失败。
 */
const FIXTURE = readFileSync(
  fileURLToPath(new URL('../fixtures/markdown/mermaid-widget.md', import.meta.url)),
  'utf8',
)

test.describe('M0-4：Mermaid 走真适配器渲染', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('非活动块的 mermaid 围栏渲染成自带样式的 SVG，而不是源码', async ({ page }) => {
    await loadMarkdown(page, FIXTURE, 'mermaid-widget.md')

    const widget = page.locator('.cm-content .md-widget--mermaid')
    await expect(widget).toHaveCount(1)

    // 异步出图：骨架 → ready。懒加载 mermaid（约 3MB）+ 首次 initialize 需要时间。
    const diagram = page.locator('.cm-content .md-diagram[data-md-state="ready"]')
    await expect(diagram).toHaveCount(1, { timeout: 30_000 })

    // 真 mermaid 才有 svg；占位/降级只会有骨架 span 或源码 pre。
    const svg = diagram.locator('svg')
    await expect(svg).toHaveCount(1)
    await expect(svg).toBeVisible()

    // 颜色随图走（ADR-0005）：mermaid 把主题色写进 SVG 内的 <style>，
    // 净化器必须保住它，否则图在暗色主题/导出物里是黑白。
    await expect(diagram.locator('svg style')).not.toHaveCount(0)

    // 结构断言：flowchart 的节点与边都出来了（只看有没有画出图，不断言具体坐标）。
    await expect(diagram.locator('svg .node')).not.toHaveCount(0)
    await expect(diagram.locator('svg path')).not.toHaveCount(0)

    // 源码兜底不该出现：出图成功后围栏源码不在可见文本里。
    await expect(page.locator('.cm-content .md-diagram__skeleton')).toHaveCount(0)

    // 渲染不污染文档。
    expect(await getMarkdown(page)).toBe(FIXTURE)
  })

  test('语法错误的围栏降级为源码 + 错误信息，不抛到编辑器', async ({ page }) => {
    const broken = '# 坏图\n\n下面这张图写错了。\n\n```mermaid\n这不是一张图\n```\n'
    await loadMarkdown(page, broken, 'mermaid-broken.md')

    const error = page.locator('.cm-content .md-diagram--error')
    await expect(error).toHaveCount(1, { timeout: 30_000 })
    await expect(error).toHaveAttribute('data-md-state', 'error')

    // 不吞内容：源码仍然可读。
    await expect(error.locator('.md-widget__source')).toContainText('这不是一张图')

    // 编辑器没被拖垮：文档内容仍可取回、仍可继续编辑。
    expect(await getMarkdown(page)).toBe(broken)
  })
})
