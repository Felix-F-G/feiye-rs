/**
 * ④ 提交：把 `DecorationSpec[]` 变成 CM6 装饰，挂进视图。
 *
 * 四段管线（ADR-0002）：scanBlocks → 活动判定 → buildDecorations → commit。
 * 装饰永不进事务的 doc 变更；组合输入（IME）期间冻结，只影响显示、不影响文档。
 */
import { Facet, Prec, RangeSet, StateEffect, StateField } from '@codemirror/state'
import type { ChangeSet, EditorState, Extension, Range, Text } from '@codemirror/state'
import type { ChangedRange } from '@lezer/common'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  keymap,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import { isolateHistory } from '@codemirror/commands'
import type { BlockInfo, FootnoteIndex, MdNode } from '@md-studio/markdown-core'
import {
  buildDecorations,
  buildDecorationsCached,
  blockDecorationContext,
  blockIsActive,
  buildDecorationsSlice,
  codeBlockPartsOf,
  createDecorationBlockCache,
  resolveFlatSpecs,
  selectionActivityEqual,
  taskMarkerAt,
  buildDecorationsDrainAware,
  type CodeHighlighter,
  type DecorationBlockCache,
  type DecorationSpec,
  type FlatSpecs,
  type BlockDecorationContext,
  type BuildDecorationsInput,
  type EditorMode,
  type MarkerSpec,
  type TocItem,
} from './decorations'
import { toggleTaskBox } from './task'
import { phaseBegin, phaseEnd, phaseFrameBegin, recordHighlightInitiated } from './build-phase-stats'
import { contextMenuExtension, type MenuHost } from './context-menu'
import { tableCellEditGuard, tableEditFieldWithSlot, resolveTableEditField, setTableEdit } from './table-edit'
import { tableScrollGuard } from './table-scroll-guard'
import { modeSwitchRestore } from './mode-switch-restore'
import { parseDocument, parseDocumentIncremental, type IncrementalParse } from './scan'
import { ChunkedDecorationStore } from './preview-chunks'
import { codeLangExtension } from './code-lang'
import { findLanguage, normalizeInfoLang } from './languages'
import { onSyntaxUpdate, syntaxSpans } from './syntax'
import { projectWidgetNode } from './projection'
import type { ProjectionDefs, ProjectionFootnotes } from './projection'
import { editingKeymap } from './edit'
import { shortcuts } from './shortcuts'
import { tableBlankLine } from './table-blank-line'
import { tableMouseSelection } from './mouse-selection'
import { blankClickFocus } from './blank-click'
import {
  MarkdownWidget,
  widgetFor,
  isSourceEditKind,
  type RenderError,
  type WidgetEnv,
} from './widget-adapter'
import type { WidgetKind, WidgetRegistry } from './widget-api'

export type { RenderError } from './widget-adapter'

export interface PreviewOptions {
  /** 组合根注入；测试注入 fake descriptor。 */
  readonly widgets: WidgetRegistry
  /** 默认 `hybrid`；`source` 等价全源码，不走特例渲染。 */
  readonly mode?: EditorMode
  readonly theme?: 'light' | 'dark'
  /**
   * 主题标识（`ResolvedTheme.id`）。同一 mode 换套主题时 token 变了，widget 必须重建；
   * 契约约束见 ADR-0001 修订十（widget 不得把 token 烘进产出）。
   */
  readonly themeId?: string
  /** 相对资源基准；浏览器新建未命名文档为 null（正常路径）。 */
  readonly docPath?: string | null
  readonly resolveAsset?: (src: string, docPath: string | null) => string | null
  /** Ctrl+点击链接；不注入则只保留 data-href / title，不做任何导航。 */
  readonly openLink?: (href: string) => void
  /** Ctrl+点击图片＝「打开图片」（M1-61）；不注入则行为不变（alt 腿走默认、tile 腿维持吞）。 */
  readonly openImage?: (src: string) => void
  /** 右键菜单宿主（M1-1）；不注入则编辑区用浏览器原生菜单。 */
  readonly contextMenuHost?: MenuHost
  readonly onRenderError?: (error: RenderError) => void
  /**
   * 块级 spec 缓存注入（M1-76 测试缝）：缺省自建一份扩展实例级缓存（今日行为）。
   * 仅供测试注入同一实例做等价/计数对照——产品路径一律缺省，不许形成第二套
   * 构造路径（默认路径等价测试钉住逐位一致）。
   */
  readonly blockCache?: DecorationBlockCache
  /**
   * 测试缝（M1-103 第二笔）：扩展构造完成即同步回调一次，暴露按 state 读 field
   * 在途面（pendingBlocks）的只读钩子——field 与 plugin 实例都是本函数闭包私有，
   * 红测断言「排空完成后在途面清空」只能从这里拿。产品路径不传，零影响。
   */
  readonly testHooks?: (hooks: {
    readonly pendingBlocksOf: (state: EditorState) => readonly { from: number; to: number }[] | null
  }) => void
}

function isLineStart(doc: string, pos: number): boolean {
  return pos === 0 || doc[pos - 1] === '\n'
}

function lineStartAt(doc: string, pos: number): number {
  const index = doc.lastIndexOf('\n', pos - 1)
  return index < 0 ? 0 : index + 1
}

function lineEndAt(doc: string, pos: number): number {
  const index = doc.indexOf('\n', pos)
  return index < 0 ? doc.length : index
}

function isLineEnd(doc: string, pos: number): boolean {
  return pos === doc.length || doc[pos] === '\n' || (doc[pos] === '\r' && doc[pos + 1] === '\n')
}

/**
 * 当前视口快照（M1-99 视口门，ADR-0016）：`PreviewPlugin` 在 constructor 与每次
 * commit 从 `view.visibleRanges` 拷贝写入（纯字符区间，零布局读——M1-97 帧门
 * `coordsAtPos`／`editorRect` 计数零增长）。
 *
 * `null`＝尚无快照：StateField init 早于任何 view commit（探针实证 loadLanguage
 * 全部发生在 `EditorState.create` 内，三时点 119/119/119），此刻拉取集为空
 * （fail-closed），首屏拉取由插件层 `ensureVisibleSyntax` 承担。
 *
 * 文档身份＝`docLength`（M1-99 复核补丁）：快照跨 EditorState 存活，切标签
 * （`sessions.switchTo` 为新文档 `EditorState.create`）时新 state 的 field init
 * 不得吃上一个文档的视口区间——消费端按「快照长度 == 当前 doc 长度」校验，不符
 * 即 fail-closed。不用 EditorState 对象身份：CM6 每事务产生新 state 对象，键入帧
 * 的正常 field 重算会全部被误拦。残余面（如实记）：**等长文档切换**——新文档首帧
 * field init 吃到旧文档的视口区间，方向是 fail-open 多发起（只 fetch 语言、染色按
 * 块内容映射不落错块），下一帧 commit 刷快照即归位；`destroy()` 清快照把 pin 面与
 * 跨文档残留再收一道。
 */
let viewportSnapshot: {
  readonly docLength: number
  readonly ranges: readonly { readonly from: number; readonly to: number }[]
} | null = null

/** 块区间与视口相交（端点相切算相交）——与 ADR-0016 契约 1 同式。 */
function intersectsViewport(
  block: { readonly from: number; readonly to: number },
  ranges: readonly { readonly from: number; readonly to: number }[],
): boolean {
  return ranges.some((r) => block.from <= r.to && block.to >= r.from)
}

/**
 * 纯染色段：语言键 → 语言描述 → 染色区间。认不出的语言（含空 info string）返回
 * `[]` = 纯文本降级，胶囊另走 `code-lang.ts`。门判不在这里——见 `gatedHighlighter`。
 */
function highlightLanguage(lang: string, text: string) {
  const key = normalizeInfoLang(lang)
  const language = key ? findLanguage(key) : null
  if (!language) return []
  return syntaxSpans(language, text)
}

/**
 * 视口门放行判（M1-103 笔B 抽出，单一真值源）：快照未知或不属当前文档（`docLength`
 * 身份不符）→ 拒（false）；快照在且块不在视口内 → 拒；否则放行。`gatedHighlighter`
 * 的门分支与 `extractGateOf`（`buildInput` 注入，取反）共用这一份，不设第二条真值
 * 来源。field 侧（`buildInput`）与插件层 ensure 都经这一份，同门同键。
 */
function gateAllowsOf(
  docLength: number,
): (block: { readonly from: number; readonly to: number }) => boolean {
  return (block) => {
    const snapshot = viewportSnapshot
    if (snapshot == null || snapshot.docLength !== docLength) return false
    return intersectsViewport(block, snapshot.ranges)
  }
}

/**
 * 视口门包装（M1-99，ADR-0016 契约 1）：门拒 → fail-closed `[]`，不调 `syntaxSpans`
 * （不发起、不进 pending）。相交才走拉取——5000 块档只拉视口 ±1 屏，不再全篇雪崩。
 * 门判在 `gateAllowsOf`（M1-103 笔B 起单一真值源），本函数只负责「拒→[]／放→染色」。
 */
function gatedHighlighter(docLength: number): CodeHighlighter {
  const allowed = gateAllowsOf(docLength)
  return (lang, text, block) => (allowed(block) ? highlightLanguage(lang, text) : [])
}

/**
 * 提取门判谓词（M1-103 笔B）：true＝「该块此刻被视口门拒绝」（快照缺失／docLength
 * 身份不符／块不在视口）——这帧 highlight 必返 null/[]，代码块内容提取整帧白弃
 * （票面 O(块数) 来源②），装饰侧据此整帧跳过提取＋高亮调用。与 `gatedHighlighter`
 * 同源（`gateAllowsOf` 取反），不设第二条真值来源；极性同 `gatedOf`（true＝拒）。
 */
function extractDeniesOf(docLength: number): (block: BlockInfo) => boolean {
  const allowed = gateAllowsOf(docLength)
  return (block) => !allowed(block)
}

/**
 * 门判谓词（M1-99 复核洞修复，软裸条目标记面）：与 `gatedHighlighter` 同门同快照
 * ——返回 true＝「该带 lang 块此刻被视口门拒绝」，裸是门降级不是块的终态，缓存
 * 条目据此打 `gated` 标记、命中方复检。快照缺失 / docLength 不符的 fail-closed
 * 全局态**不算**拒绝（全篇皆裸属既有恢复链的语义面），只有「快照在而块不在视口」
 * 才标——标记面收窄到活锁向量本身，其余行为一字不动。
 */
function gateDeniesOf(docLength: number): (block: BlockInfo) => boolean {
  return (block) => {
    const lang = block.attrs.lang ?? ''
    if (lang.trim() === '') return false
    const snapshot = viewportSnapshot
    if (snapshot == null || snapshot.docLength !== docLength) return false
    return !intersectsViewport(block, snapshot.ranges)
  }
}

/**
 * 门态可信谓词（M1-103 极性 A 配套，单一真值来源＝`viewportSnapshot`）：true＝本帧
 * 门「已知」（快照在且 docLength 同源）；false＝fail-closed 全局态（快照缺失／doc
 * 变更帧旧快照失配）——这帧「门放行/门拒」的读数都不可信，块级缓存据此在**弃用
 * 复检**侧不弃用 gated 命中（未知帧重建会把门拒绝写入的软裸标记洗掉＝毒化）；
 * 写入极性仍＝`denied`（未知门帧裸属既有恢复链语义面——field init 与 doc 变更
 * field pass 帧帧都是未知门帧，探针实证「未知门帧罕见」前提不成立，见
 * decorations.ts buildBlockParts 长注）。帧级语义：build pass 内取一次现值
 * （decorations.ts `gateKnown` hoist），排空跨 tick 复用 input、每个 pass 重取——
 * 显式 commit 已同步快照，稳态排空恒可信。零快照内容读（两次指针比较），
 * 与 `gateDeniesOf` 同源不设第二条判定。
 */
function gateKnownOf(docLength: number): () => boolean {
  return () => {
    const snapshot = viewportSnapshot
    return snapshot != null && snapshot.docLength === docLength
  }
}

/** 异步语言加载完成后，用一次空事务触发装饰重算（不改文档、不进撤销栈）。 */
const syntaxReady = StateEffect.define<null>()

/**
 * 恢复帧效果（M1-103 fix③）：重门恢复（`recoverStaleSyntax`）改派本效果，与语法
 * 装载的 `syntaxReady` 分开。根因（红测断链器形状）：断链器只数「单效果且
 * value===null」的派发——若给 syntaxReady 加 payload（对象），恢复派发不再带
 * value===null，守卫①对恢复链失明（假绿）；新开 null 效果，两链各自可数。
 * 消费语义：field 侧＝syntaxReady 同分支重算，但**不弃排空队列**（fix③ 主目的：
 * 排空途中重门恢复不再把未建尾部打回从块 0 重排空——5000 档 OOM 环根因）；plugin
 * 侧＝既有 `syntaxDirtyRanges` 脏窗 commit（dirty 面＝全部 code 块，恢复帧罕见，
 * 收窄不扩票面）。
 */
const syntaxRecover = StateEffect.define<null>()

/**
 * 装载帧 docString 种子（M1-103 A1，Chief 2026-11-21 拍板）：宿主在
 * `EditorState.create` 的 extensions 里放 `previewDocStringSeed.of(text)`，text 必须
 * 就是同一次调用里 `doc:` 收下的那份原文串（产品接线＝document-sessions 的同一变量）。
 * field.create 读到且校验通过（流式全等，见 `seedDocStringOf`）时，装载帧
 * 免 `state.doc.toString()` 冗余物化——parse 直接吃宿主已有串；任一门不过＝回退原
 * 物化路径，行为与接线前逐字节一致。不提供 facet＝零行为变化。
 *
 * M1-151 单用寿命（Chief 批准修法②）：combine 在建 state 那一刻把串包成一次性
 * handle（`consumed` 位）——种子只对建 state 那一帧有效。挂载帧 field.create 读到
 * 即消费；切标签命中腿一律 compartment reconfigure，重配帧跑新 field 的 create 时
 * 读到的仍是同一个 handle（种子 facet 不在 compartment 内，重配不重算它的值）——
 * 已消费即拒、回退 toString 物化。开档串自此不可能再当 parse 输入（M1-151 定因
 * 根除；输入类型保持 string，document-sessions 接线零改动）。
 */
export interface PreviewSeedHandle {
  /** 建 state 那帧的原文串（与 `doc:` 同一变量）。 */
  readonly text: string
  /** 读过即置位（单用寿命）。 */
  consumed: boolean
}

export const previewDocStringSeed = Facet.define<string, PreviewSeedHandle | undefined>({
  combine: (values) =>
    values.length > 0 ? { text: values[values.length - 1], consumed: false } : undefined,
})

/**
 * A1＋M1-151 种子校验：种子要当 parse 输入直通，必须与 state.doc 同源。同源契约由
 * 宿主保证（extensions 里 `doc:` 与 `previewDocStringSeed.of()` 收同一变量）。校验
 * 本体为流式全等（M1-151 修法①，Chief 批）：旧「长度门＋头/中/尾三点抽查」对同长
 * 度、改动行落三窗外的串会放行旧 parse 输入（M1-151 定因），此处按行分段对位比对
 * （`doc.line` 逐行 text＋换行位逐一对位，等价 `doc.iter` 分段语义），任一位不等返
 * undefined 回退 `toString` 物化路径，行为与接线前逐字节一致（docMaterialize 照常
 * 计 1）；全程不整串物化，A1 的挂载帧免 toString 收益保持（doc===seed 时也走一遍
 * 全等，长度门在先、O(doc) 分段比）。
 */
function seedDocStringOf(
  state: EditorState,
  handle: PreviewSeedHandle | undefined,
): string | undefined {
  if (handle == null || handle.consumed) return undefined
  handle.consumed = true // M1-151 修法②单用寿命：读到即消费（无论校验过否），重配帧不再给机会
  const seed = handle.text
  const doc = state.doc
  if (seed.length !== doc.length) return undefined
  const len = doc.length
  for (let n = 1; ; n++) {
    const line = doc.line(n)
    if (seed.slice(line.from, line.to) !== line.text) return undefined
    if (line.to === len) break
    if (seed.charCodeAt(line.to) !== 10) return undefined // 换行位对位（编辑器内部只见 \n）
  }
  return seed
}

/**
 * 主题重配置通路（M1-125，ADR-0017 机制定形）：运行时主题变更的唯一出口。
 * 派发 `view.dispatch({ effects: setPreviewTheme.of({ theme, themeId? }) })`，
 * 不走 compartment.reconfigure；PreviewOptions.theme/themeId 自此降级为
 * 「仅初装值」。派发契约：每次 theme 变化都派（含值未变的重复派发），env
 * 判等在消费点兜成零成本 no-op；正确性只依赖本通路——休眠 state 回切后
 * Host 无条件补发一次，editor-core 内判等、相等即零成本 no-op。
 */
export interface SetPreviewThemePayload {
  readonly theme: 'light' | 'dark'
  readonly themeId?: string
}

export const setPreviewTheme = StateEffect.define<SetPreviewThemePayload>()

/**
 * M1-125：env 不可变替换（ADR-0017「不许原地改共享对象」）。相等派发返回
 * 原对象（消费点据引用判等兜成零成本 no-op）；themeId 缺省沿用现值。
 */
function nextEnvOf(env: WidgetEnv, payload: SetPreviewThemePayload): WidgetEnv {
  const themeId = payload.themeId ?? env.themeId
  if (payload.theme === env.theme && themeId === env.themeId) return env
  return { ...env, theme: payload.theme, themeId }
}

/**
 * 标记 widget（M0-18）：列表/引用标记的行内替换。
 *
 * 不可落入光标（区间同时登记 `atomicRanges`）；点击由容器级委托处理，
 * 把光标放到 `sourceTo`——该块随即变活动、marker 撤销、源码露出。
 */
class MarkerWidget extends WidgetType {
  constructor(readonly marker: MarkerSpec) {
    super()
  }

  override eq(other: MarkerWidget): boolean {
    // M1-128：判等只看视觉字段（kind/text/level/checked）。`sourceFrom/sourceTo`
    // 不参与——编辑点后方标记的源坐标每键漂移（+1/键），按坐标判等会让 CM6
    // 每键判 false、整行重建 DOM，而渲染产物（•/编号/引用条）与上一键完全相同，
    // 重排白付。坐标载荷改由点击时动态解析（`markerRangeAt`），不再依赖 DOM 缓存。
    const a = this.marker
    const b = other.marker
    return (
      a.kind === b.kind && a.text === b.text && a.level === b.level && a.checked === b.checked
    )
  }

