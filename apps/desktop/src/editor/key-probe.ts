/**
 * #W527 / #W530 诊断构建按键取证件（m1-282 真机复现「Ctrl+Shift+0 不生效」）。
 *
 * 只在 `VITE_KEY_PROBE=1` 的构建里被动态 import（main.tsx 的 if 分支），常规构建
 * 整段被 DCE、产物里连标记串都查不到（回执附 `grep -r KEY_PROBE_V1 apps/desktop/out`）。
 *
 * 一条记录只回答四个问题，字段全为布尔/数值与 tag/class 名，**不记文档内容**：
 * 1. 键到没到渲染层（有记录＝到了；没记录＝OS/IME 层面吞了）；
 * 2. CM6 那条链动没动（`preventedAfterBubble`／`docLen` 前后）；
 * 3. 是哪道门挡的（`alt`／`altGraph`／`composing`／`code`／`keyCode`／焦点位置）；
 * 4. 这一行本来是不是标题（`lineIsAtx`，只记布尔不记行内容）——非标题行上
 *    「命令不该有变化」和「键坏了」是两件事，`bodyReturn` 把后者分开。
 *
 * `kind=other` 是 #W530 的对照行：`Ctrl+Shift+非数字键` 也记一条（不跑兜底、
 * 不 preventDefault）。它的用途是判定 OS／输入法有没有整段吞掉 Ctrl+Shift——
 * Digit0 没行而 other 有行＝只吞了那一枚；两种都没有＝整段被吞。
 *
 * 采证阶段绝不 preventDefault／stopPropagation。只有冒泡阶段兜底**真跑命令**那一步
 * 才 preventDefault（见 `onBubble`）——兜底本身也是诊断构建独有，用来同时回答
 * 「能不能救」与「到手时 CM6 为什么没接」。
 *
 * 落盘两路：`host.diag.report`（renderer.log，既有通道）＋ `host.diag.reportMain`
 * （main.log，`host:keyprobe:report`）。真机上 renderer.log 历史为空，main.log 才是
 * 一直有流水的那份，所以两路都写。页面左下角常驻读数条：挂载即显示「已就绪」，
 * 之后保留最近三次按键读数（新的在上），带「复制读数」按钮，不翻目录也能回传。
 */
import { EditorView } from '@codemirror/view'
import { commandByName } from '@md-studio/editor-core'
import type { HostDiagEntry } from '../shared/diag'
import { reportRendererDiagnostic } from '../services/diagnostics'

type WindowWithHost = Window & {
  readonly host?: {
    readonly diag?: {
      report(entry: HostDiagEntry): void
      reportMain?(entry: HostDiagEntry): void
    }
  }
}

/** 产物里唯一标记串：常规构建必须 0 命中（#W527 硬要求 2）。 */
const MARKER = 'KEY_PROBE_V1'
const OVERLAY_ID = 'key-probe-overlay'
const COPY_ID = 'key-probe-copy'
const MAX_RECENT = 3
const READY_TEXT = `${MARKER} 诊断版已就绪 · 光标放标题行或正文行，按一次 Ctrl+Shift+0`
const EMPTY_TEXT = '（按一次 Ctrl+Shift+0 后这里出现读数）'

type ProbeKind = 'probe' | 'other'
/** 兜底命令的返回值；`na` = 这次没跑兜底（CM6 已处理或 kind=other）。 */
type BodyReturn = 'true' | 'false' | 'missing' | 'na'

interface ProbeRecord {
  kind: ProbeKind
  key: string
  code: string
  keyCode: number
  ctrl: boolean
  shift: boolean
  alt: boolean
  meta: boolean
  altGraph: boolean
  composing: boolean
  repeat: boolean
  targetTag: string
  targetClass: string
  targetInContent: boolean
  activeTag: string
  activeClass: string
  activeInContent: boolean
  focusInEditor: boolean
  preventedAtCapture: boolean
  preventedAfterBubble: boolean
  docLenBefore: number
  docLenAfter: number
  wouldMatchCtrlShift0: boolean
  wouldMatchCtrlShiftParen: boolean
  lineIsAtx: boolean
  handledBy: 'cm6' | 'window' | 'none'
  bodyReturn: BodyReturn
}

