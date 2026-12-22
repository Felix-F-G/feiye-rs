import { expect, test } from '@playwright/test'
import {
  assertNoPageError,
  getMarkdown,
  loadMarkdown,
  openApp,
  requireBridge,
  toLf,
} from './bridge'

/**
 * M0-22 任务列表：checkbox widget 与源码写回（QA 验收，Chief 口径「轴归 QA」）。
 *
 * 断言口径来自票面 9 条验收 + Widgets 在 `0578867` 的实测（`dist/m0-22-shots-widgets/`）：
 *   - DOM：每行恰好一个 `.md-task-checkbox`，`tabindex=-1`、`appearance: auto`、checked 与源码一致；
 *   - 几何：实际盒子 = 正文字号的 1em（**不能用 `getComputedStyle(cb).fontSize` 判 1em**，
 *     UA 字号本身也是 1em、缺 `font-size: inherit` 时照样通过），盒心与正文中线差 ≤1px，与 `•` 不重叠；
 *     「正文中线」的参考系＝正文文字的 Range rect 中点，不是 `.cm-line` 的行盒中心（M1-216 后口径，
 *     见 `firstTaskGeometry` 里的注释：行盒中心随 line-height 漂、文字中点不漂）；
 *   - token：亮/暗 `accent-color` 计算值 = 根上 `--md-accent` 解出的值；
 *   - 交互：点击写回源码、两次点击后 `Ctrl+Z` 按步撤销、`[X]` 大小写往返、`Ctrl+Enter` 真键位。
 *
 * `Ctrl+Enter` 这条是回归钉：实现首版裸 `keymap.of` 被外壳 `defaultKeymap` 的
 * `Mod-Enter → insertBlankLine` 抢走（QA 真实应用实测插空行），修复见 `9296f85`。
 */

const DOC = '- [ ] 甲\n- [x] 乙\n- [X] 丙\n\n尾行\n'

interface TaskGeometry {
  readonly width: number
  readonly height: number
  readonly inlineSize: string
  readonly fontSize: string
  readonly bodyFontSize: string
  readonly appearance: string
  readonly accent: string
  readonly accentToken: string
  readonly tabIndex: number
  readonly checked: boolean
  readonly centerOffset: number
  readonly bulletRight: number | null
  readonly boxLeft: number
}

async function firstTaskGeometry(page: import('@playwright/test').Page): Promise<TaskGeometry> {
  return page.evaluate(() => {
    const box = document.querySelector<HTMLInputElement>('.md-task-checkbox')
    if (!box) throw new Error('找不到 .md-task-checkbox')
    const line = box.closest<HTMLElement>('.cm-line')
    if (!line) throw new Error('checkbox 不在 .cm-line 里')
    const style = getComputedStyle(box)
    const boxRect = box.getBoundingClientRect()
    const bullet = line.querySelector<HTMLElement>('.md-marker--bullet')
    const bulletRect = bullet?.getBoundingClientRect() ?? null

    // 参考系＝正文文字的 Range rect 中点，不是 `.cm-line` 的行盒中心（M1-216 后 Chief 2026-11-27 令）。
    // 复选框是基线锚定（`themes/widgets.css:500` 的 `vertical-align: -0.15em`）：盒心钉在基线上方、
    // 行盒变高它也不重居中；而行盒几何中心跟着 line-height 下移，阈值于是随行高漂——1.7→1.8 时
    // 实测超到 1.0078125px（＝1＋1/128px，半个版式量化格，比一个设备像素小 16 倍）。
    // 文字 Range rect 的中点是字形盒（本机 DejaVu 16px 下 19px 高）的中点，跟基线走、与 line-height
    // 解耦：27.1875 与 28.796875 两种行盒下实测都是 0.109375px，所以 `≤1` 原样保留。
    // 只取正文文字：`.md-marker`（如 `•`）与 widget DOM 不算「正文」，混进来会把中线拽向标记。
    const textNodes: Text[] = []
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node as Text
      if (!text.nodeValue || text.nodeValue.trim() === '') continue
      if (text.parentElement?.closest('.md-marker, [contenteditable="false"]')) continue
      textNodes.push(text)
    }
    if (textNodes.length === 0) throw new Error('任务行里找不到正文文字')
    const textRange = document.createRange()
    const firstText = textNodes[0]!
    const lastText = textNodes[textNodes.length - 1]!
    textRange.setStart(firstText, 0)
    textRange.setEnd(lastText, lastText.nodeValue!.length)
    const textRects = Array.from(textRange.getClientRects()).filter(
      (r) => r.width > 0 && r.height > 0,
    )
    if (textRects.length === 0) throw new Error('正文文字的 Range 量不到矩形')
    const textCenter =
      (Math.min(...textRects.map((r) => r.top)) + Math.max(...textRects.map((r) => r.bottom))) / 2

    // `--md-accent` 是自定义属性，getComputedStyle 直接读拿到的是原文（如 `#0969da`）；
    // 挂一个临时 span 用 `var()` 解成 rgb 才能和 accent-color 的计算值逐字比。
    const probe = document.createElement('span')
    probe.style.color = 'var(--md-accent)'
    document.body.appendChild(probe)
    const accentToken = getComputedStyle(probe).color
    probe.remove()

    return {
      width: boxRect.width,
      height: boxRect.height,
      inlineSize: style.inlineSize,
      fontSize: style.fontSize,
      bodyFontSize: getComputedStyle(document.body).fontSize,
      appearance: style.appearance,
      accent: style.accentColor,
      accentToken,
      tabIndex: box.tabIndex,
      checked: box.checked,
      centerOffset: Math.abs(boxRect.top + boxRect.height / 2 - textCenter),
      bulletRight: bulletRect?.right ?? null,
      boxLeft: boxRect.left,
    }
  })
}

