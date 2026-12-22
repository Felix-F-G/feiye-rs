import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { loadMarkdown, openApp } from './bridge'

// M1-17 列表松紧（loose/tight）：px 阈值回归护栏 + 跨侧一致性。
// 账本：docs/parity/syntax-coverage.md §8「CB-8 阈值口径」+ 实测回写（2026-11-15）。
// 判据两侧同语义（编辑期 Core `780ed69` decorations.listLoose 项内空行判定 /
// 导出 Widgets `fd9920b` walk.ts spread）：编辑期行类 cm-md-list--loose/--tight
// 落在扫描出的列表项每一行（多层 OR、宽松优先）；导出期宽松 ⇔ <li class="md-list-item">
// 直属子含 <p>（逐层独立判定）。六形状 fixture 与 Core decorations.test.ts /
// export export.test.ts 逐字同文（共同 fixture）。
// px 口径（2026-11-15 二改，Chief 令：M1-23 margin→padding 机制落地后换口径，
// 见票 docs/tickets/m1-23-hit-region-offset.md:109「QA px 断言两层」）：间距全部
// 进 border-box——相邻 rect 缝固定 0（可见间距由 padding 呈现），computed 读数
// tight paddingBlockStart 0 / loose paddingBlockStart 4px（--md-space-1），
// marginBlockStart 必须为 0（机制钉，防回退）。旧「loose 缝 ∈[3,6]px + margin
// 4px」口径衡量的是 margin 盒外间隙，随 494d2cd（widgets）/ `c1a184c`（theme.ts）
// 作废，由几何层接替；M1-17 票面历史证据不改（票 :110）。口径是回归护栏
// （拦松紧间距回归），不是 Typora 逐像素声明（Chief 2026-11-15 拍板）。

type ListLine = {
  text: string
  loose: boolean
  tight: boolean
  top: number
  bottom: number
  marginBlockStart: string
  paddingBlockStart: string
}

type Verdict = { loose: boolean; items: number }

const waitListLine = (page: Page, token: string) =>
  page.waitForFunction(
    (token: string) =>
      [...document.querySelectorAll('.cm-line')].some(
        (el) => /cm-md-list--/.test(el.className) && (el.textContent ?? '').includes(token),
      ),
    token,
  )

const listLines = (page: Page) =>
  page.evaluate<ListLine[]>(() =>
    [...document.querySelectorAll('.cm-line')]
      .filter((el) => /cm-md-list--(loose|tight)/.test(el.className))
      .map((el) => {
        const r = el.getBoundingClientRect()
        return {
          text: el.textContent ?? '',
          loose: el.classList.contains('cm-md-list--loose'),
          tight: el.classList.contains('cm-md-list--tight'),
          top: r.top,
          bottom: r.bottom,
          marginBlockStart: getComputedStyle(el).marginBlockStart,
          paddingBlockStart: getComputedStyle(el).paddingBlockStart,
        }
      }),
  )

// 导出通道与 m0-acceptance 场景 7 同款：点 export-html 拿下载产物，
// DOMParser 在页面里解析 <li class="md-list-item"> 直属 <p>（= loose），doc 序。
const exportVerdicts = async (page: Page): Promise<Verdict[]> => {
  const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByTestId('export-html').click()
  const path = await (await downloadPromise).path()
  const html = readFileSync(path as string, 'utf8')
  return page.evaluate((html: string) => {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    return [...doc.querySelectorAll('ul,ol')]
      .filter((el) => /(^|\s)md-list/.test(el.className))
      .map((list) => {
        const items = [...list.children].filter((c) => c.tagName === 'LI')
        return {
          loose: items.some((li) => [...li.children].some((c) => c.tagName === 'P')),
          items: items.length,
        }
      })
  }, html)
}