  override toDOM(): HTMLElement {
    // 任务框是唯一的**可交互**标记（M0-22）：DOM 换成 checkbox，点击由下面的容器委托
    // 写回源码。其余标记仍是纯文本 span（`•`、编号、空的引用/任务占位）。
    if (this.marker.kind === 'task') return taskCheckbox(this.marker)
    // 脚注引用（M0-26）：`<sup class="md-footnote-ref" data-md-footnote-index="N">N</sup>`。
    // `text` 就是显示编号；点击由容器委托处理（跳定义，不是放光标）。
    if (this.marker.kind === 'footnote') {
      const sup = document.createElement('sup')
      sup.className = 'md-footnote-ref'
      sup.textContent = this.marker.text
      sup.dataset.mdFootnoteIndex = this.marker.text
      sup.dataset.mdMarkerKind = 'footnote'
      sup.dataset.mdMarkerLevel = String(this.marker.level)
      return sup
    }
    const span = document.createElement('span')
    // 实体是**文本替换**（M0-20 CI-8），不是列表/引用标记：必须继承正文字色、不能吃
    // `.md-marker` 的灰字与右间距，所以只挂 `md-entity`。列表/引用标记的外观仍只在
    // `themes/widgets.css` 一处定义，这里不新增 marker 样式。
    span.className =
      this.marker.kind === 'entity' ? 'md-entity' : `md-marker md-marker--${this.marker.kind}`
    span.dataset.mdMarkerKind = this.marker.kind
    span.dataset.mdMarkerLevel = String(this.marker.level)
    if (this.marker.checked != null) span.dataset.mdMarkerChecked = String(this.marker.checked)
    span.textContent = this.marker.text
    return span
  }

  /**
   * 必须返回 `false`：CM6 在 `ignoreEvent()` 为真时会把**整条事件链**跳过
   * （`eventBelongsToEditor` 直接 false），我们自己的 `domEventHandlers` 也收不到 mousedown。
   * 光标不进标记区间靠 `atomicRanges`，不靠吞事件。
   */
  override ignoreEvent(): boolean {
    return false
  }
}

/**
 * 文末脚注区（M0-26）：块级 widget，`<section class="md-footnotes"><hr><ol>…</ol></section>`。
 *
 * - 只列**被引用**的脚注，按编号顺序（`FootnoteIndex.order`）；空索引时整个区块不出。
 * - 内容取定义块的 `contentFrom/contentTo`，多段/缩进续行按行去缩进后保留换行
 *   （换行显示由 Widgets 的 `.md-footnotes` 样式决定，本模块不写颜色/字体）。
 * - 点击 `li` 跳定义、点返回箭头 `↩` 跳引用，都是**选区移动**，不进 undo、不改文档。
 */
class FootnotesSectionWidget extends WidgetType {
  constructor(private readonly items: readonly FootnoteItem[]) {
    super()
  }

  override eq(other: FootnotesSectionWidget): boolean {
    if (other.items.length !== this.items.length) return false
    return this.items.every((item, i) => {
      const o = other.items[i]
      return o != null && o.index === item.index && o.label === item.label && o.text === item.text
    })
  }

  override toDOM(): HTMLElement {
    const section = document.createElement('section')
    section.className = 'md-footnotes'
    section.dataset.mdFootnoteSection = 'true'
    section.appendChild(document.createElement('hr'))
    const list = document.createElement('ol')
    for (const item of this.items) {
      const li = document.createElement('li')
      li.id = `fn-${item.index}`
      li.dataset.mdFootnoteIndex = String(item.index)
      li.dataset.mdFootnoteLabel = item.label
      li.textContent = item.text
      const back = document.createElement('a')
      back.className = 'md-footnote-back'
      back.href = `#fnref-${item.index}`
      back.dataset.mdFootnoteBack = item.label
      back.textContent = '↩'
      li.appendChild(back)
      list.appendChild(li)
    }
    section.appendChild(list)
    return section
  }

  /** 同 `MarkerWidget`：容器委托要收到 mousedown，不能把整条事件链跳过。 */
  override ignoreEvent(): boolean {
    return false
  }
}

interface FootnoteItem {
  readonly index: number
  readonly label: string
  readonly text: string
}

/**
 * 文末区条目：summary 文本来自定义块正文，按行去缩进。缺失定义不进区（只有编号占位）。
 * 索引由调用方传入（field 每帧的增量解析产物，M0-34 ④）——这里**不**再触发解析：
 * 旧实现调 `parseDocument`，在 field 不再全量解析后每帧都是 memo miss（第二次全量解析）。
 */
function footnoteItems(doc: string, footnotes: FootnoteIndex): FootnoteItem[] {
  const items: FootnoteItem[] = []
  footnotes.order.forEach((label, i) => {
    const def = footnotes.defs.get(label)
    if (!def) return
    const text = doc
      .slice(def.contentFrom, def.contentTo)
      .split('\n')
      .map((line) => line.replace(/^[ \t]+/, '').replace(/\r$/, ''))
      .join('\n')
      .trim()
    items.push({ index: i + 1, label, text })
  })
  return items
}

/** M1-58 ③ 的 memo 持把（extension 闭包每实例一份，`blockFieldOf` 经参持有）。 */
interface FootnoteMemo {
  value: { doc: string; footnotes: FootnoteIndex; items: FootnoteItem[] } | null
}

/**
 * M1-58 ③：脚注区条目引用 memo，键 = (doc 串值, footnotes 对象身份)。命中帧
 * （syntaxReady、选区重建帧等 doc 未变的重算）零重算、items 引用原样复用（widget
 * `eq` 深比对不变）。键入帧 doc 串值必变 ⇒ O(条目) 保留——items 无位置字段、增量
 * 映射路径 footnotes 身份每帧必新、文末定义块随正文编辑整体位移（scan 侧对象复用
 * 救不了键入帧，票尾记理由），O(F) 是小切片，不是本票热区。
 */
function cachedFootnoteItems(
  doc: string,
  footnotes: FootnoteIndex,
  memo?: FootnoteMemo,
): FootnoteItem[] {
  const hit = memo?.value
  if (hit && hit.doc === doc && hit.footnotes === footnotes) return hit.items
  const items = footnoteItems(doc, footnotes)
  if (memo) memo.value = { doc, footnotes, items }
  return items
}

/**
 * M1-58 ①：上一帧全篇串 + 变更集 → 新串。O(变更段) 切片 + 一次 join，不走 Text
 * 树遍历（`toString` 每键全篇物化是病根；插入文本用 `sliceString` 取串，不再派生
 * `toString` 调用）。长度对不上返回 undefined，调用方回退物化。
 */
function applyDocString(prev: string, changes: ChangeSet, newLength: number): string | undefined {
  const parts: string[] = []
  let posA = 0
  changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    parts.push(prev.slice(posA, fromA), inserted.sliceString(0, inserted.length))
    posA = toA
  })
  parts.push(prev.slice(posA))
  const doc = parts.join('')
  return doc.length === newLength ? doc : undefined
}

/** 脚注跳转：只移动选区 + 滚动，不改文档、不进 undo 栈。 */
function jumpToFootnoteDefinition(view: EditorView, label: string): boolean {
  const def = parseDocument(view.state.doc.toString()).footnotes.defs.get(label)
  if (!def) return false
  const pos = def.contentFrom
  view.dispatch({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: 'center' }),
  })
  return true
}

function jumpToFootnoteReference(view: EditorView, label: string): boolean {
  const ref = parseDocument(view.state.doc.toString()).footnotes.refs.find((r) => r.label === label)
  if (!ref) return false
  view.dispatch({
    selection: { anchor: ref.from },
    effects: EditorView.scrollIntoView(ref.from, { y: 'center' }),
  })
  return true
}

/**
 * 按层级把目录项拼成嵌套 `<ul>`（M0-24）。
 *
 * 层级缩进只由嵌套列表提供（`themes/widgets.css` 的 `.md-toc__list .md-toc__list`），
 * `data-level` 只记录真值、不参与布局——两者同时用会把第 2 级顶到第 3 级的位置。
 * 首项不是 H1 时以首项层级为根：不凭空造一级空 `li`，`data-level` 仍写源码真层级。
 * 层级跳跃（H1 直接到 H3）不补空层，跳过的层级在 DOM 里没有对应 `ul`。
 */
function tocList(items: readonly TocItem[]): HTMLUListElement {
  const root = document.createElement('ul')
  root.className = 'md-toc__list'
  const base = items[0]?.level ?? 1
  const stack: { ul: HTMLUListElement; level: number }[] = [{ ul: root, level: base }]

  for (const item of items) {
    const level = Math.max(base, item.level)
    while (stack.length > 1 && stack[stack.length - 1]!.level > level) stack.pop()
    let top = stack[stack.length - 1]!
    if (level > top.level) {
      const parent = top.ul.lastElementChild
      const nested = document.createElement('ul')
      nested.className = 'md-toc__list'
      // 只在有上一个 `li` 时才往下钻；否则这一层没有父项，退回当前层平铺。
      if (parent instanceof HTMLLIElement) {
        parent.appendChild(nested)
        top = { ul: nested, level }
        stack.push(top)
      }
    }
    const li = document.createElement('li')
    li.dataset.level = String(item.level)
    const link = document.createElement('a')
    link.className = 'md-toc__link'
    // `data-md-heading-from` 只是编辑期的跳转载荷（源码偏移），导出侧不产（ADR-0001 修订十四）。
    link.dataset.mdHeadingFrom = String(item.from)
    link.textContent = item.text
    li.appendChild(link)
    top.ul.appendChild(li)
  }
  return root
}

/**
 * 文档目录块（M0-24）：`<nav class="md-toc" data-md-toc>`，原生块 widget。
 *
 * 不进 `WidgetKind` registry、不扩 `WidgetContext`（ADR-0001 修订十四）：没有净化、
 * 没有异步测量、没有资源解析，纯 DOM 拼装。类名三个 `.md-toc` / `.md-toc__list` /
 * `.md-toc__link` 与导出侧共用，样式全在 `themes/**`，这里不写内联样式。
 *
 * 空目录（文档里还没有标题）不能塌陷：出一个空态占位，点击照样点得进源码行。
 * `data-md-toc-source` 是空态/空白区的点击载荷，`data-md-heading-from` 反过来是
 * 「跳标题」的载荷，两者都只在编辑期出现。
 */
class TocWidget extends WidgetType {
  constructor(
    private readonly items: readonly TocItem[],
    private readonly sourceFrom: number,
  ) {
    super()
  }

  override eq(other: TocWidget): boolean {
    // `from` 也参与比较：源码偏移是点击的跳转载荷，值变了就必须重建 DOM，
    // 否则点目录会跳到旧位置。代价是目录上方的编辑会让 nav 重建一次（条目少，可忽略）。
    if (other.items.length !== this.items.length) return false
    return this.items.every((item, i) => {
      const o = other.items[i]
      return o != null && o.level === item.level && o.text === item.text && o.from === item.from
    })
  }

  override toDOM(): HTMLElement {
    const nav = document.createElement('nav')
    nav.className = 'md-toc'
    nav.dataset.mdToc = 'true'
    nav.dataset.mdTocSource = String(this.sourceFrom)
    if (this.items.length === 0) {
      nav.dataset.mdTocEmpty = 'true'
      const empty = document.createElement('p')
      empty.className = 'md-toc__empty'
      empty.textContent = '暂无标题'
      nav.appendChild(empty)
      return nav
    }
    nav.appendChild(tocList(this.items))
    return nav
  }

  /** 同 `MarkerWidget`：容器委托要收到 mousedown，不能把整条事件链跳过。 */
  override ignoreEvent(): boolean {
    return false
  }
}

/**
 * 任务框 DOM（M0-22）：`<input type="checkbox" class="md-task-checkbox" tabindex="-1">`。
 *
 * - `tabindex=-1`：不进 Tab 序列，Tab 仍是缩进/Tab 换格（M0-12 / M0-2）。
 * - 视觉只读：`mousedown` 被容器委托 `preventDefault` 掉，勾选状态永远由源码决定，
 *   不靠 DOM 自己翻转——否则源码与视觉会有窗口期不一致。
 * - `data-md-marker-*` 照旧挂着，容器委托靠 kind 识别点击；源码区间**不缓存**进
 *   dataset（M1-128：eq 放宽后 widget DOM 会跨键复用，缓存坐标必然过期），
 *   点击时由委托动态解析（`markerRangeAt`）。
 */
function taskCheckbox(marker: MarkerSpec): HTMLInputElement {
  const input = document.createElement('input')
  input.type = 'checkbox'
  input.className = 'md-task-checkbox'
  input.tabIndex = -1
  input.checked = marker.checked === true
  input.dataset.mdMarkerKind = 'task'
  input.dataset.mdMarkerLevel = String(marker.level)
  input.dataset.mdMarkerChecked = String(marker.checked === true)
  return input
}

/**
 * M1-128：点击时动态解析标记的**当前**源码区间。`MarkerWidget.eq` 放宽（只比视觉
 * 字段）后 widget DOM 会跨键复用，任何构造期缓存的坐标都必然过期——编辑点后方
 * 标记的源坐标每键漂移。所以委托不读 dataset：`posAtDOM` 定位点击元素的当前文档
 * 位置，再在当前装饰面该行区间内反查这条 MarkerWidget 装饰的实际 from/to。装饰面
 * facet 输入允许动态函数（ViewPlugin 的 decorations spec 被 CM6 自动
 * `decorations.of(view => …)`），按 CM6 `updateDeco` 消费语义 resolve。找不到返回
 * null（理论不可达：点击的 DOM 就是该装饰的产物），调用腿按各自兜底处理。
 */
function markerRangeAt(
  view: EditorView,
  element: HTMLElement,
): { from: number; to: number } | null {
  const kind = element.dataset.mdMarkerKind
  if (!kind) return null
  const pos = view.posAtDOM(element, 0)
  const line = view.state.doc.lineAt(pos)
  const raw = view.state.facet(EditorView.decorations) as unknown
  if (!Array.isArray(raw)) return null
  let found: { from: number; to: number } | null = null
  for (const input of raw as (
    | import('@codemirror/view').DecorationSet
    | ((v: EditorView) => import('@codemirror/view').DecorationSet)
  )[]) {
    const set = typeof input === 'function' ? input(view) : input
    set.between(line.from, line.to, (from, to, value) => {
      // between 回调签名 false | void：找到即 false 停止，否则 undefined 继续。
      if (found) return false
      const spec = value.spec as { widget?: unknown } | undefined
      const widget = spec?.widget
      if (
        widget instanceof MarkerWidget &&
        widget.marker.kind === kind &&
        from <= pos &&
        pos <= to
      ) {
        found = { from, to }
        return false
      }
    })
    if (found) break
  }
  return found
}

/**
 * 任务框大小写记忆（M0-22）：用户写 `[X]`，取消后要能勾回 `[X]`。
 *
 * 源码在取消后只剩 `[ ]`，字符信息已经没了，只能记在编辑器状态里；位置随编辑映射
 * （`mapPos`），删掉的项自然失效。这是**唯一**一处为任务框保留的记忆，不进文档。
 */
const rememberTaskCase = StateEffect.define<{ readonly pos: number; readonly char: 'x' | 'X' }>()

const taskCaseField = StateField.define<Map<number, 'x' | 'X'>>({
  create: () => new Map(),
  update(value, tr) {
    let next: Map<number, 'x' | 'X'> | null = null
    if (tr.docChanged) {
      next = new Map()
      for (const [pos, char] of value) next.set(tr.changes.mapPos(pos, 1), char)
    }
    for (const effect of tr.effects) {
      if (!effect.is(rememberTaskCase)) continue
      if (!next) next = new Map(value)
      next.set(effect.value.pos, effect.value.char)
    }
    return next ?? value
  },
})

/**
 * 切换一个任务框：一次点击 = 一个事务（`changes` + 记忆 effect），可 Ctrl+Z 单步撤销。
 *
 * 不动选区、不 `scrollIntoView`：点 checkbox 不该把光标拽走、也不该跳滚动条。
 */
function toggleTaskRange(view: EditorView, from: number, to: number): boolean {
  const toggle = toggleTaskBox(
    view.state.doc.toString(),
    from,
    to,
    view.state.field(taskCaseField).get(from),
  )
  if (!toggle) return false
  view.dispatch({
    changes: { from: toggle.from, to: toggle.to, insert: toggle.insert },
    effects: rememberTaskCase.of({ pos: toggle.from, char: toggle.char }),
    // 一次点击 = 一个撤销步：不加这条，两次快速点击会被 history 并进同一组，
    // 用户按一次 Ctrl+Z 就把两次勾选全撤了。`full` = 与前后都不合并。
    annotations: isolateHistory.of('full'),
    scrollIntoView: false,
  })
  return true
}

/** `Ctrl+Enter`：切换光标所在行的任务框；不在任务行返回 `false`，键位继续传下去。 */
function toggleTaskAtCursor(view: EditorView): boolean {
  const marker = taskMarkerAt(view.state.doc.toString(), view.state.selection.main.head)
  if (!marker) return false
  return toggleTaskRange(view, marker.from, marker.to)
}

function widgetNode(spec: Extract<DecorationSpec, { type: 'widget' }>, defs?: ProjectionDefs): MdNode {
  return projectWidgetNode(spec.kind, spec.source, spec.attrs, defs)
}

/**
 * 编辑期脚注索引 → 投影 defs（M0-39 激活笔，ADR-0007 修订（二））。零新增扫描：
 * 三段全部来自既有 `FootnoteIndex`（preview frame 已在流动，文末区块同源）。
 * - `defsText`：定义块原文逐字节 `doc.slice(def.from, def.to)` 空行相连——切片即
 *   合法定义块，不重序列化（markdown-core 原样拼进片段尾）；
 * - `numbers`：`order` 序位 +1（1-based，与正文编号同一来源，「cell 编号与正文一致」
 *   由机制保证）；order 含缺失定义的占号 label，投影时 numbers 未含的自会回落字面量；
 * - `signature`：两段序列化拼接，锁 defsText 与 numbers 的内容（缓存键非安全面，
 *   不做 hash）。无脚注时三段全空 → 缓存键 footnotes 段为空串，与未激活等值
 *   （守门测试钉在 projection.test.ts / footnotes.test.ts）。
 */
export function assembleFootnoteDefs(doc: string, footnotes: FootnoteIndex): ProjectionFootnotes {
  const defsText = [...footnotes.defs.values()]
    .map((def) => doc.slice(def.from, def.to))
    .join('\n\n')
  const numbers = new Map<string, number>()
  footnotes.order.forEach((label, i) => numbers.set(label, i + 1))
  const signature =
    defsText === '' && numbers.size === 0
      ? ''
      : `${defsText}\u0000${[...numbers].map(([label, n]) => `${label}=${n}`).join(',')}`
  return { defsText, numbers, signature }
}

/**
 * M1-30 通道守卫：CM6 硬约束——跨行 replace 装饰不得经 ViewPlugin 提供
 * （`RangeError: Decorations that replace line breaks may not be specified via plugins`，
 * 最小复现「列表项后无空行紧跟块公式」，QA 六臂臂1 探出）。
 * 插件通道四类 replace 发射点（hide / widget / marker / atomic）统一前置拦截：凡
 * [from,to) 覆盖换行的一律丢弃、维持源码展示。已知差距（登记在案，正解 M1-31）：
 * 列表后紧跟的块公式在此显示 `$$` 源码而非渲染公式——比崩溃好，离 Typora 还差一截。
 * mark / line 不产生 replace；块级整行覆盖在上方 continue 走 StateField 通道，均不在守卫面。
 * 降级可观测（Chief 验收条）：按「类型:区间内容」签名节流告警——同一区域每帧重建只
 * 告警一次，内容变化才再告；容量上限防泄漏。节流钉「降级痕迹不随帧刷屏、环不复发」
 * （preview-crossline.test.ts 钉死）；末层形态（重挂载循环 vs 逐帧重抛）未判、不再判——
 * 两种形态的共同触发前提是跨行 replace 发射，已被本守卫拆除（Chief 2026-11-15 终版口径）。
 */
