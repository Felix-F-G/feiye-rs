/**
 * M1-261 光标行高亮（`.cm-activeLine` 淡底色的常驻开关扩展）。
 *
 * 形态镜像 focus-mode（M1-86）／typewriter-mode（M1-87）：StateEffect 开关＋
 * Host 接线只派 effect 不重建 state；关态零成本。装饰来源**内用 @codemirror/view
 * 现成的 `highlightActiveLine()`**——`.cm-activeLine` 类与多光标语义归 CM6 原生
 * （它内部是 ViewPlugin，无内置开关），本模块用 per-factory `Compartment` 门控：
 * OFF 时 reconfigure 成共享空常量，该 ViewPlugin 整个卸载——装饰零、每事务工作零
 * （真零，非「关态近似零」）。effect 落点是 `EditorState.transactionExtender` 把
 * `setActiveLineHighlight` 翻译成 `compartment.reconfigure`：Host 侧
 * `dispatch({ effects: setActiveLineHighlight.of(b) })` 与 `setFocusMode` 同型。
 *
 * 颜色零新增零删除：`.cm-activeLine` 底色规则在 `theme.ts`（`var(--md-active-line-bg)`,
 * :362 起）；token 三处现值（亮 `#f1efeb`／暗 `#242320`／暗卡片风 `#2a2825`）由
 * 单测钉住不漂移（防漂移钉，非本模块消费点）。
 */
import {
  Compartment,
  EditorState,
  StateEffect,
  StateField,
  type Extension,
} from '@codemirror/state'
import { highlightActiveLine } from '@codemirror/view'

/** 开/关光标行高亮。true＝开。App/Host 层从设置态派发（镜像 setFocusMode 用法）。 */
export const setActiveLineHighlight = StateEffect.define<boolean>()

/** 关闭态共享常量：reconfigure 的 OFF 目标同一引用（切换零分配）。 */
const OFF: readonly Extension[] = []

export interface ActiveLineHighlightOptions {
  /** 挂载初值，默认开（票面定案）；Host 设置键就绪后经 effect 对齐。 */
  enabled?: boolean
}

/**
 * 光标行高亮扩展（常驻挂载；开态经 setActiveLineHighlight 切换）。
 *
 * compartment／field／翻译器都收在工厂闭包里（per-view，无模块级共享状态）；
 * field 只镜像 enabled 值，装饰完全由 highlightActiveLine 的 ViewPlugin 供给。
 */
export function activeLineHighlight(options: ActiveLineHighlightOptions = {}): Extension {
  const compartment = new Compartment()
  const initial = options.enabled ?? true
  const mirror = StateField.define<boolean>({
    create: () => initial,
    update(value, tr) {
      let next = value
      for (const e of tr.effects) if (e.is(setActiveLineHighlight)) next = e.value
      return next
    },
  })
  const translator = EditorState.transactionExtender.of((tr) => {
    // 幂等：目标值等于当前镜像值就**不重配**。Host 每次换 state（挂载／切标签／
    // reloadDocument）都按当前设置补派发一次——无条件 reconfigure 会在每帧多卸装
    // 一次 ViewPlugin（真成本，且让「这一帧重配了几次」的既有观测面失真：M1-108
    // 用 `Compartment.prototype.reconfigure` 的调用数当 preview 冷建计数器）。
    // 一台事务里出现多次开关时按最后一次为准，与 mirror 的 update 同口径。
    let next: boolean | undefined
    for (const e of tr.effects) if (e.is(setActiveLineHighlight)) next = e.value
    if (next === undefined || next === tr.startState.field(mirror)) return null
    return { effects: compartment.reconfigure(next ? highlightActiveLine() : OFF) }
  })
  return [compartment.of(initial ? highlightActiveLine() : OFF), mirror, translator]
}
