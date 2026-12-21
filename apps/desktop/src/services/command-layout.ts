/**
 * 命令栏按钮的「处置」单源（M1-94）。
 *
 * 背景：命令栏每颗按钮只有两种处置——**必留**（`keep`，窄窗下恒在栏上、永不收进
 * 「⋯ 更多」）或**可收**（按 `OVERFLOW_COLLAPSE_ORDER` 的先后进「⋯ 更多」）。
 * 两者**恰好其一**。`computeOverflowCollapse` 对「两者都不占」的 id 是静默放过的：
 * 它会计宽、但永不收起——M1-94 之前 `OVERFLOW_KEEP_IDS` 是手写四颗，新增按钮漏
 * 登记既不报错也不参与收起，窄窗下表现为「别的按钮都收走了，它赖在栏上」。
 *
 * 单源约定：
 * - `COMMAND_LAYOUT`：每颗按钮的 keep 声明，M1-94 起是唯一出处。App.tsx 的
 *   `commandDefs` 一律用 `keepOf(id)` 取值——没登记的 id **当场抛错**，新增按钮
 *   漏登记不会再静默。
 * - `OVERFLOW_COLLAPSE_ORDER`：可收序，语义是「**先收谁**」，不是「收不收」。
 *   收不收由 keep 决定；不在序里的可收 id 也永不收起，故两张表必须对得上。
 * - `findDispositionViolations`：纯函数，单测对着本表跑「每个 id 恰好一种处置」，
 *   两者都占、都不占、序指向不存在的按钮都算违规。
 */

export interface CommandLayoutEntry {
  /** 与 commandDefs 的 id 同源（也是 data-measure-id / data-overflow-item 的键）。 */
  readonly id: string
  /** true＝窄窗恒在栏上（不收进「⋯ 更多」）；false＝按可收序收起。 */
  readonly keep: boolean
}

/**
 * 命令栏按钮处置表（栏上顺序即本表顺序的下标，见 App.tsx commandDefs）。
 * 条件渲染的「导出 HTML / 导出 PDF」也在表内：它们可收、且已进可收序，
 * 运行时不出现（浏览器腿无导出能力）不影响本表的合规性检查。
 */
export const COMMAND_LAYOUT: readonly CommandLayoutEntry[] = [
  { id: 'open-file', keep: true },
  { id: 'open-folder', keep: false },
  { id: 'save', keep: true },
  // M1-271：「格式」三组命令的栏上入口。keep:true —— 544 档仍须可发现（宽度账见
  // CMD-BAR-PLAN §5.5），且它进「更多」后就是两层菜单，键法与焦点归宿都多一跳。
  { id: 'format-menu', keep: true },
  // M1-272：「查找替换」入口，可收——544 档按稿 §3.1 收进「更多」（有 Ctrl+F／Ctrl+H
  // 两条键路兜底，且它不是锋哥点名的「藏在右键里不易用」项）。与「格式」同组（编辑组），
  // 所以它是组内第二颗，不吃组首补宽。
  { id: 'find-replace', keep: false },
  { id: 'export-html', keep: false },
  { id: 'export-pdf', keep: false },
  { id: 'view-menu', keep: true },
  { id: 'open-settings', keep: true },
]

/**
 * 可收序（先收谁）：选择文件夹 → 导出 HTML → 导出 PDF（Chief 裁定，M1-51），
 * M1-272 起末尾加「查找替换」——它最先收（稿 §3.1 的 544 档形态：栏上留
 * 打开／保存／格式／视图／设置＋更多，查找替换在菜单里）。
 */
export const OVERFLOW_COLLAPSE_ORDER: readonly string[] = [
  'open-folder',
  'export-html',
  'export-pdf',
  'find-replace',
]

const KEEP_BY_ID: ReadonlyMap<string, boolean> = new Map(
  COMMAND_LAYOUT.map((entry) => [entry.id, entry.keep]),
)

/**
 * 取一颗命令栏按钮的 keep 处置。未登记即抛错（M1-94 立票红线：漏登记不报错正是
 * 本票要根除的隐患，所以这里是 fail-fast 而不是默认 false）。
 */
export function keepOf(id: string): boolean {
  const keep = KEEP_BY_ID.get(id)
  if (keep === undefined) {
    throw new Error(`命令栏按钮「${id}」未在 COMMAND_LAYOUT 登记（M1-94 处置单源）`)
  }
  return keep
}

export type DispositionProblem =
  /** keep:true 同时又进了可收序（两套处置打架：keep 会静默赢，序里的位置是死配置）。 */
  | 'keep-and-collapsible'
  /** 既没标 keep 又不在可收序（静默永不被收——本票根除的隐患本体）。 */
  | 'no-disposition'
  /** 可收序里有一个 layout 表里不存在的 id（写错 id 或删了按钮忘删序）。 */
  | 'unknown-collapsible-id'

export interface DispositionViolation {
  readonly id: string
  readonly problem: DispositionProblem
}

/**
 * 纯函数：检查「每个命令栏 id 恰好一种处置」。返回空数组＝合规。
 * 默认参数就是本模块的单源表；测试可传构造数据验反例。
 */