const crossLineWarned = new Set<string>()

function guardCrossLineReplace(type: string, from: number, to: number, doc: string): boolean {
  const firstBreak = doc.indexOf('\n', from)
  if (firstBreak < 0 || firstBreak >= to) return false
  const signature = `${type}:${doc.slice(from, to)}`
  if (!crossLineWarned.has(signature)) {
    if (crossLineWarned.size >= 256) crossLineWarned.clear()
    crossLineWarned.add(signature)
    console.warn(
      `[preview] M1-30 通道守卫：跨行 replace 装饰禁入插件通道，降级为源码展示（渲染正解登记 M1-31） type=${type} range=[${from},${to})`,
    )
  }
  return true
}

/**
 * M1-34 消费端兜底（Chief 硬约束②）：插件通道装饰集的「跨行/块级」裁剪，镜像
 * CM6 消费判据（@codemirror/view 6.43.15 `TileUpdate.emit`）：块级 point 装饰
 * 禁入插件通道；point 装饰区间吞入换行禁入插件通道。mark 跨行合法、line 恒零长，
 * 均不在裁剪面。组合帧纯 map 只动端点——区间内部插入换行时 to 平移跨过插入照样
 * 吞行——所以 map 产物必须过本兜底：违规整条丢弃（源码裸露），组合结束帧全量
 * 重建恢复。未丢弃时原集原样返回（快路径，稳态帧零重建成本）。告警复用 M1-30
 * 的签名节流环（crossLineWarned，256 容量）。
 *
 * 判别式按 6.43.15 dist 实证（外部契约值禁虚构）：装饰原型带 `point`——mark 为
 * false、line 与 point 装饰为 true；PointDecoration 另带 `block`/`isReplace` 布
 * 尔，MarkDecoration 带 `tagName`。退化零长区间不在裁剪面：零长 replace 连直接
 * 构造都被 `range()` 验证拦截（`Invalid range for replacement decoration`），被整段
 * 删除的区间经 `RangeSet.map` 直接产出空集（零长残留不落地；两者均 6.43.15 node
 * 探针实证，2026-11-15，探针即删）——插件通道不存在退化 replace，退化语义由 map
 * 空集达成，组合结束帧经 store baseDoc 身份守卫/欠账全量重建恢复。本函数只裁
 * block 与跨行两类可构造可达违规。
 */
export function trimCrossLineReplaces(
  set: DecorationSet,
  doc: Text,
  label: string,
): { set: DecorationSet; dropped: number } {
  const kept: Range<Decoration>[] = []
  let dropped = 0
  const iter = set.iter()
  while (iter.value) {
    const decoration = iter.value as Decoration & {
      point?: boolean
      block?: boolean
      isReplace?: boolean
    }
    const drop =
      decoration.point === true
        ? decoration.block === true || iter.to > doc.lineAt(iter.from).to
        : false
    if (drop) {
      dropped += 1
      const signature = `${label}:trim:${doc.slice(iter.from, iter.to)}`
      if (!crossLineWarned.has(signature)) {
        if (crossLineWarned.size >= 256) crossLineWarned.clear()
        crossLineWarned.add(signature)
        console.warn(
          `[preview] M1-34 组合帧兜底：跨行/块级 replace 装饰禁入插件通道，整条丢弃（源码裸露，组合结束帧重建恢复） label=${label} range=[${iter.from},${iter.to})`,
        )
      }
    } else {
      kept.push(decoration.range(iter.from, iter.to))
    }
    iter.next()
  }
  if (dropped === 0) return { set, dropped: 0 }
  return { set: Decoration.set(kept, true), dropped }
}

/**
 * spec → 装饰范围的逐片构建器（M0-36 ②）：`toDecorations` 的循环体原样抽出，
 * 单体路径喂全量 specs、分片路径喂每片的 specs 切片——两侧共用同一份转换代码，
 * 等价性钉（`preview-chunks.test.ts`）据此对拍。块级 widget 的整行覆盖跳判也在这里
 * （与单体路径逐字相同）。
 */
export function chunkDecorationsOf(
  specs: readonly DecorationSpec[],
  widgets: WidgetRegistry,
  env: WidgetEnv,
  doc: string,
  defs?: ProjectionDefs,
): { set: DecorationSet; atomic: RangeSet<Decoration> } {
  const ranges: ReturnType<Decoration['range']>[] = []
  const atomicRanges: ReturnType<Decoration['range']>[] = []

  for (const spec of specs) {
    // 块级 widget 由 StateField 提供（CM6 不允许插件出 block 装饰），这里跳过。
    if (
      spec.type === 'widget' &&
      spec.block &&
      isLineStart(doc, spec.from) &&
      isLineEnd(doc, spec.to)
    ) {
      continue
    }
    switch (spec.type) {
      case 'hide':
        if (guardCrossLineReplace('hide', spec.from, spec.to, doc)) break
        ranges.push(Decoration.replace({}).range(spec.from, spec.to))
        break
      case 'mark':
        ranges.push(
          Decoration.mark({ class: spec.className, attributes: spec.attributes }).range(
            spec.from,
            spec.to,
          ),
        )
        break
      case 'line':
        ranges.push(Decoration.line({ class: spec.className }).range(spec.from))
        break
      case 'widget': {
        // 守卫前置 widgetFor：跨行区间不白造 DOM。
        if (guardCrossLineReplace(`widget:${spec.kind}`, spec.from, spec.to, doc)) break
        const widget = widgetFor(
          widgets,
          {
            kind: spec.kind,
            from: spec.from,
            to: spec.to,
            // M1-69：非整行的 block spec（升格块图）也会落到本分支，透传 spec.block
            // 供 widget ctx 判单击语义；下一行的 block:false 是 CM6 装饰层声明
            //（插件不出 block 装饰），与 spec.block 无关，不动。
            block: spec.block,
            source: spec.source,
            node: widgetNode(spec, defs),
            // 格内编辑态（M1-259 B①）：表格编辑 spec 带目标行列，widget 侧挂格内编辑面。
            tableEdit: spec.tableEdit ?? null,
          },
          env,
        )
        if (!widget) break
        ranges.push(Decoration.replace({ widget, block: false }).range(spec.from, spec.to))
        break
      }
      case 'marker': {
        if (guardCrossLineReplace('marker', spec.from, spec.to, doc)) break
        ranges.push(
          Decoration.replace({ widget: new MarkerWidget(spec.marker) }).range(spec.from, spec.to),
        )
        atomicRanges.push(Decoration.replace({}).range(spec.from, spec.to))
        break
      }
      case 'atomic':
        if (guardCrossLineReplace('atomic', spec.from, spec.to, doc)) break
        atomicRanges.push(Decoration.replace({}).range(spec.from, spec.to))
        break
    }
  }

  return { set: Decoration.set(ranges, true), atomic: RangeSet.of(atomicRanges, true) }
}

function toDecorations(
  specs: readonly DecorationSpec[],
  widgets: WidgetRegistry,
  env: WidgetEnv,
  doc: string,
  defs?: ProjectionDefs,
): { decorations: DecorationSet; atomic: RangeSet<Decoration> } {
  const built = chunkDecorationsOf(specs, widgets, env, doc, defs)
  return { decorations: built.set, atomic: built.atomic }
}

function selectionOf(state: EditorState) {
  return state.selection.ranges.map((range) => ({ anchor: range.anchor, head: range.head }))
}

/** 行内管线消费的解析产物（M0-34 ④）：field 帧来自增量解析，事件驱动路径来自 `parseDocument`。 */
type ParsedDoc = Pick<IncrementalParse, 'tree' | 'blocks' | 'links' | 'footnotes' | 'carried'>

/** 整篇输入：解析产物由调用方传入（field 帧走增量，其余走 `scan.parseDocument` 单条 memo）+ 选区 + registry。 */
function buildInput(
  doc: string,
  parsed: ParsedDoc,
  state: EditorState,
  options: PreviewOptions,
): BuildDecorationsInput {
  return {
    doc,
    blocks: parsed.blocks,
    selection: selectionOf(state),
    widgets: options.widgets,
    tree: parsed.tree,
    mode: options.mode ?? 'hybrid',
    // M1-99：视口门带文档身份（docLength）——field init 早于快照（fail-closed）、
    // 切文档等长残余面见 viewportSnapshot 注记。
    highlight: gatedHighlighter(doc.length),
    // M1-99 复核洞修复：软裸条目标记/复检与 highlight 门同一份门态（同源谓词）。
    gatedOf: gateDeniesOf(doc.length),
    // M1-103 笔B：提取门与 highlight 门同一份门态（gateAllowsOf 取反）——门拒帧
    // 装饰侧整帧跳过代码块内容提取（票面 O(块数) 来源②），渲染面输出不变。
    extractGateOf: extractDeniesOf(doc.length),
    // M1-103 极性 A：门「已知」判（快照在且 docLength 同源）——块级缓存 put 极性
    // （gateBare＝!gateKnown ∨ denied）与弃用复检共用，见 decorations.ts put 不变量。
    gateKnownOf: gateKnownOf(doc.length),
    references: parsed.links.references,
    definitions: parsed.links.definitions,
    footnotes: parsed.footnotes,
    // scan 谱系（M1-76）：全量路径（parseDocument）不带、增量路径随帧携带；块级缓存
    // 只在键串 memo 判定里消费它，装饰输出不受影响（等值护栏钉）。
    carried: parsed.carried,
    // 格内编辑态（M1-259 B①）：StateField 现值透传给装饰层（编辑态表格绕缓存、
    // 发带 tableEdit 的 widget spec）。field 未挂（独立管线测试）时读不到＝null。
    // 读缝走 resolver（M1-268②）：field 随装配实例，读面不认模块级单例。
    tableEdit: state.field(resolveTableEditField(state), false),
  }
}

/** `mode==='source'` 时不出任何装饰；块级 widget 也一样。仅插件回退路径用（field 帧走增量）。 */
function specsOf(state: EditorState, options: PreviewOptions): readonly DecorationSpec[] {
  const doc = state.doc.toString()
  return buildDecorations(buildInput(doc, parseDocument(doc), state, options))
}

/**
 * `ChangeSet` → Lezer `ChangedRange[]`（M0-34 ④）：事务里每段替换按前后坐标对出，
 * 喂 `TreeFragment.applyChanges`。CM6 的 ChangeSet 迭代顺序为 from 升序、区间不重叠，
 * 与 Lezer 的消费约定一致；`inserted` 这里用不上，忽略。
 */
function changedRangesOf(changes: ChangeSet): ChangedRange[] {
  const ranges: ChangedRange[] = []
  changes.iterChanges((fromA, toA, fromB, toB) => {
    ranges.push({ fromA, toA, fromB, toB })
  })
  return ranges
}

/**
 * 纯光标帧短路判据（M0-36 B）：specs **逐条引用**相等。
 *
 * 不变式（写死，QA 双轴照查）：`DecorationSpec` 对象自构建起不可变——块缓存命中且
 * `lineStart − base === 0` 时 `shiftSpecs` 原样返回缓存里的同一数组（引用相同），
 * delta ≠ 0 与缓存 miss 恒产新对象（`{...spec, …}` 展开）；全库没有任何对 spec
 * 字段的原地修改（`decorations.ts` / `preview.ts` 对 `.from =` 一类赋值零命中，
 * 仅 toDOM 改 DOM 元素）。因此「逐条引用相等 ⟺ 拿到的是同一批对象 ⟹ 类型/类名/
 * 区间/属性/子对象全等」——引用相等是装饰输出全等的**充分条件**。反方向（内容相同
 * 但引用不同，如两次独立平移恰好同 delta）只会让短路落空、走全量重建：正确性从不
 * 依赖比较结果，短路只会少省、不会错渲染。
 *
 * 适用面钉在纯光标帧（`!docChanged && !viewportChanged` 且非 syntaxReady）：doc
 * 未变时 links / footnotes / parse 产物全部同源不变，widget 投影输入不可能在
 * specs 引用全等时发生变化；`length` 不同直接不等（O(1) 早退）。
 *
 * `a === b` 引用快路（M0-36 B）：field 层在选区投影不变时整帧复用上一帧值（见
 * StateField.update），FlatSpecs 对象引用相同 ⟹ specs 与 deltas 必然逐条相同——
 * 引用相等是本函数所判「等」的特例，直接 O(1) 命中；逐对比较兜 field 重建后的帧
 * （活动块换了）：spec 引用相同且 delta 相同 ⟹ 解析位逐值相同（A1，M1-89）。
 * 判据仍是「引用＋delta」不是深度值比：不同引用同值的 spec 判「不等」只是多 commit
 * 一帧，方向保守（只多算、不错渲）；深度值比每帧 O(n) 字段访问，热路径不付。
 */
function specsEquivalent(a: FlatSpecs | null, b: FlatSpecs): boolean {
  if (a === b) return true
  if (!a || a.specs.length !== b.specs.length) return false
  for (let index = 0; index < a.specs.length; index += 1) {
    if (a.specs[index] !== b.specs[index] || a.deltas[index] !== b.deltas[index]) return false
  }
  return true
}

/**
 * 绝对位 spec 数组 → 平面流（A1 兼容垫片）：回退路径（无 field 的基类独立使用）的
 * specs 本就是绝对位，delta 全 0 零填。Int32Array 构造是 O(n) 数字分配，但这条路径
 * 事件驱动、不在键入热路径（M1-58 ① 同口径）。
 */
function asFlatSpecs(specs: readonly DecorationSpec[]): FlatSpecs {
  return { specs, deltas: new Int32Array(specs.length) }
}

/** 一帧提交的增量元数据（M0-36 ②）：缺省即纯光标/全量，由调用方帧型决定。 */
interface CommitMeta {
  /** 本帧的单段变更（多段/多事务帧走 `fullRebuild`，不进来）。 */
  readonly changes?: ChangeSet
  /** 变更基线文档（`changes` 声称的起点）；store 拿它做身份断言，不符兜底全量。 */
  readonly baseDoc?: Text
  /** 显式全量重建（构造 / composing 恢复 / viewport / 多段变更帧）。 */
  readonly fullRebuild?: boolean
  /** M1-29 b2：syntaxReady 帧的 specs 变化区间（代码块），分片仓按脏窗增量。 */
  readonly dirty?: readonly { readonly from: number; readonly to: number }[]
}

class PreviewPlugin {
  decorations: DecorationSet = Decoration.none
  atomic: RangeSet<Decoration> = RangeSet.empty
  /** M1-34：组合期被裁/被吞的重建欠账，非 composing 首帧强制全量还清。 */
  private pendingFullRebuild = false
  // M1-125（ADR-0017）：行内载体 env 持把——setPreviewTheme 真变更帧在
  // applyPreviewTheme 内整对象替换，不许原地改共享对象。
  private env: WidgetEnv
  private readonly reported = new Set<string>()
  private readonly offSyntax: () => void
  private disposed = false
  /**
   * 上次提交平面流的引用（纯光标帧短路判据，见 `specsEquivalent` 不变式）。
   * A1：连同 deltas 一起持有——等值判据是 (spec 引用, delta) 逐对。
   */
  private lastSpecs: FlatSpecs | null = null
  /**
   * 分片装饰仓（M0-36 ②）：行内装饰按顶层块分窗，稳态帧只重建脏窗。有 parse 产物
   * （blocks/definitions/footnotes，子类从 field 取）时走 store；没有（基类独立
   * 回退路径）保持单体 `toDecorations`——store 是性能层，不是正确性依赖。
   */
  private readonly store = new ChunkedDecorationStore()

  constructor(
    // M1-103 甲案：private → protected——排空 tick（子类方法）要读 view 状态做身份守卫。
    protected readonly view: EditorView,
    private readonly options: PreviewOptions,
  ) {
    this.env = {
      theme: options.theme ?? 'light',
      themeId: options.themeId ?? 'default',
      docPath: options.docPath ?? null,
      resolveAsset: options.resolveAsset,
      onRenderError: options.onRenderError,
      reported: this.reported,
    }
    this.offSyntax = onSyntaxUpdate(() => {
      // 语言加载完成：空事务触发重算；文档没变，所以不进撤销栈。
      if (!this.disposed) {
        this.onSyntaxLoaded()
        this.view.dispatch({ effects: syntaxReady.of(null) })
      }
    })
    // M1-99：首帧快照先于 rebuild 写入——field init（EditorState.create）时快照还是
    // null（fail-closed 不发起），可见块的拉取由随后 commit 尾的 ensure 承担。
    this.syncViewportSnapshot()
    this.rebuild()
  }

  /** spec 来源：默认整篇构建；子类覆写为读 StateField 的缓存构建结果（③共用一份）。 */
  protected specsOfState(state: EditorState): FlatSpecs {
    return asFlatSpecs(specsOf(state, this.options))
  }

  /**
   * 投影用的文档级定义（M0-30 链接 / M0-39 脚注）：默认无（回退路径没有解析产物可取）；
   * 子类覆写为读 StateField 的 `parse.links`——field 未挂时不投 defs。
   */
  protected defsOf(_state: EditorState): ProjectionDefs | undefined {
    return undefined
  }

  // 分片仓的 parse 产物三钩子（M0-36 ②）：基类无 field，返回 null ⟹ commit 走单体
  // 回退；子类从 StateField 的 IncrementalParse 取——分段来源与 A 门 flushKillDanger
  // 同源吃 scan 的 BlockInfo，插件层不另切。
  protected blocksOf(_state: EditorState): readonly BlockInfo[] | null {
    return null
  }

  protected definitionsOf(
    _state: EditorState,
  ): readonly { readonly from: number; readonly to: number }[] | null {
    return null
  }

  protected footnoteDefsOf(
    _state: EditorState,
  ): Iterable<{ readonly from: number; readonly to: number }> | null {
    return null
  }

  /**
   * M1-58 ①：整篇串来源。基类（无 field 回退路径）逐帧物化——那是事件驱动面，
   * 不在键入热路径；子类覆写为读 StateField 缓存串，commit/defsOf 与 field 共享一份。
   */
  protected docStringOf(state: EditorState): string {
    return state.doc.toString()
  }

  /** 语言包加载完成、specs 将变化：子类在此清空块级缓存（ADR 十六④ 全量失效）。 */
  protected onSyntaxLoaded(): void {}

  /**
   * 排空未建块真相（M1-103 fix①）：块序区间（索引＝`parse.blocks` 全文档序）。
   * 基类（无 field 回退路径）恒 null——回退路径无排空队列，没有在途面可 skip；
   * ensureVisibleSyntax 用它区分「未建（排空在途，skip 不重门）」与「命中但裸
   * （真 stale，走恢复链）」——前者进恢复链正是 Ctrl+End 恢复环的点火条件。
   */
  protected pendingBlocksOf(
    _state: EditorState,
  ): readonly { readonly from: number; readonly to: number }[] | null {
    return null
  }