/** 命令查找的注入点：生产走 `commandByName`，单测用它覆盖 `missing` 分支。 */
type CommandLookup = (name: string) => { run(view: EditorView): boolean } | undefined

function clamp(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max)}…`
}

/** 只认「Ctrl+Shift+数字行键」这一组：`event.code` 是物理键，输入法帧也稳。 */
function isProbeKey(event: KeyboardEvent): boolean {
  return event.ctrlKey && event.shiftKey && /^Digit\d$/.test(event.code)
}

/** 对照行：Ctrl+Shift 的其它组合，只用来判定 OS／输入法有没有整段吞键。 */
function isOtherCtrlShift(event: KeyboardEvent): boolean {
  return event.ctrlKey && event.shiftKey && !/^Digit\d$/.test(event.code)
}

function describeTarget(target: EventTarget | null): {
  tag: string
  cls: string
  inContent: boolean
} {
  if (!(target instanceof Element)) return { tag: '?', cls: '', inContent: false }
  return {
    tag: target.tagName,
    cls: clamp(typeof target.className === 'string' ? target.className : '', 60),
    inContent: target.closest('.cm-content') !== null,
  }
}

function findView(): EditorView | null {
  const dom = document.querySelector('.cm-editor')
  return dom instanceof HTMLElement ? EditorView.findFromDOM(dom) : null
}

function docLenOf(view: EditorView | null): number {
  return view ? view.state.doc.length : -1
}

/** ATX 标题行：`/^ {0,3}#{1,6}(\s|$)/`。只回答是不是，不读行内容。 */
const ATX_LINE = /^ {0,3}#{1,6}(\s|$)/

function isAtxLine(view: EditorView | null): boolean {
  if (!view) return false
  try {
    const line = view.state.doc.lineAt(view.state.selection.main.head)
    return ATX_LINE.test(line.text)
  } catch {
    return false
  }
}

/**
 * 命中名等价物：CM6 不对外暴露「命中了哪个绑定」，用两条路径各自的自变量算候选——
 * `Ctrl-Shift-0` 走物理键兜底，看 `event.code === 'Digit0'`；
 * `Ctrl-Shift-)` 走键名字面（Shift+0 打出来的字符），看 `event.key === ')'`。
 * 两个布尔各算各的，别互相排除（都真＝两条路径都能接）。
 */
function matchCandidates(event: KeyboardEvent): { zero: boolean; paren: boolean } {
  return { zero: event.code === 'Digit0', paren: event.key === ')' }
}

function formatLine(record: ProbeRecord): string {
  const flag = (value: boolean): string => (value ? '1' : '0')
  return [
    MARKER,
    `kind=${record.kind}`,
    `lineIsAtx=${flag(record.lineIsAtx)}`,
    `key=${record.key}`,
    `code=${record.code}`,
    `keyCode=${record.keyCode}`,
    `ctrl=${flag(record.ctrl)}`,
    `shift=${flag(record.shift)}`,
    `alt=${flag(record.alt)}`,
    `meta=${flag(record.meta)}`,
    `altGraph=${flag(record.altGraph)}`,
    `composing=${flag(record.composing)}`,
    `repeat=${flag(record.repeat)}`,
    `target=${record.targetTag}.${record.targetClass}`,
    `inContent=${flag(record.targetInContent)}`,
    `active=${record.activeTag}.${record.activeClass}`,
    `activeInContent=${flag(record.activeInContent)}`,
    `focusInEditor=${flag(record.focusInEditor)}`,
    `preventedAtCapture=${flag(record.preventedAtCapture)}`,
    `preventedAfterBubble=${flag(record.preventedAfterBubble)}`,
    `docLen=${record.docLenBefore}->${record.docLenAfter}`,
    `wouldMatchCtrlShift0=${flag(record.wouldMatchCtrlShift0)}`,
    `wouldMatchCtrlShiftParen=${flag(record.wouldMatchCtrlShiftParen)}`,
    `handledBy=${record.handledBy}`,
    `bodyReturn=${record.bodyReturn}`,
  ].join(' ')
}

