// @vitest-environment jsdom
/**
 * M1-125 theme-switch-zero-recompute：setPreviewTheme 机理红测（ADR-0017 机制定形）。
 *
 * 病根（读码实证）：env 有两个载体——createPreviewExtension 闭包 `const env`
 * （块级 field）与 PreviewPlugin 实例 `private readonly env`（行内），都只在
 * 构造时读 PreviewOptions.theme；运行时没有通路把主题变化送进 editor-core
 * （compartment.reconfigure 只重配扩展、field 闭包 env 不重建、widget 实例
 * 按 eq 恒等复用 → DOM 停旧色）。
 *
 * 修复语义（ADR-0017）：唯一出口 = setPreviewTheme StateEffect；field.update
 * 与 plugin.update 双消费点做 env 不可变替换＋视口重算；相等派发判等兜成
 * 零成本 no-op；休眠 state 回切（同 state 新挂 view，ViewPlugin 全新实例、
 * env 回初装值陈旧）由 Host 无条件补发一次纠正。
 *
 * 红腿/守卫分账（438c/4be4 纪律）：
 *   - 红腿（修复前真红）：T1 双载体 dark 传播断言、T3 休眠回切行内纠正断言。
 *   - 守卫语义（修复前 vacuous 绿——effect 无 handler 时什么都不发生；挡错误
 *     实现，不计入修复证据）：stats.total===0（块规格零重物化）、判等 no-op、
 *     doc/facet 形状不变。
 *
 * 探针：单 descriptor kind 'html' placement 'inline'，create 记 {block, theme}；
 * 块级消费（consumeBlockSpecs 只吃 spec.block）与行内消费（plugin 路径跨行守卫
 * 前置、不造 DOM）天然分离两载体，ctx.block 即载体标志。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, test } from 'vitest'
import {
  enableDecorationBuildStats,
  getDecorationBuildStats,
  resetDecorationBuildStats,
} from './decoration-build-stats'
import { createPreviewExtension, setPreviewTheme } from './preview'
import type { WidgetDescriptor } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现
//（preview-load-slicing.test.ts:74 同款装置补丁）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

type ProbeEntry = { block: boolean; theme: string }

/** 探针 descriptor：create 记 {block, theme}，block 即载体标志（块级/行内）。 */
function probeWidget(log: ProbeEntry[]): WidgetDescriptor {
  return {
    kind: 'html',
    placement: 'inline',
    create: (ctx) => {
      log.push({ block: ctx.block, theme: ctx.theme })
      const el = document.createElement('span')
      el.className = 'md-probe'
      return { dom: el, destroy: () => {}, estimatedHeight: () => 10 }
    },
  }
}

const DOC = [
  '# 标题',
  '',
  '段落一，含 <b>行内探针</b> 与普通文字。',
  '',
  '<div>',
  '块探针内容',
  '</div>',
  '',
].join('\n')

/** jsdom 缺 rAF 时落 setTimeout（slicing 同款）。 */
function nextFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()))
  }
  return new Promise((resolve) => setTimeout(resolve, 0))
}

async function settle(frames = 6): Promise<void> {
  for (let i = 0; i < frames; i++) await nextFrame()
}

/** facet 全量装饰条数（field 块级 + plugin 行内，只数形状）。 */
function facetRanges(view: EditorView): number {
  let n = 0
  for (const entry of view.state.facet(EditorView.decorations)) {
    const set = typeof entry === 'function' ? entry(view) : entry
    n += set.size
  }
  return n
}

function statsTotal(): number {
  return getDecorationBuildStats()?.total ?? -1
}

afterEach(() => {
  resetDecorationBuildStats()
})

