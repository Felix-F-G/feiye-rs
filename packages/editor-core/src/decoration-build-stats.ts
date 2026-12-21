/**
 * M1-103 e2e 只读构建计数器（Chief 令 2026-11-19：①仅 `?e2e=1` 桥挂载、生产路径零
 * 引用零开销；②只读快照、不参与任何产品分支；③无计时、无额外分配路径）。
 *
 * 用途：排空期恢复环的现场证据——观测窗内「同一块构建 ≥2 次」即同块重建。观测窗
 * 由探针显式圈定：`resetDecorationBuildStats()` → 被测操作 → `getDecorationBuildStats()`。
 *
 * 口径（Architect 复核定版 2026-11-19，两条限制写死在签名注释）：
 * - 无批令牌：本被测对象是微任务自循环环，任何自动关批（同步段/微任务回调边界）都会
 *   把环每轮切成独立批、同块每批只 +1，max 恒 1 天然漏红。max 自 reset 起累计，且从
 *   `perBlock` 派生（Math.max），不另设计数防漂移。
 * - 限制①：`perBlock` 索引＝块序号；观测窗内不得有 doc 变更（序号漂移串块）。
 *   Ctrl+End 纯光标场景满足；doc 变更后的读数只作参考不作判据。
 * - 限制②：`reset` 与 getter 同挂 `?e2e=1` 面，生产零引用。
 * - 计数点＝块装饰真实构建（缓存 miss → buildBlockDecorations），缓存命中不计
 *   （环的病理是反复构建，不是命中）。
 * - 生产路径成本：每次构建一个布尔判（未开启立即返回），零分配。
 */

let enabled = false
let total = 0
let perBlock: number[] = []

/** 开启计数（幂等，开启即清零）：e2e 桥挂载时调用；生产路径永不调用。 */
export function enableDecorationBuildStats(): void {
  enabled = true
  total = 0
  perBlock = []
}

/** 清零观测窗（保留开启态）。reset 后立即取快照必须全零（探针 resetVerified 判据）。 */
export function resetDecorationBuildStats(): void {
  total = 0
  perBlock = []
}

export interface DecorationBuildStats {
  /** 自 reset 起的块构建总次数。 */
  readonly total: number
  /**
   * 自 reset 起单块最大构建次数（QA 判据：>2 红、>1 报告不判——一次合法二次构建＝
   * 切片首建＋恢复帧重建；真环是数百次量级）。从 perBlock 派生，不另设计数。
   */
  readonly maxPerBlockSinceReset: number
  /**
   * 按块序号的构建次数快照（本 getter 拷贝；索引＝块序号——限制①：观测窗内不得有
   * doc 变更，否则序号漂移串块）。
   */
  readonly perBlock: number[]
}

/** 只读快照（perBlock 逐项拷贝）；未开启时返回 null（探针 null-safe 降级路径）。 */
export function getDecorationBuildStats(): DecorationBuildStats | null {
  if (!enabled) return null
  let max = 0
  for (const n of perBlock) if (n > max) max = n
  return { total, maxPerBlockSinceReset: max, perBlock: perBlock.slice() }
}

/** 构建点计数（decorations.ts buildBlockParts 块构建处调用；未开启立即返回，零分配）。 */
export function recordDecorationBlockBuild(blockIndex: number): void {
  if (!enabled) return
  total += 1
  while (perBlock.length <= blockIndex) perBlock.push(0)
  perBlock[blockIndex] = (perBlock[blockIndex] ?? 0) + 1
}
