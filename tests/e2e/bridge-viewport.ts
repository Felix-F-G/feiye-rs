/**
 * M1-99 测试桥视口快照的纯函数层（QA 写区）。
 *
 * 为什么不直接写进 `bridge.ts`：`bridge.ts` 顶部 import `@playwright/test`，而形状校验
 * 必须能在 vitest 单测腿里跑（Chief 2026-11-19 群令：返回形状与 null 分支必须有单测钉住）。
 * 纯函数放这里，`bridge.ts` 只做页面求值与错误分流。
 *
 * 契约（Chief 2026-11-19 群令三条件）：
 *   ① 只新增，不改 W0-7 既有方法签名与语义；
 *   ② 仅在 `?e2e=1` 下挂载——非 e2e 场景 `window.__mdstudioTest` 本身不存在，入口读取得 null；
 *   ③ 纯只读：不回写 editor state、不触发 measure。
 *
 * 用途：M1-99「视口门」判据 J2 的块数上界必须**现场**按 `visibleRanges` 算，禁止死数
 * （方案页第六节，`f103725`）。这是该判据唯一的取证口。
 */

export interface MdStudioTestBridgeViewportRange {
  readonly from: number
  readonly to: number
}

export interface MdStudioTestBridgeViewport {
  readonly visibleRanges: readonly MdStudioTestBridgeViewportRange[]
  readonly docLength: number
}

/**
 * 形状校验：`null`／`undefined`／形状非法一律返回 `null`——只回答「能不能安全当快照用」。
 * 调用方负责分流：`bridge.ts` 的 helpers 把「入口不存在」与「返回形状非法」分别抛成
 * 硬红（4be4 精神：装置或身份那条腿没取证就是硬红，不许静默降级成通过）。
 *
 * 合法口径：`docLength` 为非负整数；每个区间 `from`／`to` 为整数、`0 ≤ from ≤ to ≤ docLength`。
 * 空区间列表合法（冷启动空视口是 CM6 的真实读数，判据侧自行决定要不要重试）。
 */
export function normalizeBridgeViewport(raw: unknown): MdStudioTestBridgeViewport | null {
  if (raw === null || raw === undefined || typeof raw !== 'object') return null

  const candidate = raw as { visibleRanges?: unknown; docLength?: unknown }
  const { docLength } = candidate
  if (typeof docLength !== 'number' || !Number.isInteger(docLength) || docLength < 0) return null
  if (!Array.isArray(candidate.visibleRanges)) return null

  const ranges: MdStudioTestBridgeViewportRange[] = []
  for (const item of candidate.visibleRanges) {
    if (item === null || typeof item !== 'object') return null
    const { from, to } = item as { from?: unknown; to?: unknown }
    if (typeof from !== 'number' || typeof to !== 'number') return null
    if (!Number.isInteger(from) || !Number.isInteger(to)) return null
    if (from < 0 || to < from || to > docLength) return null
    ranges.push({ from, to })
  }

  return { visibleRanges: ranges, docLength }
}
