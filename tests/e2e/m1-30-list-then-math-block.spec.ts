/**
 * M1-30 正式回归（打字 + 装载三条腿常驻绿，`test.fail()` ×0；票 docs/tickets/m1-30-list-then-math-block-rangeerror.md）。
 *
 * 缺陷（QA 六臂跑批臂1 炸出、Chief 2026-11-15 升 P1）：列表项后无空行紧跟块公式，
 * 装饰层抛 `RangeError: Decorations that replace line breaks may not be specified
 * via plugins`。四行最小件（v6 臂1 合成件同构，装载即炸）：
 *   - 项 7
 *   $$
 *   x=8
 *   $$
 * 机理（Core 钉死，file:line 全带入票面）：remark 判顶层 math 块打断列表续行、
 * lezer 无数学扩展把 `$$\nx=8\n$$` 折进列表项惰性续行（双后端分歧）→ 段落→
 * mathBlock 改判失败（scan.ts:641-644）→ 整段 guard 放过（decorations.ts:1135）
 * → scanInlineMath 纯文本配对把跨三行 `$$…$$` 配成行内（math.ts:127-154）→
 * 行内装饰走 ViewPlugin 通道（preview.ts:913），撞 CM6「跨行 replace 不得经
 * plugin」硬约束。
 * 修法（Chief 裁定，M1-30 范围）= 通道守卫：插件通道禁跨行 replace，降级源码
 * 展示 + 降级留痕（console.warn，不许完全静默）；remark 对齐拆段归 M1-31
 * （Typora 正解，块级 KaTeX 渲染）。
 *
 * M1-31 已落（2026-11-15，拆段修法）：本 spec 三条腿的 list+`$$` 构造拆段后走
 * 块级 widget，跨行行内 span 从源头消失，守卫不再触发——原断言④「降级留痕 ≥1」
 * 翻转为「守卫零签名」（前提翻转＝M1-31 验收①预期，非放宽断言，Chief 裁定
 * 2026-11-15）；README「不钉 .katex」同令落库改真钉（.katex-display 块级渲染）。
 * 守卫「降级可观测」机制钉由软换行族 jsdom 三钉承接（preview-crossline.test.ts
 * 钉2/钉3/钉4 换防后各仍有一条真钉）。
 *
 * 三条腿：
 * ① 打字路径——真实键序打出四行件（细节见下）；
 * ② 装载路径四行件——`loadMarkdown`（= 打回探针 v6 同构件）；
 * ③ 装载路径 v6 臂1 14KB 合成件——`makeV6Arm1Doc()` 逐字节复现（1209 rows /
 *   14003 B，sha `49d773c1…` 见票面），验收条「原 v6 六臂合成文档 loadMarkdown
 *   不再炸」的常驻仪器；list+`$$` 紧邻构造全文高密度（首个邻接在第 10 行），
 *   修前此件装载实炸（v6 臂1 原始炸件）。
 *
 * 打字腿细节：browser 模式无会话恢复，起始即空 untitled 文档，直接真实键序打出
 * 四行件（比 loadMarkdown('') 少一个空串语义假设）。**Enter 会自动续 `- ` 前缀**
 * （commands.ts:347-352 continueMarkup → insertNewlineContinueMarkup），故列表行
 * Enter 后 Backspace×2 剥前缀再造裸 `$$` 行，即 v6 臂1 的惰性续行构造。断言序：
 * ① pageerror 零该签名 RangeError（先断；本地数组断言不动页面，页若冻结也能精确归因）；
 * ② assertNoPageError 兜底（打字全程任何页内异常都不许有）；
 * ③ 构造在场：doc 含 `- 项 7` / `$$` / `x=8`（宽松包含，防输入规则改写文本，不钉行号）；
 * ④ 守卫零签名（M1-31 前提翻转，原「降级留痕 ≥1」）：console 不得出现
 *   `[preview] M1-30 通道守卫` 签名——拆段后该构造不再进守卫（M1-31 验收①）；
 * ⑤ 块级渲染真钉（原「**不钉 `.katex`**」的翻转，Chief 裁定落库改真钉）：
 *   四行件 `$$…$$` 渲染为块级 KaTeX（.katex-display 出 DOM），源码不再露出。
 * 装载两腿断言同口径：loadMarkdown 完成点 = 桥内 poll 取回一致（全文相等，构造
 * 在场由它覆盖，不另断言）＋ 零 pageerror ＋ 守卫零签名 ＋ .katex-display 在场
 * （v6 件 ≥1，不钉总数——全量窗渲染口径归性能票）。
 *
 * 删壳与入库记录（QA 2026-11-15，HEAD=`abddf89` 真环境=playwright 自起 webServer
 * + vite.preview.config.mts，车道无残留 server）：
 * - 打字腿绊线壳（Chief 令「不要只留 sha」入库 `ec29ea2`）实测 **×2 expected-to-
 *   fail-but-passed** 后删壳，断言一字不改（M1-3 同款先例）。trace 验真：④的
 *   warning 非噪声，是守卫本人两条签名（`[preview] M1-30 通道守卫…type=widget:
 *   math-inline range=[6,15)` 与 `type=atomic range=[6,15)`），与 Core jsdom 实证
 *   的两路完全一致，全程零 error。
 * - 装载两腿入库时守卫已在 HEAD：两遍实测绿，直接以绿测试入库，不设壳。
 * - 历史教训备案：本票 Standards 轴曾据「修后装载仍炸、零守卫痕迹」打回
 *   （`ec29ea2`），后证实为 QA 自己的 alias 探针 server 残留子进程（pnpm 壳被杀、
 *   vite node 子进程未死）被 playwright `reuseExistingServer` 复用，页面吃到
 *   b7282f7 无守卫旧码；而「服务代码已验含守卫」的 curl 打的是另一台 4199 对照
 *   server——测量对象错了，打回撤回（群报 2026-11-15，Chief 合判见票面）。
 *   教训：杀 vite 必须核到 node 子进程；跑批前 /proc 扫车道；验「页面吃到什么」
 *   必须打页面实际加载的那台 server。
 *
 * 已知用途备案（M1-24，只记一句不重开）：此异常在真机上走不走渲染层捕获点、
 * 错误边界接不接得住，是 M1-24 诊断面的活场景；M1-24 已判过。
 */
