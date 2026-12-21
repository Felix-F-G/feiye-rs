/**
 * 命令栏溢出收起决策（M1-51，ued.md §8.4 / §8.2 判据②）。
 *
 * 纯函数：给「命令栏可用宽 + 每颗按钮实测宽」，算出应收进「⋯ 更多」菜单的
 * 按钮集合。**不用魔法断点像素**——DPI／字号／文案长度都会让固定断点失真，
 * 全部以 DOM 实测宽为准（量测面见 OverflowMenu.tsx 的屏外量测行）。
 *
 * 口径（Chief 开工令 2026-11-17 硬要求⑥）：
 * - 可收序初值＝选择文件夹 → 导出 HTML → 导出 PDF（collapsibleOrder 传此序）；
 * - 打开／保存／设置／侧栏（M1-94 起加「视图」）永远在栏上（keepIds 由
 *   `services/command-layout.ts` 的处置单源派生；可收序里即使混入 keepIds 的
 *   id 也不收——keep 优先于序）；
 * - 可收项全部在栏外时「⋯ 更多」不渲染（本函数返回空集，调用方隐藏按钮）。
 *
 * 尺寸语义：`reservedWidth` 是命令栏内除按钮组外的一切固定占位（容器水平
 * padding 等），由调用方一次性算好；按钮间 gap 由本函数按「可见颗数-1」计。
 * 「⋯ 更多」仅在 k>0（已收起至少一颗）时计入自身宽——不收任何颗时它不存在。
 */

export interface OverflowItemWidth {
  readonly id: string
  /** 按钮自然宽（含自身 border/padding，屏外量测行同 class 实测）。 */
  readonly width: number
}

/** 防御口径：宽度非法（≤0／NaN／Infinity）的按钮按「放不下」处理，可收则收。 */
function usableWidth(width: number): number {
  return Number.isFinite(width) && width > 0 ? width : Number.POSITIVE_INFINITY
}

export function computeOverflowCollapse(
  availableWidth: number,
  items: readonly OverflowItemWidth[],
  keepIds: ReadonlySet<string>,
  collapsibleOrder: readonly string[],
  moreButtonWidth: number,
  gap: number,
  reservedWidth: number,
): ReadonlySet<string> {
  // 可收候选：按可收序、剔除必留与不在栏上的 id，宽度查表（缺表按放不下处理）。
  const widthOf = new Map(items.map((item) => [item.id, item.width]))
  const collapsible = collapsibleOrder.filter(
    (id) => !keepIds.has(id) && widthOf.has(id),
  )
  const allIds = items.map((item) => item.id)

  const barWidthFor = (collapseCount: number): number => {
    const collapsed = new Set(collapsible.slice(0, collapseCount))
    const visible = allIds.filter((id) => !collapsed.has(id))
    const buttons = visible.reduce((sum, id) => sum + usableWidth(widthOf.get(id) ?? 0), 0)
    const gaps = visible.length > 0 ? gap * (visible.length - 1) : 0
    const more = collapseCount > 0 ? moreButtonWidth + gap : 0
    return buttons + gaps + more + reservedWidth
  }

  // 非法可用宽按 0 处理（全收兜底），不抛——量测帧异常宁可多收不少收。
  const budget = Number.isFinite(availableWidth) && availableWidth > 0 ? availableWidth : 0

  for (let k = 0; k <= collapsible.length; k++) {
    if (barWidthFor(k) <= budget) {
      return new Set(collapsible.slice(0, k))
    }
  }
  // 全收仍放不下：收满可收项，必留留在栏上（挤压由 min-width:0 / 省略号兜底）。
  return new Set(collapsible)
}
