import { describe, expect, it } from 'vitest'

import { SHELL_COMMAND_GAP, SHELL_COMMAND_GROUP_GAP, SHELL_MIN_WINDOW_WIDTH } from '../shared/shell'
import { computeOverflowCollapse } from './overflow-menu'

/** 测试道具：栏上 7 颗按钮按真实顺序（M1-192 撤掉侧栏钮后；「视图」仍在设置之前），
 *  宽度取同文案手工量级（非魔法断点，只作算式输入）。 */
const ITEMS = [
  { id: 'open', width: 56 },
  { id: 'open-folder', width: 100 },
  { id: 'save', width: 56 },
  { id: 'export-html', width: 100 },
  { id: 'export-pdf', width: 96 },
  { id: 'view-menu', width: 56 },
  { id: 'open-settings', width: 56 },
]
const KEEP = new Set(['open', 'save', 'view-menu', 'open-settings'])
const ORDER = ['open-folder', 'export-html', 'export-pdf']
const MORE = 76
const GAP = 8
const RESERVED = 32

/** 全展开总宽（k=0，无「更多」）：520 + 6×8 + 32 = 600。 */
const FULL_BAR = 600

describe('computeOverflowCollapse', () => {
  it('全放得下 → 空集（「⋯ 更多」隐藏，Chief 认口径①）', () => {
    const r = computeOverflowCollapse(FULL_BAR, ITEMS, KEEP, ORDER, MORE, GAP, RESERVED)
    expect(r.size).toBe(0)
  })

  it('差一颗的宽 → 按可收序收第一颗，且「更多」宽度计入预算', () => {
    // 预算 = 600 - 1：不收时超 1px；收 open-folder 后 = 600 - 100 - 8 + 76 + 8 = 576 ≤ 599。
    const r = computeOverflowCollapse(FULL_BAR - 1, ITEMS, KEEP, ORDER, MORE, GAP, RESERVED)
    expect([...r]).toEqual(['open-folder'])
  })

  it('需收两颗 → 收前两颗（选择文件夹 + 导出 HTML），序不乱', () => {
    // k=1 → 576 > 564；k=2 → 600-200-16+76+8 = 468 ≤ 564（可见 320 + 5gap 40 + reserved 32 + more 76）。
    const r = computeOverflowCollapse(564, ITEMS, KEEP, ORDER, MORE, GAP, RESERVED)
    expect([...r]).toEqual(['open-folder', 'export-html'])
  })

  it('k=0 不计「更多」宽：不收时刚好放下就不收（不出现空菜单按钮）', () => {
    const r = computeOverflowCollapse(FULL_BAR, ITEMS, KEEP, ORDER, MORE, GAP, RESERVED)
    expect(r.size).toBe(0)
    // 反证：预算减 1 就必须收（上面第 2 条用例已覆盖）。
  })

  it('必留不被收：可收序混入 keep id 时跳过（keep 优先于序）', () => {
    // 预算极小：三颗可收全收仍放不下 → 全收，但 keep 四颗始终不在集合里。
    const r = computeOverflowCollapse(10, ITEMS, KEEP, ORDER, MORE, GAP, RESERVED)
    expect([...r]).toEqual(['open-folder', 'export-html', 'export-pdf'])
    for (const id of KEEP) expect(r.has(id)).toBe(false)
  })

  it('非法可用宽（0/负/NaN）→ 全收兜底，不抛', () => {
    for (const bad of [0, -5, Number.NaN]) {
      const r = computeOverflowCollapse(bad, ITEMS, KEEP, ORDER, MORE, GAP, RESERVED)
      expect(r.size).toBe(3)
    }
  })

  it('按钮宽度非法（NaN/0）按放不下处理：可收则收', () => {
    const items = [
      { id: 'open', width: 56 },
      { id: 'open-folder', width: Number.NaN },
      { id: 'save', width: 0 },
    ]
    const r = computeOverflowCollapse(500, items, new Set(['open', 'save']), ['open-folder'], MORE, GAP, RESERVED)
    expect([...r]).toEqual(['open-folder'])
  })

  it('gap 按「可见颗数-1」计：三颗两 gap 的算式可复算', () => {
    const items = [
      { id: 'a', width: 100 },
      { id: 'b', width: 100 },
      { id: 'c', width: 100 },
    ]
    // 全展开 = 300 + 2×8 + 0 = 316。
    expect(computeOverflowCollapse(316, items, new Set(), [], MORE, GAP, 0).size).toBe(0)
    expect(computeOverflowCollapse(315, items, new Set(), [], MORE, GAP, 0).size).toBe(0) // c 可收序为空 → 收不了，空集返回
  })

  it('可收序为空 → 永远空集（无可收结构时函数是 no-op）', () => {
    const r = computeOverflowCollapse(10, ITEMS, KEEP, [], MORE, GAP, RESERVED)
    expect(r.size).toBe(0)
  })
})


