/**
 * M1-39 三标签跨标签粘贴压测常驻 e2e（QA；来源 M1-24 关票轮 Chief 裁定 1 转出：
 * 「三标签压测 e2e：M1-24 范围不含它（崩溃根因已由 M1-34 五臂覆盖），转出另立 P3
 * 『三标签跨标签粘贴压测常驻 e2e』，QA 写区、不进 0.6.0 门」。
 * 票 docs/tickets/m1-39-three-tab-paste-stress-e2e.md。）
 *
 * 断言三支（票面验收 2）：
 * ① 无崩溃/错误边界页——全程 assertNoPageError ＋ `.diag-fallback`（M1-24 错误
 *   边界卡）逐轮＋终态恒 0；
 * ② 标签间内容独立不串——每轮粘贴后当前激活标签 poll 到本段锚点（串到别的标签
 *   ＝当前标签等不到锚点，必红）；终态三标签全文逐字等值（期望＝初始文本＋按序
 *   四个压测段，任何串扰/丢失/改写都红）；
 * ③ 压测轮次后编辑器操作面仍正常——甲标签输入抽查（单字 type 在场）＋一步撤销
 *   （m1-10 先例：短 type 一步撤净，CM history 分组验真）＋撤销不伤已粘贴内容
 *   （末段锚点仍在）。
 *
 * 粘贴走真实键序：`navigator.clipboard.writeText`（playwright.config.ts 已授
 * clipboard-read/write，M1-1 派工口径不用 execCommand 绕）→ 聚焦编辑器 →
 * Control+End 归文末 → Control+v。不走桥 dispatch——压测对象是浏览器真实
 * paste 通道到 CM6 的整条路径。
 *
 * 与 M1-34 五臂的分工（票面「对照面」）：五臂在单测面钉崩溃根因机理；本票只在
 * 行为面钉「三标签反复跨标签粘贴大文本不崩、不串、操作面存活」，不重复断言机理。
 *
 * 规模选值（票面 Notes 授权「按 CI 时长余量定，注释写明选值理由」）：单段
 * 115 行 ≈1.36KB 混合语法（列表/引用/表格/围栏/行内公式——逼满渲染面），3 标签 ×
 * 4 轮 ＝ 12 次粘贴，每标签终态 ≈463 行 ≈5.6KB（小于 M1-30 装载腿 v6 臂1 件
 * 14KB）；单用例 30s 上限留 ≥2 倍余量（首跑 7.3s，实测余量 4.1 倍）。数字按
 * Architect 双轴实测订正（2026-11-15，初版误写 99 行 ≈3.3KB / ≈400 行 ≈13KB）。
 * 如撞线按 AGENTS 超时余量纪律处置
 * （只放宽一次、机理进注释），不许反复加时间。
 */
import { expect, test } from '@playwright/test'
import {
  activateTab,
  assertNoPageError,
  getMarkdown,
  openApp,
  openTab,
  requireBridge,
} from './bridge'

const TAGS = ['甲', '乙', '丙'] as const
const ROUNDS = 4

const tabName = (tag: string): string => `压测${tag}.md`
const initOf = (tag: string): string => `# 压测${tag}\n\n${tag}首行锚点。\n`

/**
 * 确定性压测段生成器：`id = 甲R2` 这类标签×轮次唯一 id 贯穿全部行，锚点
 * `甲R2尾行` 在三份文档里互斥（poll 不会误判他标签内容）。行行有块级或行内
 * 装饰（列表/引用/表格/围栏/行内公式/加粗），逼满混合预览渲染面。
 */
function buildSegment(tag: string, round: number): string {
  const id = `${tag}R${round}`
  const lines: string[] = [`## ${id} 压测段`, '']
  for (let i = 1; i <= 8; i++) {
    lines.push(
      `- ${id} 列表项 ${i}`,
      '',
      `> ${id} 引用行 ${i}`,
      '',
      '| 列一 | 列二 |',
      '| --- | --- |',
      `| ${id}a${i} | ${id}b${i} |`,
      '',
      '```ts',
      `const ${id}_${i} = ${i}`,
      '```',
      '',
      `${id} 行内 $${id}-${i}$ 与 **加粗**。`,
      '',
    )
  }
  lines.push(`${id}尾行`)
  return lines.join('\n') + '\n'
}

/** 终态期望：初始文本 + 按轮次顺序拼四个压测段（粘贴全部追加在文末，顺序确定）。 */
function expectedOf(tag: string): string {
  return (
    initOf(tag) +
    Array.from({ length: ROUNDS }, (_, k) => buildSegment(tag, k + 1)).join('')
  )
}

test.describe('M1-39 三标签跨标签粘贴压测（白屏线常驻防回归）', () => {
  test('M1-39: 三标签建立＋12 次跨标签粘贴大文本——不崩、无错误边界卡、内容不串、操作面存活', async ({
    page,
  }) => {
    await openApp(page)
    await requireBridge(page)

    // 三标签建立（后开自动激活；外壳可能自带的初始标签按名字取不到，不碍事——
    // 本票不重复 M0-7 的标签基础断言面）。
    for (const tag of TAGS) await openTab(page, tabName(tag), initOf(tag))

    // 压测循环：每轮三个标签轮流激活、真实键序粘贴本标签本轮段。
    for (let round = 1; round <= ROUNDS; round++) {
      for (const tag of TAGS) {
        expect(await activateTab(page, tabName(tag))).toBe(true)
        await page.locator('.cm-content').click()
        await page.keyboard.press('Control+End')
        await page.evaluate(
          (text) => navigator.clipboard.writeText(text),
          buildSegment(tag, round),
        )
        await page.keyboard.press('Control+v')
        // 完成点＝本段锚点在当前激活标签出现；串到别的标签则这里等不到，必红。
        await expect.poll(() => getMarkdown(page)).toContain(`${tag}R${round}尾行`)
        // ① 逐轮核：错误边界卡不得出现。
        await expect(page.locator('.diag-fallback')).toHaveCount(0)
      }
    }

    // ③ 操作面抽查（甲标签）：输入在场 → 一步撤销撤净 → 撤销不伤已粘贴内容。
    expect(await activateTab(page, tabName('甲'))).toBe(true)
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('抽')
    await expect.poll(() => getMarkdown(page)).toContain('抽')
    await page.keyboard.press('Control+z')
    await expect.poll(() => getMarkdown(page)).not.toContain('抽')
    await expect.poll(() => getMarkdown(page)).toContain('甲R4尾行')

    // ② 终态：三标签全文逐字等值（初始 + 按序四段）——串扰/丢失/改写必红。
    for (const tag of TAGS) {
      expect(await activateTab(page, tabName(tag))).toBe(true)
      await expect.poll(() => getMarkdown(page)).toBe(expectedOf(tag))
      await expect(page.locator('.diag-fallback')).toHaveCount(0)
    }

    // ① 兜底：全程零页内异常（含被错误边界捕获记账的形态）。
    await assertNoPageError(page, 'M1-39 三标签粘贴压测全程')
  })
})