test.describe('M1-17 列表松紧 px 阈值护栏（账本 §8 实测口径）', () => {
  test('tight：相邻 rect 缝 0、paddingBlockStart 0px、marginBlockStart 0px（M1-23 padding 机制）', async ({
    page,
  }) => {
    await openApp(page)
    await loadMarkdown(page, '- 甲\n- 乙\n', 'm1-17-px-tight.md')
    await waitListLine(page, '乙')
    const lines = await listLines(page)
    const jia = lines.find((l) => l.text.includes('甲'))
    const yi = lines.find((l) => l.text.includes('乙'))
    expect(jia, 'S4 甲行带 tight 类').toBeDefined()
    expect(yi, 'S4 乙行带 tight 类').toBeDefined()
    if (!jia || !yi) return
    const gap = yi.top - jia.bottom
    // 几何层（M1-23 新口径，票 :109）：间距进 border-box，相邻 rect 缝固定 0
    // （≤1px 抗锯齿余量）；tight 无附加间距 → paddingBlockStart 0。
    expect(gap, `tight 缝实测 ${gap}px`).toBeLessThanOrEqual(1)
    expect(jia.marginBlockStart, 'tight margin（机制钉：不得再用 margin 呈现间距）').toBe('0px')
    expect(yi.marginBlockStart, 'tight margin（机制钉：不得再用 margin 呈现间距）').toBe('0px')
    expect(jia.paddingBlockStart, 'tight paddingBlockStart').toBe('0px')
    expect(yi.paddingBlockStart, 'tight paddingBlockStart').toBe('0px')
  })

  test('loose：相邻 rect 缝 0、paddingBlockStart 4px、marginBlockStart 0px（M1-23 padding 机制）', async ({
    page,
  }) => {
    await openApp(page)
    await loadMarkdown(page, '- 甲\n\n  续段\n- 乙\n', 'm1-17-px-loose.md')
    await waitListLine(page, '乙')
    const lines = await listLines(page)
    // S2 四行全带 loose 类：项内空行继承所在项行类（= 项内空行判定的渲染半边，探针实证）
    expect(lines.length, 'S2 带类行数（甲/空行/续段/乙）').toBe(4)
    for (let i = 1; i < lines.length; i++) {
      const gap = lines[i].top - lines[i - 1].bottom
      // 几何层（M1-23 新口径，票 :109）：缝固定 0（≤1px 抗锯齿余量），可见 4px
      // 由 paddingBlockStart 呈现；旧 [3,6]px 量的是 margin 盒外间隙，已作废。
      expect(gap, `缝 ${i} 实测 ${gap}px`).toBeLessThanOrEqual(1)
    }
    for (const l of lines) {
      expect(l.marginBlockStart, `行「${l.text}」margin（机制钉：不得再用 margin 呈现间距）`).toBe(
        '0px',
      )
      expect(l.paddingBlockStart, `行「${l.text}」paddingBlockStart = --md-space-1`).toBe('4px')
    }
  })
})

type ShapeSpec = {
  name: string
  doc: string
  token: string
  editorLoose: string[]
  editorTight: string[]
  exportVerdicts: Verdict[]
  // 跨侧同值映射：编辑期行 ↔ 其判定源列表（导出 verdicts 的 doc 序下标）。
  // 行类是多层 OR（宽松优先）：一行同时属于紧层与松层时落松——S5 子行 / S6 乙行
  // 没有独立编辑期判定（类来自判定源项的叠加），不落假同值，映射只列两侧都有判定的区域。
  shared: { token: string; list: number }[]
}