  /**
   * M1-125（ADR-0017 机制定形）：行内载体的 setPreviewTheme handler。扫全部
   * 事务取最后一个 effect（同帧多派以最后为准），nextEnvOf 不可变替换；真变
   * 更返回 true（调用方整仓重物化行内面），相等派发零成本 no-op（ADR 派发
   * 契约：每次 theme 变化都派，判等兜底）。
   */
  private applyPreviewTheme(update: ViewUpdate): boolean {
    let payload: SetPreviewThemePayload | null = null
    for (const tr of update.transactions) {
      const effect = tr.effects.find((e) => e.is(setPreviewTheme))
      if (effect != null) payload = effect.value
    }
    if (payload == null) return false
    const next = nextEnvOf(this.env, payload)
    if (next === this.env) return false
    this.env = next
    return true
  }

  update(update: ViewUpdate): void {
    // IME 组合期间不重建装饰（组合帧预算留给输入），但不再裸 return（M1-34）：
    // doc 变更帧把旧装饰按 changes map 一次跟随 doc、产物过跨行裁剪兜底。裸
    // return 会让旧区间在新 doc 吞入换行，CM6 消费即抛日志同款 RangeError
    // （TileUpdate.emit）→ docview/tile 表坏 → 选区/右键/composition 全废。
    if (this.view.composing) {
      if (update.docChanged) this.mapDuringComposition(update.changes)
      // 组合中被吞的 syntaxReady/syntaxRecover 记重建欠账，非 composing 首帧强制全量重建。
      if (
        update.transactions.some((tr) =>
          tr.effects.some((e) => e.is(syntaxReady) || e.is(syntaxRecover)),
        )
      ) {
        this.pendingFullRebuild = true
      }
      // M1-125：组合期 theme 变更记欠账（env 此刻已换代，见 applyPreviewTheme），
      // 非 composing 首帧全量还——组合帧预算留给输入，不即时重物化。
      if (this.applyPreviewTheme(update)) this.pendingFullRebuild = true
      return
    }
    if (this.pendingFullRebuild) {
      this.pendingFullRebuild = false
      this.rebuild({ fullRebuild: true })
      return
    }
    // M1-125（ADR-0017）：行内载体 theme 帧——env 真变更即整仓重物化行内面
    // （specs 引用不变、无 parse；无 widget 的块零 DOM 变动，widget 按 eq 换
    // DOM）；store 的视口取舍照常生效。相等派发在 applyPreviewTheme 判等为
    // 零成本 no-op，不进此分支。
    if (this.applyPreviewTheme(update)) {
      this.rebuild({ fullRebuild: true })
      return
    }
    // M1-103 fix③：恢复帧（syntaxRecover）与装载帧（syntaxReady）同走脏窗增量——
    // 恢复帧复用 `syntaxDirtyRanges`（dirty 面＝全部 code 块）刷新 store，语义既有、
    // 不另立机制；field 侧的队列保留见 field.update 恢复分支。
    if (
      update.transactions.some((tr) =>
        tr.effects.some((e) => e.is(syntaxReady) || e.is(syntaxRecover)),
      )
    ) {
      // M1-29 b2：specs 只在代码块变化（b1 失效面）→ 脏窗增量，不再整篇全量。
      // 无 parse 产物（基类回退路径）拿不到块序列，兜底全量保正确。
      const dirty = this.syntaxDirtyRanges(this.view.state)
      this.rebuild(dirty == null ? { fullRebuild: true } : { dirty })
      return
    }
    if (update.docChanged || update.viewportChanged) {
      this.rebuild(this.frameMetaOf(update))
      return
    }
    if (update.selectionSet) {
      // 纯光标帧（M0-36 B）：specs 逐条引用全等 ⟹ 装饰输出与上帧全等（不变式见
      // `specsEquivalent`），产出原样保留——两个产出是同一次 commit 原子赋值的，
      // 不进 commit 就都不动，CM6 对未重新赋值的 plugin decorations 原样沿用。
      const specs = this.specsOfState(this.view.state)
      if (specsEquivalent(this.lastSpecs, specs)) {
        this.lastSpecs = specs
        return
      }
      this.commit(specs)
    }
  }

  /**
   * M1-34：组合帧装饰随 doc 映射＋跨行裁剪，两步合体（Chief 硬约束①②）。
   * 纯 map 不够：`RangeSet.map` 任何模式只映射端点，区间内部插入换行时 to 平移
   * 跨过插入照样吞行，map 产物必须过 `trimCrossLineReplaces`。有丢弃即记重建
   * 欠账——丢弃处源码裸露，组合结束帧全量重建恢复（零新增帧成本）。多组合帧
   * 逐帧累计映射：每帧 changes 相对上一帧状态，映射后集合即下一帧基线。
   */
  private mapDuringComposition(changes: ChangeSet): void {
    if (changes.empty) return
    const doc = this.view.state.doc
    const decorations = trimCrossLineReplaces(this.decorations.map(changes), doc, 'decorations')
    const atomic = trimCrossLineReplaces(this.atomic.map(changes), doc, 'atomic')
    this.decorations = decorations.set
    this.atomic = atomic.set
    if (decorations.dropped > 0 || atomic.dropped > 0) this.pendingFullRebuild = true
  }

  destroy(): void {
    this.disposed = true
    this.offSyntax()
    // M1-99 复核补丁：清本视图写的快照，切文档/重挂载时旧视口区间不残留
    // （docLength 身份校验是主防线，这里把 pin 面与等长残余面再收一道）。
    if (viewportSnapshot != null && viewportSnapshot.docLength === this.view.state.doc.length) {
      viewportSnapshot = null
    }
  }

  /**
   * doc 变更帧的增量口径（M0-36 ②）：恰一个事务且恰一段变更 → 把 `changes` 与
   * `baseDoc` 交给分片仓做窗级映射；多事务合并帧、多段变更一律显式全量——宁可多
   * 重建，绝不映射出陈旧片。M1-15：doc 未变的帧（视口滚动/选区移动）不再强制
   * fullRebuild——分片仓按视口 must-build 自行取舍（出窗退未建、滚入现建）。
   */
  private frameMetaOf(update: ViewUpdate): CommitMeta {
    if (!update.docChanged) return {}
    if (update.transactions.length === 1) {
      const changes = update.transactions[0]!.changes
      let segments = 0
      changes.iterChanges(() => {
        segments += 1
      })
      if (segments === 1) return { changes, baseDoc: update.transactions[0]!.startState.doc }
    }
    return { fullRebuild: true }
  }

  /**
   * M1-29 b2：syntaxReady 时 specs 的变化面 = 代码块（与 b1 的失效面同源）——把
   * 代码块区间交给分片仓做脏窗增量。无 parse 产物返回 undefined（调用方兜底全量）。
   */
  private syntaxDirtyRanges(state: EditorState): CommitMeta['dirty'] {
    // M1-103 阶段计时：syntaxDirtyRanges 构造（5000 档＝5,000 条 code 区间）。
    const tDirty = phaseBegin('syntaxDirtyRanges')
    const blocks = this.blocksOf(state)
    if (blocks == null) return undefined
    const ranges: { from: number; to: number }[] = []
    for (const block of blocks) {
      if (block.kind === 'code') ranges.push({ from: block.from, to: block.to })
    }
    phaseEnd('syntaxDirtyRanges', tDirty)
    return ranges
  }

  private rebuild(meta: CommitMeta = { fullRebuild: true }): void {
    this.commit(this.specsOfState(this.view.state), meta)
  }

  // M1-103 甲案：private → protected——排空 tick 合并派发后要显式 commit（chunk
  // 零变更事务在 update() 落空分支，不 commit 视口块染色会拖到下次交互帧）。
  protected commit(payload: FlatSpecs, meta: CommitMeta = {}): void {
    // M1-99：commit 是唯一的稳定写入点——doc/viewport 帧必走 commit（update 分支），
    // 组合帧与纯光标帧不 commit 也不改视口，快照不漂。每次 commit 先刷新快照，块
    // 级 spec 与 chunk 构建里的高亮拉取看到的都是本帧视口。
    this.syncViewportSnapshot()
    const blocks = this.blocksOf(this.view.state)
    const footnoteDefs = this.footnoteDefsOf(this.view.state)
    const doc = this.docStringOf(this.view.state)
    const defs = this.defsOf(this.view.state)
    if (blocks == null || footnoteDefs == null) {
      // 回退路径（基类独立使用、无 field）：单体全量，行为与 M0-36 ② 之前一致。
      // A1：payload 是 base 锚定平面流，这里解析回绝对位（回退路径事件驱动，不在热路径）。
      const built = toDecorations(resolveFlatSpecs(payload), this.options.widgets, this.env, doc, defs)
      // M1-34 兜底（无 field 回退路径保留）：插件通道两产出赋值前过跨行/块级裁剪
      // （构建守卫已在发射点拦过一道，这里是第二道）。生产装配有 field、走 store
      // 路径——那道的每帧扫描已在 M1-45 撤掉（见 store 赋值处注释）；本路径是
      // 基类独立使用的事件驱动面，不在键入热路径上，第二道保留。
      this.decorations = trimCrossLineReplaces(
        built.decorations,
        this.view.state.doc,
        'decorations',
      ).set
      this.atomic = trimCrossLineReplaces(built.atomic, this.view.state.doc, 'atomic').set
      this.lastSpecs = payload
      return
    }
    this.store.update({
      doc: this.view.state.doc,
      baseDoc: meta.baseDoc,
      changes: meta.changes,
      specs: payload.specs,
      deltas: payload.deltas,
      blocks,
      selection: this.view.state.selection.ranges,
      // M1-15：每次提交带上当前视口（jsdom 探针结论：visibleRanges 是部分区间、
      // 非空、不跟随光标——空数组兜底「全文档」在仓内归一，插件侧照传）。
      visible: this.view.visibleRanges.map((r) => ({ from: r.from, to: r.to })),
      definitions: this.definitionsOf(this.view.state) ?? [],
      footnoteDefs,
      fullRebuild: meta.fullRebuild === true,
      dirty: meta.dirty,
      // M1-103 fix⑥：在途未建块面（切片/排空路径的帧快照）——store 据此把流还没
      // 覆盖到的窗按未建占位处理，不拿半截流建空窗。基类回退路径返回 null→undefined。
      pendingBlocks: this.pendingBlocksOf(this.view.state) ?? undefined,
      buildChunk: (slice) =>
        chunkDecorationsOf(slice, this.options.widgets, this.env, doc, defs),
    })
    // M1-45 顺带收：store 产物不再过第二道 trim（M1-34 时加在 commit 尾的冗余
    // 防线）。发射点守卫（chunkDecorationsOf 的 guardCrossLineReplace）拦跨行/块级，
    // store 的窗级 map 只整窗平移不改跨度——变更窗内必重建或占位（:348-362），
    // 窗外 span 长度不变（:404-419）——两处都产不出插件通道违规装饰。每键入帧
    // 「扫描全组装集＋逐装饰 range() 分配」就此消失（计数探针实测该形态每键
    // 0.72/0.82ms、iter 884 次）。M1-34 组合期保护原样：mapDuringComposition 的
    // trim 不动（组合帧纯 map 端点位移真的会吞行，那里是唯一真消费面）。
    this.decorations = this.store.decorations
    this.atomic = this.store.atomic
    this.lastSpecs = payload
    // M1-99：store 路径末尾预热可见块（发起缝）。回退路径不 ensure（事件驱动面，
    // 行为保持原样）。
    this.ensureVisibleSyntax()
  }

  /**
   * 视口快照写入（M1-99）：constructor 与每次 commit 各写一次。viewportChanged 帧
   * 必走 commit（update 的 docChanged||viewportChanged 分支 → rebuild → commit）；
   * 纯光标帧不改视口，不写也不漂。纯字符区间拷贝，零布局读（M1-97 帧门计数零增长）。
   */
  private syncViewportSnapshot(): void {
    // M1-103 阶段计时：commit 尾 syncViewportSnapshot。
    const tSnap = phaseBegin('syncViewportSnapshot')
    viewportSnapshot = {
      docLength: this.view.state.doc.length,
      ranges: this.view.visibleRanges.map((r) => ({ from: r.from, to: r.to })),
    }
    phaseEnd('syncViewportSnapshot', tSnap)
  }

  /**
   * 视口预热（M1-99 发起缝，ADR-0016）：对「可见 ∩ 非活动 ∩ 带 lang」的代码块按三态
   * 分流——
   * - 已染色（块面有 `cm-md-syn-` mark）：语义＝「已发起且已回填」，直接跳过（零内容
   *   提取、零 syntaxSpans 键串拼接，热帧稳态成本只剩门判＋装饰查询）；
   * - 未染色：提取内容调同一个 `codeHighlighter`（与块循环共用 `codeBlockPartsOf`，
   *   同一 syntax 缓存键）——返回 `null`＝首发或 pending（发起链已接：load 通知 →
   *   onSyntaxLoaded 失效 → syntaxReady → field 重算回填）；返回 `[]`＝降级终态
   *   （未知语言/高亮抛错已缓存），不恢复；返回非空 spans＝命中但块面裸 → 旧色面，
   *   走重门恢复。
   *
   * 重门（补「命中无 miss 可借」死角）：field 只在 docChanged/syntaxReady 重算，滚入
   * 帧消费 field 缓存 specs、`chunkDecorationsOf` 纯 spec→Range 不重跑高亮——语言已
   * 载时这里命中返回 spans 却无人消费（span 的消费面在 field），块永远无色；首屏
   * 「语言已缓存」同形（field init 时快照 null fail-closed 全裸，constructor commit
   * 只消费不重算）。检测面取本帧 decorations（消费面）而非 field 缓存：store 按视口
   * must-build（滚入现建），可见块的窗必按当前 field specs 现建，查 decorations 即查
   * 「消费到的是不是旧色面」。恢复＝失效代码块条目＋队列微任务派 syntaxReady（合批
   * 一次），复用 load 完成的既有恢复链；微任务派发与 onSyntaxUpdate 订阅回调同时序
   * 类（不在 update 内就地 dispatch）。同文双块共享 blockCache 条目的互踩（可见块
   * 回填彩色条目、同键视口外块吃裸条目，先后顺序决定）：**重门检测兜不住**——
   * 恢复帧按文档序先到的视口外块又把裸条目写回共享键，无限循环（Chief 2026-11-19
   * 复核洞，红测 syntax.duplicate-blocks.test.ts 实证）。破环在缓存层：条目带
   * `gated` 软裸标记（门降级写入的裸），命中方门判已放行即弃用重建
   * （buildDecorationsCached 复检），见 decorations.ts 条目注记。
   *
   * 块序列来自 field.parse.blocks（`blocksOf` 钩子，零重复解析）。基类回退路径（无
   * field）blocksOf 返回 null，直接不预热（回退构建每帧重跑高亮，门判照常生效）。
   */
  private ensureVisibleSyntax(): void {
    // M1-103 阶段计时：commit 尾 ensureVisibleSyntax 预热（含预热侧提取＋高亮发起）。
    const tEnsure = phaseBegin('ensureVisibleSyntax')
    this.ensureVisibleSyntaxInner()
    phaseEnd('ensureVisibleSyntax', tEnsure)
  }