/** 落盘两路 + 页面读数。任何一步失败都吞掉：取证件绝不影响应用。 */
function emit(record: ProbeRecord): void {
  const line = formatLine(record)
  const entry: HostDiagEntry = {
    level: 'info',
    event: 'key-probe',
    message: line,
    // main 侧 sanitize 的 extra 上限 10 键（shared/diag.ts:22），挑最关键的十项。
    extra: {
      kind: record.kind,
      lineIsAtx: record.lineIsAtx,
      code: record.code,
      alt: record.alt,
      altGraph: record.altGraph,
      composing: record.composing,
      preventedAfterBubble: record.preventedAfterBubble,
      handledBy: record.handledBy,
      docLenBefore: record.docLenBefore,
      bodyReturn: record.bodyReturn,
    },
  }
  try {
    reportRendererDiagnostic(entry)
  } catch {
    // 无桥时 reportRendererDiagnostic 自己退 console；这里只防未知异常
  }
  try {
    ;(window as WindowWithHost).host?.diag?.reportMain?.(entry)
  } catch {
    // 通道不在（浏览器腿 / 旧包）＝跳过
  }
  recentLines.unshift(line)
  if (recentLines.length > MAX_RECENT) recentLines.length = MAX_RECENT
  renderOverlay()
}

/** 最近三次按键读数（新的在上）；`startKeyProbe` 每次挂载清空。 */
let recentLines: string[] = []

function ensureOverlay(): HTMLElement {
  const existing = document.getElementById(OVERLAY_ID)
  if (existing) return existing
  const box = document.createElement('div')
  box.id = OVERLAY_ID
  box.style.cssText = [
    'position:fixed',
    'left:12px',
    'bottom:12px',
    'z-index:2147483647',
    'max-width:92vw',
    'padding:6px 8px',
    'border:1px solid #0f0',
    'border-radius:4px',
    'background:rgba(0,0,0,.86)',
    'color:#0f0',
    'font:12px/1.45 monospace',
    'white-space:pre-wrap',
    'word-break:break-all',
    'user-select:text',
    'pointer-events:auto',
  ].join(';')
  box.title = `${MARKER} 诊断读数，可选中复制`

  const banner = document.createElement('div')
  banner.id = `${OVERLAY_ID}-banner`
  banner.textContent = READY_TEXT
  banner.style.cssText = 'color:#8f8;user-select:text'

  const lines = document.createElement('div')
  lines.id = `${OVERLAY_ID}-lines`
  lines.style.cssText = 'margin-top:4px;user-select:text'

  const button = document.createElement('button')
  button.id = COPY_ID
  button.type = 'button'
  button.textContent = '复制读数'
  button.style.cssText = [
    'margin-top:6px',
    'padding:2px 8px',
    'border:1px solid #0f0',
    'border-radius:3px',
    'background:transparent',
    'color:#0f0',
    'font:11px monospace',
    'cursor:pointer',
    'pointer-events:auto',
  ].join(';')
  button.addEventListener('click', () => {
    const text = recentLines.length > 0 ? recentLines.join('\n') : READY_TEXT
    // 剪贴板不可用（jsdom／无权限／老浏览器）一律静默，绝不弹窗。
    try {
      const clipboard = navigator.clipboard as Clipboard | undefined
      if (clipboard && typeof clipboard.writeText === 'function') {
        void clipboard.writeText(text).catch(() => {})
      }
    } catch {
      // 忽略：复制失败不影响取证件
    }
  })

  const hint = document.createElement('div')
  hint.textContent = '粘贴给我即可'
  hint.style.cssText = 'margin-top:2px;opacity:.75;font-size:11px'

  box.append(banner, lines, button, hint)
  document.body.appendChild(box)
  return box
}

function renderOverlay(): void {
  ensureOverlay()
  const lines = document.getElementById(`${OVERLAY_ID}-lines`)
  if (lines) {
    lines.textContent = recentLines.length > 0 ? recentLines.join('\n') : EMPTY_TEXT
  }
}

/**
 * 挂探针。`force` 只给单测用（vitest 里 `import.meta.env.VITE_KEY_PROBE` 不设）；
 * `lookup` 同理，只用来覆盖「命令取不到记 missing」这一支。
 * 返回卸载函数：移除两条监听与读数条。
 */