const SHAPES: ShapeSpec[] = [
  {
    name: 'S1',
    doc: '- 甲\n\n- 乙\n',
    token: '乙',
    editorLoose: ['甲', '乙'],
    editorTight: [],
    exportVerdicts: [{ loose: true, items: 2 }],
    shared: [
      { token: '甲', list: 0 },
      { token: '乙', list: 0 },
    ],
  },
  {
    name: 'S2',
    doc: '- 甲\n\n  续段\n- 乙\n',
    token: '乙',
    editorLoose: ['甲', '续段', '乙'],
    editorTight: [],
    exportVerdicts: [{ loose: true, items: 2 }],
    shared: [
      { token: '甲', list: 0 },
      { token: '续段', list: 0 },
      { token: '乙', list: 0 },
    ],
  },
  {
    name: 'S3',
    doc: '- 甲\n\n  续段\n\n- 乙\n',
    token: '乙',
    editorLoose: ['甲', '续段', '乙'],
    editorTight: [],
    exportVerdicts: [{ loose: true, items: 2 }],
    shared: [
      { token: '甲', list: 0 },
      { token: '续段', list: 0 },
      { token: '乙', list: 0 },
    ],
  },
  {
    name: 'S4',
    doc: '- 甲\n- 乙\n',
    token: '乙',
    editorLoose: [],
    editorTight: ['甲', '乙'],
    exportVerdicts: [{ loose: false, items: 2 }],
    shared: [
      { token: '甲', list: 0 },
      { token: '乙', list: 0 },
    ],
  },
  {
    name: 'S5',
    doc: '- 甲\n\n  - 子\n',
    token: '子',
    editorLoose: ['甲', '子'],
    editorTight: [],
    // 导出两层独立判定：外层松（甲包 <p>）、内层紧（子不包 <p>）。
    // 内层在编辑期无独立行类判定（子行共享甲项的 loose 叠加），shared 只落甲↔外层。
    exportVerdicts: [
      { loose: true, items: 1 },
      { loose: false, items: 1 },
    ],
    shared: [{ token: '甲', list: 0 }],
  },
  {
    name: 'S6',
    doc: '- - 甲\n\n    - 乙\n- 丙\n',
    token: '丙',
    // 实际结构（scanBlocks 钉死）：`    - 乙` 是甲项内的子列表（三级嵌套）。
    // 编辑期：甲/乙行 loose（L2 项 spread 的叠加，宽松优先）、丙行 tight；导出：
    // 外层紧（丙不包 <p>）、L2 松（甲包 <p>）、L3 紧（乙不包 <p>）。乙行无独立
    // 编辑期判定（其 loose 来自 L2 项叠加，与 L3 的紧不矛盾），shared 落甲↔L2、丙↔外层。
    editorLoose: ['甲', '乙'],
    editorTight: ['丙'],
    exportVerdicts: [
      { loose: false, items: 2 },
      { loose: true, items: 1 },
      { loose: false, items: 1 },
    ],
    shared: [
      { token: '甲', list: 1 },
      { token: '丙', list: 0 },
    ],
  },
]

test.describe('M1-17 跨侧一致性：编辑期行类 ↔ 导出 <li> 直属 <p>', () => {
  for (const s of SHAPES) {
    test(`${s.name} ${JSON.stringify(s.doc)}：两侧逐条同值`, async ({ page }) => {
      await openApp(page)
      await loadMarkdown(page, s.doc, `${s.name}.md`)
      await waitListLine(page, s.token)
      const lines = await listLines(page)

      // 行类互斥（多层 OR、宽松优先，一行只落一类）
      for (const l of lines) {
        expect(l.loose && l.tight, `${s.name} 行「${l.text}」同时带 loose+tight`).toBe(false)
      }
      // 编辑期期望：token 行的类
      for (const t of s.editorLoose) {
        expect(
          lines.some((l) => l.loose && l.text.includes(t)),
          `${s.name} 编辑期「${t}」应为 loose`,
        ).toBe(true)
      }
      for (const t of s.editorTight) {
        expect(
          lines.some((l) => l.tight && l.text.includes(t)),
          `${s.name} 编辑期「${t}」应为 tight`,
        ).toBe(true)
      }
      // tight 行穷尽（防多余紧行溜进来）
      expect(
        lines.filter((l) => l.tight).length,
        `${s.name} tight 行数`,
      ).toBe(s.editorTight.length)
      // loose 行穷尽到「token 行或带类空行」（S2/S6 项内空行继承行类，实测探针证）
      for (const l of lines) {
        if (!l.loose) continue
        const known = s.editorLoose.some((t) => l.text.includes(t)) || l.text.trim() === ''
        expect(known, `${s.name} 意外 loose 行「${l.text}」`).toBe(true)
      }

      // 导出侧期望：verdicts 逐条 toEqual（非「存在」断言）
      const verdicts = await exportVerdicts(page)
      expect(verdicts, `${s.name} 导出 verdicts（doc 序）`).toEqual(s.exportVerdicts)

      // 跨侧同值：行类 ↔ 判定源列表
      for (const m of s.shared) {
        const line = lines.find((l) => l.text.includes(m.token))
        expect(line, `${s.name} 行「${m.token}」在编辑期存在`).toBeDefined()
        if (!line) continue
        expect(
          line.loose,
          `${s.name}「${m.token}」行类 ↔ 导出列表#${m.list} 松紧同值`,
        ).toBe(verdicts[m.list]?.loose)
      }
    })
  }
})
