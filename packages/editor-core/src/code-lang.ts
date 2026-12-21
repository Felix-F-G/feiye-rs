/**
 * 语言胶囊（M0-25）：非活动围栏代码块右上角的按钮 + 轻量菜单。
 *
 * 为什么不做成 CM6 装饰 widget：胶囊要浮在整块右上角，而装饰只能落在某个字符位置；
 * 用 `Decoration.widget` 会在行内占宽、撑动排版。这里改成一层绝对定位的浮层挂在
 * `.cm-editor`（CM6 基础样式已给 `position: relative !important`），按块的坐标定位。
 *
 * 分层：
 * - 纯函数（`codeLangBadges` / `infoEditForLanguage`）不碰 DOM，单测直接测；
 * - `CodeLangOverlay` 只负责定位、菜单交互与一次事务改写 info string。
 *
 * 口径：
 * - 只有**围栏**代码块出胶囊（缩进代码块在 Markdown 里没有 info string 语法）；
 * - 活动块不出胶囊（活动块显示源码）；
 * - 被 Widgets 渲染成 widget 的块（mermaid）不出胶囊，否则会浮在图上；
 * - 选「纯文本」= 删掉 info string 第一个词；选语言 = 替换第一个词。
 */
import type { EditorState, Extension } from '@codemirror/state'
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import type { BlockInfo } from '@md-studio/markdown-core'
import {
  blockIsActive,
  blockWidgetKind,
  fenceInfoRange,
  widgetAvailable,
  type SelectionRange,
} from './decorations'
import {
  CODE_LANGUAGES,
  TEXT_LANGUAGE_LABEL,
  languageLabel,
  normalizeInfoLang,
} from './languages'
import { parseDocument } from './scan'
import type { WidgetRegistry } from './widget-api'

/** 胶囊文案类名（票面契约：`<button class="md-code-lang" data-md-action="code-lang">`）。 */
export const CODE_LANG_ACTION = 'code-lang'

export interface CodeLangBadge {
  /** 块起点（info string 所在围栏行的行首）。 */
  readonly from: number
  readonly to: number
  /** 浮层锚点：块内第一条内容行的行首；空围栏块用块起点。 */
  readonly anchor: number
  /** 当前语言键（空串 = 没有 info string）。 */
  readonly lang: string
  /** 胶囊文案；认不出就是「纯文本」。 */
  readonly label: string
}

/** 一行文本的结束偏移（不含 `\r`/`\n`）。 */
function lineEndAt(doc: string, pos: number): number {
  let end = doc.indexOf('\n', pos)
  if (end < 0) end = doc.length
  if (end > 0 && doc[end - 1] === '\r') end -= 1
  return end
}