export function findDispositionViolations(
  layout: readonly CommandLayoutEntry[] = COMMAND_LAYOUT,
  collapseOrder: readonly string[] = OVERFLOW_COLLAPSE_ORDER,
): readonly DispositionViolation[] {
  const collapsible = new Set(collapseOrder)
  const known = new Set(layout.map((entry) => entry.id))
  const violations: DispositionViolation[] = []
  for (const entry of layout) {
    const inOrder = collapsible.has(entry.id)
    if (entry.keep && inOrder) {
      violations.push({ id: entry.id, problem: 'keep-and-collapsible' })
    } else if (!entry.keep && !inOrder) {
      violations.push({ id: entry.id, problem: 'no-disposition' })
    }
  }
  for (const id of collapseOrder) {
    if (!known.has(id)) violations.push({ id, problem: 'unknown-collapsible-id' })
  }
  return violations
}

// ---- M1-170：命令栏视觉分组（16px 空隙，不画竖线） ----

/**
 * 命令栏视觉分组（M1-170，Chief 2026-11-22 拍板：**分组用 16px 空隙、不要 1px
 * 竖线**；Designer A 终稿为唯一基础）。组内相邻两颗走 `SHELL_COMMAND_GAP`（8px），
 * 组首那颗额外补到 `SHELL_COMMAND_GROUP_GAP`（16px）——单靠空隙表达权重层级：
 * ① 文档入口与写入（打开／文件夹／保存）② 编辑（格式）③ 导出 ④ 视图与设置。
 * M1-192：侧栏按钮撤出栏面（改挂大纲标题行的收起钮与左缘叫回条），组 1 少一颗。
 *
 * 顺序即栏上顺序（与 `COMMAND_LAYOUT` 同序）。分组**只影响视觉与计宽**，不改
 * 处置：组与 keep／可收序互相独立，同一条 id 在两表里都得登记（漏登记由
 * `findGroupViolations` 报出来）。
 */
export const COMMAND_GROUPS: readonly (readonly string[])[] = [
  ['open-file', 'open-folder', 'save'],
  // M1-271：编辑入口单独成组（Designer 稿 §4 的组界：入口与写入 ／ 编辑 ／ 导出 ／ 视图与设置）。
  // M1-272：查找替换同属编辑组，排在格式之后（稿 §9 置灰表也按这组一起置灰）。
  ['format-menu', 'find-replace'],
  ['export-html', 'export-pdf'],
  ['view-menu', 'open-settings'],
]

/**
 * 纯函数：从**当前实际渲染**的按钮 id 里算出「组首」集合（每组第一个在场的 id，
 * 第一组不算——栏首不留左空隙）。
 *
 * 为什么要按「在场」算而不是直接取 `COMMAND_GROUPS[i][0]`：导出两颗粒是条件渲染
 * （浏览器腿无导出能力时整组不存在），收起时也会从栏上摘除 DOM。若组 2 空组，
 * 组 3 的首颗必须自己顶上组界，否则「保存」和「视图」之间只剩 8px、分组消失。
 * 传入的 id 顺序即栏上顺序（调用方传 commandDefs 的 id 序列）。
 */
export function groupStartOf(
  presentIds: readonly string[],
  groups: readonly (readonly string[])[] = COMMAND_GROUPS,
): ReadonlySet<string> {
  const present = new Set(presentIds)
  const starts = new Set<string>()
  // 第 0 组是栏首，不产生额外空隙。
  for (const group of groups.slice(1)) {
    const first = group.find((id) => present.has(id))
    if (first !== undefined) starts.add(first)
  }
  return starts
}

export type GroupProblem =
  /** 同一颗按钮登记进了两个组（组界歧义：到底算哪一段）。 */
  | 'duplicate-group-member'
  /** 组里有一个 layout 表里不存在的 id（写错 id 或删了按钮忘删组）。 */
  | 'unknown-group-id'
  /** layout 里的按钮没进任何组（渲染出来会掉在组外，间距记账漏一颗）。 */
  | 'missing-group-member'
  /** 组的展开顺序与栏上顺序不一致（组界会落在错误的位置上）。 */
  | 'group-order-mismatch'

export interface GroupViolation {
  readonly id: string
  readonly problem: GroupProblem
}

/**
 * 纯函数：检查分组表与处置表对得上。返回空数组＝合规。
 * 默认参数就是本模块两张单源表；测试可传构造数据验反例（检查组不是空壳）。
 */
export function findGroupViolations(
  layout: readonly CommandLayoutEntry[] = COMMAND_LAYOUT,
  groups: readonly (readonly string[])[] = COMMAND_GROUPS,
): readonly GroupViolation[] {
  const order = layout.map((entry) => entry.id)
  const known = new Set(order)
  const seen = new Set<string>()
  const violations: GroupViolation[] = []
  const flat: string[] = []
  for (const group of groups) {
    for (const id of group) {
      if (!known.has(id)) violations.push({ id, problem: 'unknown-group-id' })
      if (seen.has(id)) violations.push({ id, problem: 'duplicate-group-member' })
      seen.add(id)
      flat.push(id)
    }
  }
  for (const id of order) {
    if (!seen.has(id)) violations.push({ id, problem: 'missing-group-member' })
  }
  // 展开顺序必须与栏上顺序逐位一致（顺序错＝组界画在别处，不是无害重排）。
  for (let i = 0; i < Math.min(flat.length, order.length); i++) {
    const actual = flat[i]
    if (actual !== undefined && actual !== order[i]) {
      violations.push({ id: actual, problem: 'group-order-mismatch' })
    }
  }
  return violations
}
