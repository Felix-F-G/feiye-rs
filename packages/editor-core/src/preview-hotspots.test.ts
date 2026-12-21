// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { createPreviewExtension } from './index'
import type { WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = ['one', '', 'two *em*', '', 'three', '', 'four `code`', '', 'tail'].join('\n') + '\n'

/**
 * M1-58 ① 探针：CM6 的 `Text` 是抽象基类，`toString` 的自有实现在**基类 `Text.prototype`**
 * 上（实测：本仓 doc 实例是 `TextLeaf`，叶子类自身无自有 toString）。沿 doc 实例树的
 * 完整原型链收集带自有 `toString` 的原型逐个上包装（透传原实现），每次调用即「全篇
 * 物化」一次，同时按调用栈归因到 M1-58 管线两文件。
 */
function toStringOwningPrototypes(node: unknown, acc: Set<object> = new Set()): Set<object> {
  if (node == null || typeof node !== 'object') return acc
  let proto = Object.getPrototypeOf(node) as object | null
  while (proto && proto !== Object.prototype) {
    const desc = Object.getOwnPropertyDescriptor(proto, 'toString')
    if (desc && typeof desc.value === 'function') acc.add(proto)
    proto = Object.getPrototypeOf(proto) as object | null
  }
  const kids = (node as { children?: readonly unknown[] }).children
  if (Array.isArray(kids)) for (const kid of kids) toStringOwningPrototypes(kid, acc)
  return acc
}

interface ProbeCounts {
  total: number
  /** 调用栈落在 M1-58 管线两文件（preview.ts / decorations.ts）内的物化次数。 */
  pipeline: number
}

const armed: { proto: object; original: (...args: unknown[]) => string }[] = []
let counts: ProbeCounts = { total: 0, pipeline: 0 }

/** 管线归因：栈帧路径精确到本包两文件，不把别的子系统（如 code-lang.ts 浮层）算进管线。 */
const PIPELINE_FRAMES = [
  '/packages/editor-core/src/preview.ts:',
  '/packages/editor-core/src/decorations.ts:',
]

function armToStringProbe(state: EditorState): void {
  disarmToStringProbe()
  counts = { total: 0, pipeline: 0 }
  for (const proto of toStringOwningPrototypes(state.doc)) {
    const desc = Object.getOwnPropertyDescriptor(proto, 'toString')
    if (!desc || typeof desc.value !== 'function') continue
    const original = desc.value as (...args: unknown[]) => string
    const wrapper = function (this: unknown, ...args: unknown[]): string {
      counts.total += 1
      const stack = new Error().stack ?? ''
      if (PIPELINE_FRAMES.some((frame) => stack.includes(frame))) counts.pipeline += 1
      return original.apply(this, args)
    }
    Object.defineProperty(proto, 'toString', { ...desc, value: wrapper })
    armed.push({ proto, original })
  }
}

function disarmToStringProbe(): void {
  for (const { proto, original } of armed) {
    Object.defineProperty(proto, 'toString', {
      value: original,
      writable: true,
      configurable: true,
    })
  }
  armed.length = 0
}

/** 建 view → 计键入事务期间的 toString 调用增量（建帧成本不计入，从首键前起算）。 */
async function measure(withPreview: boolean, keystrokes: number): Promise<ProbeCounts> {
  const extensions = withPreview
    ? [createPreviewExtension({ widgets: new Map() as WidgetRegistry })]
    : []
  const view = new EditorView({
    state: EditorState.create({ doc: DOC, extensions }),
    parent: document.body,
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
  const start = { ...counts }
  for (let i = 0; i < keystrokes; i += 1) {
    const pos = view.state.doc.length
    view.dispatch({ changes: { from: pos, insert: 'x' }, selection: { anchor: pos + 1 } })
  }
  await new Promise((resolve) => setTimeout(resolve, 0))
  const delta = { total: counts.total - start.total, pipeline: counts.pipeline - start.pipeline }
  view.destroy()
  return delta
}

describe('M1-58 ①：键入路径不逐键物化全篇 doc 串', () => {
  test('preview 归因的 toString 调用不随键入次数增长（1 键 vs 9 键差分，基线 view 抵消 CM6 自身噪声）', async () => {
    armToStringProbe(EditorState.create({ doc: DOC }))
    try {
      const base1 = await measure(false, 1)
      const prev1 = await measure(true, 1)
      const base9 = await measure(false, 9)
      const prev9 = await measure(true, 9)

      // 腿 1（本票主断言）：管线两文件（preview.ts/decorations.ts）归因的物化速率
      // 必须为 0——field blockFieldOf 走增量 docString、plugin commit/defsOf 走
      // docStringOf（field 缓存串），spec 分流在归并汇点顺路做，均不再全篇物化。
      // 有残留即本票没修完（回退路径被逐键触发也在此现形）。
      const pipeline1 = prev1.pipeline - base1.pipeline
      const pipeline9 = prev9.pipeline - base9.pipeline
      const pipelineRate = (pipeline9 - pipeline1) / 8
      expect(
        pipelineRate,
        `管线归因 toString 速率应为 0 次/键（1 键=${pipeline1}，9 键=${pipeline9}；` +
          '非零即 preview 装饰管线仍有逐键全篇物化）',
      ).toBe(0)

      // 腿 2（全扩展上界，防别处新增逐键物化）：code-lang.ts:190 的每键 1 次残留已按
      // Lead 令（2026-11-16）并入本票修掉——refresh 改消费 field 缓存串（docStringOf
      // 同族，见 code-lang.ts）。上界随之从 ≤1 收紧到 0：**收紧不是放宽**（占用方已修，
      // 依据并入票「范围边界」节）；任何文件（含 code-lang 回潮）新增逐键物化即破零变红。
      const total1 = prev1.total - base1.total
      const total9 = prev9.total - base9.total
      const totalRate = (total9 - total1) / 8
      expect(
        totalRate,
        `preview 扩展整体 toString 速率必须为 0 次/键（1 键=${total1}，9 键=${total9}；` +
          '非零即某处新增/回潮逐键全篇物化——code-lang.ts:190 已并入本票修掉，不再留位）',
      ).toBe(0)
    } finally {
      disarmToStringProbe()
    }
  })

  test('code-lang 胶囊 refresh 直接断言：field 路逐键 toString=0 且徽章随编辑消失（Lead 令条件②，防 :190 回潮）', async () => {
    // 独立于速率差分的单点钉：有人把 refresh 的 doc.toString() 改回去，此条即红。
    // 判别力双向——
    // - 徽章消失 = refresh 确实随事务重跑（不是构造期残留按钮，防「跳过 refresh」假绿）；
    // - toString 增量 = 0 = refresh 重跑也未全篇物化（:190 回潮即 1，红）。
    // 合成事务不走 CM6 输入路径，基线腿已实证核心自身 0 次/键，无需基线抵消。
    const doc = '```js\nconst a = 1\n```\n\n正文\n'
    const view = new EditorView({
      state: EditorState.create({
        doc,
        // 选区放块外（红相修正：默认 anchor=0 落在围栏块内，活动块不出胶囊——
        // 产品行为正确，首版测试前提写错，非实现让步）。
        selection: { anchor: doc.length },
        extensions: [createPreviewExtension({ widgets: new Map() as WidgetRegistry })],
      }),
      parent: document.body,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(view.dom.querySelector('.md-code-lang')).not.toBeNull()
    armToStringProbe(view.state)
    try {
      const start = { ...counts }
      // 删掉整个围栏块：徽章必须随 refresh 消失。
      view.dispatch({ changes: { from: 0, to: doc.indexOf('正文'), insert: '' } })
      await new Promise((resolve) => setTimeout(resolve, 0))
      const delta = counts.total - start.total
      expect(view.dom.querySelector('.md-code-lang')).toBeNull()
      expect(
        delta,
        `code-lang refresh 逐键 toString 应为 0（实际 ${delta}；:190 回潮即 1）`,
      ).toBe(0)
    } finally {
      disarmToStringProbe()
      view.destroy()
    }
  })
})
