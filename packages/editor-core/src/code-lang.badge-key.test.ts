// @vitest-environment jsdom
/**
 * M1-129 徽标重建键回归（红测转正后定稿）。
 *
 * 判据（Chief 原话）：编辑光标前文本后，已有徽标的 DOM 节点不得被重建／appendChild
 * 次数不随键入增长。「不重建」以**按钮元素身份不变**钉：绝对 from 键下光标前打字＝
 * 块 from +1→键换→remove+appendChild＝新元素；同元素＝未重建、即未 appendChild。
 * 「不累积」以 layer 内按钮数钉。
 *
 * 定稿（M1-129 票面删除排期三步走完，A/B 实证坐实后 Chief 令）：重建键＝文档序
 * ordinal（entries 位次）——普通键入不动位次，只有新增/删除围栏才换键；A/B 诊断
 * 用的 URL 键策略开关与绝对 from 键分支已删（纯诊断、用后即删）。A/B 差分：插入
 * 18,282→22 条/窗（每键 1,828→2，残留 2 条/键单列未归因）、`ult-per-key` 2.1→1.1
 * （八发顺序无关）。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, test } from 'vitest'
import { createPreviewExtension } from './index'
import type { WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/** 围栏在光标段之后：光标前打字＝围栏 from +1（abs 键必重建的形状，回归哨兵）。 */
const DOC = ['前言光标在这段', '', '```js', 'const a = 1', '```', '', '尾段'].join('\n')
const REGISTRY: WidgetRegistry = new Map()

function mount(): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc: DOC,
      extensions: [createPreviewExtension({ widgets: REGISTRY })],
    }),
    parent: document.body,
  })
}

/** 定位排程在 rAF 冲刷（M1-97 语义），身份断言等一帧再钉，防「排程后再重建」漏判。 */
const nextFrame = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => resolve()))

const badgeIn = (view: EditorView): HTMLButtonElement | null =>
  view.dom.querySelector<HTMLButtonElement>('.md-code-lang')

afterEach(() => {
  document.body.textContent = ''
})

describe('M1-129 徽标重建键：光标前打字不得重建已有徽标', () => {
  test('默认（ordinal 键）：按钮元素身份不变、layer 内不累积', async () => {
    const view = mount()
    const before = badgeIn(view)
    expect(before).not.toBeNull()
    expect(before?.textContent).toBe('JavaScript')

    const cursor = DOC.indexOf('前言光标在这段') + 2
    view.dispatch({
      changes: { from: cursor, insert: 'x' },
      selection: { anchor: cursor + 1 },
      userEvent: 'input.type',
    })
    await nextFrame()

    // M1-34 纪律：doc 形状与渲染结果同断，不许只断计数。
    expect(view.state.doc.toString()).toBe(DOC.replace('前言光标在这段', '前言x光标在这段'))
    const after = badgeIn(view)
    expect(after).not.toBeNull()
    expect(after?.textContent).toBe('JavaScript')
    expect(after?.dataset.lang).toBe('js')
    // 判据：ordinal 键下位次不变→键不变→同元素（绝对 from 键已删，此断言即回归哨兵）。
    expect(after).toBe(before)
    expect(view.dom.querySelectorAll('.md-code-lang').length).toBe(1)
    view.destroy()
  })
})