  private ensureVisibleSyntaxInner(): void {
    const blocks = this.blocksOf(this.view.state)
    if (blocks == null) return
    const snapshot = viewportSnapshot
    if (snapshot == null) return
    // 文档身份校验（M1-99 复核补丁）：与 gatedHighlighter 同门。commit 顶部刚写过
    // 快照、长度恒等，这判是防御面（多实例/跨文档残留时静默跳过，不误发起）。
    if (snapshot.docLength !== this.view.state.doc.length) return
    const selection = this.view.state.selection.ranges
    const doc = this.docStringOf(this.view.state)
    const highlight = gatedHighlighter(this.view.state.doc.length)
    // M1-99 复核洞修复：失效面收窄的判定面——本帧判定为裸的可见块引用收集在此，
    // 重门恢复只删这些块的键（keyOfBlock 精确删），不再全表失效。
    const staleBlocks: BlockInfo[] = []
    // M1-103 fix①：本帧排空在途面（field 块序真相源），循环内二分查询。
    const pendingBlocks = this.pendingBlocksOf(this.view.state)
    // 视口窗反向扫描（M1-99 复核边界②「不许全篇 walk」）：`parse.blocks` 由
    // `scanSubtreeBlocks` 文档序 DFS 产出——`from` 升序、同级不重叠（只嵌套或相离）、
    // code 块不含子块。先二分出「from ≤ maxTo」的上界，再从上界往回扫、遇
    // `block.to < minFrom` 即停：每帧成本 O(可见块 + 视口外 1 块 + log N)，与文档
    // 大小无关。停判不漏块：若存在 code 块 C 满足 C.from < 终结块 T.from 且
    // C.to ≥ minFrom > T.to，则 T.from 落在 C 区间内——同级相离 ⟹ T 是 C 的后代，
    // 与「code 块无子块」矛盾；C' 容器内 T 之前的 code 块都满足 to ≤ T.from < minFrom，
    // 本就不相交。多视口区间的缝隙块只付 3 次整数比较的 kind/lang/相交检查。
    let lo = 0
    let hi = blocks.length - 1
    let upper = -1
    const maxTo = snapshot.ranges.reduce((m, r) => Math.max(m, r.to), 0)
    const minFrom = snapshot.ranges.reduce((m, r) => Math.min(m, r.from), Infinity)
    if (snapshot.ranges.length === 0) return
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (blocks[mid]!.from <= maxTo) {
        upper = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    for (let i = upper; i >= 0; i -= 1) {
      const block = blocks[i]!
      if (block.to < minFrom) break
      if (block.kind !== 'code') continue
      const lang = block.attrs.lang ?? ''
      if (lang.trim() === '') continue
      if (blockIsActive(block, selection)) continue
      if (!intersectsViewport(block, snapshot.ranges)) continue
      if (this.blockHasSyntaxMark(block.from, block.to)) continue
      // M1-103 fix①：未建块（排空队列在途）不是「命中但裸」——skip，不提取、不
      // 重门，染色由排空 tick 负责（视口优先插队已保证可见块先建）。此 skip 是
      // Ctrl+End 恢复环的第一断点：端块 pending 不再点火 recoverStaleSyntax。
      if (blockPendingAt(pendingBlocks, i)) continue
      const content = codeBlockPartsOf(doc, block).contentOf()
      if (content == null || content.text.length === 0) continue
      // M1-103 发起计数：预热侧实际调高亮（与 field 侧块循环同一计数器）。
      const spans = highlight(lang, content.text, block)
      recordHighlightInitiated()
      // null＝首发/pending；[]＝降级终态；非空＝命中但块面裸 → 重门。
      if (spans == null || spans.length === 0) continue
      staleBlocks.push(block)
    }
    if (staleBlocks.length > 0) this.recoverStaleSyntax(staleBlocks)
  }

  /**
   * 块面是否已带语法染色（M1-99 重门检测面）：扫本帧装饰里块区间内的 mark class
   * 前缀。`between` 回调返回 false 提前终止——命中即停，不扫完整块。
   */
  private blockHasSyntaxMark(from: number, to: number): boolean {
    let found = false
    // RangeSet.between 回调签名是 (from, to, value)：前两参区间端点，第三参才是装饰。
    this.decorations.between(from, to, (_from, _to, deco) => {
      const spec: unknown = deco.spec
      if (typeof spec !== 'object' || spec === null) return
      const cls = (spec as { class?: unknown }).class
      if (typeof cls === 'string' && cls.startsWith('cm-md-syn-')) {
        found = true
        return false
      }
    })
    return found
  }

  /**
   * 重门恢复（M1-99）：失效裸可见块的缓存键＋队列微任务派 syntaxRecover（M1-103
   * fix③：不再派 syntaxReady——恢复帧与装载帧分链，field 侧恢复帧保留排空队列，
   * 见两效果注记；onSyntaxSpecsStale 失效 → field 重算命中 → 脏窗增量照旧）。失效
   * 先行（同步，微任务派发前完成）；合批：一帧多个裸块只失效＋派发一次，恢复帧的
   * ensure 复查已回填即不再派发（收敛，无环）。
   *
   * 失效面（Chief 令 2026-11-19 复核洞）：从「全部 code 条目」收窄到「本帧判定为
   * 裸的可见块」——全量失效＝恢复帧全篇每块重提取内容（先取内容再进门判），破硬
   * 边界②；且共享键下全量删也救不了活锁（见 `blockHasSyntaxMark` 上方注记）。
   */
  private staleRecoveryQueued = false
  private recoverStaleSyntax(staleBlocks: readonly BlockInfo[]): void {
    this.onSyntaxSpecsStale(staleBlocks)
    if (this.staleRecoveryQueued) return
    this.staleRecoveryQueued = true
    queueMicrotask(() => {
      this.staleRecoveryQueued = false
      if (this.disposed) return
      // 文档没变，不进撤销栈；与 onSyntaxUpdate 订阅回调同一守卫与时序类。
      // M1-103 fix③：恢复链单独走 syntaxRecover（value===null 形状不变，红测
      // 断链器照数；field/plugin 消费分支见两处 effect 判定点）。
      this.view.dispatch({ effects: syntaxRecover.of(null) })
    })
  }

  /** 重门失效钩子：子类在此清块级缓存（收窄面＝本帧判定为裸的可见块的键）。 */
  protected onSyntaxSpecsStale(_staleBlocks: readonly BlockInfo[]): void {}
}

/**
 * 块内容首行起点（M1-55 / ADR-0013 回填 4）：fenced/定界 kind 跳开围栏（开定界）行，
 * `html` 无围栏即块首行；判不出（首行不是围栏、或围栏行即整块）回退块起点——落围栏行
 * 不算「进源码可编辑」，但那只在 spec 形状异常时发生，比吞链好（回填 4 终稿口径）。
 */
function blockContentStartOf(doc: Text, kind: WidgetKind, from: number, to: number): number {
  if (kind === 'mermaid' || kind === 'math-block') {
    const fence = doc.lineAt(from)
    if (fence.text.startsWith(kind === 'mermaid' ? '```' : '$$')) {
      const next = fence.to + 1
      if (next < to) return next
    }
  }
  return from
}

/**
 * 混合实时预览扩展。挂到任意带 markdown 语言支持的 `EditorView` 上；
 * 不传 `markdown()` 也能工作（自行用 `@lezer/markdown` 解析）。
 */
export function createPreviewExtension(options: PreviewOptions): Extension {
  // M1-125（ADR-0017）：块级载体 env 持把。运行时主题变更经 setPreviewTheme
  // effect 在 field.update 内整对象替换（nextEnvOf），不许原地改共享对象；
  // 消费点（blockFieldOf/consumeBlockSpecs）每帧读当前引用。
  let env: WidgetEnv = {
    theme: options.theme ?? 'light',
    themeId: options.themeId ?? 'default',
    docPath: options.docPath ?? null,
    resolveAsset: options.resolveAsset,
    onRenderError: options.onRenderError,
    reported: new Set<string>(),
  }

  // 同一范围同一内容复用同一个 widget 实例：DecorationSet 才能相等，切光标时不会
  // 把块级 widget 全部销毁重建（destroy 恰好一次）。实例失效后再造新的。
  // 实例键 = (kind, 同文第 N 次出现, source)：位置不在键里，编辑无关段落让块整体
  // 位移时实例原样复用（ADR-0001 十六⑥）；同文多块按出现序号去歧义——删掉前面的
  // 同名块会换号重建一次，罕见、可接受。
  const cache = new Map<string, MarkdownWidget>()
  // 块级 spec 缓存（M0-34 ③）：field 每帧走 buildDecorationsCached，行内 plugin
  // 读 field 值里的同一份 specs——一帧只构建一次（旧实现 field/plugin 各跑一遍）。
  // M1-76 缝：测试可注入既有实例（同一类型、同一消费路径），缺省自建（今日行为）。
  const blockCache = options.blockCache ?? createDecorationBlockCache()
  // M1-58 ③：脚注区条目 memo 持把（每扩展实例一份）。
  const footnoteMemo: FootnoteMemo = { value: null }
  // M1-103 甲案：排空队列持把（每扩展实例一份）。装载帧 ≥SLICE_MIN_BLOCKS 块时
  // blockFieldOf 注册队列，本插件的排空 tick 逐帧消费。
  const sliceHost: SliceHost = { queue: null }
  const field = StateField.define<PreviewFieldState>({
    create: (state) =>
      blockFieldOf(
        state,
        options,
        env,
        cache,
        blockCache,
        null,
        undefined,
        // M1-103 A1：装载帧 docString 种子直通——Facet 提供同源串且 seedDocStringOf
        // 校验通过时免 toString 物化（docMaterialize 1→0），不过即回退原路径。种子
        // 只影响 field.create 这一帧；后续帧走既有 applyDocString 拼串链不变。
        seedDocStringOf(state, state.facet(previewDocStringSeed)),
        footnoteMemo,
        sliceHost,
      ),
    update(value, tr) {
      // —— M1-125（ADR-0017 机制定形）：块级载体的 setPreviewTheme handler。
      // env 不可变替换（相等派发 nextEnvOf 返回原对象 → 零成本 no-op）；真变更
      // 帧不 early-return（同 tr 理论上可并装载片，early-return 会丢片），走
      // drainAware 从 blockCache 重 derive：specs 主题无关、缓存照常命中（零重
      // 物化），widget 实例按 env 判等换代（见 consumeBlockSpecs 复用判据）。
      let themeFrame = false
      const themeEffect = tr.effects.find((e) => e.is(setPreviewTheme))
      if (themeEffect != null) {
        const next = nextEnvOf(env, themeEffect.value)
        if (next !== env) {
          env = next
          themeFrame = true
        }
      }
      // —— M1-103 甲案排空片并入（守则②③）：零变更事务（不进 history）；身份带
      // （doc 对象＋parse 引用）对不上即弃片——旧片永不写进新文档。
      const chunk = tr.effects.find((e) => e.is(loadSliceChunk))
      if (
        chunk != null &&
        // M1-125：theme 帧不并片——并入产物沿用旧 env 的装饰区间，新色面必须
        // 走整帧重 derive；片交给重算分支按新 env 重 derive（不丢）。
        !themeFrame &&
        !tr.docChanged &&
        !tr.reconfigured &&
        !tr.effects.some((e) => e.is(syntaxReady)) &&
        // M1-103 fix③：恢复帧走整值替换分支（drainAware 重算），chunk 不并入。
        !tr.effects.some((e) => e.is(syntaxRecover)) &&
        chunk.value.doc === tr.startState.doc &&
        chunk.value.parse === value.parse
      ) {
        const merged = mergeFlatByPos(value, chunk.value)
        return {
          ...value,
          // M1-103 fix⑦：乱序实锤（streamBad=10387）——片含视口插队建的任意位置
          // 块，concat 把中部片 spec 排到流尾尾块 spec 之后破序，二分切片错位切
          // 空 → 尾块裸 → recover 环。按解析位归并（见 mergeFlatByPos）。
          specs: merged.specs,
          deltas: merged.deltas,
          decorations: value.decorations.update({ add: chunk.value.ranges }),
          // M1-103 fix①：本片已建区间从在途面减掉（pendingBlocks 是帧快照，减法
          // 产新数组；built 区间升序不相交——提交前已过 normalizeBlockRanges）。
          pendingBlocks: subtractBlockRanges(value.pendingBlocks, chunk.value.blockRange),
        }
      }
      // 甲案 fail-closed（M1-116 改身份判废，队列与快照不脱钩）：整扩展重配帧上
      // CM6 两段式（applyTransaction 先建中间态跑新 field 的 create，再在终态对同
      // 一 field 跑 update，tr.reconfigured=true）——create 刚注册的活队列若在此无
      // 条件清掉，构造帧补调度扑空（queue==null），纯 rAF 下排空永不跑完，尾部永
      // 久渲源码（0.12.0 回归真凶，v4b-i2 机读日志实证）。
      // 身份相符（doc 同对象且 parse 同对象：队列正是本帧快照的活载体）→ 保留，
      // 构造帧 scheduleDrain 接管。身份不符 → 连队列带 pendingBlocks 快照一起清
      // （状态不得声称有在途工作）。
      // 清空分支可达性定理（Chief 风险点 2026-11-20 钉死）：身份不符 ⟹ docChanged
      // 同帧。「!docChanged 且尾部真有在途」与清空分支不可同时成立——在途 ⟹
      // pendingBlocks 快照非空 ⟹ 它与队列注册同帧同源（前提②）且此后只在 chunk
      // 并入（与 remaining 同步减）或 blockFieldOf 重建（二者同帧重derive）中变化
      // ⟹ 队列即当前 doc/parse 的活队列 ⟹ !docChanged 时 tr.newDoc 原对象返回、
      // parse 身份稳定 ⟹ 身份必相符。故 !docChanged 时进清空分支的只能是陈旧垃圾
      // 队列（doc 早前经全量分支变更——彼时全量同步建成、无在途工作），清快照声称
      // 「无在途」为真，不存在「尾部未建又声称无在途」的静默丢装饰态。三前提：
      // ① 空变更集 newDoc 原对象返回（CM6 ChangeSet.apply dist :825-826 实证）；
      // ② 队列注册点唯一＝blockFieldOfInner 装载分支（先清残留、按本帧 state.doc/
      //    parse 注册、快照同帧拷贝，:2529/:2576-2581）；
      // ③ docChanged 帧必经重算分支落装载/drainAware（清或按新 doc 重注册）或全量
      //    分支（全量同步建成）；docChanged 同帧重配时中间态按旧文档注册的队列必不
      //    符 → 清 → 随后重算分支接管（红测 B「重配＋docChanged 同帧」锁 takeover）。
      // 附：重配帧 create 注册的是新实例自己的新队列（新 options/ctx），旧实例队列
      // 随其 destroy 清自己的 host——不存在跨实例队列存活；source 模式走全量分支
      // 不注册队列，无「source 态续排 preview 装饰」面。
      if (tr.reconfigured && sliceHost.queue != null) {
        const stale = sliceHost.queue
        if (stale.doc !== tr.newDoc || stale.parse !== value.parse) {
          sliceHost.queue = null
          value = { ...value, pendingBlocks: [] }
        }
      }
      // syntaxReady：语言包加载完成 / spans 就绪，高亮 spec 会变，blockCache 已在
      // onSyntaxLoaded 做裸面失效，这里必须重算（旧实现 field 不响应、plugin 独立
      // 重算）。syntaxReady 不改文档，`value.parse` 原样复用
      // （parseDocumentIncremental 的 identity 路径）。
      if (
        tr.docChanged ||
        // M1-125：theme 变更帧整帧重 derive（drainAware 语义见 recover）。
        themeFrame ||
        tr.effects.some((e) => e.is(syntaxReady)) ||
        tr.effects.some((e) => e.is(syntaxRecover))
      ) {
        // 甲案：docChanged＝排空途中只重建邻域（drainRebase），未建尾部交还排空
        // 队列——尾部不搭乘键入帧（硬约束③；旧 fail-closed 全量补建会让首键
        // ΔmemoMisses 随未排空尾部放大，typing-cost/assembler-frame-gate 双红）。
        // M1-103 fix③：syntaxRecover＝重门恢复帧——队列**保留**（不弃、不重排空），
        // 重算走 drainAware（builtBlocks 只增，游标单调）：已建块缓存命中原样保留、
        // 真 stale 块（已失效键）同步重建、未建尾部照旧 defer 交还队列。弃队列＝
        // 恢复环根因（排空进度清零，端块永远等不到排空到位，红测 recoveryDispatched
        // 无界）。
        // M1-103 fix⑤：syntaxReady 与 syntaxRecover 同语义（队列保留＋drainAware）。
        // 旧走法（弃队列＋从块 0 budget 重直建）把排空进度钳回预算内：排空新块
        // spans miss → 异步就绪 notify → ready → 进度清回 budget——微任务级自旋，
        // 尾块永远等不到排空（r6 探针实证：流尾钳在头部片、尾窗 4s 不染）。
        const rebase = tr.docChanged
        // M1-125：theme 帧与 syntaxReady/Recover 同语义（队列保留＋drainAware）——
        // 已建块缓存命中原样保留（widget 按 env 判等换 DOM）、未建尾部照旧 defer
        // 交还队列按新 env 排空物化（ADR「视口内重建、窗外随滚动物化」）。
        const recover =
          !rebase &&
          (themeFrame ||
            tr.effects.some((e) => e.is(syntaxRecover)) ||
            tr.effects.some((e) => e.is(syntaxReady)))
        if (!rebase && !recover) sliceHost.queue = null
        const next = blockFieldOf(
          tr.state,
          options,
          env,
          cache,
          blockCache,
          value.parse,
          tr.docChanged ? changedRangesOf(tr.changes) : undefined,
          // M1-58 ①：键入帧用上一帧缓存串拼新串；syntaxReady/syntaxRecover 帧
          // doc 未变直接复用。
          tr.docChanged
            ? applyDocString(value.docString, tr.changes, tr.state.doc.length)
            : value.docString,
          footnoteMemo,
          sliceHost,
          rebase,
          recover,
        )
        return next
      }
      // 格内编辑态帧（M1-259 B④）：setTableEdit 是 effect-only 事务（写回与进入
      // 编辑是两笔 dispatch，docChanged 帧此刻 field 已清），不接住就落 return value
      // ——增量平面流里永远不会有编辑态 spec（后续光标帧又因光标同在表块内、活动
      // 投影等值被短路，B① 能活纯靠光标从块外跳进块内）。照光标帧「投影确实变了」
      // 的 drainRebase 形重建：parse/docString 复用（doc 未变）、队列保留不弃。
      if (!tr.docChanged && tr.effects.some((e) => e.is(setTableEdit))) {
        return blockFieldOf(
          tr.state,
          options,
          env,
          cache,
          blockCache,
          value.parse,
          undefined,
          value.docString,
          footnoteMemo,
          sliceHost,
          true,
        )
      }
      if (tr.selection) {
        // 纯光标帧整帧复用（M0-36 B）：specs 是 (doc, parse, 选区在管线两个消费点上的
        // 投影, registry) 的确定函数。doc 与 parse 不变（增量解析 identity 路径）、投影
        // 相同（`selectionActivityEqual`，判据与消费点同源）⟹ 重建产物逐字全等，直接
        // 返回上一帧值——plugin 侧 `specsEquivalent` 的 `a === b` 引用快路随即 O(1) 命中，
        // toDecorations 全量（≈4.5 万 spec）整帧跳过。错判只会落在「投影确实变了」→
        // 走下方原路径重建：短路只会少省，不会错渲染。reconfigure 帧保守重建（registry
        // 理论上可能换）。
        if (
          !tr.reconfigured &&
          selectionActivityEqual(
            tr.startState.selection.ranges,
            tr.state.selection.ranges,
            value.parse.blocks,
            value.parse.links.definitions,
            value.parse.footnotes.defs.values(),
          )
        ) {
          return value
        }
        // 投影确实变了：排空途中走 drainRebase——active 投影变化只改键的 active
        // 分量，变键块都在光标邻域（已建，引用不变），照常同步重建；未建尾部交还
        // 排空队列，不搭乘光标帧。陈旧 active 映射进不了条目：active 变了的块键串
        // 必变、拿不到旧键条目；排空帧用的 ctx 是本帧新投影（队列重建时随帧携带）。
        return blockFieldOf(
          tr.state,
          options,
          env,
          cache,
          blockCache,
          value.parse,
          undefined,
          value.docString,
          footnoteMemo,
          sliceHost,
          true,
        )
      }
      return value
    },
    provide: (f) => EditorView.decorations.compute([f], (state) => state.field(f).decorations),
  })

  // M1-103 测试缝（本函数闭包内 field 只此一处可见，见 PreviewOptions.testHooks 注）。
  options.testHooks?.({
    pendingBlocksOf: (state) => state.field(field, false)?.pendingBlocks ?? null,
  })

  const plugin = ViewPlugin.fromClass(
    class extends PreviewPlugin {
      protected override specsOfState(state: EditorState): FlatSpecs {
        const fieldState = state.field(field, false)
        // A1：field 值即 base 锚定平面流，specs 引用与 deltas 原样直通（零拷贝）。
        return fieldState
          ? { specs: fieldState.specs, deltas: fieldState.deltas }
          : super.specsOfState(state)
      }

      protected override docStringOf(state: EditorState): string {
        const fieldState = state.field(field, false)
        // 长度守卫 O(1)：串与 state 不同源的理论外帧回退基类物化，宁多勿错。
        if (fieldState && fieldState.docString.length === state.doc.length) {
          return fieldState.docString
        }
        return super.docStringOf(state)
      }

      protected override defsOf(state: EditorState): ProjectionDefs | undefined {
        // LinkIndex（definitions+references+signature）结构上就是 ProjectionLinks 的超集；
        // footnotes 组装（M0-39 激活笔）：三段全来自既有 FootnoteIndex，零新增扫描。
        const fieldState = state.field(field, false)
        if (!fieldState) return undefined
        return {
          links: fieldState.parse.links,
          footnotes: assembleFootnoteDefs(this.docStringOf(state), fieldState.parse.footnotes),
        }
      }

      // 分片仓的 parse 产物（M0-36 ②）：与 A 门 flushKillDanger 同源吃 scan 的 BlockInfo。
      protected override blocksOf(state: EditorState): readonly BlockInfo[] | null {
        return state.field(field, false)?.parse.blocks ?? null
      }

      protected override definitionsOf(
        state: EditorState,
      ): readonly { readonly from: number; readonly to: number }[] | null {
        return state.field(field, false)?.parse.links.definitions ?? null
      }

      protected override footnoteDefsOf(
        state: EditorState,
      ): Iterable<{ readonly from: number; readonly to: number }> | null {
        const fieldState = state.field(field, false)
        return fieldState ? fieldState.parse.footnotes.defs.values() : null
      }

      // M1-103 fix①：排空在途面真相源＝field 值（块序区间）。
      protected override pendingBlocksOf(
        state: EditorState,
      ): readonly { readonly from: number; readonly to: number }[] | null {
        return state.field(field, false)?.pendingBlocks ?? null
      }

      protected override onSyntaxLoaded(): void {
        // M1-29 b1：高亮 spec 只变代码块，失效面从全篇收窄到代码块条目。
        // M1-103 fix⑤：再收窄到**裸**条目——已彩条目保留（重算它们只会冲刷
        // spans 缓存、喂 FIFO 淘汰轮转，r6 探针实证 5000 块装置自旋不收敛）。
        // M1-126（Chief 终裁 2026-11-20）：裸条目不再「删掉等 syntaxReady 帧重算」
        // （那条路让可见围栏块重走完整构建、同块建两遍，perBlock=2），改**原位
        // 升级**：此刻染色数据已落 syntax 缓存，直接用与构建路径同源的染色段
        // 拼装把裸条目补成彩条目，不删条目、不触发重算。pending／门拒条目留在
        // 索引里等下一批装载通知或 M1-99 复检链。
        // M1-103 阶段计时第 9a 项：syntaxReady 后失效（同步段）；升级的染色工作
        // 量照实计入本 phase——phase 读数上涨是设计结果（Chief 终裁③），总工时
        // 是降的（省掉整块重算），Notes 已写明。
        const tInvalidate = phaseBegin('syntaxInvalidate')
        blockCache.upgradeBareCodeBlocks({
          doc: this.docStringOf(this.view.state),
          highlight: gatedHighlighter(this.view.state.doc.length),
          extractGateOf: extractDeniesOf(this.view.state.doc.length),
        })
        phaseEnd('syntaxInvalidate', tInvalidate)
      }

      protected override onSyntaxSpecsStale(staleBlocks: readonly BlockInfo[]): void {
        // M1-99 复核洞修复（Chief 令 2026-11-19）：失效面收窄到「本帧判定为裸的
        // 可见块」——keyOfBlock 走 keyMemo 现成键串，O(可见块) 精确删，不再全表扫
        // code 前缀（全量失效＝恢复帧全篇重提取）。onSyntaxLoaded 的全量失效照旧
        // 不动（高亮 spec 全局变化，全量语义）。
        const keys = staleBlocks
          .map((block) => blockCache.keyOfBlock(block))
          .filter((key): key is string => key != null)
        blockCache.invalidateKeys(keys)
      }

      // —— M1-103 甲案排空引擎：装载帧未建完的块按帧预算逐帧并入。————————————————

      override update(update: ViewUpdate): void {
        super.update(update)
        this.scheduleDrain()
      }

      override destroy(): void {
        sliceHost.queue = null
        super.destroy()
      }

      /** 排空调度：缺省 rAF；无 rAF 环境（jsdom）落 setTimeout(0)。组合期不排空
       * （组合帧预算留给输入，组合结束帧 update 会重新调度）。 */
      private scheduleDrain(): void {
        const queue = sliceHost.queue
        if (queue == null || queue.scheduled || this.view.composing) return
        queue.scheduled = true
        const tick = (): void => {
          queue.scheduled = false
          if (sliceHost.queue !== queue) return
          this.drainStep(queue)
        }
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick)
        else setTimeout(tick, 0)
      }

      private drainStep(queue: SliceQueue): void {
        // fail-closed：文档/parse 身份不符（编辑帧在 field.update 已弃队列，这里兜
        // 挂载间隙的转场）→ 弃队列；现行全量构建语义兜底（下个触发帧同步补齐）。
        if (
          sliceHost.queue !== queue ||
          this.view.state.doc !== queue.doc ||
          this.view.state.field(field, false)?.parse !== queue.parse
        ) {
          sliceHost.queue = null
          return
        }
        const start = performance.now()
        const pieces: FlatSpecs[] = []
        const blockSpecs: DecorationSpec[] = []
        const ranges: Range<Decoration>[] = []
        // M1-103 fix②：本帧真实建出的块序区间（相邻合并）——chunk 身份带之一
        // （field 并入时从 pendingBlocks 减掉，fix①），也是显式 commit 的 dirty 面
        // （换算 doc 区间）。
        const builtRanges: { from: number; to: number }[] = []
        let built = 0
        while (queue.remaining.length > 0 && performance.now() - start < SLICE_FRAME_BUDGET_MS) {
          const range = this.nextSliceRange(queue)
          if (range == null) break
          // 内层只拿本帧剩余预算（外层已耗的不重算）：两层各起算 8ms 会让单帧
          // 构建墙钟最坏 ≈16ms，顶破验收②「每帧 ≤8ms」（QA review 必改①）。
          // M1-103 阶段计时第 4 项：装饰构建（排空帧切片，逐段累计）。
          const tBuild = phaseBegin('decorateBuild')
          const builtNow = sliceBuildBounded(
            pieces,
            queue,
            blockCache,
            blockSpecs,
            range.from,
            range.to,
            false,
            Math.max(1, SLICE_FRAME_BUDGET_MS - (performance.now() - start)),
          )
          phaseEnd('decorateBuild', tBuild)
          built += builtNow - range.from
          if (builtNow < range.to) {
            // 预算在本段中途用尽：余下部分退回队列（排下帧）。已建前段照记
            // （sliceBuildBounded 只按整子片停，builtNow 必为块边界）。
            queue.remaining.push({ from: builtNow, to: range.to })
            pushBuiltRange(builtRanges, range.from, builtNow)
            break
          }
          pushBuiltRange(builtRanges, range.from, range.to)
        }
        // M1-116：built===0 且仍有剩余块时不得静默返回（纯 rAF 下永不再排，队列
        // 冻结）——补排一帧；连续零进展（starved，病态档如单块超预算）只补一帧，
        // 不无限自旋，语义回落到「等下一事务重新调度」。
        if (built === 0) {
          if (queue.remaining.length > 0 && !queue.starved) {
            queue.starved = true
            this.scheduleDrain()
          }
          return
        }
        queue.starved = false
        // M1-103 阶段计时第 5 项：consumeBlockSpecs（排空帧）。
        const tConsume = phaseBegin('consumeBlockSpecs')
        for (const range of consumeBlockSpecs(
          queue.docString,
          queue.parse,
          options,
          env,
          cache,
          queue.occurrence,
          queue.live,
          blockSpecs,
        )) {
          ranges.push(range)
        }
        phaseEnd('consumeBlockSpecs', tConsume)
        const done = queue.remaining.length === 0
        const flat = concatFlat(pieces)
        // M1-103 fix②补丁：builtRanges 提交前规范化（升序＋相邻合并）——视口插队
        // 使段顺序不保证升序，而 subtractBlockRanges 前提是两侧升序不相交。
        const committedRanges = normalizeBlockRanges(builtRanges)
        // M1-121 面1 续（L2-B／L3）：commit 必须**先于** dispatch。CM6 的插件装饰
        // 条目是函数，只在 `view.update()` 内部被求值（@codemirror/view dist
        // `updateDeco`），没有外部推送、也没有 measure 重读。旧序 dispatch→commit 让
        // dispatch 那次 update 求值时 store 还没收到本片，commit 落在两次 update 之间
        // ——新装饰要等**下一个** update 才被读到：滚动中由下一步滚动 update 补读
        // （迟一步、肉眼不见），滚动一停就没有下一个 update，末批恒裸（红跑实证：
        // L2-B `tailRaw` 剩最后建的一批、L3 滚停后 120 帧内 `coloredFrame=-1`）。
        // 改序后先按 field 并入所用的同一个 `mergeFlatByPos` 归并出本片之后的流并
        // 本地 commit，再由 dispatch 把片写进 field：dispatch 引发的那次 update 求值
        // 时读到的已是本片已提交装饰，同帧上色。field 侧并入用同函数同两输入，收敛
        // 到同一值（不存在双重合并）；`pendingBlocks` 减法仍只在 field 并入时做。
        const preMerge = mergeFlatByPos(this.specsOfState(this.view.state), flat)
        // 显式 commit：chunk 零变更事务在 plugin.update 落空分支，不 commit 视口块
        // 染色会拖到下次交互帧。M1-103 fix②：带 dirty（本片已建块换算 doc 区间）——
        // 恢复帧不再清队列（fix③）后，本片染色只靠这里刷进 store 窗；无 dirty 的
        // commit 不重建窗，排空到位的端块也保持裸面（红测 colored:false 症状腿）。
        this.commit(preMerge, {
          dirty: committedRanges.map((r) => ({
            from: queue.parse.blocks[r.from]!.from,
            to: queue.parse.blocks[r.to - 1]!.to,
          })),
        })
        this.view.dispatch({
          effects: loadSliceChunk.of({
            specs: flat.specs,
            deltas: flat.deltas,
            ranges,
            // M1-103 fix①：本片已建块序区间，field 并入时从 pendingBlocks 减掉。
            blockRange: committedRanges,
            doc: queue.doc,
            parse: queue.parse,
          }),
        })
        if (done) {
          for (const key of cache.keys()) if (!queue.live.has(key)) cache.delete(key)
          sliceHost.queue = null
          return
        }
        // M1-121 面1 续（L2-B 回归）：预算中途截断（`built>0` 但 `range.to` 未建完）
        // 不依赖「下一个 update」来续推——旧实现只有 `built===0` 的 starved 补帧与
        // 下个事务的 `scheduleDrain`，静置无新 update 就永久停摆（红跑：逐屏 952/958
        // 屏露源码、触底静置仍剩 2 块）。自续不绕开视口门：下一帧仍经 `nextSliceRange`
        // 取段，视口已追平即返回 null → `built===0` → starved 只补一帧即停，窗外块
        // 留队等滚动，因此不会把全篇排完（G1/L4 语义不变）。
        this.scheduleDrain()
      }

      /** 守则①：视口内的未建块插队（先看到的先彩），否则按文档序推进。 */
      private nextSliceRange(queue: SliceQueue): { from: number; to: number } | null {
        const blocks = queue.parse.blocks
        const visible = this.view.visibleRanges
        for (let i = 0; i < queue.remaining.length; i++) {
          const range = queue.remaining[i]!
          let hitFrom = -1
          let hitTo = -1
          for (const vis of visible) {
            for (let j = range.from; j < range.to; j++) {
              const block = blocks[j]!
              if (block.from < vis.to && block.to > vis.from) {
                if (hitFrom < 0) hitFrom = j
                hitTo = j + 1
              }
            }
            if (hitFrom >= 0) break
          }
          if (hitFrom < 0) continue
          queue.remaining.splice(i, 1)
          // 段外余量退回队列（文档序推进仍会吃到）。
          if (hitTo < range.to) queue.remaining.push({ from: hitTo, to: range.to })
          if (range.from < hitFrom) queue.remaining.push({ from: range.from, to: hitFrom })
          return { from: hitFrom, to: hitTo }
        }
        // M1-121 面1（视口请求驱动）：无视口相交段 → 本帧不建。旧回退「取最靠前
        // 剩余段」＝rAF 泵全尾排空——5000 块档装载后数十帧把全篇建完（红跑 G1
        // k≈83 的主源），且 jsdom 类无滚动环境里视口外的构建纯属白烧。视口外的
        // remaining 保留在队列（不弃不冻结）：滚动帧 commit 尾 `syncViewportSnapshot`
        // 落定新视口 → update → `scheduleDrain` 重新调度 → 本函数交出新交叠段
        // （滚入逐屏建＝L2 全篇穿越协议的驱动链）。队列在「视口外等待」期间驻留
        // （scheduled=false、无自旋：drainStep 的 starved 补帧只补一帧即停），持有
        // docString/parse 到排空完成或文档变更——5000 块档 ≈0.5MB 字符串驻留，换
        // 视口外零构建，代价可接受。
        return null
      }

      constructor(view: EditorView) {
        super(view, options)
        // 装载帧切片的队列在 field.create（EditorState.create）里注册——构造在
        // create 之后，这里补第一次调度，否则队列要等首个事务才开始排空。
        this.scheduleDrain()
      }
    },
    {
      decorations: (instance) => instance.decorations,
      // provide 拿到的是 ViewPlugin 包装，值要从 `view.plugin()` 取。
      provide: (plugin) =>
        EditorView.atomicRanges.of((view) => view.plugin(plugin)?.atomic ?? RangeSet.empty),
    },
  )