/**
 * M1-170／M1-192／M1-271／M1-272：命令栏＝「图标＋文字」**单形态**下的宽度账（544 收 4 颗、360 收满）。
 *
 * 形态来源（Chief 2026-11-23 群令钉死）：锋哥 2026-11-22 拍板「图标＋文字，别做成
 * 纯图标」，所以**栏上各颗全部带可见文字**（M1-192 从 8 颗撤掉侧栏钮，M1-271 加回
 * 「格式」、M1-272 加「查找替换」＝9 颗；「更多」是唯一例外，M1-271 起改图标-only
 * 42px），不做「宽窗带字、窄窗 icon-only」两态；keep 表——打开／保存／格式／视图／
 * 设置恒在栏上，可收序是选择文件夹 → 导出 HTML → 导出 PDF → 查找替换
 * （`OVERFLOW_COLLAPSE_ORDER`，查找替换最先收＝稿 §3.1 的 544 形态）。
 *
 * 宽度不再按「每字 14px」推，改用**按钮盒算式**（styles.css `.app__commandbar button`）：
 * 盒＝16(图标)＋4(图标↔文字间距)＋文字宽＋20(padding 10×2)＋2(边框)＝42＋文字宽。
 * （padding 2026-11-23 由 12→10 改，Chief 选项①；46 那版算式已作废。）
 * 汉字 1em＝13px，容器（DejaVu 回退）与真机（Microsoft YaHei UI）同值；**只有 Latin
 * 段（导出 HTML／PDF）两边差 1–2px**，而这两颗在 544 档已经收进菜单，所以 544 的
 * 收起判定不受字体差影响——Latin 的实测值只进「满排宽」与尺子 B 的保守余量。
 *
 * 判据：m1-51 e2e 的极窄档（360）断言「可收项收满」，本节的 360 用例与其同口径；
 * 「544 收 2 颗」用实测盒算式钉一次（M1-226 后余 11px），再用「每颗再多 4px」的
 * 保守尺子钉一次——保守尺子在 caret 后是 3 颗，读数见该例，两把尺子不要求同数。
 */
const COMMAND_BAR_PADDING_X = 16
const GROUP_EXTRA = SHELL_COMMAND_GROUP_GAP - SHELL_COMMAND_GAP

/** 命令栏 9 颗的真实 id（栏上顺序，与 `COMMAND_LAYOUT` 同序；M1-192 撤侧栏钮，M1-271 加「格式」，M1-272 加「查找替换」）。 */
const BAR_KEEP = new Set(['open-file', 'save', 'format-menu', 'view-menu', 'open-settings'])
const BAR_ORDER = ['open-folder', 'export-html', 'export-pdf', 'find-replace'] as const
/** 组首三颗（格式／导出／视图与设置）：它们额外吃 `GROUP_GAP − GAP`（按在场算，见 groupStartOf）。 */
const BAR_GROUP_STARTS = new Set(['format-menu', 'export-html', 'view-menu'])

/** 盒宽下限：图标 16 ＋ 间距 4 ＋ 左右 padding 20（`4px 10px`，Chief 2026-11-23 选项①）＋ 边框 2。 */
const BUTTON_BOX = 16 + 4 + 20 + 2
/** 纯汉字文案的盒宽（1 字 13px）。 */
function hanBox(chars: number): number {
  return BUTTON_BOX + chars * 13
}
/** 「导出 HTML」「导出 PDF」的整盒宽：导出 HTML 的 108 是浏览器腿实测（文字段 66），
 *  导出 PDF 的 98 按同字体段估值（PDF 段比 HTML 窄）；两颗在 544 档都收进菜单，
 *  所以收起判定不受这点估值影响，只有「满排宽」用它。 */