/** 浮层锚点：块内第一条**内容**行（跳过围栏行）；空围栏块退回块起点。 */
function anchorOf(doc: string, block: BlockInfo): number {
  const isFence = (start: number): boolean => {
    const line = doc.slice(start, lineEndAt(doc, start))
    return /^ {0,3}(?:`{3,}|~{3,})/.test(line)
  }
  if (!isFence(block.from)) return block.from
  const next = doc.indexOf('\n', lineEndAt(doc, block.from))
  if (next < 0) return block.from
  const candidate = next + 1
  // 空围栏块（两行围栏、零内容行）：可见的是第一行壳，锚点留在块起点。
  if (candidate >= block.to || isFence(candidate)) return block.from
  return candidate
}

export function selectionOf(state: EditorState): SelectionRange[] {
  return state.selection.ranges.map((range) => ({ anchor: range.anchor, head: range.head }))
}

/**
 * 当前该显示哪些胶囊。纯函数，输入与 `buildDecorations` 同源，活动判定复用同一份。
 *
 * `visible`（m1-262，230 报告方案一）：可见范围（视口含 CodeMirror 预取余量）。
 * 提供时只返回与该区间相交的块（端点相切算相交，与 syntax.viewport-gate 预算口径
 * 同式）；缺省＝全文档，M0-25 老契约不变。大文档面：40 万字符档 1,829 围栏块全量
 * 重建是每键 ~10ms 白花，求交后只建视口内 ~20–60 个；「看不见就不建、看见了也不管」
 * 的漏洞由 overlay 的 update 通道封死——viewportChanged 一律重建（见 `update` 注）。
 */
export function codeLangBadges(
  doc: string,
  blocks: readonly BlockInfo[],
  selection: readonly SelectionRange[],
  widgets: WidgetRegistry,
  visible?: { readonly from: number; readonly to: number },
): CodeLangBadge[] {
  const badges: CodeLangBadge[] = []
  for (const block of blocks) {
    if (block.kind !== 'code') continue
    // 缩进代码块没有 info string 语法：不出胶囊（写死在注释与票尾，行为有测试）。
    if (block.attrs.fenced !== true) continue
    if (visible && (block.to < visible.from || block.from > visible.to)) continue
    if (blockIsActive(block, selection)) continue
    const widgetKind = blockWidgetKind(block)
    if (widgetKind && widgetAvailable(widgets, widgetKind)) continue
    const lang = normalizeInfoLang(block.attrs.lang)
    badges.push({
      from: block.from,
      to: block.to,
      anchor: anchorOf(doc, block),
      lang,
      label: languageLabel(lang),
    })
  }
  return badges
}

export interface InfoEdit {
  readonly from: number
  readonly to: number
  readonly insert: string
}

/**
 * 选语言后的编辑：只改 info string **第一个词**，属性（`js title=x`）保留。
 * `lang` 为空 = 选「纯文本」，删掉第一个词。缩进块 / 解析不到围栏返回 `null`。
 */
export function infoEditForLanguage(
  doc: string,
  block: BlockInfo,
  lang: string,
): InfoEdit | null {
  if (block.attrs.fenced !== true) return null
  const info = fenceInfoRange(doc, block)
  if (info) {
    const first = /^[^\s{}]+/.exec(doc.slice(info.from, info.to))
    const to = first ? info.from + first[0].length : info.to
    return { from: info.from, to, insert: lang }
  }
  if (!lang) return null
  const lineEnd = lineEndAt(doc, block.from)
  const fence = FENCE_LINE_RE.exec(doc.slice(block.from, lineEnd))
  if (!fence) return null
  const at = block.from + fence[0].length
  return { from: at, to: at, insert: lang }
}

/**
 * M1-237：整块代码原文（不含围栏行与 info string），供复制键取文本。
 * 内容行逐字保留（缩进、空行、行内反引号都不动）；未闭合块取到块尾并去掉结尾换行；
 * 空围栏块返回 `''`。返回 null＝不可复制：非围栏代码块（缩进块），或容器内围栏块
 * （引用/列表，内容行带 `> `/缩进前缀，剥离不做——票尾 Notes 记边界，本版不出复制键）。
 */
export function codeTextOf(doc: string, block: BlockInfo): string | null {
  if (block.kind !== 'code' || block.attrs.fenced !== true) return null
  if (block.depth != null && block.depth > 0) return null
  const firstEnd = lineEndAt(doc, block.from)
  if (!FENCE_LINE_RE.test(doc.slice(block.from, firstEnd))) return null
  const contentStart = Math.min(firstEnd + 1, doc.length)
  if (contentStart >= block.to) return ''
  let contentEnd = block.to
  // 末行若为闭合围栏行则剔除（连同其前的换行）；未闭合块末行是内容，不进这支。
  const lastStart = doc.lastIndexOf('\n', block.to - 1) + 1
  if (lastStart >= contentStart && FENCE_LINE_RE.test(doc.slice(lastStart, lineEndAt(doc, lastStart)))) {
    contentEnd = lastStart === contentStart ? contentStart : lastStart - 1
  }
  let text = doc.slice(contentStart, contentEnd)
  if (text.endsWith('\n')) text = text.slice(0, -1)
  if (text.endsWith('\r')) text = text.slice(0, -1)
  return text
}

const BADGE_CLASS = 'cm-md-code-lang-badge'
/** 票面契约类（M0-25 方案段）：`<button class="md-code-lang" data-md-action="code-lang">`。 */
const CONTRACT_CLASS = 'md-code-lang'
const MENU_CLASS = 'cm-md-code-lang-menu'
const ITEM_CLASS = 'cm-md-code-lang-item'

/** 围栏行形状（行首 ≤3 空格 ＋ ≥3 个 ` 或 ~）。模块级共用，非 global 无 lastIndex 陷阱。 */
const FENCE_LINE_RE = /^ {0,3}(?:`{3,}|~{3,})/

/** M1-237 票面契约：复制键 `<button class="cm-md-code-copy" data-md-action="code-copy">`。 */
export const CODE_COPY_ACTION = 'code-copy'
const COPY_CLASS = 'cm-md-code-copy'
export const CODE_COPY_LABEL = '复制'
export const CODE_COPY_DONE_LABEL = '已复制'
export const CODE_COPY_FAIL_LABEL = '复制失败'
/** 轻提示展示时长：期间反馈常驻按钮文案、不新增浮层，到期自动恢复。 */
const COPY_FEEDBACK_MS = 1200
/** 复制键与语言胶囊的横向间距（px），防两钮重叠。 */
const COPY_GAP_PX = 6

interface BadgeEntry {
  readonly badge: CodeLangBadge
  readonly block: BlockInfo
  readonly lang: string
  /** M1-237：本块可否复制（`codeTextOf` 非 null）；容器内围栏块 false＝有胶囊无复制键。 */
  readonly copyable: boolean
}

/** M1-237：一条徽标的定位读数；badgeWidth＝胶囊按钮宽，复制键横向让位用。 */
interface BadgeCoord {
  top: number
  bottom: number
  badgeWidth: number
}

/**
 * M1-97 帧 B 受影响集：变更起点在该徽标块终点**之前**（事务前坐标系——changes
 * 与 before entries 同坐标系）的块要重定位：块内或块上方的变更都会改变块的可见
 * 位置/高度；变更起点在块终点之后（含紧贴块尾）不影响该块。返回 before 的**索引
 * 集**——一个变更区间可同时罩住多个块（如块内删行使下方块整体上移），逐块收集、
 * 不提前退出。护栏③「上方插行徽标下移」由 `fromA < block.to` 罩住。
 */
function affectedBadgeIndices(before: readonly BadgeEntry[], update: ViewUpdate): Set<number> {
  const affected = new Set<number>()
  for (const tr of update.transactions) {
    tr.changes.iterChanges((fromA) => {
      for (let i = 0; i < before.length; i++) {
        if (fromA < before[i].badge.to) affected.add(i)
      }
    })
  }
  return affected
}

/**
 * M1-97 帧 B 计划：返回受影响徽标在**刷新后** entries 里的 from 键集；null＝退全量；
 * 空集＝帧 A（变更不碰任何块），调用方据此整帧跳过。
 *
 * 「只量受影响」的前提是 before 与刷新后 entries **逐项同序同位**（变更不重排块序，
 * 等长即按序对应）——用事务 changes 的 mapPos（纯坐标运算，非量测）把 before 的
 * from 映到新 doc 坐标逐项核对，对不上（徽标增删、同事务换块、info 整行替换等
 * 映射歧义帧）退全量：宁多量不漏量，这类稀少帧不计入帧 B 判据的常规面。集长不等
 * （按钮增删，含光标进/出块）直接退全量——新按钮要定位，索引对应也不成立。
 */
function positionPlanFor(
  before: readonly BadgeEntry[],
  after: readonly BadgeEntry[],
  update: ViewUpdate,
): Set<number> | null {
  if (before.length !== after.length) return null
  const affected = affectedBadgeIndices(before, update)
  if (affected.size === 0) return new Set<number>()
  const mapped = before.map((entry) => entry.badge.from)
  for (const tr of update.transactions) {
    for (let i = 0; i < mapped.length; i++) mapped[i] = tr.changes.mapPos(mapped[i])
  }
  for (let i = 0; i < mapped.length; i++) {
    if (mapped[i] !== after[i].badge.from) return null
  }
  const froms = new Set<number>()
  for (const i of affected) froms.add(after[i].badge.from)
  return froms
}

/** 浮层插件：定位胶囊、开合菜单、一次事务改写 info string。 */
class CodeLangOverlay {
  private readonly layer: HTMLDivElement
  private entries: BadgeEntry[] = []
  private readonly buttons = new Map<number, HTMLButtonElement>()
  /** M1-237：复制按钮，键与 `buttons` 同（entries 位次）。不可复制块不建键。 */
  private readonly copyButtons = new Map<number, HTMLButtonElement>()
  /** 复制反馈计时器，按按钮元素记——entries 位次重建时反馈态跟着按钮走。 */
  private readonly copyTimers = new Map<HTMLButtonElement, ReturnType<typeof setTimeout>>()
  private menu: HTMLDivElement | null = null
  /** 开着的菜单所属按钮键＝entries 位次（M1-245：与 buttons/copyButtons 同域）；null＝无菜单。 */
  private menuFor: number | null = null
  private readonly onScroll = (): void => {
    this.position()
  }

  constructor(
    private readonly view: EditorView,
    private readonly widgets: WidgetRegistry,
    private readonly blocksOf?: CodeLangOptions['blocksOf'],
    private readonly docStringOf?: CodeLangOptions['docStringOf'],
    private readonly counters?: CodeLangMeasureCounters,
  ) {
    this.layer = document.createElement('div')
    this.layer.className = 'cm-md-code-lang-layer'
    // 浮层本身不接收事件（pointer-events: none），但里面有可聚焦按钮，
    // 所以不能挂 aria-hidden：那会让胶囊和菜单从无障碍树里整片消失。
    this.layer.dataset.mdLayer = 'code-lang'
    view.dom.appendChild(this.layer)
    view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true })
    this.refresh()
    this.position()
  }

  update(update: ViewUpdate): void {
    if (this.view.composing) return
    if (update.docChanged || update.selectionSet || update.viewportChanged) this.closeMenu()
    if (update.docChanged || update.selectionSet) {
      const before = this.entries
      this.refresh()
      // M1-97 帧级门（Widgets #15233 精钉）：帧 A（集未变＋变更不碰块）整帧跳过＝
      // 0 次直接量测；帧 B（碰块）只量受影响徽标＝≤ 受影响＋1（editorRect 全局
      // 1 次）；对不上映射/集变的稀少帧退全量（宁多量不漏量）。doc 帧不看
      // viewport/geometry 旗标——jsdom 探针实证（/tmp/m1-97-probe-flags.log，
      // 2026-11-18）每次 doc 事务两旗标恒 true，按字面帧 A 永不成立；而徽标位移
      // 由变更集精确决定（上方内容变 ⟺ fromA < block.to＝受影响集已覆盖），纯
      // vp/geo 帧走 else-if 全量，doc 帧里的真实滚动另由 scroll 通道同步兜住。
      const plan = positionPlanFor(before, this.entries, update)
      if (plan !== null && plan.size === 0) return // 帧 A：不排程、0 次
      this.schedulePosition(plan ?? undefined)
    } else if (update.viewportChanged) {
      // m1-262：entries 是与视口求交的产物，视口变了重建集合必须跟着走——这是
      // 「看不见就不建、看见了也不管」漏洞的封堵点。CM6 送达保证（dist 实证
      // :8256-8265）：视口变化无论走事务路径（scrollIntoView effect / ViewState.update）
      // 还是 measure 路径（真滚动 → viewState.measure() 置 Viewport 旗 →
      // ViewUpdate.create → updatePlugins），插件都会收到 viewportChanged=true 的
      // ViewUpdate——任何方式的视口移动都到得了这里，重建用的又是当时最新的
      // `view.viewport`，所以不存在「建一次就固定」。纯滚动定位仍由 scroll 通道
      // （onScroll → position）同步兜住，两条通道职责不混。
      this.refresh()
      this.schedulePosition()
    } else if (update.geometryChanged) {
      this.schedulePosition()
    }
  }

  destroy(): void {
    this.view.scrollDOM.removeEventListener('scroll', this.onScroll)
    for (const timer of this.copyTimers.values()) clearTimeout(timer)
    this.copyTimers.clear()
    this.closeMenu(true)
    this.layer.remove()
  }

  private refresh(): void {
    // M1-58 并入（Lead 令 2026-11-16）：优先消费 field 缓存串——与 blocksOf 同一族
    // 增量产物，`PreviewFieldState.docString` 随事务增量维护、与 doc 同帧不过期；
    // 长度守卫不过（独立使用 / field 不在场）才回退全量物化，行为与 m0-25 一致。
    // 探针钉：键入路径 toString 速率 0 次/键（preview-hotspots.test.ts 两腿＋直接断言）。
    const state = this.view.state
    const cached = this.docStringOf?.(state)
    const doc =
      cached !== undefined && cached.length === state.doc.length
        ? cached
        : state.doc.toString()
    // M1-45：优先消费增量产物——field 的 `parse.blocks` 与 doc 同一事务更新，
    // 在 update 回调里读到的一定是当前 doc 的块序列，永不过期。无读取器或 field
    // 不在场（独立使用）才回退事件驱动全量，行为与 m0-25 一致。
    const blocks = this.blocksOf?.(state) ?? parseDocument(doc).blocks
    const selection = selectionOf(this.view.state)
    // m1-262：求交范围＝`view.viewport`（渲染范围，自带 CodeMirror 预取余量；比
    // visibleRanges 宽，边界块的徽标不闪）。每次 refresh 现读现用——重建跟视口走。
    const badges = codeLangBadges(doc, blocks, selection, this.widgets, this.view.viewport)
    const blocksByFrom = new Map<number, BlockInfo>()
    for (const block of blocks) if (block.kind === 'code') blocksByFrom.set(block.from, block)

    this.entries = badges.flatMap((badge) => {
      const block = blocksByFrom.get(badge.from)
      // M1-237：copyable 随 refresh 现算——codeTextOf 只读 doc 与块坐标，无 DOM。
      return block
        ? [{ badge, block, lang: badge.lang, copyable: codeTextOf(doc, block) !== null }]
        : []
    })

    // M1-129 定稿（A/B 坐实后 Chief 令删旧键）：重建键＝entries 位次（文档序 ordinal）
    // ——普通键入不动位次，只有新增/删除围栏才换键。绝对 from 键已删：光标前打字
    // 会让后方全块 from +1、键全换、整层 remove+appendChild 重建（A/B 实证 18,282
    // →22 条插入/窗，M1-129 归因病根）。
    const live = new Set(this.entries.map((_, index) => index))
    for (const [key, button] of this.buttons) {
      if (!live.has(key)) {
        button.remove()
        this.buttons.delete(key)
      }
    }
    // M1-237：复制键与胶囊同生命周期。位次存活但块变得不可复制（info 改成容器块、
    // 块进容器等）也要摘——有胶囊无复制键是既定边界，反向（有复制键无胶囊）不允许。
    for (const [key, button] of this.copyButtons) {
      if (!live.has(key) || !this.entries[key].copyable) {
        button.remove()
        this.copyButtons.delete(key)
      }
    }

    this.entries.forEach((entry, index) => {
      const key = index
      let button = this.buttons.get(key)
      if (!button) {
        button = this.createBadge(key, entry)
        this.buttons.set(key, button)
        this.layer.appendChild(button)
      }
      button.textContent = entry.badge.label
      button.dataset.lang = entry.badge.lang
      // aria-expanded 走位次域（M1-245）：badge.from 随键入平移会过期，位次才是按钮
      // 身份（M1-129 重建键同域）。菜单开着时 entries 冻结——doc/selection/viewport
      // 变更在 update 通道首行就先关菜单——位次即精确对位。
      button.setAttribute('aria-expanded', String(this.menuFor === key))
      // M1-237：复制键只在首次可复制时建；既有的不重建，反馈文案不被 refresh 打断。
      if (entry.copyable && !this.copyButtons.has(key)) {
        const copyButton = this.createCopyButton(key)
        this.copyButtons.set(key, copyButton)
        this.layer.appendChild(copyButton)
      }
    })
  }

  /** key＝entries 位次（按钮身份，与 M1-129 重建键同域）；点击按位次现查，不捕绝对坐标。 */
  private createBadge(key: number, entry: BadgeEntry): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `${CONTRACT_CLASS} ${BADGE_CLASS}`
    button.dataset.mdAction = CODE_LANG_ACTION
    button.dataset.lang = entry.badge.lang
    button.setAttribute('aria-haspopup', 'true')
    button.setAttribute('aria-expanded', 'false')
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      this.toggleMenu(key, button)
    })
    return button
  }

  /** M1-237：复制键。M1-245：key＝entries 位次（按钮身份），点击按位次现查——绝对 from 随键入平移会过期，位次不会。 */
  private createCopyButton(key: number): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = COPY_CLASS
    button.dataset.mdAction = CODE_COPY_ACTION
    button.textContent = CODE_COPY_LABEL
    button.setAttribute('aria-label', '复制代码')
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      this.copyBlock(key, button)
    })
    return button
  }

  /**
   * 复制动作：文本点击时现算——按按钮位次取 `entries[key]`（M1-245：M1-129 ordinal
   * 重建键下纯键入平移块坐标、不重建按钮，闭包不捕绝对坐标——from 会过期、位次不会），
   * 不改文档、不移动选区；`view.focus()` 让焦点回编辑器，复制完能接着打字。
   * 轻提示＝按钮文案短换（「已复制/复制失败」→ 复制），不新增浮层、不遮挡代码。
   */
  private copyBlock(key: number, button: HTMLButtonElement): void {
    const entry = this.entries[key]
    if (!entry) return
    const state = this.view.state
    const cached = this.docStringOf?.(state)
    const doc =
      cached !== undefined && cached.length === state.doc.length ? cached : state.doc.toString()
    const text = codeTextOf(doc, entry.block)
    if (text === null) return
    this.view.focus()
    const clipboard = navigator.clipboard
    if (!clipboard?.writeText) {
      this.flashCopy(button, CODE_COPY_FAIL_LABEL)
      return
    }
    clipboard.writeText(text).then(
      () => this.flashCopy(button, CODE_COPY_DONE_LABEL),
      () => this.flashCopy(button, CODE_COPY_FAIL_LABEL),
    )
  }

  /** 反馈态换文案并排恢复计时；连续点击重置。按钮被摘除后回调只写游离节点，无害。 */
  private flashCopy(button: HTMLButtonElement, label: string): void {
    button.textContent = label
    const prev = this.copyTimers.get(button)
    if (prev !== undefined) clearTimeout(prev)
    this.copyTimers.set(
      button,
      setTimeout(() => {
        this.copyTimers.delete(button)
        button.textContent = CODE_COPY_LABEL
      }, COPY_FEEDBACK_MS),
    )
  }

  /** key＝entries 位次域（M1-245，与 menuFor/buttons/copyButtons 键同域）；开合按位次对位。 */
  private toggleMenu(key: number, button: HTMLButtonElement): void {
    if (this.menuFor === key) {
      this.closeMenu()
      return
    }
    this.closeMenu()
    const entry = this.entries[key]
    if (!entry) return
    this.menuFor = key
    button.setAttribute('aria-expanded', 'true')

    const menu = document.createElement('div')
    menu.className = MENU_CLASS
    menu.setAttribute('role', 'menu')
    for (const option of [{ id: '', label: TEXT_LANGUAGE_LABEL }, ...CODE_LANGUAGES]) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = ITEM_CLASS
      item.dataset.mdAction = 'code-lang-pick'
      item.dataset.lang = option.id
      item.setAttribute('role', 'menuitem')
      item.setAttribute('aria-selected', String(option.id === entry.lang))
      item.textContent = option.label
      item.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        this.pick(entry, option.id)
      })
      menu.appendChild(item)
    }
    this.layer.appendChild(menu)
    this.menu = menu
    this.positionMenu(button)
  }

  private pick(entry: BadgeEntry, lang: string): void {
    const doc = this.view.state.doc.toString()
    const edit = infoEditForLanguage(doc, entry.block, lang)
    this.closeMenu()
    if (!edit) return
    // 一次事务：Ctrl+Z 一步撤销；`userEvent` 让撤销分组按输入语义走。
    this.view.dispatch({
      changes: { from: edit.from, to: edit.to, insert: edit.insert },
      userEvent: 'input.code-lang',
    })
    this.view.focus()
  }

  closeMenu(force = false): void {
    if (!this.menu && !force) return
    this.menu?.remove()
    this.menu = null
    if (this.menuFor != null) {
      // menuFor 即按钮表键（位次域，M1-245），直接查表复位 aria-expanded。
      this.buttons.get(this.menuFor)?.setAttribute('aria-expanded', 'false')
      this.menuFor = null
    }
  }

  /** 坐标探测是尽力而为：jsdom / 未布局的视图拿不到 coords，此时隐藏胶囊而不是抛。 */
  private coordsOf(pos: number): { top: number; bottom: number } | null {
    try {
      if (this.counters) this.counters.coordsAtPos += 1
      const coords = this.view.coordsAtPos(pos, 1)
      return coords ? { top: coords.top, bottom: coords.bottom } : null
    } catch {
      return null
    }
  }

  /**
   * M1-237：单徽标定位读数＝coords＋胶囊宽度。offsetWidth 与 editorRect 同遍读
   * （getBoundingClientRect 已强制过布局，同一帧内再读不新增第二遍——M1-101
   * 「同遍读，无新布局压力」口径；不在量测计数缝内，帧 A/帧 B 判据不变）。
   * jsdom 无布局＝0，横向不遮挡断言由 e2e 腿承担。
   */
  private coordOf(entry: BadgeEntry, index: number): BadgeCoord | null {
    const coords = this.coordsOf(entry.badge.anchor)
    if (!coords) return null
    return { ...coords, badgeWidth: this.buttons.get(index)?.offsetWidth ?? 0 }
  }

  /**
   * M1-101：纵向滚动条占位宽（`offsetWidth − clientWidth`）。徽标层 `inset:0` 盖住
   * 含滚动条通道的整个编辑器盒，`right:'10px'` 对的是盒右缘＝滚动条**右**缘——
   * 常驻滚动条平台上徽标右缘伸进通道（重叠＝通道宽 − 10，0.10.0 真机唯一遗留）。
   * 与 editorRect 同遍读：getBoundingClientRect 已强制过布局，同一帧内再读两个
   * 布局属性不新增第二遍（Widgets 归因「同遍读，无新布局压力」）。overlay 环境
   * 两值相等 ⇒ 0，行为与修复前逐值一致；只在真占位（Windows classic）时让位。
   */
  private scrollbarWidth(): number {
    const el = this.view.scrollDOM
    return Math.max(0, el.offsetWidth - el.clientWidth)
  }

  /**
   * 同步定位（scroll 通道与构造期）：滚动时布局干净，直接读不脏页；与 update 通道
   * 共用写面 `applyPositions`。不跳屏外（行为与 M1-97 前逐值一致）。
   */
  private position(): void {
    if (this.counters) this.counters.editorRect += 1
    const editorRect = this.view.dom.getBoundingClientRect()
    const sbWidth = this.scrollbarWidth()
    const coords = this.entries.map((entry, index) => this.coordOf(entry, index))
    this.applyPositions(editorRect, coords, sbWidth)
  }

  private positionScheduled = false
  /** 已排程未跑的受影响集；undefined＝全量（合并去重时任一侧全量即全量）。 */
  private pendingOnly: ReadonlySet<number> | undefined = undefined

  /**
   * M1-97：update 通道的定位全部排进 `requestMeasure`（editor-core DESIGN.md「测量全部
   * 放 requestMeasure」现行标准）。CM6 语义（dist 实证 :8399-8401 rAF 排程、:8236-8280
   * measure() 循环、:8065-8092 dispatch 路径无循环不消费 measureRequests）：排进的
   * read→write 在**下一动画帧**执行（或被下一次布局读的 readMeasured 冲刷）——结果面
   * 一帧内生效，非同 dispatch 同步（此前注释「同一次 dispatch 的 measure 循环内同步执行」
   * 是误读，2026-11-18 订正；Widgets 复核提醒①同此）。
   *
   * `only`（帧 B 受影响集，键＝刷新后 entries 的 badge.from）：read 只量这些键，
   * 其余槽位落 `'skip'`、写面保持现样式不重定位（帧 B ≤ 受影响＋1 的实现载体）；
   * 缺省＝全量（viewport/geometry 帧与退全量的稀少帧）。同一帧窗口内多次排程取
   * 并集、任一侧全量即全量——防中间帧的受影响键被去重丢弃（键按各自排程时的
   * entries.from 计，entries 后续平移时新排程带新键，过期键在 read 匹配不到自然落空）。
   * read 一次性读完（editorRect 全局 1 次＋受影响徽标 coords，视口上方屏外徽标直接
   * 跳过 coordsAtPos、写面照给 display:none＝现行为不变），write 纯写样式。
   */
  private schedulePosition(only?: ReadonlySet<number>): void {
    if (this.positionScheduled) {
      if (only === undefined || this.pendingOnly === undefined) this.pendingOnly = undefined
      else this.pendingOnly = new Set([...this.pendingOnly, ...only])
      return
    }
    this.positionScheduled = true
    this.pendingOnly = only
    this.view.requestMeasure({
      read: () => {
        if (this.counters) this.counters.editorRect += 1
        const editorRect = this.view.dom.getBoundingClientRect()
        const sbWidth = this.scrollbarWidth()
        const viewport = this.view.viewport
        const only = this.pendingOnly
        const coords = this.entries.map((entry, index) => {
          if (only && !only.has(entry.badge.from)) return 'skip' as const
          if (entry.badge.anchor < viewport.from) return 'above' as const
          return this.coordOf(entry, index)
        })
        return { editorRect, coords, sbWidth }
      },
      write: ({ editorRect, coords, sbWidth }) => {
        this.positionScheduled = false
        this.pendingOnly = undefined
        this.applyPositions(editorRect, coords, sbWidth)
      },
    })
  }

  /** 写面：display/top/right 逐值与 M1-97 前一致（护栏三条＋负控全断这个面）。 */
  private applyPositions(
    editorRect: DOMRect,
    coords: readonly (BadgeCoord | null | 'above' | 'skip')[],
    sbWidth: number,
  ): void {
    // M1-246：还原帧量到 0 宽时置旗，循环后补排一次全量量测。
    let remeasureForZeroWidth = false
    this.entries.forEach((_, i) => {
      const button = this.buttons.get(i)
      if (!button) return
      const c = coords[i]
      // 'skip'＝帧 B 受影响集之外的徽标：保持现样式（不重定位、也不误藏）。
      if (c === 'skip') return
      const copy = this.copyButtons.get(i)
      // 视口上方屏外（'above'，现行为也必藏）或拿不到坐标的：隐藏。
      if (c === 'above' || !c || c.bottom < editorRect.top) {
        button.style.display = 'none'
        if (copy) copy.style.display = 'none'
        return
      }
      // M1-246：display:none → 还原可见的那次写面，读面量到的 badgeWidth 还是隐藏态
      // 的 0（offsetWidth 在还原前读取），按 0 宽写出的复制键 right 会压到胶囊上——
      // 置旗补排一次全量量测：下一帧 display 已还原、量到真宽再写 right（终态正确）。
      const restored = button.style.display === 'none'
      button.style.display = ''
      // 右上角：右侧留 10px，向上对齐内容行顶部（围栏行已压成 0 高）。
      const top = `${Math.max(0, c.top - editorRect.top)}px`
      button.style.top = top
      // M1-101：让位纵向滚动条通道——right = 10 + sbWidth，overlay 环境 sbWidth=0
      // 与原值逐值一致（唯一写点；菜单定位走 badgeRect 实测，不在此处混算）。
      button.style.right = `${10 + sbWidth}px`
      // M1-237：复制键与胶囊同 top（同一锚点读数），right 让出胶囊宽＋间距；
      // 显隐与胶囊同步（'skip' 在上分支保持现样式）。
      if (copy) {
        copy.style.display = ''
        copy.style.top = top
        copy.style.right = `${10 + sbWidth + c.badgeWidth + COPY_GAP_PX}px`
        if (restored && c.badgeWidth === 0) remeasureForZeroWidth = true
      }
      if (this.menu && this.menuFor === i) this.positionMenu(button)
    })
    // 只在还原帧补排一次；补量那帧 display 已是 ''（restored=false），自然终止不循环。
    if (remeasureForZeroWidth) this.schedulePosition()
  }

  private positionMenu(button: HTMLButtonElement): void {
    if (!this.menu) return
    const badgeRect = button.getBoundingClientRect()
    const editorRect = this.view.dom.getBoundingClientRect()
    this.menu.style.top = `${badgeRect.bottom - editorRect.top + 2}px`
    const menuRect = this.menu.getBoundingClientRect()
    const right = Math.max(10, editorRect.right - badgeRect.right)
    this.menu.style.right = `${right}px`
    // 下方放不下时翻到按钮上方。
    if (badgeRect.bottom + menuRect.height > editorRect.bottom) {
      this.menu.style.top = `${Math.max(0, badgeRect.top - editorRect.top - menuRect.height - 2)}px`
    }
  }
}

/** 直接量测计数缝（M1-97 红测用；先例 typewriter-mode counters 缝）。生产不传＝零开销。 */
export interface CodeLangMeasureCounters {
  /** `view.coordsAtPos` 直接调用次数。 */
  coordsAtPos: number
  /** `view.dom.getBoundingClientRect` 直接调用次数。 */
  editorRect: number
}

export interface CodeLangOptions {
  readonly widgets: WidgetRegistry
  /**
   * M1-97：直接量测计数缝（红测判据＝计数非 ms，票面 Chief 令①）。
   * 提供时 coordsOf / position 的每次直接量测调用累加计数；生产装配不传。
   */
  readonly measureCounters?: CodeLangMeasureCounters
  /**
   * M1-45：增量块序列读取器（生产装配传 preview field 的 `parse.blocks`）。
   * 提供时 refresh 消费既有解析产物，不再每键全量 `parseDocument`——m0-25 老债
   * （memo 按整 doc 串判等、打字每帧必 miss）× M1-9 Highlight 加重是 +14.5ms/键
   * 的主载体。缺省（独立使用、无 field）保持事件驱动回退，行为不变。field 块与
   * 全量逐字段相等由 scan.incremental.test.ts 对拍钉住；徽章级等价（含零全量解析）
   * 由 code-lang.noparse.test.ts 逐键对拍钉住。
   */
  readonly blocksOf?: (state: EditorState) => readonly BlockInfo[] | null
  /**
   * M1-58 并入（Lead 令 2026-11-16）：增量 doc 串读取器（生产装配传 preview field 的
   * `docString`——随事务增量维护、与 doc 同帧）。提供时 refresh 不再每键
   * `state.doc.toString()` 全篇物化（M1-45 面残留，578k 档每键一次）；长度守卫不过
   * 或缺省（独立使用、无 field）保持全量物化回退，行为不变。
   */
  readonly docStringOf?: (state: EditorState) => string | undefined
}

/** 语言胶囊扩展。挂在预览扩展里，与装饰同一次 `update` 生效。 */
export function codeLangExtension(options: CodeLangOptions): Extension {
  return ViewPlugin.fromClass(
    class extends CodeLangOverlay {
      constructor(view: EditorView) {
        super(view, options.widgets, options.blocksOf, options.docStringOf, options.measureCounters)
      }
    },
    {},
  )
}