  const links = EditorView.domEventHandlers({
    mousedown(event) {
      if (!event.ctrlKey || !options.openLink) return false
      const target = event.target
      if (!(target instanceof HTMLElement)) return false
      const element = target.closest('[data-href]')
      const href = element?.getAttribute('data-href')
      if (!href) return false
      event.preventDefault()
      options.openLink(href)
      return true
    },
  })

  // 图片 Ctrl+单击＝「打开图片」（M1-61，Chief 拍板 2026-11-16）：与右键菜单同一条
  // openPath 通道（options.openImage 由装配注入 menuHost.openPath），不是 openExternal
  // ——本地路径会被 open-url 白名单拒。命中面两条腿一个约定，值都是 raw markdown src：
  // widget tile root 的 `data-md-src`（Widgets 戳 1de505c）与降级 alt mark 的 `data-src`
  // （decorations.ts:1996）。alt 腿带 editor-core 自产类名限定：sanitizer 两套 profile
  // 都 ALLOW_DATA_ATTR:false 关死了外来 data-*，但本仓将来若有人拿 `data-src` 做
  // lazy-load 惯用法，类名限定让它静默撞不进分派链（票面方案 A 条款 2）。
  // tile 腿的事件要先进放行面（widget-adapter ignoreEvent ctrl 分支，随 ADR-0013
  // M1-60 修订节落码，票面验收第 1 条）；`[data-href]` 链接分支（links）现状一字不改。
  const imageOpen = EditorView.domEventHandlers({
    mousedown(event, view) {
      const target = event.target
      if (!(target instanceof HTMLElement)) return false
      const element = target.closest('[data-md-src], .cm-md-image-alt[data-src]')
      if (!element) return false
      if (!event.ctrlKey) return false // plain click 维持现状（tile「有意吞」／alt 默认光标）
      if (view.composing) return false // M1-55 同款 composing 门：组合中整事件交回原链
      const src = element.getAttribute('data-md-src') ?? element.getAttribute('data-src')
      if (options.openImage && src) {
        event.preventDefault()
        options.openImage(src)
        return true
      }
      // 放行配对义务（票面方案 A 条款 5）：tile 腿事件是放行面放进来的，未注入/空 src
      // 也要 return true 截停——放行前事件被 ignoreEvent 整链吞、光标不动，若这里
      // return false 会落回 CM6 内建 widget 边界落点＝放行面自己引入行为变化。alt 腿
      // 不经放行面，未注入时照 openLink 先例 return false 走默认（不注入行为不变）。
      return element.hasAttribute('data-md-src')
    },
  })

  // 标记点击：任务框写回源码（M0-22），其余标记把光标放到标记区间终点（M0-18），
  // 该块变活动、源码露出。两类都在同一个容器级委托里，避免 widget 自己挂监听。
  // M1-128：区间一律点击时动态解析（`markerRangeAt`），不读 DOM 缓存坐标。
  const markers = EditorView.domEventHandlers({
    mousedown(event, view) {
      const target = event.target
      if (!(target instanceof HTMLElement)) return false
      const element = target.closest('[data-md-marker-kind]')
      if (!(element instanceof HTMLElement)) return false
      event.preventDefault()
      if (element.dataset.mdMarkerKind === 'footnote') {
        const range = markerRangeAt(view, element)
        if (!range) return false
        const ref = parseDocument(view.state.doc.toString()).footnotes.refs.find(
          (item) => item.from === range.from && item.to === range.to,
        )
        // 缺失定义：没有可跳的目标，退回「把光标放到源码末尾」，源码照旧可见。
        if (!ref || !jumpToFootnoteDefinition(view, ref.label)) {
          view.dispatch({ selection: { anchor: range.to } })
        }
        return true
      }
      if (element.dataset.mdMarkerKind === 'task') {
        const range = markerRangeAt(view, element)
        if (!range) return false
        return toggleTaskRange(view, range.from, range.to)
      }
      const range = markerRangeAt(view, element)
      if (!range) return false
      view.dispatch({ selection: { anchor: range.to } })
      return true
    },
  })

  // 文末脚注区的点击（M0-26）：`li` 跳定义、返回箭头跳引用。
  const footnoteNav = EditorView.domEventHandlers({
    mousedown(event, view) {
      const target = event.target
      if (!(target instanceof HTMLElement)) return false
      const back = target.closest('[data-md-footnote-back]')
      if (back instanceof HTMLElement) {
        const label = back.dataset.mdFootnoteBack
        if (!label) return false
        event.preventDefault()
        jumpToFootnoteReference(view, label)
        return true
      }
      const item = target.closest('[data-md-footnote-label]')
      if (item instanceof HTMLElement) {
        const label = item.dataset.mdFootnoteLabel
        if (!label) return false
        event.preventDefault()
        jumpToFootnoteDefinition(view, label)
        return true
      }
      return false
    },
  })

  // 目录块点击（M0-24）：点项 → 光标到该标题行首（该块随即变活动、源码露出）；
  // 点空态/空白区 → 光标到 `[TOC]` 源码行首，同样把 widget 撤掉。
  // 都是选区移动 + 滚动，不改文档、不进 undo、不改 hash、不开窗口。
  const tocNav = EditorView.domEventHandlers({
    mousedown(event, view) {
      const target = event.target
      if (!(target instanceof HTMLElement)) return false
      const nav = target.closest('[data-md-toc]')
      if (!(nav instanceof HTMLElement)) return false
      event.preventDefault()
      const link = target.closest('[data-md-heading-from]')
      const raw =
        link instanceof HTMLElement ? link.dataset.mdHeadingFrom : nav.dataset.mdTocSource
      const pos = Number(raw)
      if (!Number.isFinite(pos)) return false
      const anchor = Math.max(0, Math.min(pos, view.state.doc.length))
      view.dispatch({
        selection: { anchor },
        effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
      })
      return true
    },
  })

