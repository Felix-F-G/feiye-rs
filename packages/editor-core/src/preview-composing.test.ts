// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'
import { afterEach, describe, expect, test } from 'vitest'
import { createPreviewExtension } from './preview'

/**
 * M1-34 红测：composing 冻结帧 × 跨行 replace（日志同款 RangeError）。
 *
 * 载体：setext 标题（非活动态）下划线行单行 hide（decorations.ts :1436-1438，
 * plugin 通道 `Decoration.replace({})`）。机理：preview.ts `update()` 开头
 * `view.composing` 即 return——组合期间 doc 变更而 plugin 装饰不重建、不 map，
 * CM6 消费旧装饰时旧区间吞入新换行 → `RangeError: Decorations that replace
 * line breaks may not be specified via plugins`（@codemirror/view 6.43.15，
 * TileUpdate.emit）→ docview/tile 表坏 → 选区/右键/composition 全废。
 *
 * 臂1（核心红）：composing 置位 + hide 区间内部插换行 → 修前同步抛日志同款
 * RangeError，修后不抛（组合帧 map + 跨行裁剪兜底）。抛点为 dispatch 更新帧，
 * 与真机首条 RangeError 栈（`dispatchTransactions → DocView.updateInner →
 * TileUpdate.run`）同路。
 * 臂2（对照）：非 composing 同操作 → 重建路径 M1-30 守卫拦截，恒不抛。
 * 臂3（对照）：composing 但换行在 hide 区间外 → 旧装饰仍行内合法，恒不抛。
 * 臂4（修后行为）：组合帧毒装饰被裁 + 组合结束帧按新 doc 重建恢复。期望修正史：
 * 初版把 from=5（第一个 `=` 之后）的拆分误算成 `===`/`=`，探针期只断言抛/不抛、
 * 未断言 doc 形状故未暴露；本笔按拆分算术修正为 `=`[4,5)＋`====`[6,10)（QA 独立
 * 算术佐证一致）。修期望写错，不是实现让步/放宽断言（Chief 红测纪律 #7952）。
 * 臂5（Chief 退化裁定）：组合帧整段删空 → map 直接产出空集（零长 replace 连
 * 直接构造都被 range() 验证拦截、被整段删除的区间 map 后零长残留不落地，两者
 * 6.43.15 node 探针实证）——该帧插件通道装饰缺席；组合结束帧按新 doc 全量
 * 重建恢复渲染。
 *
 * 臂1/臂4 绊线壳已按门禁口径摘除（修后逐臂确认「expected to fail, but passed」，
 * 断言一字不改）。Chief 2026-11-15 裁定：正式红测主要对象是裁剪兜底纯函数
 * （preview-trim.test.ts 直测入库），扩展级 jsdom 复现为次要证据；不在测试中
 * 伪造抛点。
 */

const DOC = ['标题行', '=====', '', '正文段落', ''].join('\n')
const UNDERLINE_FROM = DOC.indexOf('====')
const BODY_CURSOR = DOC.indexOf('正文') + 1

function mount(doc: string, cursor: number): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [createPreviewExtension({ widgets: new Map() })],
    }),
    parent: document.body,
  })
}

function setComposing(view: EditorView, value: number): void {
  // CM6 内部形状（6.43.15 实证）：view.composing = !!inputState && inputState.composing > 0。
  // inputState 未入公共类型，经 unknown 断言置位模拟组合态。
  ;(view as unknown as { inputState: { composing: number } }).inputState.composing = value
}

/** 遍历 decorations facet（plugin 通道 + field 通道），收集全部装饰区间。 */
function decorateSpans(view: EditorView): { from: number; to: number; isReplace: boolean }[] {
  const spans: { from: number; to: number; isReplace: boolean }[] = []
  for (const entry of view.state.facet(EditorView.decorations)) {
    // facet 值可为函数形态（plugin provide），CM6 消费时以 view 求值，这里同法展开。
    const set = typeof entry === 'function' ? entry(view) : entry
    const iter = set.iter()
    while (iter.value) {
      // isReplace 判别式按 6.43.15 dist 实证（index.js:341-344）：PointDecoration
      // 实例带 isReplace（replace=true、widget=false）；mark/line 无此字段。
      const decoration = iter.value as Decoration & { isReplace?: boolean }
      spans.push({ from: iter.from, to: iter.to, isReplace: decoration.isReplace === true })
      iter.next()
    }
  }
  return spans
}

