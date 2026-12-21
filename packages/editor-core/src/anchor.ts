/**
 * 滚动锚定：块高度变化（字体到达、图片解码、widget 展开）后保持锚点块的视口相对位置。
 *
 * 纯函数、不碰 DOM。ADR-0001「适配与生命周期」第 6 条：Δ 补偿归 editor-core，
 * 在同一个 measure 帧里修 `scrollDOM.scrollTop`；widgets 不碰 `view.scrollDOM`。
 *
 * W0-4 只有结构 + 合成高度断言；真实字体加载后的断言需要布局，放浏览器 E2E（M0-3 / W0-7）。
 */

export interface BlockBox {
  /** 块起始 offset（与 `BlockInfo.from` 同坐标系）。 */
  readonly from: number
  /** 文档坐标下的块顶（`lineBlockAt(from).top`）。 */
  readonly top: number
  readonly height: number
}

export interface ScrollAnchorInput {
  /** 锚点块的 `from`；通常是光标所在块的起点。 */
  readonly anchorFrom: number
  readonly scrollTop: number
  readonly before: readonly BlockBox[]
  readonly after: readonly BlockBox[]
}

export interface ScrollAnchorResult {
  readonly scrollTop: number
  /** 锚点块文档坐标的位移；正数表示上方变高、需要往下滚。 */
  readonly delta: number
}

function topOf(boxes: readonly BlockBox[], from: number): number | null {
  let best: BlockBox | null = null
  for (const box of boxes) {
    if (box.from <= from && (!best || box.from >= best.from)) best = box
  }
  return best ? best.top : null
}

/**
 * 返回修正后的 `scrollTop`。锚点块在 before/after 里都找不到时不动（delta 0），
 * 绝不把视口甩到文档开头。
 */
export function adjustScrollForAnchor(input: ScrollAnchorInput): ScrollAnchorResult {
  const beforeTop = topOf(input.before, input.anchorFrom)
  const afterTop = topOf(input.after, input.anchorFrom)
  if (beforeTop == null || afterTop == null) {
    return { scrollTop: input.scrollTop, delta: 0 }
  }
  const delta = afterTop - beforeTop
  return { scrollTop: Math.max(0, input.scrollTop + delta), delta }
}

/** 从块高度序列推出每块 top（文档坐标），测试与 adapter 共用。 */
export function stackTop(boxes: readonly Omit<BlockBox, 'top'>[]): BlockBox[] {
  let top = 0
  return boxes.map((box) => {
    const stacked = { from: box.from, top, height: box.height }
    top += box.height
    return stacked
  })
}