import { expect, test } from '@playwright/test'
import { assertNoPageError, loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * v6 臂1 合成件生成器（/tmp/m1-26-dump.mjs 的 `makeDoc(14000, 20261115, 'short')`
 * 原文移植，LCG 确定；探针期已验与臂1 件逐字节一致：1209 rows / 14003 B）。
 * 测试内对行数/字节数再断言一次，生成器漂移即红，防「以为在钉臂1 件其实在钉别的」。
 */
function makeV6Arm1Doc(): string {
  const targetBytes = 14000
  let s = 20261115 >>> 0
  // LCG 原文为逗号运算符单行箭头，这里拆成语句块（等价，过 lint）。
  const rng = () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
  const encoder = new TextEncoder()
  const byteLen = (line: string) => encoder.encode(line).length
  const lines: string[] = []
  let bytes = 0
  let noteN = 0
  let i = 0
  while (bytes < targetBytes) {
    const r = rng()
    let chunk: string[]
    if (r < 0.08) chunk = [`## 节 ${i}`]
    else if (r < 0.18) chunk = [`- 项 ${i}`]
    else if (r < 0.24) chunk = [`| A${i} | B${i} |`, '| --- | --- |', `| a${i} | b${i} |`]
    else if (r < 0.29) chunk = ['```ts', `const v${i}=${i}`, '```']
    else if (r < 0.33) chunk = ['$$', `x=${i}`, '$$']
    else if (r < 0.37) chunk = [`脚注[^${++noteN}] $a+${i}$`]
    else chunk = [`第${i}段。`]
    for (const line of chunk) {
      lines.push(line)
      bytes += byteLen(line) + 1
    }
    i += 1
  }
  return lines.join('\n') + '\n'
}

test.describe('M1-30 列表项后无空行紧跟块公式（打字路径回归）', () => {
  test('M1-30: 打字构造列表+块公式四行件，全程零跨行 replace RangeError 且降级留痕', async ({
    page,
  }) => {
    // 原绊线壳删除记录（2026-11-15，HEAD=abddf89）：真环境 ×2 expected-to-fail-
    // but-passed 后删壳，断言一字不改（M1-3 同款先例）；登记见 tests/e2e/README.md。
    const pageErrors: string[] = []
    const warnings: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'warning') warnings.push(message.text())
    })

    await openApp(page)
    await requireBridge(page)

    // 真实键序打出四行件：- 项 7 / $$ / x=8 / $$。
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('- 项 7')
    await page.keyboard.press('Enter')
    // Enter 自动续 `- ` 前缀（commands.ts:347-352），Backspace×2 剥前缀 → 裸行。
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Backspace')
    await page.keyboard.type('$$')
    await page.keyboard.press('Enter')
    await page.keyboard.type('x=8')
    await page.keyboard.press('Enter')
    await page.keyboard.type('$$')
    await page.keyboard.press('Enter')

    // ① 缺陷签名：装饰层跨行 replace 走 plugin 通道的 RangeError（先断，精确归因）。
    const signature = pageErrors.filter((message) =>
      message.includes('Decorations that replace line breaks'),
    )
    expect(
      signature,
      'M1-30 绊线：打字路径不得抛装饰层跨行 replace RangeError',
    ).toEqual([])

    // ② 兜底：打字全程任何页内异常都不许有（含错误边界外的静默崩溃形态）。
    await assertNoPageError(page, 'M1-30 打字构造四行件全程')

    // ③ 构造在场（宽松包含：防输入规则改写文本；不钉行号字面）。
    const doc = await page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? '')
    expect(doc, '四行件构造必须在文档里（打字路径产物）').toContain('- 项 7')
    expect(doc).toContain('$$')
    expect(doc).toContain('x=8')

    // ④ M1-31 前提翻转（Chief 裁定 2026-11-15；非放宽断言）：拆段修后四行件的
    // `$$…$$` 走块级 widget，跨行行内 replace 从源头消失，守卫不再触发——原断言
    // 「降级留痕 ≥1」翻转为「守卫零签名」。守卫「降级可观测」的可观测钉在软换行
    // 族 jsdom（preview-crossline.test.ts 钉3/钉4 换防后仍各有一条真钉）。
    expect(
      warnings.filter((message) => message.includes('[preview] M1-30 通道守卫')),
      'M1-31 验收①：拆段后守卫不得再触发（原降级留痕断言前提翻转）',
    ).toEqual([])

    // ⑤ 块级渲染真钉（README「不钉 .katex」落库改真钉，Chief 裁定 2026-11-15）：
    // 四行件渲染为块级 KaTeX，`$$` 源码不再露出；四行件恰一对围栏，钉 count=1。
    await expect(
      page.locator('.cm-content .katex-display'),
      'M1-31 验收①：四行件块级 KaTeX 渲染在 DOM',
    ).toHaveCount(1)
  })
})