  // 块级 widget 单击进源码（M1-55 / ADR-0013 修订笔＋回填笔）：adapter 只在「实例
  // 吞咽（findAction==null）＋块级＋新表 kind」时放行 mousedown，本 handler 接住后把
  // 光标落进块源码内容首行（回填 4），块随即变活动、整块露源码（M0-17）。
  // 映射键 = M1-3 戳（data-md-widget=kind ＋ data-md-widget-block）→ posAtDOM 反查
  // field specs 的同 kind 块区间——与建 tile 同一份数据，不二次解析（票面 seam 2）。
  // 失败面：戳在而块区间查不到（戳↔spec 失步）或 posAtDOM 异常 → return true 吞链
  // 不动，不回退块边界（票面 seam 3「点了跳一下」禁令）。
  const blockSourceEdit = EditorView.domEventHandlers({
    mousedown(event, view) {
      // IME 组合态（ADR-0013 决议 5 条款：放行路径不得打断组合）整事件交回既有
      // 链路，置于一切判定之前。裁 return false 不裁 return true（Chief 修笔
      // 2026-11-16）：return true 也会经 CM6 触发 preventDefault，等于换个位置
      // 打断组合；return false 才是「CM6 composition 处理照内建」的字面。
      if (view.composing) return false
      // 单击语义（票面键鼠四语义）：仅左键单击映射；多击／修饰键（M1-37 ctrl 加选、
      // shift 扩选）一律交内建（条款字面；改前这几类是被吞的，此处为放行，非现状保持）。
      if (event.button !== 0 || event.detail !== 1) return false
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false
      const target = event.target
      if (!(target instanceof HTMLElement)) return false
      // 交互元素目标不接（回填 2）：findAction 非空照旧走既有通道。
      if (target.closest('[data-md-action]')) return false
      const tile = target.closest('[data-md-widget-block]')
      if (!(tile instanceof HTMLElement)) return false
      const kind = tile.getAttribute('data-md-widget')
      if (!kind || !isSourceEditKind(kind)) return false
      const fieldState = view.state.field(field, false)
      if (!fieldState) return false
      let spec: DecorationSpec | undefined
      try {
        const pos = view.posAtDOM(tile)
        // A1：specs 是 base 锚定，点击命中按解析位判（from + delta），命中后给下游
        // 绝对位 spec（稀有路径——每次点击至多一次，物化可忽略）。
        const specs = fieldState.specs
        const deltas = fieldState.deltas
        for (let index = 0; index < specs.length; index += 1) {
          const item = specs[index]!
          if (item.type !== 'widget' || !item.block || item.kind !== kind) continue
          const d = deltas[index]!
          if (item.from + d <= pos && pos <= item.to + d) {
            spec = { ...item, from: item.from + d, to: item.to + d }
            break
          }
        }
      } catch {
        return true
      }
      if (!spec || spec.type !== 'widget') return true
      const start = blockContentStartOf(view.state.doc, spec.kind, spec.from, spec.to)
      event.preventDefault()
      view.dispatch({ selection: { anchor: start, head: start } })
      view.focus()
      return true
    },
  })

  // `Ctrl+Enter` 切换任务框（M0-22）：不进命令注册表——那 14 条是「对选区施加格式」
  // 的命令，勾选是行级状态切换，键位口径仍按 M0-12 的 Windows-only `Ctrl-`。
  //
  // 必须 `Prec.highest`：外壳在预览扩展之前注册 `defaultKeymap`，其中的
  // `Mod-Enter`（= `insertBlankLine`）会先命中，裸 `keymap.of` 抢不过——
  // 症状是按下后插了个空行、勾选没变（QA 真实应用实测）。
  // `shortcuts.ts` 的 Enter 用同一个办法，先例一致。
  const taskKeys = Prec.highest(keymap.of([{ key: 'Ctrl-Enter', run: toggleTaskAtCursor }]))

  // Tab / Shift+Tab 的表格换格与代码块缩进（M0-2）。放在预览扩展里，
  // 外壳只要挂了预览就有编辑手感；要自己排键位也可以直接用 `editingKeymap()`。
  //
  // 顺序有意义：`editingKeymap()` 必须在 `shortcuts()` 之前，否则列表缩进的 Tab
  // 会抢走表格换格与代码块缩进（M0-12）。
  return [
    field,
    plugin,
    codeLangExtension({
      widgets: options.widgets,
      // M1-45：胶囊消费 field 的增量块序列——refresh 不再每键全量 parseDocument。
      blocksOf: (state) => state.field(field, false)?.parse.blocks ?? null,
      // M1-58 并入（Lead 令 2026-11-16）：胶囊 anchor 切片消费 field 缓存串——
      // refresh 不再每键 `doc.toString()` 全篇物化（578k 档每键 1 次的票外残留）。
      docStringOf: (state) => state.field(field, false)?.docString,
    }),
    taskCaseField,
    markers,
    footnoteNav,
    tocNav,
    taskKeys,
    links,
    // 图片 Ctrl+单击（M1-61）：排在 links 之后——图片嵌在链接里时链接优先命中，
    // 与右键菜单「链接 > 图片」的档序一致。
    imageOpen,
    // 右键菜单（M1-1）：不注入 host 就什么都不挂，浏览器原生菜单原样保留。
    ...(options.contextMenuHost ? [contextMenuExtension({ host: options.contextMenuHost })] : []),
    editingKeymap(),
    shortcuts(),
    // 表格下输入侧自动补空行（M1-10）：transactionFilter，非命中路径零开销穿过。
    tableBlankLine(),
    // 块级 widget 单击进源码（M1-55）：mousedown 映射，放行面在 widget-adapter 新表；
    // 排在 tableMouseSelection 之前，table tile 在此先行 return false（kind 不在新表），
    // 表格窄接管不受影响。
    blockSourceEdit,
    // 表格 cell 鼠标选区（M1-27 / ADR-0013 决议 4）：窄接管——只接「起手落在渲染态表格
    // cell 内」的手势，其余一律返回 null 交内建，非表格处的点/拖/击语义一个字不改。
    tableMouseSelection(),
    // 格内编辑态 field（M1-259 B① 真机漏网第二层根因）：编辑态 field 必须挂进
    // 真装配——此前只在 table-edit.test.ts 的装置里挂了，preview.ts 只在装饰构建处
    // 读取（state.field 对未注册 field 返回 undefined），dispatch 的 setTableEdit
    // effect 全程无人消费，真机点格永远进不了编辑态（jsdom 单测装置显式注册，
    // 掩盖了漏挂）。
    // M1-268②（#W382）：field 随装配实例走——实例与 slot 注册同挂本 compartment，
    // 重配整体换新、值不跨重配存活；读取面统一走 resolveTableEditField（含 fallback
    // 单例，供显式挂载装置与裸 state）。模式切换同拍终结的显式预清在重配出生点
    // （app 侧模式切换笔，见 m1-267①），不再依赖装配内的微任务终结插件。
    ...tableEditFieldWithSlot(),
    // 块外收尾守卫（M1-259 B④）：编辑态下「表格 tile 外」的 mousedown 先写回退
    // 态（capture 阶段）；tile 内点击（含换格）交回手势链。无编辑态零开销穿过。
    tableCellEditGuard(),
    // B1（M1-268 残留触发面，#W396 批B）：source→hybrid 切回后光标在表内且无编辑态
    // → 恢复原格编辑态，整表不驻留源码真空态。两种 mode 都挂（facet/信号 field 要
    // 跨装配记 mode 流转；source 侧 plugin create 零开销早退）；块序列复用增量解析。
    modeSwitchRestore({
      mode: options.mode ?? 'hybrid',
      blocksOf: (state) => state.field(field, false)?.parse.blocks ?? null,
    }),
    // m1-266 跳页守卫（编辑器层，不动内核／不改全局滚动）：表格内指针选区事务附加
    // 一枚 scrollIntoView，压掉 CM6 measure 循环的锚块滚动补偿吃到 heightMap 假差
    // 那一下。块序列复用 field 的增量解析（`blocksOf` hook），零重复解析。
    // source 装配不挂：无渲染态 tile，无此幻影（本版装配口径）。
    ...((options.mode ?? 'hybrid') !== 'source'
      ? [
          tableScrollGuard({
            blocksOf: (state) => state.field(field, false)?.parse.blocks ?? null,
          }),
        ]
      : []),
    // 视口空白点击兜底（M1-181）：压掉 content min-height 后短文档下方空白点击不再
    // 经过 contentDOM 挂点，这里在 scrollDOM 上接住并聚焦。只接 primary button、
    // 无 modifier、target 在 content 外的 pointerdown（边界见 blank-click.ts 头注）。
    blankClickFocus(),
  ]
}

/**
 * field 值（M0-34 ④）：base 锚定平面流（A1）+ 块级 DecorationSet + 增量解析状态。
 * 行内 plugin 复用同一份 specs/deltas；绝对位由消费端按 deltas 解析。
 */
interface PreviewFieldState {
  /** 全量 spec（base 锚定引用，按解析 `from` 全局有序）。 */
  readonly specs: readonly DecorationSpec[]
  /**
   * A1（M1-89）：与 specs 平行的平移量——`specs[i]` 的绝对位 = `specs[i].from +
   * deltas[i]`。缓存命中帧specs 引用跨帧稳定、deltas 逐帧重算（块整体位移只动数字）。
   */
  readonly deltas: Int32Array
  readonly decorations: DecorationSet
  readonly parse: IncrementalParse
  /**
   * M1-58 ①：本帧全篇 doc 串。create 帧物化一次；键入帧由上一帧串 + 变更集拼接
   * （`applyDocString`），field/plugin 各消费点共享同一份——每键物化 3 次 → ≤1 次。
   * 不变式：恒等于本帧 `state.doc.toString()`（长度守卫失效时回退物化，宁多勿错）。
   */
  readonly docString: string
  /**
   * M1-103 fix①：排空在途的未建块区间（块序，索引＝`parse.blocks` 全文档序；
   * 升序、不相交）。切片装载帧＝未排空尾部；drainRebase/恢复帧＝drainAware 交还
   * 的 pending；chunk 并入帧＝旧值减去本片已建区间（`subtractBlockRanges`）；非
   * 切片路径恒 `[]`。消费面＝ensureVisibleSyntax（经 `pendingBlocksOf` 钩子）：
   * 在途块不进重门（不是 stale）。与本队列 `queue.remaining` 恒为独立副本
   * （drainStep 会原地增删 remaining，field 值是帧快照）。
   */
  readonly pendingBlocks: readonly { readonly from: number; readonly to: number }[]
}

/**
 * block 装饰只能由 StateField 提供（CM6 限制：`Block decorations may not be specified via plugins`）。
 * 只出 `block: true` 且整行覆盖的 widget；其余装饰归 ViewPlugin。specs 走块级缓存
 * （M0-34 ③，`buildDecorationsCached`），返回值同时携带整篇 spec 供行内 plugin 复用；
 * 解析走增量（M0-34 ④）：`prev` 是上一帧的 `IncrementalParse`，`changed` 是本次事务的
 * 变更区间——纯光标帧 `prev.doc === doc` 整份复用，首次 create 传 `null` 全量。
 */
// —— M1-103 甲案：装载帧构建切片（slice-only，parse 不切）——————————————————

/** 启用阈值（块数，QA 三跑＋Chief 预算令）：预测装载 <600 块不切片（120 块≈12ms
 * 全量本来就快），≥600 块装载帧只建头部子片、余块排空逐帧并入。 */
const SLICE_MIN_BLOCKS = 600
/** 排空每帧构建侧墙钟预算（ms，Chief 预算令：每帧 ≤8ms、装载窗内无 >16ms 构建长任务）。 */
const SLICE_FRAME_BUDGET_MS = 8
/** 单个子片最大块数：预算循环粒度上限（超预算误差 ≤ 一个子片 ≈ 2ms @0.0087ms/块）。 */
const SLICE_STEP_BLOCKS = 256
/**
 * 装载帧首建窗半径（块数，M1-121 面1）：≥600 档装载帧首建集＝光标所在块
 * ±SLICE_CURSOR_MARGIN_BLOCKS（≈9 块），其余块交排空队列按视口请求逐帧建。
 * 视口快照在 field.create 帧恒无效（`syncViewportSnapshot` 在 commit 尾才写、
 * 新 doc 的 `docLength` 对不上任何残留快照），真视口交叠窗在装载帧不可得——
 * 以 `selection.main.head` 为锚是装载帧唯一稳定锚点：jsdom mount 光标 0＝文首
 * 窗；真机打开文档光标恢复到上次位置，首建窗直接覆盖用户视线处。窗余块与视口
 * 差额由排空帧补齐（commit 尾快照落定后 `nextSliceRange` 视口交叠驱动，1–2 帧
 * 内视口齐），行为对齐「先看到的先彩」守则①。
 */
const SLICE_CURSOR_MARGIN_BLOCKS = 8

/** 排空片效果载荷：本片 flat 增量＋块级装饰区间＋身份带（守则②）。 */
interface LoadSliceChunk {
  specs: readonly DecorationSpec[]
  deltas: Int32Array
  ranges: Range<Decoration>[]
  /**
   * M1-103 fix①：本片已建块序区间（升序不相交，drainStep 相邻合并）——field 并入
   * 时从 `pendingBlocks` 减掉（`subtractBlockRanges`），在途面保持帧真相。
   */
  blockRange: { from: number; to: number }[]
  /** 身份带：doc 对象＋parse 引用，对不上即弃片（fail-closed，旧片不写新文档）。 */
  doc: Text
  parse: IncrementalParse
}

/** 甲案排空片效果：零变更事务并入 field 值（守则③：不进 history）。 */
const loadSliceChunk = StateEffect.define<LoadSliceChunk>()

/** 块序区间追加（相邻合并）：drainStep 逐段收集已建区间用。升序不相交不变量由
 * 调用方保持（nextSliceRange 按队列序消费，部分建成段退回后即 break）。 */
function pushBuiltRange(ranges: { from: number; to: number }[], from: number, to: number): void {
  const last = ranges[ranges.length - 1]
  if (last != null && last.to === from) last.to = to
  else ranges.push({ from, to })
}

/**
 * 块序区间规范化（升序＋相邻/重叠合并）：drainStep 内建段顺序受视口插队影响不
 * 保证升序（尾段先建、头部段后建），而 `subtractBlockRanges` 的两指针归并以
 * 「两侧升序不相交」为前提。提交前统一过这里（M1-103 实证：乱序喂入曾使减法
 * 第一段 while 漏推进指针死循环——4GB 堆表现为 OOM、8GB 堆冲到 V8 数组容量
 * 上限抛 Invalid array length，同一病灶两种死法）。单帧段数是个位数，开销可忽略。
 */
function normalizeBlockRanges(
  ranges: readonly { readonly from: number; readonly to: number }[],
): { from: number; to: number }[] {
  if (ranges.length <= 1) return ranges.map((range) => ({ ...range }))
  const sorted = ranges.slice().sort((a, b) => a.from - b.from || a.to - b.to)
  const out: { from: number; to: number }[] = []
  for (const range of sorted) {
    const last = out[out.length - 1]
    if (last != null && range.from <= last.to) {
      if (range.to > last.to) last.to = range.to
    } else {
      out.push({ from: range.from, to: range.to })
    }
  }
  return out
}

/**
 * 块序二分查询（M1-103 fix①）：`blockIndex` 是否落在 `pending` 某区间内。
 * `pending` 为 null（回退路径/无 field）或空 ⇒ 恒 false。O(log P)，ensure 循环内
 * 每块一次。
 */
function blockPendingAt(
  pending: readonly { readonly from: number; readonly to: number }[] | null | undefined,
  blockIndex: number,
): boolean {
  if (pending == null || pending.length === 0) return false
  let lo = 0
  let hi = pending.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const range = pending[mid]!
    if (blockIndex < range.from) hi = mid - 1
    else if (blockIndex >= range.to) lo = mid + 1
    else return true
  }
  return false
}

/**
 * 块序区间减法（M1-103 fix①）：从 `pending` 里去掉 `built` 覆盖的段，产新数组
 * （field 值是不可变帧快照，两侧都不原地改）。`built` 升序不相交（提交前过
 * `normalizeBlockRanges`）；`pending` 升序不相交（field 不变量）。实现：逐 pending
 * 区间走 built 游标——右剩余必须继续接受后续 cut 检验（两个相邻 cut 各咬一口是
 * 常态形状：{0,4} 减 {0,1} 的右剩余 {1,4} 与下一 cut {2,6} 相交；首版「右剩余
 * 直接收下并 break」的前提不成立，随机对照 20000 例抓出 82 例错）。P×B 都是
 * 几十量级，O(P×B) 开销可忽略。
 */
function subtractBlockRanges(
  pending: readonly { readonly from: number; readonly to: number }[],
  built: readonly { readonly from: number; readonly to: number }[],
): { from: number; to: number }[] {
  if (pending.length === 0) return []
  if (built.length === 0) return pending.map((range) => ({ ...range }))
  const out: { from: number; to: number }[] = []
  for (const range of pending) {
    let from = range.from
    for (const cut of built) {
      if (cut.to <= from) continue // cut 整段在剩余左侧
      if (cut.from >= range.to) break // cut 及其后整段在剩余右侧（built 升序）
      if (cut.from > from) out.push({ from, to: cut.from })
      from = cut.to
      if (from >= range.to) break
    }
    if (from < range.to) out.push({ from, to: range.to })
  }
  return out
}

/**
 * 一个排空序列的共享态（extension 闭包经 `sliceHost` 持有）。`ctx`／`input` 恒由
 * **全量** input 预计算并跨片复用——键与判定的跨块输入（活动/层级/引用发射权/松紧）
 * 不随片收窄（十七②硬约束）；门判谓词闭包读共享门态（调用时取现值），ctx 冻结安全
 * 由 fail-closed 网兜底（投影变更帧弃队列全量重建，投影相等帧陈旧＝正确）。
 */
interface SliceQueue {
  doc: Text
  docString: string
  parse: IncrementalParse
  input: BuildDecorationsInput
  ctx: BlockDecorationContext
  /** 待建块区间（块序索引，from < to）；视口段插队时按段切走。 */
  remaining: { from: number; to: number }[]
  /** field 消费态（跨片累计）：occurrence 到达序编号、live 实例键。 */
  occurrence: Map<string, number>
  live: Set<string>
  scheduled: boolean
  /** M1-116：上一排空帧零进展标记（防 built===0 兜底重调度无限自旋）。 */
  starved: boolean
}

interface SliceHost {
  queue: SliceQueue | null
}

