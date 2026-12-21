// @vitest-environment jsdom
/**
 * M1-261 光标行高亮红测（先红后绿；票面验收 Core 腿，照定值稿第五节第 1 条）。
 *
 * 断言面：
 * - 装饰走真实 `view.dispatch` 路径（M1-10 纪律），DOM 类计数直接读视图；
 * - ON：当前行带 `.cm-activeLine` 且**恰好 1 个**；光标跨行类跟随；
 * - 初始即关（options.enabled=false）与运行中切关：零类零装饰，后续事务保持；
 * - 颜色零新增零删除（票面「颜色与值」节）：`--md-active-line-bg` 三处现值成对
 *   钉住（亮 #f1efeb／暗 #242320 在 tokens.ts；暗卡片风 #2a2825 在 themes/dark.css
 *   交叉段——M1-255 阶段二收口后搬离 styles.css），值漂移即红。只读断言，不改 token 表。
 */
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { activeLineHighlight, setActiveLineHighlight } from './active-line-highlight'

// jsdom 没有布局：CM6 在 rAF 里 measure 时会调 getClientRects，不补会在测试末尾抛未捕获异常。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = 'alpha\nbeta\ngamma\ndelta\n'

function makeView(options?: Parameters<typeof activeLineHighlight>[0]): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc: DOC,
      selection: { anchor: 0 },
      extensions: [activeLineHighlight(options)],
    }),
    parent: document.body,
  })
}

function activeLineCount(view: EditorView): number {
  return view.dom.querySelectorAll('.cm-activeLine').length
}

/** 光标落到第 line 行行首（1 基；真实带 selection 的事务，M1-10 纪律）。 */
function goToLine(view: EditorView, line: number): void {
  const pos = view.state.doc.line(line).from
  view.dispatch({ selection: { anchor: pos } })
}

let view: EditorView
beforeEach(() => {
  document.body.textContent = ''
  view = makeView()
})

describe('activeLineHighlight 默认开', () => {
  test('当前行带 .cm-activeLine 且恰好 1 个', () => {
    expect(activeLineCount(view)).toBe(1)
    expect(view.dom.querySelector('.cm-activeLine')?.textContent).toContain('alpha')
  })

  test('光标跨行，类跟到新行，计数仍恰好 1', () => {
    goToLine(view, 3)
    const lines = view.dom.querySelectorAll('.cm-activeLine')
    expect(lines.length).toBe(1)
    expect(lines[0]?.textContent).toContain('gamma')
  })
  // 多光标语义（CM6 原生：每个光标行一个类）不在 jsdom 单测：DOM selection 只支持
  // 单 range，双光标事务经 view 层 DOM 回写被拉回单光标（state 层 update 实证 2
  // ranges、dispatch 后 1），是环境限制非语义缺陷——多光标归真机/e2e 腿。
})

describe('activeLineHighlight 切关', () => {
  test('运行中切关：类清零；后续事务保持零类（零装饰稳态）', () => {
    expect(activeLineCount(view)).toBe(1)
    view.dispatch({ effects: setActiveLineHighlight.of(false) })
    expect(activeLineCount(view)).toBe(0)
    goToLine(view, 4)
    view.dispatch({ changes: { from: 0, insert: 'x ' }, selection: { anchor: 2 } })
    expect(activeLineCount(view)).toBe(0)
  })

  test('切回开：恢复恰好 1 个', () => {
    view.dispatch({ effects: setActiveLineHighlight.of(false) })
    expect(activeLineCount(view)).toBe(0)
    view.dispatch({ effects: setActiveLineHighlight.of(true) })
    expect(activeLineCount(view)).toBe(1)
  })

  test('重复派发同值不重配（幂等）：换 state 后 Host 补派发是零成本', () => {
    // Host 每次挂载／切标签／reloadDocument 都按当前设置补派发一次；值没变时不能
    // 真的 reconfigure——否则每帧重建一次 ViewPlugin，还会污染 M1-108 用
    // `Compartment.prototype.reconfigure` 调用数当 preview 冷建计数器的那条观测面。
    const spy = vi.spyOn(Compartment.prototype, 'reconfigure')
    try {
      // 默认开：再派发一次 true＝同值，零重配
      view.dispatch({ effects: setActiveLineHighlight.of(true) })
      expect(spy.mock.calls.length).toBe(0)
      expect(activeLineCount(view)).toBe(1)
      // 真变化一次＝一次重配
      view.dispatch({ effects: setActiveLineHighlight.of(false) })
      expect(spy.mock.calls.length).toBe(1)
      // 关着再派发 false＝同值，不再加
      view.dispatch({ effects: setActiveLineHighlight.of(false) })
      expect(spy.mock.calls.length).toBe(1)
      expect(activeLineCount(view)).toBe(0)
    } finally {
      spy.mockRestore()
    }
  })

  test('初始即关（enabled: false）：零类，光标移动不生类', () => {
    document.body.textContent = ''
    const offView = makeView({ enabled: false })
    expect(activeLineCount(offView)).toBe(0)
    goToLine(offView, 2)
    expect(activeLineCount(offView)).toBe(0)
    offView.destroy()
  })
})

describe('--md-active-line-bg 三处现值钉（零新增零删除，防漂移）', () => {
  const root = resolve(import.meta.dirname, '../../..')

  test('tokens.ts 亮色 #f1efeb / 暗色 #242320 成对在表', () => {
    const tokens = readFileSync(resolve(root, 'themes/src/tokens.ts'), 'utf8')
    expect(tokens).toContain(`'--md-active-line-bg': '#f1efeb'`)
    expect(tokens).toContain(`'--md-active-line-bg': '#242320'`)
  })

  // M1-255 阶段二收口（Chief 令 #W408 授权 Host 跨写区代写这一处，仅此一次）：值搬了位置、
  // 一个都没变——暗卡片风覆值自 token 单源 STYLE_MODE_TOKENS.outlook 生成进
  // themes/dark.css 的交叉段，styles.css 自此零私有色（三处现值钉语义不变）。
  test('暗卡片风覆值 #2a2825 在 themes/dark.css 交叉段、styles.css 不再定义该键', () => {
    const dark = readFileSync(resolve(root, 'themes/dark.css'), 'utf8')
    expect(dark).toContain('html[data-style="outlook"][data-theme="dark"] {')
    expect(dark).toContain('--md-active-line-bg: #2a2825')
    const styles = readFileSync(resolve(root, 'apps/desktop/src/renderer/src/styles.css'), 'utf8')
    expect(styles).not.toContain('--md-active-line-bg:')
  })
})