async function readAccent(page: import('@playwright/test').Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.querySelector('.md-task-checkbox')!).accentColor)
}

test.describe('M0-22 任务列表 checkbox', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'task-list.md')
  })

  test('非活动块：每行一个 checkbox、源码不外露、checked 与源码一致', async ({ page }) => {
    // 载入后光标默认在文档开头，第一行是活动块（源码可见、无 widget）。
    // 先把光标挪到末尾的非任务行，三条任务行才都处于非活动态。
    await page.locator('.cm-content .cm-line').filter({ hasText: '尾行' }).click()
    const boxes = page.locator('.cm-content .md-task-checkbox')
    await expect(boxes).toHaveCount(3)

    for (const [index, expected] of [false, true, true].entries()) {
      await expect(boxes.nth(index)).toHaveAttribute('tabindex', '-1')
      expect(await boxes.nth(index).isChecked()).toBe(expected)
    }

    const lines = page.locator('.cm-content .cm-line').filter({ has: page.locator('.md-task-checkbox') })
    await expect(lines).toHaveCount(3)
    for (let index = 0; index < 3; index += 1) {
      const text = await lines.nth(index).innerText()
      expect(text).not.toContain('[ ]')
      expect(text).not.toContain('[x]')
      expect(text).not.toContain('[X]')
    }
    // 只读/编辑期口径：文档一个字都没被装饰改掉。
    expect(await getMarkdown(page)).toBe(toLf(DOC))
  })

  test('几何：盒子 = 正文 1em（16×16）、盒心与正文中线差 ≤1px、与 • 不重叠', async ({ page }) => {
    const g = await firstTaskGeometry(page)

    // 「实际盒子」才是 1em 的证据：input 不继承字号，缺 font-size: inherit 时
    // 计算值 fontSize 仍是 1em（UA 默认 13.33px 也算 1em），盒子却只有 0.833em。
    const bodyFont = Number.parseFloat(g.bodyFontSize)
    expect(g.fontSize).toBe(g.bodyFontSize)
    expect(g.inlineSize).toBe(`${bodyFont}px`)
    expect(Math.abs(g.width - bodyFont)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(g.height - bodyFont)).toBeLessThanOrEqual(0.5)

    expect(g.appearance).toBe('auto') // 只改颜色，不把原生勾选换成自绘
    expect(g.centerOffset).toBeLessThanOrEqual(1)

    expect(g.bulletRight).not.toBeNull()
    expect(g.bulletRight).toBeLessThan(g.boxLeft) // • 与 checkbox 不重叠、不双份
  })

  test('token：亮/暗 accent-color 都等于根上 --md-accent 解出的颜色', async ({ page }) => {
    const light = await firstTaskGeometry(page)
    expect(light.accent).toBe(light.accentToken)

    await page.getByTestId('open-settings').click()
    await page.getByTestId('theme-dark').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

    const darkAccent = await readAccent(page)
    const darkToken = await page.evaluate(() => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--md-accent)'
      document.body.appendChild(probe)
      const value = getComputedStyle(probe).color
      probe.remove()
      return value
    })
    expect(darkAccent).toBe(darkToken)
    expect(darkAccent).not.toBe(light.accent) // 暗色主题真的换了 token，不是继承亮色
  })

  test('点击写回源码；两次点击后 Ctrl+Z 按步撤销，不一次撤两步', async ({ page }) => {
    const content = page.locator('.cm-content')
    // 先点正文行拿到编辑器焦点（点 checkbox 不改焦点，mousedown 被 preventDefault）。
    await content.locator('.cm-line').filter({ hasText: '尾行' }).click()

    const boxes = content.locator('.md-task-checkbox')
    await boxes.nth(0).click()
    await expect.poll(() => getMarkdown(page)).toBe('- [x] 甲\n- [x] 乙\n- [X] 丙\n\n尾行\n')
    await boxes.nth(1).click()
    await expect.poll(() => getMarkdown(page)).toBe('- [x] 甲\n- [ ] 乙\n- [X] 丙\n\n尾行\n')

    // 第一次撤销只回退第二次点击（乙回到 [x]），不把两次勾选一起撤掉。
    await page.keyboard.press('Control+z')
    await expect.poll(() => getMarkdown(page)).toBe('- [x] 甲\n- [x] 乙\n- [X] 丙\n\n尾行\n')
    await page.keyboard.press('Control+z')
    await expect.poll(() => getMarkdown(page)).toBe(toLf(DOC))

    // 点击不改写其他行、不新增空行：上面每次都是逐字比对，这里再钉一次最终态。
    await expect(boxes.nth(0)).not.toBeChecked()
    await assertNoPageError(page, '点击与撤销')
  })

  test('大小写：点击 [X] 变 [ ]，再点回 [X]，不把小写强加给用户', async ({ page }) => {
    await page.locator('.cm-content .cm-line').filter({ hasText: '尾行' }).click()
    const boxes = page.locator('.cm-content .md-task-checkbox')
    await boxes.nth(2).click()
    await expect.poll(() => getMarkdown(page)).toBe('- [ ] 甲\n- [x] 乙\n- [ ] 丙\n\n尾行\n')
    await boxes.nth(2).click()
    await expect.poll(() => getMarkdown(page)).toBe(toLf(DOC))
  })

  test('Ctrl+Enter 真键位：切换光标所在行，不插空行、不吞非任务行', async ({ page }) => {
    const content = page.locator('.cm-content')
    // 点第一行右侧空白处把光标放进任务行（不点 checkbox，避免 sizeof 命中问题）。
    await content.click({ position: { x: 600, y: 8 } })

    await page.keyboard.press('Control+Enter')
    await expect.poll(() => getMarkdown(page)).toBe('- [x] 甲\n- [x] 乙\n- [X] 丙\n\n尾行\n')

    await page.keyboard.press('Control+Enter')
    await expect.poll(() => getMarkdown(page)).toBe(toLf(DOC))

    await assertNoPageError(page, 'Ctrl+Enter')
  })

  test('活动块：光标进任务行后源码可见，该行 widget 消失', async ({ page }) => {
    const content = page.locator('.cm-content')
    await content.click({ position: { x: 600, y: 8 } })

    const activeLine = content.locator('.cm-line').filter({ hasText: '甲' })
    await expect(activeLine).toContainText('[ ]')
    await expect(activeLine.locator('.md-task-checkbox')).toHaveCount(0)
    // 其他任务行不受影响。
    await expect(content.locator('.md-task-checkbox')).toHaveCount(2)
    expect(await getMarkdown(page)).toBe(toLf(DOC))
  })
})
