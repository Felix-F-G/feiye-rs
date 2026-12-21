import { describe, expect, it } from 'vitest'
import { clampScrollTop, resolveRestorePos } from './scroll-restore'

// M1-134：恢复前的纯数字夹取（无 DOM）。DOM 的读与写留在 MarkdownEditor 切换
// effect（Chief #21684 裁定①），这里只钉「记住的滚动位 × 当前 DOM 尺寸」的数学。
describe('M1-134 clampScrollTop（纯数字夹取）', () => {
  it('范围内原样返回', () => {
    expect(clampScrollTop(120, 2000, 500)).toBe(120)
  })

  it('超出可滚上限夹到 scrollHeight - clientHeight', () => {
    expect(clampScrollTop(5455, 2000, 500)).toBe(1500)
  })

  it('负数夹到 0', () => {
    expect(clampScrollTop(-30, 2000, 500)).toBe(0)
  })

  it('无可滚空间（未测量/隐藏：scrollHeight ≤ clientHeight）返 0', () => {
    expect(clampScrollTop(120, 500, 500)).toBe(0)
    expect(clampScrollTop(120, 300, 500)).toBe(0)
  })

  it('零尺寸（jsdom/未挂载）返 0，不产生 NaN', () => {
    expect(clampScrollTop(120, 0, 0)).toBe(0)
  })

  it('top 非有限（NaN）返 0，不透传（M1-134 腿b：注释已许诺、代码未覆盖）', () => {
    expect(clampScrollTop(NaN, 2000, 500)).toBe(0)
  })
})

// M1-134 腿a：无账→0 的决策点收进纯函数。此前「新标签没有账就不动」，而 scrollDOM
// 是跨 state 共享的同一个 DOM，残留的是上一个标签被新文档高度夹过的 scrollTop——
// 从长文档切到新建标签会落在中部（Host 维护方审阅腿a）。决策改为：无账显式返原点，
// 组件无条件走原 applyScroll；有账透传，夹取仍由 clampScrollTop 在应用侧负责。
describe('M1-134 resolveRestorePos（无账→0 决策点）', () => {
  it('无账（null）→ 原点：新标签显式回顶部，不继承旧标签位置', () => {
    expect(resolveRestorePos(null)).toEqual({ top: 0, left: 0 })
  })

  it('对照组：有账原样透传', () => {
    expect(resolveRestorePos({ top: 5497, left: 3 })).toEqual({ top: 5497, left: 3 })
  })
})