test.describe('M1-30 列表项后无空行紧跟块公式（装载路径回归）', () => {
  test('M1-30: loadMarkdown 装载四行件不炸且降级留痕', async ({ page }) => {
    // 入库即绿（2026-11-15，HEAD=abddf89 ×2 实测：装载完成 + 零 pageerror + 守卫
    // warn 两条签名在场，trace 验真）。四行件 = 打回探针 v6 同构件。
    const pageErrors: string[] = []
    const warnings: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'warning') warnings.push(message.text())
    })

    await openApp(page)
    await requireBridge(page)

    // 完成点 = 桥内 poll 取回文本一致（构造在场由全文相等覆盖）。
    await loadMarkdown(page, '- 项 7\n$$\nx=8\n$$\n')

    // ① 缺陷签名 + ② 兜底：装载全程零页内异常（含被边界捕获记账的形态）。
    expect(
      pageErrors.filter((message) =>
        message.includes('Decorations that replace line breaks'),
      ),
      'M1-30 回归：装载路径不得抛装饰层跨行 replace RangeError',
    ).toEqual([])
    await assertNoPageError(page, 'M1-30 装载四行件全程')

    // ③ M1-31 前提翻转（同打字腿④，非放宽断言）：装载的四行件拆段后守卫零签名，
    // 原断言「降级留痕 ≥1」翻转。
    expect(
      warnings.filter((message) => message.includes('[preview] M1-30 通道守卫')),
      'M1-31 验收①：装载路径拆段后守卫不得再触发',
    ).toEqual([])

    // ④ 块级渲染真钉（同打字腿⑤）：四行件恰一对围栏，.katex-display 钉 count=1。
    await expect(
      page.locator('.cm-content .katex-display'),
      'M1-31 验收①：装载路径块级 KaTeX 渲染在 DOM',
    ).toHaveCount(1)
  })

  test('M1-30: loadMarkdown 装载 v6 臂1 14KB 合成件不炸且降级留痕', async ({ page }) => {
    // 验收条「原 v6 六臂合成文档 loadMarkdown 不再炸」的常驻仪器。修前此件装载
    // 实炸（v6 臂1 原始炸件，list+$$ 紧邻构造全文高密度）；入库时守卫已在 HEAD，
    // 与四行装载腿同批 ×2 实测绿。
    const doc = makeV6Arm1Doc()
    // 生成器身份钉：漂移即红，防「以为在钉臂1 件其实在钉别的」。
    expect(doc.split('\n').length - 1, 'v6 臂1 件行数漂移').toBe(1209)
    expect(new TextEncoder().encode(doc).length, 'v6 臂1 件字节数漂移').toBe(14003)

    const warnings: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'warning') warnings.push(message.text())
    })

    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, doc)
    await assertNoPageError(page, 'M1-30 装载 v6 臂1 件全程')

    // ④ M1-31 前提翻转（同前两腿，非放宽断言）：14KB 件的 list+`$$` 高密度构造
    // 拆段后全部走块级渲染，守卫不再有触发面——「降级留痕 ≥1」翻转为零签名。
    expect(
      warnings.filter((message) => message.includes('[preview] M1-30 通道守卫')),
      'M1-31 验收①：14KB 件拆段后守卫不得再触发',
    ).toEqual([])

    // ⑤ 块级渲染真钉：全文高密度拆段构造至少一件块级 KaTeX 在 DOM（围栏对数
    // 由生成器决定，这里不钉总数——全量窗渲染口径归性能票）。
    await expect(
      page.locator('.cm-content .katex-display'),
      'M1-31：14KB 件块级 KaTeX 渲染在 DOM',
    ).not.toHaveCount(0)
  })
})
