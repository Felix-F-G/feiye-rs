// @vitest-environment jsdom
/**
 * M1-246：徽标从 display:none 还原可见的那帧，读面量到的 badgeWidth 还是隐藏态的 0
 * （offsetWidth 在还原前读取），applyPositions 按 0 宽写复制键 right＝压到胶囊上；
 * 纯滚动一帧自愈，几何重排（窗口缩放／面板变化）后无后续触发就驻留。
 *
 * 修法（甲案）：写面遇「display 已还原＋badgeWidth=0」置旗补排一次全量量测——下一帧
 * display 已还原、量到真宽再写 right；补量那帧无还原态（restored=false），不循环。
 * 不动 M1-97 的隐藏契约（乙案 display→visibility 不选，票面边界）。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { codeLangExtension } from './code-lang'
import type { WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () =>
  ({ length: 0, item: () => null }) as unknown as DOMRectList

const REGISTRY: WidgetRegistry = new Map()

const DOC = ['前段', '', '```js', 'const a = 1', '```', '', '后段', ''].join('\n')

function mount() {
  return new EditorView({
    state: EditorState.create({
      doc: DOC,
      selection: { anchor: 1 },
      extensions: [codeLangExtension({ widgets: REGISTRY })],
    }),
    parent: document.body,
  })
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

afterEach(() => {
  document.body.textContent = ''
})

describe('M1-246：隐藏→还原帧 badgeWidth 量到 0，补排一次量测后按真宽写 right', () => {
  test('还原帧病值 right=16px 驻留 → 下一帧量到真宽 42 → 终态 right=58px', async () => {
    const view = mount()
    const badge = view.dom.querySelector<HTMLButtonElement>('.md-code-lang')!
    const copy = view.dom.querySelector<HTMLButtonElement>('button[data-md-action="code-copy"]')!
    expect(badge).not.toBeNull()
    expect(copy).not.toBeNull()
    // jsdom 无布局：构造期 position() 读不到 coords → 两钮 display:none（'above'/null 分支）。
    expect(badge.style.display).toBe('none')
    expect(copy.style.display).toBe('none')

    // 喂假坐标（还原进视口）；胶囊宽先保持 0——即还原前那次量测的真实读数路径。
    const spy = vi.spyOn(view, 'coordsAtPos').mockReturnValue({ top: 100, bottom: 120, left: 0, right: 10 })
    let width = 0
    Object.defineProperty(badge, 'offsetWidth', { configurable: true, get: () => width })

    // scroll 通道同步触发 position()：读面在 display:none 下量 0 → 写面还原＋按 0 宽写 right。
    // 病值算式：right = 10 + sbWidth(0) + badgeWidth(0) + COPY_GAP_PX(6) = 16px（压到胶囊上）。
    view.scrollDOM.dispatchEvent(new Event('scroll'))
    expect(badge.style.display).toBe('')
    expect(copy.style.display).toBe('')
    expect(copy.style.right).toBe('16px')

    // 下一帧量到真宽 42：终态 right = 10 + 0 + 42 + 6 = 58px（gap 正确，不重合）。
    width = 42
    await nextFrame()
    expect(copy.style.right).toBe('58px')
    expect(badge.style.display).toBe('')
    // 稳定性哨兵：补量那帧无还原态，不再补排——再等一帧终态不变（防循环）。
    await nextFrame()
    expect(copy.style.right).toBe('58px')
    spy.mockRestore()
    view.destroy()
  })
})
