/**
 * M1-87 打字机模式（光标恒定居中）。票面 spec：docs/tickets/m1-87-typewriter-mode.md「spec」节。
 *
 * 形态镜像 focus-mode（M1-86）：Facet 缝 + StateField 开关 + 关态零开销。
 * 滚动核心抽纯函数 centeredScrollTop（可测），副作用经 options 缝注入
 * （scrollProbe / applyScroll / counters；M1-76 blockCache 缝、M1-86 counters 缝先例）。
 *
 * 性能面（spec 6）：开态下每事务最多一次 requestMeasure（read 读光标行 rect，
 * write 算目标并赋值），无装饰集合、无解析、无每键全量构造；关闭态 listener
 * 直接 return，零每事务开销。
 *
 * M1-95 翻转腿（修法裁定③：切换以光标行为锚、不跳位）：模式值真变化的事务里，
 * 类门 `md-typewriter`（唯一 DOM 产物，padding 严格类门，关态无此类不造空白滚动
 * 区）同步翻转 ＋ 一次 ±P 锚定对冲 requestMeasure（P＝单侧 padding；measure 阶段
 * 读算写，clamp 用翻转后新 max）。翻转与 class 的 owner 是 typewriterClassPlugin
 * （M1-174）：出生读一次 DOM 真值补齐类门，之后只在模式值真变化时翻；listener 只
 * 管居中。关态稳态仍是每事务一次 field 读＋return。
 */
import { EditorState, Facet, StateEffect, StateField, type Extension } from '@codemirror/state'
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'

/** 居中计算输入（均为 scrollDOM 内容坐标，行高 px）。 */
export interface ScrollInput {
  /** 光标行垂直中心（内容坐标：offsetTop + 行高/2）。 */
  cursorCenter: number
  lineHeight: number
  scrollTop: number
  clientHeight: number
  scrollHeight: number
}

/** 结构断言用计数缝（M1-86 FocusCounters 同款）。 */
export interface TypewriterCounters {
  /** 开态下发起 requestMeasure 的事务数。 */
  measures: number
}

export interface TypewriterOptions {
  /** 读光标行滚动输入；null＝光标不可量（视口外/无布局），不滚动。 */
  scrollProbe?: (view: EditorView) => ScrollInput | null
  /** 应用滚动目标；缺省直接赋 scrollDOM.scrollTop。 */
  applyScroll?: (view: EditorView, top: number) => void
  counters?: TypewriterCounters
  /**
   * 建 state 那一刻的模式真值（Host 从设置态读，M1-174）。true＝出生即开：
   * 建 view 时类门当场到位，不需要先按默认值建、再补一次派发。
   */
  readonly initial?: boolean
}

/** 行高兜底：不足 24px 按 24px（spec 2）。 */
const MIN_LINE_HEIGHT = 24

/**
 * 居中滚动目标（纯函数，红测钉死）：
 * 死区＝光标中心在视口中心 ±1 行高内 → 返回原 scrollTop（防抖）；
 * 否则目标＝cursorCenter − clientHeight/2，clamp 到 [0, scrollHeight − clientHeight]
 * （spec 4：顶部/底部贴边，不制造空白滚动区）。
 */
export function centeredScrollTop(input: ScrollInput): number {
  const line = Math.max(input.lineHeight, MIN_LINE_HEIGHT)
  const viewportCenter = input.scrollTop + input.clientHeight / 2
  if (Math.abs(input.cursorCenter - viewportCenter) <= line) return input.scrollTop
  const max = Math.max(0, input.scrollHeight - input.clientHeight)
  return Math.min(Math.max(input.cursorCenter - input.clientHeight / 2, 0), max)
}

/** 生产默认 probe：coordsAtPos 读光标行盒，换算内容坐标。 */
function defaultProbe(view: EditorView): ScrollInput | null {
  const rect = view.coordsAtPos(view.state.selection.main.head)
  if (!rect) return null
  const scroll = view.scrollDOM
  const scrollRect = scroll.getBoundingClientRect()
  const boxHeight = rect.bottom - rect.top
  return {
    cursorCenter: rect.top - scrollRect.top + scroll.scrollTop + boxHeight / 2,
    lineHeight: Math.max(boxHeight, MIN_LINE_HEIGHT),
    scrollTop: scroll.scrollTop,
    clientHeight: scroll.clientHeight,
    scrollHeight: scroll.scrollHeight,
  }
}

/** 开关切（Host 接线镜像 setFocusMode 用法）。 */
export const setTypewriterMode = StateEffect.define<boolean>()