describe('M1-125 setPreviewTheme 机理', () => {
  test('T1 派发后双载体探针吃 dark（红腿）＋块规格零重物化＋doc 形状不变（守卫）；T2 相等重复派发判等 no-op（守卫）', async () => {
    enableDecorationBuildStats()
    const log: ProbeEntry[] = []
    const view = new EditorView({
      state: EditorState.create({
        doc: DOC,
        extensions: [
          createPreviewExtension({
            widgets: new Map([['html', probeWidget(log)]]),
            theme: 'light',
            themeId: 't0',
          }),
        ],
      }),
      parent: document.body,
    })
    await settle()
    // 初装面：块级与行内两载体都有 light 探针（装置有效性前提）。
    expect(log.some((e) => e.block && e.theme === 'light')).toBe(true)
    expect(log.some((e) => !e.block && e.theme === 'light')).toBe(true)
    const rangesBefore = facetRanges(view)

    resetDecorationBuildStats()
    view.dispatch({ effects: setPreviewTheme.of({ theme: 'dark', themeId: 't1' }) })
    await settle()

    // 红腿（修复前真红：无 handler，effect 静默 no-op，探针停留 light）。
    expect(log.some((e) => e.block && e.theme === 'dark')).toBe(true)
    expect(log.some((e) => !e.block && e.theme === 'dark')).toBe(true)
    // 守卫：块规格缓存全命中（specs 主题无关），构建计数零增量。
    expect(statsTotal()).toBe(0)
    // 守卫（438c doc 形状）：主题帧不改文档、装饰条数不变（widget 原位替换）。
    expect(view.state.doc.toString()).toBe(DOC)
    expect(facetRanges(view)).toBe(rangesBefore)

    // T2 判等 no-op（守卫语义）：同值重复派发（ADR 派发契约）→ 探针零新增、stats 仍 0。
    resetDecorationBuildStats()
    const logBefore = log.length
    view.dispatch({ effects: setPreviewTheme.of({ theme: 'dark', themeId: 't1' }) })
    await settle()
    expect(log.length).toBe(logBefore)
    expect(statsTotal()).toBe(0)
    view.destroy()
  })

  test('T3 休眠 state 回切：补发 effect 后行内载体陈旧 env 被纠正（红腿）＋块载体判等零重建（守卫）', async () => {
    enableDecorationBuildStats()
    const log: ProbeEntry[] = []
    const ext = createPreviewExtension({
      widgets: new Map([['html', probeWidget(log)]]),
      theme: 'light',
      themeId: 't0',
    })
    const view1 = new EditorView({
      state: EditorState.create({ doc: DOC, extensions: [ext] }),
      parent: document.body,
    })
    await settle()
    expect(log.some((e) => e.block && e.theme === 'light')).toBe(true)
    view1.dispatch({ effects: setPreviewTheme.of({ theme: 'dark', themeId: 't1' }) })
    await settle()
    expect(log.some((e) => e.theme === 'dark')).toBe(true)

    // 休眠回切：同 state 新挂 view——ViewPlugin 全新实例，行内 env 回初装值（陈旧
    // light）；块级 field 值随 state 带过来（dark）。这正是 Host 休眠 tab restore 的形态。
    const stateDormant = view1.state
    const view2 = new EditorView({ state: stateDormant, parent: document.body })
    await settle()

    resetDecorationBuildStats()
    // 补发（ADR-0017 契约：restore 后无条件补发；相等判等兜底）。
    const logBefore = log.length
    view2.dispatch({ effects: setPreviewTheme.of({ theme: 'dark', themeId: 't1' }) })
    await settle()
    // 红腿（修复前真红：view2 行内载体 env 停留陈旧 light，无 handler 静默）。
    const gained = log.slice(logBefore)
    expect(gained.some((e) => !e.block && e.theme === 'dark')).toBe(true)
    // 守卫：块载体闭包 env 已 dark（view1 已换），判等相等 → 零块重建。
    expect(statsTotal()).toBe(0)
    // 守卫：view2 再补发同值 → 判等 no-op，探针零新增。
    const logBefore2 = log.length
    view2.dispatch({ effects: setPreviewTheme.of({ theme: 'dark', themeId: 't1' }) })
    await settle()
    expect(log.length).toBe(logBefore2)
    view1.destroy()
    view2.destroy()
  })
})