const EXPORT_HTML_BOX = 108
const EXPORT_PDF_BOX = 98
/** 「更多」M1-271 起＝图标-only：42px（Designer 实测 72→42，按 `[data-testid="overflow-more"]`
 *  就地量；删掉「更多」二字后盒宽只剩图标 16＋padding 20＋边框 2＋两侧各…＝42，
 *  这里直接钉量测值，不再用 `hanBox` 推）。 */
const MORE_BOX = 42
/** M1-226：「视图」钮比别的钮多一颗向下 caret。增量＝4（caret 是第三个 flex 子项，
 *  多一个 `.app__commands` gap）＋1（`.app__cmd-caret` margin-inline-start）＋10（渲染宽）
 *  ＝15px。渲染尺寸与稿两条 CSS 的对应见 styles.css `.app__cmd-caret`。 */
const VIEW_CARET_EXTRA = 4 + 1 + 10

/**
 * 栏上 9 颗的盒子宽（不含组首补宽）。
 * `extraPerButton` 是尺子 B 的保守增量：真机度量可能比容器宽，每颗多放 4px。
 */
function barItems(extraPerButton = 0): { id: string; width: number }[] {
  const box = (width: number): number => width + extraPerButton
  return [
    { id: 'open-file', width: box(hanBox(2)) }, // 打开
    { id: 'open-folder', width: box(hanBox(5)) }, // 选择文件夹
    { id: 'save', width: box(hanBox(2)) }, // 保存
    { id: 'format-menu', width: box(hanBox(2) + VIEW_CARET_EXTRA) }, // 格式（组 2 组首，带 caret）
    { id: 'find-replace', width: box(hanBox(4)) }, // 查找替换（组 2 第二颗，纯文字，无 caret）
    { id: 'export-html', width: box(EXPORT_HTML_BOX) }, // 导出 HTML（组 3 组首）
    { id: 'export-pdf', width: box(EXPORT_PDF_BOX) }, // 导出 PDF
    { id: 'view-menu', width: box(hanBox(2) + VIEW_CARET_EXTRA) }, // 视图（组 4 组首，keep，带 caret）
    { id: 'open-settings', width: box(hanBox(2)) }, // 设置
  ]
}

/**
 * 按 App.tsx `recalcOverflow` 的同一算法补组首差额：组首那颗的量测宽再加
 * `GROUP_GAP − GAP`（纯函数仍按「可见颗数-1」累计 gap），量到的宽＝实际占位。
 */
function withGroupExtra(
  items: readonly { id: string; width: number }[],
): { id: string; width: number }[] {
  return items.map((item) =>
    BAR_GROUP_STARTS.has(item.id) ? { ...item, width: item.width + GROUP_EXTRA } : { ...item },
  )
}

function collapsedAt(
  available: number,
  items: readonly { id: string; width: number }[],
  moreWidth = MORE_BOX,
): ReadonlySet<string> {
  return computeOverflowCollapse(
    available,
    withGroupExtra(items),
    BAR_KEEP,
    BAR_ORDER,
    moreWidth,
    SHELL_COMMAND_GAP,
    0,
  )
}

/** 最小窗宽（544）下按钮行的可用宽＝窗宽 − 命令栏左右 padding（`.app__commands` 同口径）。 */
const availableAtMinWindow = SHELL_MIN_WINDOW_WIDTH - COMMAND_BAR_PADDING_X * 2

