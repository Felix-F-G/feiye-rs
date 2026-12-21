/**
 * M1-134：切标签滚动恢复的纯数字侧（无 DOM，可单测）。
 *
 * Chief #21684 裁定①：DOM 的读与写全部留在 MarkdownEditor 的切换 effect；本模块
 * 只把「记住的滚动位」按当前 DOM 尺寸夹回可滚范围。`setState` 后高度按估算未测全，
 * 首次写入可能偏小，调用方在下一帧 `requestAnimationFrame` 再夹一次校正。
 */

import type { ScrollPos } from './document-sessions'

/**
 * 把 top 夹进 `[0, scrollHeight - clientHeight]`。
 * top 非有限（NaN/±Infinity，M1-134 腿b 补门，此前只挡尺寸侧）或无可滚空间
 * （未测量/隐藏，含 scrollHeight ≤ clientHeight 与非有限尺寸）时返 0。
 */
export function clampScrollTop(top: number, scrollHeight: number, clientHeight: number): number {
  const max = scrollHeight - clientHeight
  if (!Number.isFinite(top)) return 0
  if (!(max > 0)) return 0
  return Math.min(Math.max(top, 0), max)
}

const ORIGIN: ScrollPos = { top: 0, left: 0 }

/**
 * M1-134 腿a（Host 2026-11-21 维护方审阅）：把账本里的滚动位解析成「应用值」。
 * 有账透传（夹取仍由 clampScrollTop 在应用侧负责）；无账显式返原点——新标签
 * 不再「不动」而继承旧标签位置（scrollDOM 跨 state 共享，残留的是被新文档高度
 * 夹过的 scrollTop），组件无条件走原 applyScroll。决策点收进本纯函数（可单测）。
 */
export function resolveRestorePos(recorded: ScrollPos | null): ScrollPos {
  return recorded ?? ORIGIN
}