function concatInt32(parts: readonly Int32Array[]): Int32Array {
  if (parts.length === 1) return parts[0]!
  let total = 0
  for (const part of parts) total += part.length
  const out = new Int32Array(total)
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** 甲案子片 flat 合并：specs 顺序拼接（片间按块序，归并输出片内升序）。 */
function concatFlat(pieces: readonly FlatSpecs[]): FlatSpecs {
  if (pieces.length === 1) return pieces[0]!
  const specs: DecorationSpec[] = []
  for (const piece of pieces) for (const spec of piece.specs) specs.push(spec)
  return { specs, deltas: concatInt32(pieces.map((piece) => piece.deltas)) }
}

/**
 * M1-103 fix⑦：排空片并入按解析位归并。上帧 field 流（value）与排空片
 * （chunk.value）各自升序，但片是视口插队排空建的任意位置块——不一定排在
 * 流尾之后（实证：恢复帧 drainAware 流尾已含尾块 spec，其后并入的中部片
 * spec 排到尾块 spec 之后，流在索引 10387 处乱序，尾窗二分滑到流尾切空，
 * 尾块裸 → ensure 判 stale → recover 环）。concat 会破序，必须按
 * `from + delta`（解析位）双指针归并；两条输入升序是前提——value 流是上帧
 * field 值（chunk 归并产物或 drainAware 产物均有序）。等位取 base 先（稳定）；
 * 不去重（片是新排空块的 spec，与流内已有 spec 无重复）。O(n+m)。
 */
function mergeFlatByPos(base: FlatSpecs, piece: FlatSpecs): FlatSpecs {
  const total = base.specs.length + piece.specs.length
  const specs: DecorationSpec[] = new Array(total)
  const deltas = new Int32Array(total)
  let i = 0
  let j = 0
  let k = 0
  while (i < base.specs.length && j < piece.specs.length) {
    const posBase = base.specs[i]!.from + base.deltas[i]!
    const posPiece = piece.specs[j]!.from + piece.deltas[j]!
    if (posBase <= posPiece) {
      specs[k] = base.specs[i]!
      deltas[k] = base.deltas[i]!
      i += 1
    } else {
      specs[k] = piece.specs[j]!
      deltas[k] = piece.deltas[j]!
      j += 1
    }
    k += 1
  }
  while (i < base.specs.length) {
    specs[k] = base.specs[i]!
    deltas[k] = base.deltas[i]!
    i += 1
    k += 1
  }
  while (j < piece.specs.length) {
    specs[k] = piece.specs[j]!
    deltas[k] = piece.deltas[j]!
    j += 1
    k += 1
  }
  return { specs, deltas }
}

/**
 * 装载帧首建窗（M1-121 面1）：以 `selection.main.head` 所在块为锚的块序区间
 * `[anchor−margin, anchor+margin+1)`（截到文档界）。head 落在块间隙（块尾空行）
 * 取「`from ≤ head` 的最后一块」——窗偏向前一块，与视线一致；head 早于首块
 * （文档以空行开头等）锚定块 0。返回 `[from, to)`（恒非空：至少含锚块）。
 */
function loadFirstWindowOf(
  blocks: readonly { readonly from: number }[],
  head: number,
): { from: number; to: number } {
  let lo = 0
  let hi = blocks.length - 1
  let anchor = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (blocks[mid]!.from <= head) {
      anchor = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return {
    from: Math.max(0, anchor - SLICE_CURSOR_MARGIN_BLOCKS),
    to: Math.min(blocks.length, anchor + SLICE_CURSOR_MARGIN_BLOCKS + 1),
  }
}

/**
 * 甲案预算内构建：从 `fromIndex` 起按 `SLICE_STEP_BLOCKS` 子片依次
 * `buildDecorationsSlice`，墙钟超 `budgetMs` 即停。返回已建块数（≤ toIndex）；
 * `pieces` 逐子片收集 flat、`blockOut` 逐子片续写（各子片块序衔接，消费方一次消费）。
 * 文档级流（引用/脚注定义行）按 decorations.ts 契约整篇只发射一次（`:3189`）：
 * `emitDocStreams` 只对本帧首个落地子片为真（`at === fromIndex`），其余子片传
 * false——文档级流按整篇扫描发射，逐子片透传 true 会把同一份 def spec 按本帧
 * 落地子片数重复发射 k 份（M1-119）。修法只门发射、不门构建进度。
 */
function sliceBuildBounded(
  pieces: FlatSpecs[],
  queue: SliceQueue,
  blockCache: DecorationBlockCache,
  blockOut: DecorationSpec[],
  fromIndex: number,
  toIndex: number,
  emitDocStreams: boolean,
  budgetMs: number,
): number {
  const start = performance.now()
  let at = fromIndex
  while (at < toIndex) {
    const stepTo = Math.min(toIndex, at + SLICE_STEP_BLOCKS)
    pieces.push(
      buildDecorationsSlice(
        queue.input,
        blockCache,
        blockOut,
        queue.ctx,
        at,
        stepTo,
        emitDocStreams && at === fromIndex,
      ),
    )
    at = stepTo
    if (performance.now() - start >= budgetMs) break
  }
  return at
}

/**
 * field 消费循环（M1-103 甲案抽出，行为逐位不变）：blockOut 三类块级 spec →
 * Decoration 区间。`occurrence`/`live` 由调用方持有（切片路径跨片累计，全量路径
 * 帧内新建）；实例缓存 `cache` 共享（键＝kind:nth:source，跨片到达序可能与全量
 * 构建的文档序编号不同，但键集合与 DOM 终态一致，golden 按 kind/source/range 比对）。
 * 返回区间片内有序（blockOut 收集序＝归并输出序＝升序）。
 */
function consumeBlockSpecs(
  doc: string,
  parse: IncrementalParse,
  options: PreviewOptions,
  env: WidgetEnv,
  cache: Map<string, MarkdownWidget>,
  occurrence: Map<string, number>,
  live: Set<string>,
  blockSpecs: readonly DecorationSpec[],
): ReturnType<Decoration['range']>[] {
  const ranges: ReturnType<Decoration['range']>[] = []
  for (const spec of blockSpecs) {
    // 整块隐藏（M0-19 front matter）：跨行 replace 只能从这里出，插件侧会抛
    // `Decorations that replace line breaks may not be specified via plugins`。
    if (spec.type === 'blockHide') {
      const from = lineStartAt(doc, spec.from)
      const to = lineEndAt(doc, spec.to)
      if (to > from) ranges.push(Decoration.replace({ block: true }).range(from, to))
      continue
    }
    // `[TOC]` 目录块（M0-24）：整行换成 `<nav class="md-toc">`。`spec.from/to` 已在
    // `decorations.ts` 扩到整行，这里再兜一道行边界判据：跨行 replace 只许从这里出。
    if (spec.type === 'toc') {
      if (spec.to <= spec.from) continue
      if (!isLineStart(doc, spec.from) || !isLineEnd(doc, spec.to)) continue
      ranges.push(
        Decoration.replace({
          widget: new TocWidget(spec.items, spec.from),
          block: true,
        }).range(spec.from, spec.to),
      )
      continue
    }
    if (spec.type !== 'widget' || !spec.block) continue
    if (!isLineStart(doc, spec.from) || !isLineEnd(doc, spec.to)) continue
    // 实例键去位置化（ADR 十六⑥）：同文第 N 次出现做去歧义，位移不换键、实例不重建。
    // 格内编辑态（M1-259 B①）入键：编辑态与非编辑态、不同目标格都是不同实例——
    // 编辑面挂在 tile DOM 上，缓存复用会让 A 块的编辑面出现在 B 块（或退态不卸）。
    const editKey = spec.tableEdit ? `@${spec.tableEdit.row}:${spec.tableEdit.col}` : ''
    const occurrenceKey = `${spec.kind}\u0000${spec.source}\u0000${editKey}`
    const nth = occurrence.get(occurrenceKey) ?? 0
    occurrence.set(occurrenceKey, nth + 1)
    const key = `${spec.kind}:${nth}:${spec.source}${editKey}`
    live.add(key)
    let widget = cache.get(key)
    if (
      !widget ||
      widget.isDisposed ||
      // M1-125（ADR-0017）：specs 主题无关，theme 帧缓存照常命中（零重物化）；
      // 真正持 env 的是 widget 实例——env 换代（theme/themeId 变）即按 miss 重
      // 建，Decoration 替换后 CM6 eq 判 false → DOM 重画新色（与 MarkdownWidget.eq
      // 的 env 契约同源）。themeId 变化即便 theme 相同也要换（主题变量集不同）。
      // ADR ②字面为「blockCache 判等加 themeId」；判等放实例复用点语义等价且更
      // 窄（specs 层不破缓存），冲突裁决见群报（ADR §74：实现与 ADR 冲突先改 ADR）。
      widget.env.theme !== env.theme ||
      widget.env.themeId !== env.themeId
    ) {
      widget =
        widgetFor(
          options.widgets,
          {
            kind: spec.kind,
            from: spec.from,
            to: spec.to,
            block: true,
            source: spec.source,
            node: widgetNode(spec, {
              links: parse.links,
              footnotes: assembleFootnoteDefs(doc, parse.footnotes),
            }),
            tableEdit: spec.tableEdit ?? null,
          },
          env,
        ) ?? undefined
      if (!widget) continue
      cache.set(key, widget)
    }
    ranges.push(Decoration.replace({ widget, block: true }).range(spec.from, spec.to))
  }
  return ranges
}

/**
 * M1-103 阶段计时包层（零行为改动）：`fieldUpdate`＝field 重算总时长（Chief 阶段表
 * 第 7 项；field.create 与 update 重算共用 blockFieldOfInner 这一个函数体），同时
 * `phaseFrameBegin` 开「事务应用→首帧」跨段（阶段表第 8 项）。并片快路与整帧复用
 * 快路不经此函数（近零成本，票尾注明）。
 */
function blockFieldOf(
  state: EditorState,
  options: PreviewOptions,
  env: WidgetEnv,
  cache: Map<string, MarkdownWidget>,
  blockCache: DecorationBlockCache,
  prev: IncrementalParse | null,
  changed?: ChangedRange[],
  docString?: string,
  footnoteMemo?: FootnoteMemo,
  sliceHost?: SliceHost,
  drainRebase?: boolean,
  /** M1-103 fix③：恢复帧（syntaxRecover）——与 drainRebase 同走 drainAware，队列保留。 */
  recovery?: boolean,
): PreviewFieldState {
  phaseFrameBegin()
  const tField = phaseBegin('fieldUpdate')
  const result = blockFieldOfInner(
    state,
    options,
    env,
    cache,
    blockCache,
    prev,
    changed,
    docString,
    footnoteMemo,
    sliceHost,
    drainRebase,
    recovery,
  )
  phaseEnd('fieldUpdate', tField)
  return result
}

function blockFieldOfInner(
  state: EditorState,
  options: PreviewOptions,
  env: WidgetEnv,
  cache: Map<string, MarkdownWidget>,
  blockCache: DecorationBlockCache,
  prev: IncrementalParse | null,
  changed?: ChangedRange[],
  docString?: string,
  footnoteMemo?: FootnoteMemo,
  sliceHost?: SliceHost,
  drainRebase?: boolean,
  /** M1-103 fix③：恢复帧（syntaxRecover）——与 drainRebase 同走 drainAware，队列保留。 */
  recovery?: boolean,
): PreviewFieldState {
  // M1-58 ①：调用方传入「上一帧缓存串 + 变更集」拼出的新串（O(变更段)），跳过全篇
  // 物化；长度守卫不过（串与变更集不同源的理论外帧）回退 `toString`——正确性不省。
  // M1-103 阶段计时第 1 项：toString 物化腿单独计时（拼串腿 applyDocString 不计）。
  let doc: string
  if (docString && docString.length === state.doc.length) {
    doc = docString
  } else {
    const tDoc = phaseBegin('docMaterialize')
    doc = state.doc.toString()
    phaseEnd('docMaterialize', tDoc)
  }
  // M1-103 阶段计时第 2 项：parseDocumentIncremental。
  const tParse = phaseBegin('parseIncremental')
  const parse = parseDocumentIncremental(prev, doc, changed)
  phaseEnd('parseIncremental', tParse)
  // M1-58 ②：field 只消费三类块级 spec（blockHide/toc/块级 widget），由归并唯一逐项
  // 汇点顺路分流（buildDecorationsCached 第三参），本帧循环 O(全部 spec) → O(field 相关)。
  // specs 仍取全量：PreviewFieldState.specs 的消费方（specsOfState/点击映射）要看完整
  // 列表，语义不变；blockOut 收集序＝归并输出序＝原全量循环遍历序，去重计数逐位一致。
  // A1：返回值是 base 锚定平面流——specs 引用（缓存条目原样）＋平移量 deltas；
  // blockOut 已在收集点解析为绝对位，下面的 field 消费循环不用动。
  const blockSpecs: DecorationSpec[] = []
  // M1-103 阶段计时第 3 项：buildInput。
  const tInput = phaseBegin('buildInput')
  const input = buildInput(doc, parse, state, options)
  phaseEnd('buildInput', tInput)
  const occurrence = new Map<string, number>()
  const live = new Set<string>()
  let flat: FlatSpecs
  let ranges: ReturnType<Decoration['range']>[]
  // M1-103 fix①：排空在途面（切片路径＝本帧未建尾部；非切片恒空）。返回前从
  // `pending` 拷贝——drainStep 会原地增删 `queue.remaining`，field 值是帧快照。
  let pendingBlocks: { from: number; to: number }[] = []
  if (sliceHost != null && input.mode !== 'source' && parse.blocks.length >= SLICE_MIN_BLOCKS) {
    // —— M1-103 甲案：装载帧切片（parse 照旧全量，本帧只省构建侧）。头部子片在
    // 预算内直建，余块注册进排空队列逐帧并入；文档级流（引用/脚注定义行）与文末
    // 脚注区是文档级块，随头部片发射（整篇一次）。先清残留队列：同一 extension
    // 实例重开文档时，上一文档的排空序列不得跨文档存活（守则②隔离）。
    sliceHost.queue = null
    const queue: SliceQueue = {
      doc: state.doc,
      docString: doc,
      parse,
      input,
      ctx: blockDecorationContext(input),
      remaining: [],
      occurrence,
      live,
      scheduled: false,
      starved: false,
    }
    // drainRebase（排空途中重建，M1-103 甲案）：键入/光标帧的整值替换走
    // buildDecorationsDrainAware——邻域照常同步重建（与 <600 全量档逐键计数逐位
    // 对齐），未建尾部交还排空队列，绝不搭乘键入帧（硬约束③）。不 rebase 的
    // 装载帧照旧预算内直建头部＋注册队列逐帧排空。
    let pending: { from: number; to: number }[] = []
    // M1-103 fix③：恢复帧（recovery）与 drainRebase 同走 drainAware——已建块
    // 缓存命中原样保留、真 stale 块同步重建、未建尾部 defer 交还队列（游标单调，
    // 排空进度不清零）。恢复帧 changed 为 undefined（doc 未变），邻域判定全由
    // builtBlocks 驱动。
    if (drainRebase || recovery) {
      // M1-121 面1 续（M1-103 A 腿）：整篇替换（`setText`／`loadMarkdown` 等，新文档侧
      // 变更区间合起来覆盖 [0, len]）走本分支时，`changed` 会让 `inChangedRanges` 判
      // 「全篇都在编辑邻域」→ 全篇同步建（红跑实证 A 腿：120 块档 B=241、1200 块档
      // B=2401，k≈9.3／82.8）。编辑邻域的本义是「本帧光标/人眼所在处」，整篇替换没有
      // 邻域可言：首建集与装载帧同一语义＝光标邻域窗 `loadFirstWindowOf`
      // （±SLICE_CURSOR_MARGIN_BLOCKS 块），窗外块连键都不拼、交还排空队列，由既有
      // M1-99 视口门（`nextSliceRange` 无交叠不建）滚入补建。只对整篇替换收窗：普通
      // 键入/粘贴的 changed 本就小，原样透传（多光标/程序化编辑点仍在窗外时照走同步
      // 重建，语义不变）；恢复帧 changed 为 undefined，不收窗。
      const tBuild = phaseBegin('decorateBuild')
      const changedNewSpan = changed?.reduce((n, r) => n + (r.toB - r.fromB), 0) ?? 0
      const wholeDocReplace =
        changed != null && parse.blocks.length > 0 && changedNewSpan >= state.doc.length
      let neighbourhood: readonly ChangedRange[] | undefined = changed
      if (wholeDocReplace) {
        const win = loadFirstWindowOf(parse.blocks, state.selection.main.head)
        neighbourhood = [
          {
            fromA: 0,
            toA: 0,
            fromB: parse.blocks[win.from]!.from,
            toB: parse.blocks[win.to - 1]!.to,
          },
        ]
      }
      const rebased = buildDecorationsDrainAware(
        input,
        blockCache,
        blockSpecs,
        queue.ctx,
        neighbourhood,
      )
      phaseEnd('decorateBuild', tBuild)
      flat = rebased.flat
      pending = rebased.pending
    } else {
      const pieces: FlatSpecs[] = []
      // M1-103 阶段计时第 4 项：装饰构建（装载帧切片分支，含 concatFlat 归并）。
      // M1-121 面1：首建集＝光标邻域窗（loadFirstWindowOf，±8 块）——旧实现从块 0
      // 起预算内连建（模块热态 8ms 连排 4×256＝1024 块，红跑实测），窗外汇入 rAF
      // 泵全尾排空；面1 后窗外汇入排空队列、由视口请求驱动（nextSliceRange 无交叠
      // 不建），构建总量收敛到视口量级（G1 的 B/V 判据同形）。`emitDocStreams`
      // 仍只随首建窗第一子片发射（M1-119 不变量，:sliceBuildBounded 内部门）。
      const tBuild = phaseBegin('decorateBuild')
      const win = loadFirstWindowOf(parse.blocks, state.selection.main.head)
      const built = sliceBuildBounded(
        pieces,
        queue,
        blockCache,
        blockSpecs,
        win.from,
        win.to,
        true,
        SLICE_FRAME_BUDGET_MS,
      )
      flat = concatFlat(pieces)
      phaseEnd('decorateBuild', tBuild)
      // 窗内未建完（极端冷启动预算截断）：余下窗段与窗外全篇一起交排空队列，
      // 段序保持文档序（升序不相交，subtractBlockRanges/normalizeBlockRanges 前提）。
      const rest: { from: number; to: number }[] = []
      if (win.from > 0) rest.push({ from: 0, to: win.from })
      if (built < win.to) rest.push({ from: built, to: win.to })
      if (win.to < parse.blocks.length) rest.push({ from: win.to, to: parse.blocks.length })
      if (built < parse.blocks.length) pending = rest
    }
    if (pending.length > 0) {
      queue.remaining = pending
      sliceHost.queue = queue
    }
    // fix①：在途面快照（拷贝，remaining 的原地增删不进 field 值）。
    pendingBlocks = pending.slice()
    // M1-103 阶段计时第 5 项：consumeBlockSpecs。
    const tConsume = phaseBegin('consumeBlockSpecs')
    ranges = consumeBlockSpecs(doc, parse, options, env, cache, occurrence, live, blockSpecs)
    phaseEnd('consumeBlockSpecs', tConsume)
  } else {
    // M1-103 阶段计时第 4 项：装饰构建（全量缓存分支）。
    const tBuild = phaseBegin('decorateBuild')
    flat = buildDecorationsCached(input, blockCache, blockSpecs)
    phaseEnd('decorateBuild', tBuild)
    // M1-103 阶段计时第 5 项：consumeBlockSpecs。
    const tConsume = phaseBegin('consumeBlockSpecs')
    ranges = consumeBlockSpecs(doc, parse, options, env, cache, occurrence, live, blockSpecs)
    phaseEnd('consumeBlockSpecs', tConsume)
  }

  // 文末脚注区（M0-26）：块级装饰只能从这里出。空索引不出区块；条目内容变化时
  // `eq` 为假、CM6 重建 DOM；只改光标时条目不变，widget 实例原样复用。
  const items = cachedFootnoteItems(doc, parse.footnotes, footnoteMemo)
  if (items.length > 0) {
    ranges.push(
      Decoration.widget({
        widget: new FootnotesSectionWidget(items),
        block: true,
        side: 1,
      }).range(doc.length),
    )
  }

  // 实例清扫（甲案排空途中顺延到 done 帧）：队列在排空时键集未齐，先清会把
  // 后续片要复用的实例当孤儿删掉（下片重建一次，多付不必要成本）。
  if (sliceHost?.queue == null) {
    for (const key of cache.keys()) if (!live.has(key)) cache.delete(key)
  }
  // M1-103 阶段计时第 6 项：Decoration.set。
  const tSet = phaseBegin('decorationSet')
  const decorations = Decoration.set(ranges, true)
  phaseEnd('decorationSet', tSet)
  return {
    specs: flat.specs,
    deltas: flat.deltas,
    decorations,
    parse,
    docString: doc,
    pendingBlocks,
  }
}