describe('M1-34：composing 冻结帧 × 跨行 replace', () => {
  const views: EditorView[] = []
  afterEach(() => {
    for (const view of views) {
      try {
        view.destroy()
      } catch {
        // 崩帧后的销毁异常不掩盖用例结论。
      }
    }
    views.length = 0
  })

  test('M1-34 臂1：composing 中在 hide 区间内插换行——不抛（修前抛日志同款 RangeError）', () => {
    const view = mount(DOC, BODY_CURSOR)
    views.push(view)
    setComposing(view, 1)
    // 插入点在 hide [4,9) 内部非贴边：`=====` 劈成 `=`[4,5) 与 `====`[6,10)，两侧
    // 都有剩余内容，map 后区间 [4,10) 吞入换行——CM6 消费即抛（真机 06:30:40 同款）。
    expect(() =>
      view.dispatch({ changes: { from: UNDERLINE_FROM + 1, insert: '\n' } }),
    ).not.toThrow()
  })

  test('M1-34 臂2（对照）：非 composing 同操作不抛——重建路径 M1-30 守卫在岗', () => {
    const view = mount(DOC, BODY_CURSOR)
    views.push(view)
    expect(() =>
      view.dispatch({ changes: { from: UNDERLINE_FROM + 1, insert: '\n' } }),
    ).not.toThrow()
  })

  test('M1-34 臂3（对照）：composing 但换行在 hide 区间外——恒不抛', () => {
    const view = mount(DOC, BODY_CURSOR)
    views.push(view)
    setComposing(view, 1)
    expect(() => view.dispatch({ changes: { from: BODY_CURSOR, insert: '\n' } })).not.toThrow()
  })

  test('M1-34 臂4：组合帧毒装饰被裁＋组合结束帧按新 doc 重建恢复', () => {
    const view = mount(DOC, BODY_CURSOR)
    views.push(view)
    setComposing(view, 1)
    expect(() =>
      view.dispatch({ changes: { from: UNDERLINE_FROM + 1, insert: '\n' } }),
    ).not.toThrow()
    // 毒装饰（map 后 [4,10)，吞 `===\n=` 的换行）必须已被裁掉：没有任何装饰完整盖住它。
    for (const span of decorateSpans(view)) {
      expect(
        span.from <= UNDERLINE_FROM && span.to >= UNDERLINE_FROM + 6,
        `装饰 [${span.from},${span.to}) 仍吞换行`,
      ).toBe(false)
    }
    // 期望修正史（Chief 红测纪律：修期望必须注明）：初版把 from=5 的拆分误算成
    // `===`/`=`（下划线 [4,7)）——探针期只断言抛/不抛、未断言 doc 形状故未暴露。
    // 实际 from=5 在第一个 `=` 之后：`=====`[4,9) 劈成 `=`[4,5)＋`====`[6,10)，
    // 新下划线 [4,5)。修期望写错，不是实现让步/放宽断言。
    // 组合结束（composing=0 + 纯 selection 帧）：按新 doc 全量重建，新下划线行 `=` [4,5) 有装饰。
    setComposing(view, 0)
    const doc2 = view.state.doc.toString()
    expect(doc2).toBe(['标题行', '=', '====', '', '正文段落', ''].join('\n'))
    view.dispatch({ selection: { anchor: doc2.indexOf('正文') + 1 } })
    expect(
      decorateSpans(view).some((span) => span.from === 4 && span.to === 5),
      '组合结束帧未按新 doc 重建（新下划线行无装饰覆盖）',
    ).toBe(true)
  })

  test('M1-34 臂5（Chief 退化裁定）：组合帧整段删空——退化装饰该帧丢弃，组合结束帧重建恢复', () => {
    const view = mount(DOC, BODY_CURSOR)
    views.push(view)
    setComposing(view, 1)
    // 整段删空下划线 [4,9)：map 对被整段删除的区间直接产出空集（6.43.15 node
    // 探针实证，零长残留不落地）——该帧插件通道装饰缺席即 Chief 裁定的「整条
    // 丢弃」，退化语义由 map 空集达成，不许为保住装饰绕 range() 验证。
    expect(() =>
      view.dispatch({ changes: { from: UNDERLINE_FROM, to: UNDERLINE_FROM + 5 } }),
    ).not.toThrow()
    expect(view.state.doc.toString()).toBe(['标题行', '', '', '正文段落', ''].join('\n'))
    // 该帧这条装饰缺席：插件通道不存在退化 replace 残段。line 装饰恒零长但
    // 非 replace（不在裁剪面），故按 isReplace 判别，不误伤合法零长 line 装饰。
    expect(
      decorateSpans(view).some(
        (span) => span.from === UNDERLINE_FROM && span.to === UNDERLINE_FROM && span.isReplace,
      ),
      '退化零长 replace 未被丢弃',
    ).toBe(false)
    // 组合结束帧（composing=0 + 重建欠账）：全量重建恢复渲染——重打下划线后
    // hide 装饰按新 doc 回到 [4,9)。
    setComposing(view, 0)
    // anchor 按最终 doc（BODY_CURSOR = DOC 常量）取，不按组合结束前的 doc：
    // dispatch 的 selection 坐标基是新 doc（CM6 TransactionSpec.selection 直接
    // 用作新选区、不再经 changes map——臂5 首版红的根因即此处按旧 doc 取值，
    // 光标落进重打的 `=====` 行内使标题进入活动态、hide 合法缺席）。构造写错，
    // 不是实现让步——探针实证实现经 store baseDoc 身份守卫按新 doc 全量重建、
    // 恢复 [4,9)（preview-chunks.ts:211）。
    view.dispatch({
      changes: { from: UNDERLINE_FROM, insert: '=====' },
      selection: { anchor: BODY_CURSOR },
    })
    expect(view.state.doc.toString()).toBe(DOC)
    expect(
      decorateSpans(view).some(
        (span) => span.from === UNDERLINE_FROM && span.to === UNDERLINE_FROM + 5,
      ),
      '组合结束帧未重建恢复（下划线 hide 未回来）',
    ).toBe(true)
  })
})