describe('M1-170／M1-192／M1-271／M1-272 图标＋文字单形态：544 收 4 颗、360 收满', () => {
  // M1-192 撤掉 88px 侧栏钮后重算，M1-226 视图钮加 caret、M1-271 加「格式」且「更多」
  // 收成 42、M1-272 再加「查找替换」94 后重算：满排 865；544 档 k=3 仍 578 > 512，
  // 收到 4 颗才成立（收后 468，余 44）。
  it('尺子 A（盒子算式）→ 544 下收 4 颗：栏上剩 5 颗＋「更多」（与 Designer 稿 544 档同形）', () => {
    // 9 颗满排 865，k=3 是 578，必须收满可收序四颗（370 的可见 5 颗＋组首差 16＋
    // 更多 42＋gap 40＝468）。查找替换最先收，正因它在可收序末位。
    const collapsed = collapsedAt(availableAtMinWindow, barItems())
    expect([...collapsed]).toEqual(['open-folder', 'export-html', 'export-pdf', 'find-replace'])
  })

  it('尺子 B（每颗再放 4px、更多 +4）→ 544 下仍是 4 颗', () => {
    // 保守尺子比 A 更早收满，但收满可收序仍是同一集合（4 颗）。
    const collapsed = collapsedAt(availableAtMinWindow, barItems(4), MORE_BOX + 4)
    expect([...collapsed]).toEqual(['open-folder', 'export-html', 'export-pdf', 'find-replace'])
  })

  it('keep 五颗永不被收（keep 表单源）：544 与 360 两档都核', () => {
    for (const available of [availableAtMinWindow, 360 - COMMAND_BAR_PADDING_X * 2]) {
      const collapsed = collapsedAt(available, barItems())
      for (const id of BAR_KEEP) expect(collapsed.has(id)).toBe(false)
    }
  })

  it('360 极窄档 → 可收项收满，且恒为可收序前缀（与 m1-51 e2e 极窄档同口径）', () => {
    const collapsed = collapsedAt(360 - COMMAND_BAR_PADDING_X * 2, barItems())
    expect([...collapsed]).toEqual([...BAR_ORDER])
    expect([...collapsed]).toEqual(BAR_ORDER.slice(0, collapsed.size))
  })

  it('对照组（防空转绿）：按被否的混合体宽度（6×42＋2×74）→ 544 下是空集', () => {
    // 混合体（设计稿 v1：纯图标＋视图/设置带字）544 装得下、一颗都不收；本票
    // 形态一换就必须收 2 颗。若这条也收 2 颗，说明断言对形态不敏感、判据没有牙。
    const MIXED_ICON = 42
    const MIXED_ICON_TEXT = 74
    const mixed = [
      { id: 'open-file', width: MIXED_ICON },
      { id: 'open-folder', width: MIXED_ICON },
      { id: 'save', width: MIXED_ICON },
      { id: 'format-menu', width: MIXED_ICON },
      { id: 'export-html', width: MIXED_ICON },
      { id: 'export-pdf', width: MIXED_ICON },
      { id: 'view-menu', width: MIXED_ICON_TEXT },
      { id: 'open-settings', width: MIXED_ICON_TEXT },
      // 对照组仍是 M1-271 的 8 颗形态：它证的是「同一预算下换形态就不收」，
      // 不是颗数比较——9 颗纯图标（加 M1-272 的 94/42）在 512 下已经要收，加进来
      // 会把这条对照变成载荷测试，失去意义。
    ]
    expect(collapsedAt(availableAtMinWindow, mixed).size).toBe(0)
  })

  it('算式约束：9 颗满排 865 > 可用 512；收 4 颗后 468 ≤ 512（余 44）', () => {
    // 可见 5 颗（打开／保存／格式／视图／设置）＋「更多」42＋5 gap。
    const items = withGroupExtra(barItems())
    const buttons = items.reduce((sum, item) => sum + item.width, 0)
    const naturalWidth = buttons + SHELL_COMMAND_GAP * (items.length - 1)
    // 9 颗满排（含组首三颗各 +8 的组间差额）：这是 544 必须收 4 颗的原因。
    // M1-271 前是 664（7 颗／更多 72）；M1-271 加格式 83＋组首 8 与 gap 8、更多 −34 → 763；
    // M1-272 加查找替换 94＋gap 8（同组不吃组首差）→ 865。
    expect(naturalWidth).toBe(865)
    expect(naturalWidth).toBeGreaterThan(availableAtMinWindow)

    // 收 4 颗后：keep 5 颗（含格式／视图两颗的组首差额）＋「更多」42＋5 个 gap。
    const collapsedBar = collapsedAt(availableAtMinWindow, barItems())
    const visible = items.filter((item) => !collapsedBar.has(item.id))
    const afterWidth =
      visible.reduce((sum, item) => sum + item.width, 0) +
      MORE_BOX +
      SHELL_COMMAND_GAP * visible.length // 5 gap：可见 5 颗＋「更多」
    expect(afterWidth).toBe(468)
    expect(afterWidth).toBeLessThanOrEqual(availableAtMinWindow)
  })
})