export function startKeyProbe(
  options: { force?: boolean; lookup?: CommandLookup } = {},
): () => void {
  if (options.force !== true && import.meta.env.VITE_KEY_PROBE !== '1') return () => {}
  const lookup: CommandLookup = options.lookup ?? commandByName

  recentLines = []
  // 开机就显示读数条：有绿框＝探针装上了，否则「没有条」会被误读成「键没到」。
  renderOverlay()

  let pending: { event: KeyboardEvent; record: ProbeRecord } | null = null

  const onCapture = (event: KeyboardEvent): void => {
    const kind: ProbeKind | null = isProbeKey(event)
      ? 'probe'
      : isOtherCtrlShift(event)
        ? 'other'
        : null
    if (!kind) return
    const view = findView()
    const target = describeTarget(event.target)
    const active = document.activeElement instanceof Element ? document.activeElement : null
    const activeInfo = describeTarget(active)
    const candidates = matchCandidates(event)
    const record: ProbeRecord = {
      kind,
      key: clamp(event.key, 20),
      code: event.code,
      keyCode: event.keyCode,
      ctrl: event.ctrlKey,
      shift: event.shiftKey,
      alt: event.altKey,
      meta: event.metaKey,
      // jsdom 不实现 getModifierState；取不到按 false（缺字段比抛出好）。
      altGraph:
        typeof event.getModifierState === 'function' ? event.getModifierState('AltGraph') : false,
      composing: event.isComposing === true || event.keyCode === 229,
      repeat: event.repeat,
      targetTag: target.tag,
      targetClass: target.cls,
      targetInContent: target.inContent,
      activeTag: activeInfo.tag,
      activeClass: activeInfo.cls,
      activeInContent: activeInfo.inContent,
      focusInEditor: view?.hasFocus ?? false,
      preventedAtCapture: event.defaultPrevented,
      preventedAfterBubble: false,
      docLenBefore: docLenOf(view),
      docLenAfter: -1,
      wouldMatchCtrlShift0: candidates.zero,
      wouldMatchCtrlShiftParen: candidates.paren,
      lineIsAtx: isAtxLine(view),
      handledBy: 'none',
      bodyReturn: 'na',
    }
    pending = { event, record }
  }

  /**
   * 冒泡阶段：CM6 的 domEventHandlers 都挂在 contentDOM 上，先于 window 冒泡到这里。
   * `kind=other` 只记录、不跑兜底、不 preventDefault。
   * `preventedAfterBubble === true` 或 doc 变了＝CM6 已处理，一律不碰（防双跑）。
   */
  const onBubble = (event: KeyboardEvent): void => {
    if (!pending || pending.event !== event) return
    const { record } = pending
    pending = null
    const view = findView()
    record.preventedAfterBubble = event.defaultPrevented
    record.docLenAfter = docLenOf(view)
    if (
      record.kind === 'probe' &&
      // 兜底只救 Ctrl+Shift+0 这一枚：Digit1–9 也记 probe 行（用来判数字行有无到达渲染层），
      // 但绝不跑命令——否则锋哥拿 Ctrl+Shift+5 做对照时会把标题行改成正文。
      record.code === 'Digit0' &&
      !record.preventedAfterBubble &&
      record.docLenAfter === record.docLenBefore &&
      view
    ) {
      // 兜底：直接跑正文命令，跑完复读 docLen 判定是否真改文。
      event.preventDefault()
      const command = lookup('block.body')
      if (!command) {
        record.bodyReturn = 'missing'
      } else {
        try {
          record.bodyReturn = command.run(view) === true ? 'true' : 'false'
        } catch {
          record.bodyReturn = 'false'
        }
      }
      record.docLenAfter = docLenOf(view)
    }
    if (record.kind === 'probe') {
      record.handledBy = record.preventedAfterBubble
        ? 'cm6'
        : record.docLenAfter !== record.docLenBefore
          ? 'window'
          : 'none'
    }
    emit(record)
  }

  document.addEventListener('keydown', onCapture, true)
  window.addEventListener('keydown', onBubble)
  return () => {
    document.removeEventListener('keydown', onCapture, true)
    window.removeEventListener('keydown', onBubble)
    pending = null
    recentLines = []
    document.getElementById(OVERLAY_ID)?.remove()
  }
}