/** 初值 facet：只被 field.create 读一次（同一 state 内多扩展输入取最后一个）。 */
const initialFacet = Facet.define<boolean, boolean>({
  combine: (all) => all[all.length - 1] ?? false,
})

const typewriterField = StateField.define<boolean>({
  create: (state) => state.facet(initialFacet),
  update(value, tr) {
    let next = value
    for (const e of tr.effects) if (e.is(setTypewriterMode)) next = e.value
    return next
  },
})

const typewriterOptions = Facet.define<TypewriterOptions, TypewriterOptions>({
  combine: (all) => all[all.length - 1] ?? {},
})

/**
 * 类门翻转＋±P 对冲的唯一实现（出生与运行期共用，按 DOM 真值幂等）。
 *
 * 1) 类门同步翻转（唯一 DOM 产物）；2) ±P 对冲：类翻转使内容整体平移 ±P
 * （P＝单侧 padding），scrollTop 同步对冲才保得住光标行视位；clamp 用翻转后
 * 的新 max——经一次 requestMeasure 在 measure 阶段（重排后）读算写，防「旧
 * max clamp」错钳（近顶/近底两方向）。类已就位时整段跳过（不读布局、不排 measure）。
 */
function applyTypewriterClass(view: EditorView, on: boolean): void {
  const sd = view.scrollDOM
  if (sd.classList.contains('md-typewriter') === on) return
  const prevTop = sd.scrollTop
  const prevHeight = sd.scrollHeight
  sd.classList.toggle('md-typewriter', on)
  const p = (sd.scrollHeight - prevHeight) / 2
  view.requestMeasure({
    read: () => sd.scrollTop,
    write: (current) => {
      const max = Math.max(0, sd.scrollHeight - sd.clientHeight)
      const target = Math.min(Math.max(prevTop + p, 0), max)
      if (target !== current) sd.scrollTop = target
    },
  })
}

/**
 * 类门 owner（M1-174）：`.md-typewriter` 只由本插件翻——出生读一次 DOM 真值补齐
 * （初值烘入时类门当场到位，首帧就有 padding），之后只在模式值真变化时翻。
 * 放在 listener 之前：插件 update 先于 updateListener 执行，翻转与居中的先后不变。
 */
const typewriterClassPlugin = ViewPlugin.fromClass(
  class {
    private on: boolean
    constructor(view: EditorView) {
      this.on = typewriterModeOn(view.state)
      applyTypewriterClass(view, this.on)
    }
    update(update: ViewUpdate): void {
      const on = typewriterModeOn(update.state)
      if (on === this.on) return
      this.on = on
      applyTypewriterClass(update.view, on)
    }
  },
)

const typewriterListener = EditorView.updateListener.of((update) => {
  // 关态零开销：稳态到此为止——一次 field 读＋return，零分配、零类写、零 DOM 读（spec 6）。
  // 翻转腿已交给 typewriterClassPlugin，listener 只管居中。
  if (update.state.field(typewriterField, false) !== true) return
  if (!update.docChanged && !update.selectionSet) return
  const opts = update.state.facet(typewriterOptions)
  const view = update.view
  if (opts.counters) opts.counters.measures += 1
  view.requestMeasure({
    read: () => (opts.scrollProbe ? opts.scrollProbe(view) : defaultProbe(view)),
    write: (probe) => {
      if (!probe) return
      const top = centeredScrollTop(probe)
      if (top === probe.scrollTop) return
      if (opts.applyScroll) opts.applyScroll(view, top)
      else view.scrollDOM.scrollTop = top
    },
  })
})

/** 打字机模式扩展（开态经 setTypewriterMode 切换；形态镜像 focusMode）。 */
export function typewriterMode(options: TypewriterOptions = {}): Extension {
  return [
    typewriterOptions.of(options),
    options.initial === true ? initialFacet.of(true) : [],
    typewriterField,
    typewriterClassPlugin,
    typewriterListener,
  ]
}

/**
 * 只读信号：打字机模式是否开启（M1-87 接线红测用）。
 * 打字机模式的 DOM 产物只有翻转腿挂在 `.cm-scroller` 上的 `md-typewriter` 类
 * （M1-95 类门 padding；jsdom 里 scrollTop 仍恒 0），Host 侧需要这个入口
 * 断言「开关值真的进了 state field」——含「裸传 effect 被静默丢掉」的反例。
 * 不出 field 本体：外部只能读，不能写内部状态。
 */
export function typewriterModeOn(state: EditorState): boolean {
  return state.field(typewriterField, false) === true
}
