import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { defaultKeymap, history, historyKeymap, redo } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { Compartment, EditorState, StateEffect, type Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import {
  activeLineHighlight as activeLineHighlightExtension,
  applyScrollRestore,
  captureScrollRestore,
  createPreviewExtension,
  findExtension,
  findSnapshot,
  flushActiveTableCellEdit,
  focusMode as focusModeExtension,
  goToBlock,
  phaseBegin,
  phaseEnd,
  pasteHtml,
  phaseViewBegin,
  plainTextPaste,
  setActiveLineHighlight,
  setPlainTextClipboardReader,
  setFocusMode,
  setPreviewTheme,
  setTableEdit,
  setTypewriterMode,
  tableEditDiagCounters,
  themeExtension,
  typewriterMode as typewriterModeExtension,
  type FindSnapshot,
  type MenuHost,
  type PreviewOptions,
  type RenderError,
  type ScrollRestoreCounters,
  type ScrollRestoreHandle,
} from '@md-studio/editor-core'
import { DOCUMENT_DROP_OPEN } from '../shared/documents'
import { healStuckComposition } from './composition-heal'
import { scrollJumpProbeExtension } from './scroll-jump-probe'
import { createDocumentSessions, type DocumentSessions } from './document-sessions'
import { previewOptionsSignature, shouldReconfigurePreview } from './preview-reconfigure'
import { logModeSwitchDone, logModeSwitchError, logModeSwitchStage } from '../services/mode-switch-diag'
import { readHostBridge } from '../services/electron-file-service'
import { clampScrollTop, resolveRestorePos } from './scroll-restore'
import { editorWidgetRegistry } from './widget-registry'
import type { EditorSelfCheckProbe } from '../self-check/types'

export interface MarkdownEditorHandle {
  /** 编辑器当前 Markdown（真值来源是 CM6 文档，不是 React state）。 */
  getText(): string
  /** 整体替换当前文档（打开文件 / 测试桥载入）；同步生效。 */
  setText(text: string): void
  focus(): void
  /**
   * M1-145：当前是否持有焦点。切标签前判「焦点本来在编辑器内」，切回后据此交回焦点
   * （mousedown 里读，此刻浏览器的焦点转移还没发生，读到的就是切走前的归属）。
   */
  hasFocus(): boolean
  /** 关闭标签时丢掉该标签的 `EditorState`，避免重开同名文件捡到旧撤销栈。 */
  disposeDocument(docKey: string): void
  /** 重载（M1-7）：丢弃 `EditorState` 重建，撤销栈与光标一起归零。 */
  reloadDocument(docKey: string, text: string): void
  /** 当前激活标签的 key（测试桥用）。 */
  activeKey(): string | null
  /**
   * 大纲/搜索跳转：把窗口滚动到 `from` 并把光标放到块首（M0-6）。
   * 只用 offset，不按行反算——CRLF 与混合换行下按行算必错位。
   */
  goToBlock(from: number): boolean
  /**
   * M1-208 文内锚点：把窗口滚到 `from`（垂直居中），**不动选区、不动焦点、不抢焦点**。
   *
   * 与 `goToBlock` 的分界：那条是「跳转并把光标放到块首」的用户主动跳转，会给正在
   * 写的人换光标位；预览里点 `[文字](#slug)` 时人还在别处读，只该滚动——
   * 实现只用 `EditorView.scrollIntoView` 的 effect（先例 find.ts `revealCurrent`），
   * 不 dispatch selection。编辑器未挂载返回 false，由调用方上状态栏。
   */
  revealBlock(from: number): boolean
  /** M1-1「复制为 HTML」取选区源码：from/to 与 CodeMirror 选区同一 offset 坐标系。 */
  sliceText(from: number, to: number): string
  /** M1-1 测试桥：当前 CM6 view（仅 `?e2e=1` 桥消费）；编辑器未挂载为 null。 */
  getView(): EditorView | null
  /**
   * M1-143 测试桥：最近一次 `applyScrollRestore` 的计数器（**同一个对象**，跨调用读它
   * 会看到收敛循环原地更新的 `stopReason`）；还没发生过恢复返回 null。
   */
  getScrollRestoreCounters(): ScrollRestoreCounters | null
  /**
   * M1-270 产品内自检的观测腿：在 contentDOM 上挂只读 `input`/`keydown` 计数器，并用
   * `Compartment` 装一条 `updateListener` 数 `docChanged` 事务。三个回调体内除计数自增
   * 外零语句（不 `preventDefault`、不 `stopPropagation`、不碰 doc/selection）。
   *
   * 为什么要挂在编辑器侧：自检跑起来要的正是「字到达 contentDOM 了没有」与「事务进
   * doc 了没有」这两层读数，只有这里同时握得住 `contentDOM` 与 view；自检模块因此
   * 连 `insertText` 这种字面都不出现（§5.3 静态扫描要可机检）。
   *
   * 返回 `null`＝编辑器未挂载。`stop()` 幂等，调用后三面注册全撤（跑完零残留）。
   */
  beginSelfCheckProbe(): EditorSelfCheckProbe | null
}

/**
 * M1-3：查找快照逐字段比较（含 opts 三态）。命中簿每次更新都刷，只有真变化
 * 才值得推 React——没有这层，每个键入事务都会白跑一次 App setState。
 */
function sameFindSnapshot(a: FindSnapshot, b: FindSnapshot): boolean {
  return (
    a.open === b.open &&
    a.mode === b.mode &&
    a.query === b.query &&
    a.total === b.total &&
    a.current === b.current &&
    a.invalid === b.invalid &&
    a.opts.regex === b.opts.regex &&
    a.opts.word === b.opts.word &&
    a.opts.caseSensitive === b.opts.caseSensitive
  )
}

/**
 * M1-114：编辑器「回声账本」每标签容量（见 `emittedRef`）。只需要覆盖「连续插入的
 * 几拍」，取小值——账本越大，「外部把文本改回某个我们曾写过的旧内容」被误判成自己
 * 旧影的窗口就越长。
 */
const ECHO_LEDGER_MAX = 16

export interface MarkdownEditorProps {
  /**
   * 标签身份（`packages/host` 的 `tab.id`）。同一个 key 永远复用同一个
   * `EditorState`：撤销栈、光标、选区都在里面，切标签是 `view.setState`。
   */
  readonly docKey: string
  readonly value: string
  readonly onChange: (text: string, docKey: string) => void
  /** 相对资源基准；未命名文档为 null。变化时只重建预览扩展，不重建文档。 */
  readonly docPath?: string | null
  readonly mode?: 'hybrid' | 'source'
  readonly theme?: 'light' | 'dark'
  readonly resolveAsset?: (src: string, docPath: string | null) => string | null
  readonly openLink?: (href: string) => void
  /** M1-61：Ctrl+单击图片＝打开图片，与右键菜单「打开图片」同一条通道（menuHost.openPath）。 */
  readonly openImage?: (src: string) => void
  /** M1-1 右键菜单宿主；不传 = 不挂 contextmenu 监听（浏览器预览保留原生菜单）。 */
  readonly contextMenuHost?: MenuHost
  readonly onRenderError?: (error: RenderError) => void
  /**
   * 光标/选区变化（M0-6 大纲高亮用）。`offset` 是 UTF-16 offset，
   * 与 `OutlineNode.from` 同一坐标系；`docKey` 是标签身份，用来丢弃过期回调。
   */
  readonly onCursorChange?: (offset: number, docKey: string) => void
  /**
   * 查找快照变化（M1-3，FindPanel 的唯一数据源）。`findExtension` 的命中簿每次
   * CM6 更新都会刷，这里逐字段比对后只在真变化时推——键入、开关、替换、开合、
   * 切标签各推一次，面板按快照渲染。`docKey` 同 `onCursorChange`：丢弃过期回调。
   */
  readonly onFindSnapshot?: (snapshot: FindSnapshot, docKey: string) => void
  /**
   * M1-82 粘贴图片：剪贴板事件里带 `image/*` 文件时接管（preventDefault），
   * 字节交给上层落盘并插入相对路径。不传＝不接管，粘贴走默认行为。
   */
  readonly onPasteImage?: (blob: Blob, mime: string, docKey: string) => void
  /**
   * M1-82 兜底：剪贴板里**没有任何文字/HTML 载荷**、也没有图片文件时，向宿主
   * 读一次剪贴板位图（Electron 的 `clipboard.read()`）。只在「本来也没东西可粘」
   * 的情况下触发，所以不会出现「文字粘一次、图片再插一次」的双份。
   */
  readonly onPasteImageFromClipboard?: (docKey: string) => void
  /**
   * M1-83 拖入图片／M1-84 拖入其它附件：drop 里带**非文档**文件时接管（preventDefault +
   * 停冒泡），文件交给上层走「复制进 assets/ + 插语法」。md 家族文件**故意不接管**，
   * 让它继续冒泡到外层「拖入 md 打开」通道。不传＝不接管，drop 一律交给外层容器。
   */
  readonly onDropFiles?: (files: readonly File[], docKey: string) => void
  /**
   * M1-86 专注模式：true＝只高亮光标所在段落、其余行淡化。真值在设置里（App 传下来），
   * 编辑器只消费——装饰扩展常驻、开关走 `setFocusMode` effect，不重建 `EditorState`。
   * 不传＝关闭。
   */
  readonly focusMode?: boolean
  /**
   * M1-87 打字机模式：true＝光标行始终居中（长文档写作视线不跑）。真值在设置里
   * （App 传下来），编辑器只消费——扩展常驻、开关走 `setTypewriterMode` effect，
   * 不重建 `EditorState`。不传＝关闭（关闭态 Core 的 listener 直接 return，零开销）。
   */
  readonly typewriterMode?: boolean
  /**
   * M1-261 光标行淡底色：true＝光标所在行铺一层淡底色。真值在设置里（App 传下来），
   * 编辑器只消费——扩展常驻、开关走 `setActiveLineHighlight` effect，不重建
   * `EditorState`。**与上面两个模式相反：不传＝开**（设置默认值是 `true`，票面
   * 定案）——默认关等于这一票没做。
   */
  readonly activeLineHighlight?: boolean
  /**
   * M1-125 测试缝（QA 判据 v1.4 §1 第 4 条「在途面覆盖闭合」）：把 `PreviewOptions`
   * 的 `testHooks` 原样透传进预览扩展，测试桥据此取到 `pendingBlocksOf`（在途块集合）。
   * **只在 `?e2e=1` 下由 App 传入**，产品路径零引用、不传＝不挂（`createPreviewExtension`
   * 侧是可选项）。读数语义归 `editor-core`：无 field 时该回调返回 null。
   */
  readonly testHooks?: PreviewOptions['testHooks']
}

/**
 * CM6 编辑器外壳（W0-5 / M0-7）。
 *
 * 编辑器**不拥有**文档身份：文件路径、脏标记、保存由 `App` 管；这里管的是
 * 「每个标签一个 `EditorState`」。切换标签只换 state（`document-sessions.ts`），
 * 不往同一个 doc 里灌文本——后者会把撤销历史串台。
 */
/**
 * M1-270 机检读口（§5.1／§5.2「不点不跑／跑完零残留」）：在役自检观测腿的条数。
 *
 * 不是测试专用后门——它读的是真实挂载计数，产品路径同样是 0；面板跑完把这里读回 0
 * 才算零残留。真值只由 `beginSelfCheckProbe`／`stop()` 增减，别处不许写。
 */
const selfCheckProbeCounters = { active: 0, inputListeners: 0, keydownListeners: 0, updateListeners: 0 }

/** 当前在役的自检观测腿条数（0＝无监听、无 `updateListener`）。 */
export function activeSelfCheckProbes(): number {
  return selfCheckProbeCounters.active
}

/** §5.1／§5.2 的零残留读数面：在役腿数＋三类挂载点条数（跑完应全 0）。 */
export interface SelfCheckProbeCounters {
  readonly active: number
  readonly inputListeners: number
  readonly keydownListeners: number
  readonly updateListeners: number
}

export function readSelfCheckProbeCounters(): SelfCheckProbeCounters {
  return { ...selfCheckProbeCounters }
}

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(
  function MarkdownEditor(props, ref): React.JSX.Element {
    const containerRef = useRef<HTMLDivElement>(null)
    const viewRef = useRef<EditorView | null>(null)
    const sessionsRef = useRef<DocumentSessions | null>(null)

    // 回调与预览选项走 ref：避免因为父组件重渲染就把编辑器重建掉
    const onChangeRef = useRef(props.onChange)
    const onCursorChangeRef = useRef(props.onCursorChange)
    const onFindSnapshotRef = useRef(props.onFindSnapshot)
    /** 上一次推送的快照：逐字段比对用，跨标签保留（切回来快照没变就不重推）。 */
    const findSnapRef = useRef<FindSnapshot | null>(null)
    const propsRef = useRef(props)
    const docKeyRef = useRef(props.docKey)
    const initialValueRef = useRef(props.value)
    /**
     * M1-114：自己写出去的文本「回声账本」（按标签分桶：`docKey → 最近若干次 onChange`）。
     *
     * 父组件的 `value` 是 React state，**必然滞后**于 CM 文档：一次插入刚 `dispatch`、
     * 父组件还没用新值重渲染时，上一拍 commit 的 passive effect 仍会拿更旧的
     * `props.value` 跑。它原来只按 `current === props.value` 字符串全等判「是不是自己」，
     * 不等就当成「外部改文本」→ 整篇覆盖，把窗口内刚插入的那条打掉；整篇替换又让光标按
     * change map（assoc −1）回到 0，下一条插入落行首＝顺序反转（M1-114 拖入多附件
     * 丢链接的形态）。
     *
     * 判据：`props.value` 若是我自己此前写出去的文本，那只是旧影，不是外部改动。
     * 账本在**接受一次外部覆盖**之后清空（外部改文本基本不会等于刚写出去的旧影；
     * 清空让「外部把文本改回某个旧内容」不被长期误判）。
     */
    const emittedRef = useRef(new Map<string, string[]>())
    /** 每个标签一个 Compartment：切标签后仍能按标签重配预览扩展（docPath 不同）。 */
    const compartmentsRef = useRef(new Map<string, Compartment>())
    /**
     * M1-108：每个标签的 state 建好时，compartment 里装的那份 preview options 签名。
     * 切标签时用它判「新建腿是否真需要再重配一次」——没有记录＝未知，按需要重配处理。
     */
    const previewSigRef = useRef(new Map<string, string>())
    /**
     * M1-108：**同一帧**里已被「新建腿跳过」覆盖的 key＋签名。产品开档时 `docKey` 与
     * `docPath` 同帧都变：切标签 effect 跳过重配之后，后面的「预览选项变化」effect 还会
     * 因 `docPath` 变化再派发一次冷建（它不带阶段计时，只数阶段计数会看成修好了）。
     * 记下这一帧已装的签名交给那个 effect 消费一次；签名不等（真换了选项）照旧派发。
     */
    const skipOptionsReconfigureRef = useRef<{ key: string; signature: string } | null>(null)
    /**
     * M1-143（ADR-0021 路 A）：正在跑的收敛循环句柄。切走／重载／卸载时必须 `cancel()`——
     * 循环写的是同一个共享 `scrollDOM`，不弃权就会和新标签的恢复互相踩。
     */
    const restoreHandleRef = useRef<ScrollRestoreHandle | null>(null)
    /**
     * M1-143：最近一次 `applyScrollRestore` 的计数器对象（测试桥只读口；QA 2026-11-21
     * 契约——**跨调用读同一个对象**，不每次新建，收敛循环在对象上原地改 `stopReason`）。
     * 不随切标签清空（「最近一次」语义），`null` 表示还没发生过任何一次恢复。
     */
    const lastCountersRef = useRef<ScrollRestoreCounters | null>(null)

    useEffect(() => {
      onChangeRef.current = props.onChange
      onCursorChangeRef.current = props.onCursorChange
      onFindSnapshotRef.current = props.onFindSnapshot
      propsRef.current = props
    })

    /** M1-114：记一笔「这文本是编辑器自己写出去的」。 */
    const recordEcho = (key: string, text: string): void => {
      const bucket = emittedRef.current.get(key) ?? []
      bucket.push(text)
      if (bucket.length > ECHO_LEDGER_MAX) bucket.splice(0, bucket.length - ECHO_LEDGER_MAX)
      emittedRef.current.set(key, bucket)
    }

    /**
     * M1-114：这拍 `props.value` 是不是我自己写出去的旧影（而不是外部改的文本）。
     * 只做否证用——判成旧影就**不覆盖**，等父组件把最新值补上来。
     */
    const isOwnEcho = (key: string, text: string): boolean =>
      (emittedRef.current.get(key) ?? []).includes(text)

    /**
     * M1-3：读当前查找快照，与上次不同才推。扩展数组序保证 findExtension 的
     * 命中簿刷新（onFrame）先于本调用，读到的 total/current 是本帧的。
     */
    const pushFindSnapshot = (): void => {
      const view = viewRef.current
      if (!view) return
      const snapshot = findSnapshot(view)
      const previous = findSnapRef.current
      if (previous && sameFindSnapshot(previous, snapshot)) return
      findSnapRef.current = snapshot
      onFindSnapshotRef.current?.(snapshot, docKeyRef.current)
    }

    /**
     * M1-86／M1-174：专注模式开关的唯一补派发点（设置回流且值真变更）。
     *
     * 历史：M1-86 时开关值活在 `StateField` 里，而新建的 `EditorState` 一律是关闭态
     * （挂载、`switchTo` 到没缓存的标签、M1-7 `reloadDocument` 重建都算），所以那四处
     * 「换 state 之后」都要补派发一次，漏一处就是「设置里开着、界面不淡化」。那套补派发
     * 当年被 M1-86 裁定自认作**冗余**，原句「冗余，随下次动这块时评估删」。
     *
     * **m1-174 已删**（ADR-0023 Decision 3）：初值改由 `focusMode({initial})` 的 facet
     * 烘进 state，`focusField.create` 直接读真值——新 state 出生即带当前设置，那四处
     * 补派发没有存在理由了。现在只剩设置真的变了（`props.focusMode` 变化）这一条腿，
     * 读 `propsRef` 的理由随之只剩「闭包拿到的是挂载时 props」。
     *
     * **不变的一条（M1-86 裁定沿革 #5，Chief 2026-11-17 批准 `7b0f734` 时定）**：重建
     * 的唯一真相在 `focusMode` field 里——覆盖型变更（空篇插入/全选重打/全删后 undo）
     * 由 field 自己全量重建；不许在这里再长出任何装饰构造逻辑。
     */
    const syncFocusMode = (view: EditorView): void => {
      // M1-103 阶段计时（Chief 2026-11-20 批）：包函数体而不是调用点——同一 commit
      // 里切标签腿（`switchTo` 后）与设置 effect 腿都会进，按名累加即可，count 直接
      // 回答「每帧跑了几次」。量到的是 setFocusMode 这一笔事务应用：关态 OFF 共享
      // 常量零工作，开态全量 buildDimSet 计在这里。未开启时 0 哨兵直通、零分配。
      const tSync = phaseBegin('focusModeSync')
      view.dispatch({ effects: setFocusMode.of(propsRef.current.focusMode === true) })
      phaseEnd('focusModeSync', tSync)
    }

    /**
     * M1-87／M1-174：打字机模式开关的唯一补派发点（设置回流且值真变更），
     * 与 `syncFocusMode` 完全同构——历史与删除理由见上面那段 docblock。
     *
     * 派发的是**幂等布尔开关**，不是第二份滚动真值：居中/死区/clamp 全在
     * `editor-core` 的扩展里。`view.dispatch` 必须把 effect 包进 transaction spec
     * ——裸传 effect 会被 CM6 静默丢掉、不报错（M1-86/M1-87 各栽一次）。
     */
    const syncTypewriterMode = (view: EditorView): void => {
      // M1-103 阶段计时：同 syncFocusMode——包函数体、按名累加，关态 listener 纯
      // effect 直接 return（typewriter-mode.ts 的 field listener），预期 <1ms；
      // 这段的作用是把「黑洞」从三段之一排除。未开启时 0 哨兵直通、零分配。
      const tSync = phaseBegin('typewriterModeSync')
      view.dispatch({ effects: setTypewriterMode.of(propsRef.current.typewriterMode === true) })
      phaseEnd('typewriterModeSync', tSync)
    }

    /**
     * M1-261 光标行淡底色：与 `syncFocusMode`／`syncTypewriterMode` 同构——开关值活在
     * Core 的 `active-line-highlight.ts` 里（per-view `Compartment`＋镜像 field），而
     * **新建的 `EditorState` 是「挂载初值」态**（挂载、`switchTo` 到没有缓存的标签、
     * M1-7 `reloadDocument` 重建都算）。所以每次换 state 之后按当前设置补派发一次；
     * 漏一处就是「设置里关着、界面上还亮着」，而且后面没有 prop 变化能把它救回来
     * （M1-86／M1-87 同款真缺口的第三种形态）。
     *
     * 读 `propsRef` 不用 props 直读：`reloadDocument` 是命令式入口，闭包拿到的是挂载时
     * 的 props。**不传＝开**（设置默认 `true`，见 props 注释）；派发的是幂等布尔开关，
     * 不是第二份真值——装饰、类名、多光标语义全归 CM6 原生 `highlightActiveLine()`。
     */
    const syncActiveLineHighlight = (view: EditorView): void => {
      view.dispatch({ effects: setActiveLineHighlight.of(propsRef.current.activeLineHighlight !== false) })
    }

    /**
     * M1-125（ADR-0017「机制定形」，Chief 2026-11-20 令）：预览主题的运行时出口
     * ——`setPreviewTheme` StateEffect 直改 field 内 env（不可变替换＋视口重算），
     * **不重建扩展实例**。`PreviewOptions.theme/themeId` 自本票起只是「初装值」。
     *
     * 为什么仍要「换 state 后补派发」：主题是**每个 `EditorState` 一份**的 field 状态
     * （adapter 的 env 持在 field 里）。休眠标签的 state 是建它那一刻的主题；切回来
     * 若只靠重建签名判定，主题已经不在签名里了（M1-125 收窄），必须显式补发一次。
     * 载荷一律取 `propsRef.current.theme`——与设置 effect 腿同一个来源，不另存一份
     * 主题真值。相等派发由 `editor-core` 侧 eq 兜成零成本 no-op（`nextEnvOf` 返回
     * 原对象），所以这里不做「值没变就不派发」的本地判重。
     *
     * 与 `syncFocusMode`/`syncTypewriterMode` 同构：调用点在「换 state 之后」。
     * 挂载腿不补（`new EditorView` 的 state 就是用当前 options 建的）。
     */
    const syncPreviewTheme = (view: EditorView): void => {
      view.dispatch({ effects: setPreviewTheme.of({ theme: propsRef.current.theme ?? 'light' }) })
    }

    const compartmentOf = (key: string): Compartment => {
      let compartment = compartmentsRef.current.get(key)
      if (!compartment) {
        compartment = new Compartment()
        compartmentsRef.current.set(key, compartment)
      }
      return compartment
    }

    const previewExtension = (): Extension => {
      const current = propsRef.current
      const options: PreviewOptions = {
        widgets: editorWidgetRegistry(),
        mode: current.mode ?? 'hybrid',
        theme: current.theme ?? 'light',
        docPath: current.docPath ?? null,
        resolveAsset: current.resolveAsset,
        openLink: current.openLink,
        openImage: current.openImage,
        contextMenuHost: current.contextMenuHost,
        onRenderError: current.onRenderError,
        testHooks: current.testHooks,
      }
      return createPreviewExtension(options)
    }

    /**
     * M1-82：粘贴事件分流。返回 true＝已接管（拦掉默认粘贴）。
     *
     * 优先级刻意如此：
     * ① 有 `image/*` 文件 → 接管（截图工具、网页图片、Office 复制都走这条）；
     * ② 没有图片文件但也没有任何文字类载荷 → 问宿主读剪贴板位图（有些来源只放
     *    bitmap 不放文件，此时 Chromium 给的 files 是空的）；
     * ③ 其余（普通文字/HTML 粘贴）→ 一律放行，不碰默认行为。
     */
    const handlePaste = (event: ClipboardEvent, key: string): boolean => {
      const data = event.clipboardData
      const onPaste = propsRef.current.onPasteImage
      if (!data || !onPaste) return false
      const files = data.files ? Array.from(data.files) : []
      const image = files.find((file) => typeof file.type === 'string' && file.type.startsWith('image/'))
      if (image) {
        event.preventDefault()
        onPaste(image, image.type, key)
        return true
      }
      const fromClipboard = propsRef.current.onPasteImageFromClipboard
      const types = data.types ? Array.from(data.types) : []
      const hasTextual = types.some(
        (type) => type === 'text/plain' || type.includes('text/html') || type.includes('text/uri-list'),
      )
      if (fromClipboard && !hasTextual) fromClipboard(key)
      return false
    }

    /**
     * M1-84 三分类：`dropped` 里去掉 md 家族（md/markdown/mdown/mdx）后就是编辑器该
     * 接管的那些——图片与普通附件都由上层两条落盘腿处理。文档家族的判据只认
     * `DOCUMENT_DROP_OPEN`（`shared/documents` 派生），UI 侧不另写扩展名。
     */
    const takeoverFilesOf = (data: DataTransfer | null): File[] => {
      if (!data) return []
      const files = data.files ? Array.from(data.files) : []
      return files.filter((file) => !DOCUMENT_DROP_OPEN.test(file.name))
    }

    /**
     * M1-83/M1-84：drop 事件分流。返回 true＝已接管（对 CM6 内建处理器而言）。
     *
     * 三件事分开做，**拦默认 ≠ 停冒泡**：
     * - `preventDefault`：任何文件 drop 都拦。CM6 内建 drop 会把文件当文本插进光标处，
     *   对 md 家族就是「拖进来的文档内容被插进当前文档」，M1-84 三分类里 md 只该被外层
     *   打开，所以这层默认行为一律掐掉；
     * - `stopPropagation`：**只有存在非文档文件时**才停。外层 `main` 上挂着「拖入 md
     *   打开」的 drop 通道，停了冒泡 md 家族就永远打不开（M1-84 验收②）；
     * - 交口：只把非文档文件交给上层（图片/附件两条落盘腿在上层再分）。
     */
    const handleDrop = (event: DragEvent, key: string): boolean => {
      const onDropFiles = propsRef.current.onDropFiles
      if (!onDropFiles) return false
      if (!event.dataTransfer || (event.dataTransfer.files?.length ?? 0) === 0) return false
      const takeover = takeoverFilesOf(event.dataTransfer)
      event.preventDefault()
      if (takeover.length > 0) {
        event.stopPropagation()
        onDropFiles(takeover, key)
      }
      return true
    }

    /**
     * dragover 只负责「允许落下」：drop 期间 `dataTransfer.files` 在部分来源下为空，
     * 这里按 `items` 里有没有文件项判，不看扩展名（判据统一收在 drop 里）。
     */
    const handleDragOver = (event: DragEvent): boolean => {
      if (!propsRef.current.onDropFiles) return false
      const items = event.dataTransfer?.items ? Array.from(event.dataTransfer.items) : []
      if (!items.some((item) => item.kind === 'file')) return false
      event.preventDefault()
      event.stopPropagation()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
      return true
    }

    /** 一个标签的完整扩展集；`history()` 的撤销栈随 state 独立。 */
    const extensionsOf = (key: string): Extension[] => [
      // M1-37：开启 ctrl/cmd 加选（CM6 `addsSelectionRange` 分支的前提 facet）。
      // 不开它，多选在产品里全局不可用——纯文本加选与表格 cell 加选（M1-27 回归⑥
      // 语义：首段保留、追加段落在 cell 内容区间）都走不通。扩展层语义钉在
      // editor-core `table-mouse-selection.test.ts`，这里只落产品开关，零语义改动。
      EditorState.allowMultipleSelections.of(true),
      history(),
      // M1-81：historyKeymap 的重做别名 `{key:"Mod-y", mac:"Mod-Shift-z"}` 使
      // Ctrl+Shift+Z 只存在于 mac，`{linux:"Ctrl-Shift-z"}` 只在 linux——Windows
      // 真机重做只剩 Ctrl+Y（0.8.1 锋哥实证）。平台中立补一条：非 mac 上 Mod=Ctrl，
      // 即 Windows Ctrl+Shift+Z；mac/linux 与既有 redo 别名同键同令（keymap 数组
      // 内先匹配先中，重复无行为差），不改既有键位、不动菜单层 role:'redo'。
      keymap.of([
        // M1-236：Ctrl+/ 归产品（App.tsx 的源码/混合切换分支），CM6 那条
        // `Mod-/`＝`toggleComment` 会把光标所在行包成 `<!-- … -->` 并 preventDefault，
        // 真改写文档（源码模式存盘即污染正文、hybrid 下该段不再渲染）。
        // 2026-11-29 定位结论，见 M1-236 票面；只摘这一条，其余绑定照旧。
        ...defaultKeymap.filter((binding) => binding.key !== 'Mod-/'),
        ...historyKeymap,
        { key: 'Mod-Shift-z', run: redo, preventDefault: true },
      ]),
      // `addKeymap: false`：markdown() 自带的 Enter 绑定优先级低于我们的 `Prec.highest`，
      // 我们的命令在表格里 return false 之后它照样跑 `insertNewlineContinueMarkup`，
      // 于是表格里 Enter 仍插 `> `（M0-12 回归）。关掉它，Enter 只走 editor-core 一个出口；
      // 列表/引用的续行由 shortcuts() 里显式调用 `insertNewlineContinueMarkup` 保住。
      markdown({ addKeymap: false }),
      // 主题（M0-10）：模块级单例，切亮/暗只换根节点 data-theme，不重建编辑器
      themeExtension(),
      EditorView.lineWrapping,
      EditorView.theme({
        '&': { height: '100%' },
        '.cm-scroller': { overflow: 'auto' },
      }),
      // M1-3：查找/替换扩展（编辑器焦点域键位 Ctrl+F/Ctrl+H/Esc 在扩展 keymap 内；
      // 面板焦点域四键由 FindPanel 自处理，Chief 2026-11-14 裁定①）。数组序必须
      // 排在本 updateListener 之前：扩展内的命中簿刷新先跑，随后的快照推送读到的
      // 才是本帧的 total/current。
      findExtension(),
      // M1-86 专注模式：装饰扩展常驻（关闭态零成本，Core 的 OFF 共享常量），
      // 开关只派发 setFocusMode effect，不重建 state。
      // m1-174：当前设置值以 facet 烘进 state——新 state 出生即带真值，不再靠挂载／
      // 切标签／重载之后补派发（那五处已按 ADR-0023 Decision 3 删除）。
      focusModeExtension({ initial: propsRef.current.focusMode === true }),
      // M1-87 打字机模式：扩展常驻（关闭态 listener 直接 return，零开销），
      // 开关只派发 setTypewriterMode effect，不重建 state。初值口径同上。
      typewriterModeExtension({ initial: propsRef.current.typewriterMode === true }),
      // M1-261 光标行淡底色：扩展常驻，装饰由 CM6 原生 `highlightActiveLine()` 供给；
      // 关闭态 reconfigure 成共享空常量（ViewPlugin 整个卸载＝真零成本），开关只派发
      // setActiveLineHighlight effect，不重建 state。初值取挂载那一刻的设置（不传＝开）。
      activeLineHighlightExtension({ enabled: propsRef.current.activeLineHighlight !== false }),
      // R7-5 诊断探针（2.1.3 诊断版）：正文逐字删除时「个别行」仍跳——只在检测到跳动/折行变化/
      // 跨行合并时记 `r7-5-jump`（renderer.log + main.log）；平时零日志，绝不挡编辑。
      scrollJumpProbeExtension(),
      // m1-288「粘贴为纯文本」：命令只 arm 一次性开关（不吞键），开关在置时本扩展在
      // `paste` 事件里取 `text/plain` 原文插入并 preventDefault。`plainTextPaste()` 内部
      // 已 `Prec.high`；这里仍排在 `pasteHtml()` 之前，让「先 plain 后 html」有双保险——
      // 开关会让 `htmlPasteHandler` 见 pending 让路，两层都不许把 HTML 转成 Markdown。
      plainTextPaste(),
      // M1-184 A8：剪贴板 text/html 腿转 Markdown（turndown 在变体内动态 import，
      // 不进首屏 chunk；converter 未就绪/异常/空串一律放行默认腿）。注册顺序与下面
      // 图片腿无关——两条 handler 各自按剪贴板内容让位（见 paste-html.ts 模块头）。
      pasteHtml(),
      // M1-82 粘贴图片接管（只在剪贴板里真有图片时拦，其余粘贴零影响）；
      // M1-83 拖入图片文件接管（dragover 只放行文件项，drop 只接管认得的图片）
      EditorView.domEventHandlers({
        paste: (event, _view) => handlePaste(event, key),
        dragover: (event, _view) => handleDragOver(event),
        drop: (event, _view) => handleDrop(event, key),
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          const text = update.state.doc.toString()
          // M1-114：先记账再上报——「外部与否」的判据是「这文本我写过没有」。
          recordEcho(key, text)
          onChangeRef.current(text, key)
        }
        // 大纲高亮：光标动了才报（输入时光标也动，所以 docChanged 一并算）
        if (update.selectionSet || update.docChanged) {
          onCursorChangeRef.current?.(update.state.selection.main.head, key)
        }
        // M1-3：查找快照逐字段比对后推送（开合/键入/开关/替换都在这里出）
        pushFindSnapshot()
      }),
      compartmentOf(key).of(previewExtension()),
    ]

    useEffect(() => {
      const container = containerRef.current
      if (!container) return

      // m1-288：菜单路径（右键「粘贴为纯文本」）没有 `paste` 事件可取原文，靠 Core 的
      // 250ms 兜底调这个 reader 同步读一次系统剪贴板（`sendSync` 通道
      // `host:clipboard:read-text`）。键路径不走这里——它同步读 `clipboardData`。
      // 浏览器预览包没有 `window.host`，reader 返回 null：不插、不抛。
      setPlainTextClipboardReader(() => readHostBridge()?.clipboard?.readTextSync() ?? null)

      // M1-108：建 state 时把「装进去的那份 options」签名记下来（建 state 与装预览
      // 扩展是同一同步块，这里记的就是 compartment 里那份）。切标签时据此判新建腿。
      const sessions = createDocumentSessions(extensionsOf, (createdKey) => {
        previewSigRef.current.set(createdKey, previewOptionsSignature(propsRef.current))
      })
      sessionsRef.current = sessions

      const key = docKeyRef.current
      const state = sessions.stateOf(key, initialValueRef.current)
      const view = new EditorView({ state, parent: container })
      // M1-103 装载阶段计时（Chief 2026-11-20 接线令）：`new EditorView` 之后立刻开
      // 「构造→首帧」跨段（`viewToFirstFrame`，下一个 rAF 回调闭合）。未开启时
      // `phaseViewBegin` 一次布尔判直接返回，零行为改动。
      phaseViewBegin()
      // 让 sessions 记住初始激活标签，之后切回来才找得到它的 state
      sessions.switchTo(view, key, initialValueRef.current)
      viewRef.current = view
      // m1-174：专注／打字机模式的初值已烘进 state（facet 载真值），挂载不再补派发。
      syncActiveLineHighlight(view)
      // 挂载即报一次光标：大纲初始高亮不该等到第一次点击才出现
      onCursorChangeRef.current?.(view.state.selection.main.head, key)
      // 挂载即推一次查找快照（关闭态）：App 侧有基线，首次开面板的比对才有出发点
      pushFindSnapshot()

      // M1-254：组字计数卡住时，点正文一次就自愈（见 `composition-heal.ts` 头注的机理）。
      // 挂在 scrollDOM 上而不是 contentDOM：正文下方的空白也是「点回正文」的落点，
      // 且 capture 阶段比 Core `blank-click.ts` 的 bubble 监听更早——计数归零后，
      // 那条 `:48` 的组字挡板自然放行，空白点击该落的 caret 照常落下。
      // 「真组字」的判据只留一条：焦点还在编辑器里——这一下是输入法组字过程中的点击，
      // 复位会把没上屏的拼音丢掉，交给输入法自己收尾（#W198 第 3 条：真组字正常路径
      // 不变）。焦点已经离场（锋哥那条）才按「计数卡住」复位。正常点击（计数为 0）
      // 一次布尔读就返回。
      const healOnPointerDown = (event: PointerEvent): void => {
        if (event.button !== 0) return
        if (view.hasFocus) return
        if (!healStuckComposition(view)) return
        view.focus()
      }
      view.scrollDOM.addEventListener('pointerdown', healOnPointerDown, true)

      // M1-254（#W198 真机腿）：`scrollDOM` 带 `tabIndex = -1`（@codemirror/view
      // dist/index.js:7969），点正文外空白时浏览器在 **mousedown 的默认动作**里把焦点
      // 交给 scrollDOM——把 pointerdown 里刚交还 contentDOM 的焦点整帧盖掉（真机探针：
      // pointerdown 结束 activeElement 已是 .cm-scroller，下一帧 rAF 仍在它上面，随后
      // 键入全部落空、doc 长度 0）。掐掉这条默认聚焦：capture 上 preventDefault，
      // 不 stopPropagation——Core `blank-click.ts` 的 pointerdown 监听照常设光标，
      // CM6 自己的 mousedown handler 也照常跑。落点在 contentDOM 内一律不碰：正文上的
      // 点击／拖选／双击选词靠浏览器原生默认动作，破了这三条就是拿焦点修换回编辑体验。
      const keepEditorFocus = (event: MouseEvent): void => {
        if (event.button !== 0) return
        const target = event.target
        if (!(target instanceof Node) || view.contentDOM.contains(target)) return
        event.preventDefault()
        if (!view.hasFocus) view.focus()
      }
      view.scrollDOM.addEventListener('mousedown', keepEditorFocus, true)

      return () => {
        view.scrollDOM.removeEventListener('pointerdown', healOnPointerDown, true)
        view.scrollDOM.removeEventListener('mousedown', keepEditorFocus, true)
        // M1-143：卸载时收敛循环必须弃权，否则它会对着将被销毁的 view 继续写。
        restoreHandleRef.current?.cancel()
        restoreHandleRef.current = null
        view.destroy()
        viewRef.current = null
        sessionsRef.current = null
        compartmentsRef.current.clear()
        previewSigRef.current.clear()
      }
      // 只在挂载时建一次；选项变化走 reconfigure（依赖表刻意留空）
    }, [])

    // 切标签 / 外部换文本（打开、测试桥）。
    // 切标签走 sessions.switchTo：旧 state 原样留在缓存里（撤销栈、光标都在）。
    useEffect(() => {
      const view = viewRef.current
      const sessions = sessionsRef.current
      if (!view || !sessions) return

      const key = props.docKey
      if (key !== docKeyRef.current) {
        // M1-134：先抓旧 key——下面一行就把 docKeyRef 换成新标签了。
        const prevKey = docKeyRef.current
        docKeyRef.current = key
        // M1-108：上一帧留下的「跳过凭据」只对那一帧有效，切标签先清掉。
        skipOptionsReconfigureRef.current = null
        // M1-108：先判这趟是「新建 state」还是「命中缓存」——必须在 switchTo 之前取，
        // switchTo 内部会把新 key 建进缓存（之后 has() 恒真）。
        const cached = sessions.has(key)
        // M1-134：切走前把旧标签的滚动位记进账本。scrollDOM 是跨 state 共享的同一个
        // DOM，此刻读到的还是旧标签的位置（switchTo 一换 state，位置就是新标签的了）。
        // prevKey 恒为真实 key：docKeyRef 初始化自 props.docKey，进这个分支说明它有值。
        // Host 2026-11-21 维护方审阅缺陷修复：记账前判 `has(prevKey)`——关掉的
        // **活动**标签走 `disposeDocument → sessions.dispose` 清账（App.tsx
        // `closeTabById`：dispose 在 dispatch close 之前），下一帧本 effect 拿着刚
        // 清掉的 prevKey 进来，无门就把账写回：账本泄漏＋重开同文件（key 复用）捡
        // 旧滚动位，穿判据⑤。活动标签的 state 必在册（dispose 后 has=false），此门
        // 即区分两种情形；switchTo 之后不再有 rAF 校正（M1-143 去掉，见下）。
        // 回归腿＝QA e2e「滚到中部→关活动标签→重开同文件→应回顶部」。
        if (sessions.has(prevKey)) {
          sessions.rememberScroll(prevKey, {
            top: view.scrollDOM.scrollTop,
            left: view.scrollDOM.scrollLeft,
          })
          // M1-143（ADR-0021 路 A）：同一次切走顺手抓**锚点行快照**。必须在 switchTo
          // 之前——此刻 view 里还是旧标签的文档，capture 解的才是它自己的锚点。
          // 返回 null＝离开那一刻量测失败，照实记 null（恢复侧与「没记过」同义）。
          sessions.rememberAnchor(prevKey, captureScrollRestore(view))
        }
        // M1-143：上一个标签的收敛循环若还在跑，先弃权再换 state——它写的是同一个
        // 共享 `scrollDOM`，不弃权就会和新标签的恢复互相踩。
        restoreHandleRef.current?.cancel()
        restoreHandleRef.current = null
        sessions.switchTo(view, key, props.value)
        // M1-103（Chief 2026-11-20 补令）：产品真实开档腿＝新建 `EditorState` 后
        // `view.setState`（不新建 `EditorView`，挂载那处已在 `new EditorView` 后调过）。
        // Core 口径要求「state 装入 view 完成后」统一调一次 `phaseViewBegin()`；漏这里
        // B 腿的 `viewToFirstFrame` 恒 `'na'`。未开启时一次布尔判直接返回，零行为改动。
        phaseViewBegin()
        // 缓存里的旧 state 带着建它时的预览选项（主题/路径可能变了），补一次重配
        // M1-103 阶段计时（Chief 2026-11-20 批）：tabSwitchReconfigure 包**整句连参数
        // 求值**——`compartmentOf(key)` 与 `previewExtension()` 都在段内，后者走
        // `createPreviewExtension` 每次新建 env/cache/blockCache/StateField/ViewPlugin，
        // 冷建成本是这段的大头，漏在段外会把读数偏小。该段 ⊇ 本次 fieldUpdate
        // （reconfigure 触发的重算父就是它，按名累加、不与 fieldUpdate 相加）。
        // 未开启时 0 哨兵直通、零分配，行为与接线前逐字节一致。
        //
        // M1-108（Chief 2026-11-20 令）：**新建腿 + options 签名一致时不重配**——
        // `extensionsOf` 刚用当前 options 装过同一份 preview 扩展（连 parse 与
        // blockCache 一起建好），再换一个新实例等于把这份冷建白丢一遍（B 腿
        // `tabSwitchReconfigure` 161.6ms 的大头就在这里）。命中腿一律重配：旧 state
        // 带着建它那一刻的 options，与修复前行为逐字节一致。
        const installed = previewSigRef.current.get(key) ?? null
        const current = previewOptionsSignature(propsRef.current)
        if (shouldReconfigurePreview({ cached, installed, current })) {
          const tReconfigure = phaseBegin('tabSwitchReconfigure')
          view.dispatch({ effects: compartmentOf(key).reconfigure(previewExtension()) })
          phaseEnd('tabSwitchReconfigure', tReconfigure)
          // 重配后 compartment 里装的就是当前 options，签名跟着更新。
          previewSigRef.current.set(key, current)
        } else {
          // 新建腿：这条 effect 跳过了重配，但同一帧的「预览选项变化」effect 还会因
          // docPath 变化再派发一次冷建（产品开档必然同帧变 path）。留下凭据让它消费。
          skipOptionsReconfigureRef.current = { key, signature: current }
        }
        // m1-174：新建 state 的初值已由 facet 烘入（见 extensionsOf 处注释），不补派发。
        syncActiveLineHighlight(view)
        // M1-125：主题不在重建签名里了，休眠标签回来必须显式补发一次 setPreviewTheme
        // （见 syncPreviewTheme 注释）。命中腿的重配仍在上面照旧发生（M1-108 不动），
        // 这一笔只保证「主题」这一面即使重配被跳过、被缓存也一定落到新 state 的 env 上。
        syncPreviewTheme(view)
        // 切标签：把新标签自己的光标位置报出去，大纲按它重算高亮（不沿用它标签的）
        onCursorChangeRef.current?.(view.state.selection.main.head, key)
        // 切标签必须手动补推快照：setState 不走 updateListener，不推的话面板会
        // 残留上一个标签的开合与计数（各标签 find 状态随 EditorState 独立保留）
        pushFindSnapshot()
        // M1-143（ADR-0021 路 A）：恢复分两条路，**选路只认两个信号**（Chief 2026-11-21
        // 钉死）——① 有锚点快照 → 交给 editor-core 的 `applyScrollRestore`（首笔落位＋
        // 校验再派发的收敛循环，载体细节在 editor-core）；② 没有锚点（从没抓过／抓失败／doc-changed 后回退）→ 像素
        // 回退。账本里有没有像素值**不参与选路**，它只决定回退分支写哪个数（没账＝
        // 原点，见 `resolveRestorePos`）。
        //
        // 像素回退保留 M1-134 语义：无账也显式写原点——`scrollDOM` 跨 state 共享，
        // 「不动」实际继承旧标签被新文档高度夹过的位置（腿a，Host 维护方审阅）。
        // M1-143 去掉了「下一帧 rAF 再夹一次」：那是唯一跟 CM6 抢的写（QA 2026-11-21
        // 归因实测——第二发把 292,371 写回已被抬高的坐标系，CM6 随即重锚成 231,947）。
        // 首笔落位归 editor-core（ADR-0021「Decision 1 修订·载体策略」，Chief 2026-11-21
        // UTC 15:07 令）：分支 C 由 CM6 在自己的坐标系内落位。**Host 侧分支 C 不直写
        // `scrollTop`**——像素写入只留在分支 A/B，即下面那个 `applyPixelScroll`
        // （无锚点／doc-changed 两条回退路）。
        //
        // 锚点路径为什么不需要额外的首帧写（Chief 2026-11-21 撤回令，机读 @codemirror/view
        // 6.43.15 dist）：`requestMeasure` 是 `rAF(() => measure())`（`dist/index.js:8400`），
        // scrollTarget 就在 measure 循环里应用（`:8288-8293`）；`setState` ＋同 tick 派发
        // effect 会在**同一个 rAF 回调**里完成落位、然后才 paint，中间那帧不会被画出来。
        // 等的是 rAF，不是 paint。再多写一次像素反而是 CM6 锚定抓错块的来源（Core 归因
        // 851 vs 1075），**这条路上不要再加像素写**。
        //
        // left 折行开启下通常为 0，原样回写、由浏览器自行夹取（锚点三元组只管纵向，
        // 与 CM 的 ScrollTarget 同口径）。焦点本票不修（裁定②），不抢焦点。
        const restore = resolveRestorePos(sessions.scrollOf(key))
        const applyPixelScroll = (): void => {
          view.scrollDOM.scrollTop = clampScrollTop(
            restore.top,
            view.scrollDOM.scrollHeight,
            view.scrollDOM.clientHeight,
          )
          view.scrollDOM.scrollLeft = restore.left
        }
        const anchor = sessions.anchorOf(key)
        if (!anchor) {
          applyPixelScroll()
          return
        }
        // 左轴不在锚点里（CM 的 ScrollTarget 同样只管纵向视位），沿用像素账本。
        // 先写左轴再派发恢复（Chief 2026-11-21 令）：写法落在恢复循环装监听之前，
        // 左轴写不会被生效窗判成外部位移；纵向仍由 CM6 的 ScrollTarget 自己落位。
        view.scrollDOM.scrollLeft = restore.left
        const handle = applyScrollRestore(view, anchor)
        lastCountersRef.current = handle.counters
        if (handle.counters.stopReason === 'doc-changed') {
          // 分支 B：文档在离开期间被外部覆盖——editor-core 零写入立即停，这里改走
          // 像素回退。内容比对只在 editor-core 一处，Host 不重复判（ADR 定稿签名）。
          handle.cancel()
          applyPixelScroll()
          return
        }
        // 收敛循环自己收尾（settled／user-scroll／frame-cap），这里不再挂 rAF 夹取。
        restoreHandleRef.current = handle
        return
      }

      // 同一个标签：只有「外部」改文本才覆盖（用户输入已经同步过，等于自己）
      const current = view.state.doc.toString()
      if (current === props.value) return
      // M1-114：这一拍的 `props.value` 是自己先前写出去的旧影（父组件还没重渲染到最新
      // 一拍），不是外部改文本——覆盖回去会打掉窗口内新插入的内容、光标还会被映射回 0。
      // 跳过即可：父组件最新的那次 setState 会把值补上来，下一次 effect 自然相等早退。
      if (isOwnEcho(props.docKey, props.value)) return
      view.dispatch({ changes: { from: 0, to: current.length, insert: props.value } })
      // 真接受了外部覆盖：账本清空，别让「外部把文本改回旧内容」在后续被误判成旧影。
      emittedRef.current.delete(props.docKey)
    }, [props.docKey, props.value])

    /**
     * M1-86 专注模式开关（M1-87 打字机模式、M1-261 光标行淡底色并行走同一条 effect）：设置变了、或切了
     * 标签（每个标签一份 `EditorState`，新建/缓存回来的 state 都可能是关闭态）都按
     * 当前设置补派发一次。
     * 放在切标签 effect 之后：先 `switchTo` 换完 state，再往新 state 上派发。
     */
    useEffect(() => {
      const view = viewRef.current
      if (!view) return
      // m1-174 后这是唯一的补派发点：设置真的变了才需要往在役 state 上推一次
      // （初值烘入只管新建 state；已有 state 不会因为 facet 变了而自己翻）。
      syncFocusMode(view)
      // 打字机模式同款（见 syncTypewriterMode 注释）
      syncTypewriterMode(view)
      // M1-261 光标行同款（见 syncActiveLineHighlight 注释）
      syncActiveLineHighlight(view)
    }, [props.focusMode, props.typewriterMode, props.activeLineHighlight, props.docKey])

    // 预览选项变化（打开文件换了基准目录、切模式）只重配当前标签的扩展。
    // M1-125（ADR-0017）：`theme` 已移出重建签名与依赖表——切主题只派发
    // `setPreviewTheme`（见下面那条 effect），不冷建扩展实例。这条 effect 的依赖表
    // 与 `previewOptionsSignature` 同口径（`mode` / `docPath`），两边必须一起改。
    useEffect(() => {
      const view = viewRef.current
      if (!view) return
      const key = docKeyRef.current
      const signature = previewOptionsSignature(propsRef.current)
      // M1-108：同一帧里切标签 effect 已按这份 options 装好扩展（新建腿跳过重配）时，
      // 这一笔纯属重复冷建——消费凭据后直接返回。签名不等＝选项真变了，照旧重配；
      // 命中腿不会走到这里（它不设凭据，切标签 effect 已经照旧重配过一次）。
      const pending = skipOptionsReconfigureRef.current
      if (pending !== null && pending.key === key && pending.signature === signature) {
        skipOptionsReconfigureRef.current = null
        return
      }
      skipOptionsReconfigureRef.current = null
      // W346 诊断打点（Chief #W363）：重配前后各一行（实际结构＝compartment 重配，
      // 无拆建，阶段名照实取）；done 挂下一次 measure（新视图可交互）。
      const diagMode = propsRef.current.mode ?? 'hybrid'
      logModeSwitchStage('mode-reconfigure-begin', { mode: diagMode, docLen: view.state.doc.length })
      const reconfigureStartedAt = performance.now()
      try {
        // R3-15：切模式/换 docPath 前先把活动格内编辑面的未提交值写回 doc（保持编辑态与
        // 焦点，`flushActiveTableCellEdit`）；否则下面 `setTableEdit.of(null)` 直接清态，
        // textarea 里刚敲的字没进 doc 就被丢掉（锋哥 beta.1 真机格 4②：Ctrl+/ 丢最后一行）。
        // 写回是独立一笔事务（doc 变化），随后仍按 m1-267① 同笔预清 + 重配。
        flushActiveTableCellEdit(view)
        // m1-267①：切模式同笔预清格内编辑态——预清 effect 排在重配之前、同一笔
        // 事务，终结不排微任务（微任务赶不上进行中的 CM6 update）。②（编辑态 field
        // 随装配实例）落地后本笔定位＝同拍显式终结的保险，不许当作重复代码摘除。
        view.dispatch({ effects: [setTableEdit.of(null), compartmentOf(key).reconfigure(previewExtension())] })
      } catch (error) {
        logModeSwitchError('reconfigure-dispatch', error)
        throw error
      }
      // M1-108：compartment 里装的 options 变了，签名跟着更新，切回来时判定才准。
      previewSigRef.current.set(key, signature)
      logModeSwitchStage('mode-reconfigure-end', {
        mode: diagMode,
        docLen: view.state.doc.length,
        ms: Math.round(performance.now() - reconfigureStartedAt),
        // #W384：dispatch 后读现值——同拍若有格编辑面二次物化，teardown-remat 在
        // 本行就能看到，不必等 done（done 在下一 measure 周期）。
        ...tableEditDiagCounters,
      })
      view.requestMeasure({
        // W346：done 行放 measure 周期（新视图可交互）；打点自身吞异常，不影响
        // measure。CM6 的 MeasureRequest.read 必为函数，不许传裸回调。
        read: () => logModeSwitchDone(diagMode, view),
      })
      // 其余选项（resolveAsset/openLink）走 propsRef，不参与重建
    }, [props.docPath, props.mode])

    /**
     * M1-125：主题变化的唯一入口——派发 `setPreviewTheme`（StateEffect），不重配扩展。
     * 依赖表只有 `props.theme`：`docPath`/`mode` 的变化由上面那条 effect 走重配。
     *
     * 挂载帧**不派发**：`new EditorView` 的 state 就是按当前 `props.theme` 建的
     * （`previewExtension()` 的初装值），再补一笔纯属空转。`themeSyncedRef` 记住
     * 「上一次已经落在 env 上的主题」，只有真变化才进 `syncPreviewTheme`。
     *
     * 注意这里**不**做「值没变就不派发」以外的花样：真实变化一律派发一次，载荷取
     * `propsRef.current.theme`；重复派发（如与 restore 腿撞车）由 editor-core 的
     * env eq 兜成零成本 no-op，主题正确性不依赖任何本地判重。
     */
    const themeSyncedRef = useRef(props.theme)
    useEffect(() => {
      const view = viewRef.current
      if (!view) return
      if (themeSyncedRef.current === props.theme) return
      themeSyncedRef.current = props.theme
      syncPreviewTheme(view)
      // 依赖只有 theme：其余 props 变了不该重跑这条
    }, [props.theme])

    useImperativeHandle(
      ref,
      (): MarkdownEditorHandle => ({
        getText(): string {
          return viewRef.current?.state.doc.toString() ?? ''
        },
        setText(text: string): void {
          const view = viewRef.current
          if (!view) return
          const current = view.state.doc.toString()
          if (current === text) return
          view.dispatch({ changes: { from: 0, to: current.length, insert: text } })
          // 整体换文本（测试桥 loadMarkdown、外部内容替换）走同 state 的 changes 事务。
          // 覆盖型变更由 `focusMode` field 自己全量重建（Core `7b0f734` 正面修）。
          // m1-174：模式开关值不受换文本影响、state 也没重建，故不补派发。
          syncActiveLineHighlight(view)
        },
        focus(): void {
          // M1-254：App 把焦点交回编辑器的每条路（新建取焦、点当前标签、切标签回场）
          // 都从这里进——组字计数卡住时先复位 DocView，再 focus，否则焦点回来了、
          // 按键仍被 `ignoreDuringComposition` 吃掉（锋哥那条「打不出字」）。
          const view = viewRef.current
          if (!view) return
          healStuckComposition(view)
          view.focus()
        },
        hasFocus(): boolean {
          return viewRef.current?.hasFocus ?? false
        },
        disposeDocument(docKey: string): void {
          sessionsRef.current?.dispose(docKey)
          compartmentsRef.current.delete(docKey)
          // M1-108：签名随 state 一起丢——重开同名文件是新建腿，不能捡到旧签名。
          previewSigRef.current.delete(docKey)
          // M1-114：回声账本随标签一起丢（同名文件重开是全新文档，旧回声不该再算命）。
          emittedRef.current.delete(docKey)
        },
        /**
         * 重载（M1-7）：丢弃该标签的 `EditorState` 重建——撤销栈随 state 一起清空，
         * 语义是「回到磁盘版本」，undo 一步回到被丢弃的编辑反而是错的。
         * 光标同样归零（state 新建）。
         */
        reloadDocument(docKey: string, text: string): void {
          const view = viewRef.current
          const sessions = sessionsRef.current
          if (!view || !sessions) return
          // M1-143（Chief 2026-11-21 裁定）：重载语义**保持回到顶部**——reload 是
          // 新内容，旧位置没有意义。新 API 的 `applyScrollRestore` 只挂 `docKey`
          // effect 的恢复路径，这条同步入口显式跳过（不经 effect、不读锚点账本）。
          restoreHandleRef.current?.cancel()
          restoreHandleRef.current = null
          sessions.dispose(docKey)
          sessions.switchTo(view, docKey, text)
          // 显式回顶部：`setState` 复用同一个 `scrollDOM`，不写就继承重载前的位置
          // （验收项：reload 后 `scrollTop` ≈ 0）。
          view.scrollDOM.scrollTop = 0
          view.scrollDOM.scrollLeft = 0
          // M1-114：重载是从磁盘重建，旧文档的回声不该继续参与「外部与否」判定。
          emittedRef.current.delete(docKey)
          // m1-174：重载＝state 重建，初值已由 facet 烘入（见 extensionsOf 处注释）。
          syncActiveLineHighlight(view)
          // M1-125：重载＝丢 state 重建，新 state 的 env 回到初装主题值，补发当前主题
          syncPreviewTheme(view)
        },
        activeKey(): string | null {
          return sessionsRef.current?.activeKey() ?? null
        },
        goToBlock(from: number): boolean {
          const view = viewRef.current
          if (!view) return false
          // m1-235：与 `revealBlock` 同型的防御性收口——派发前先弃权在役的恢复收敛循环。
          // 大纲点击是用户点名要的落点，切走时的旧落点恢复目标已不存在；若这一下正好落在
          // 收敛窗内，循环会把它判成偏移并按旧落点重派，视口被拉回。没有在役 handle 时
          // cancel 是空操作。**这是防御性收口，不是修一个已证实的缺陷**（真机从未复现）。
          restoreHandleRef.current?.cancel()
          restoreHandleRef.current = null
          // 只传 offset：editor-core 负责夹范围、滚动、放光标（M0-1 的单一出口）
          return goToBlock(view, from)
        },
        revealBlock(from: number): boolean {
          const view = viewRef.current
          if (!view || !Number.isFinite(from)) return false
          // 夹范围口径与 goToBlock 一致（同一 offset 坐标系），但事务里**只有**滚动 effect：
          // 不带 selection、不带 scrollIntoView 旗标（那是「滚到当前选区」）、不 focus。
          // 用户正在别处读文档时，光标和焦点都不该被这一下改动（M1-208 判据②）。
          //
          // D-063（Chief 2026-11-28 定向窗）：显式锚点跳转压过 M1-143 的视口恢复。
          // 切回「已开、非激活、不脏」的标签会起恢复收敛循环（首笔派发旧落点＋每帧
          // 校验、>1px 重派）；带锚打开那一支的跳转正好落在校验窗里，会被判成偏移按
          // 切走时的旧落点重派，视口被拉回文首。跳转是用户点名要的落点，旧落点的恢复
          // 目标已不存在——先弃权再派发。没有在役 handle 时 cancel 是空操作（M1-208 的
          // 页内跳转腿本来就不起循环）。
          restoreHandleRef.current?.cancel()
          restoreHandleRef.current = null
          const pos = Math.max(0, Math.min(view.state.doc.length, Math.round(from)))
          view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'center' }) })
          return true
        },
        sliceText(from: number, to: number): string {
          return viewRef.current?.state.doc.sliceString(from, to) ?? ''
        },
        getView() {
          return viewRef.current
        },
        getScrollRestoreCounters(): ScrollRestoreCounters | null {
          return lastCountersRef.current
        },
        beginSelfCheckProbe(): EditorSelfCheckProbe | null {
          const view = viewRef.current
          if (!view) return null
          const contentDOM = view.contentDOM
          let inputEvents = 0
          let insertedChars = 0
          let deletion = false
          let transactions = 0
          const onInput = (event: Event): void => {
            const inputType = (event as InputEvent).inputType ?? ''
            if (inputType.startsWith('insertText') || inputType.startsWith('insertCompositionText')) {
              inputEvents += 1
              const data = (event as InputEvent).data
              if (typeof data === 'string') insertedChars += data.length
              return
            }
            if (inputType.startsWith('deleteContent')) deletion = true
          }
          const onKeydown = (event: Event): void => {
            const key = (event as KeyboardEvent).key
            if (key === 'Backspace' || key === 'Delete') deletion = true
          }
          contentDOM.addEventListener('input', onInput)
          contentDOM.addEventListener('keydown', onKeydown)
          selfCheckProbeCounters.inputListeners += 1
          selfCheckProbeCounters.keydownListeners += 1
          // updateListener 走 appendConfig 装、Compartment 卸：两条都是纯配置事务，
          // 不改 doc、不进撤销栈。切标签会整份换 state（append 的配置随旧 state 走掉），
          // 自检窗口 10 秒内换标签属于用户主动打断，读数按当前 state 计。
          const compartment = new Compartment()
          view.dispatch({
            effects: StateEffect.appendConfig.of(
              compartment.of(
                EditorView.updateListener.of((update) => {
                  if (update.docChanged) transactions += 1
                }),
              ),
            ),
          })
          selfCheckProbeCounters.active += 1
          selfCheckProbeCounters.updateListeners += 1
          let stopped = false
          return {
            inputEvents: () => inputEvents,
            insertedChars: () => insertedChars,
            sawDeletion: () => deletion,
            transactions: () => transactions,
            docLength: () => view.state.doc.length,
            get stopped() {
              return stopped
            },
            stop: () => {
              if (stopped) return
              stopped = true
              contentDOM.removeEventListener('input', onInput)
              contentDOM.removeEventListener('keydown', onKeydown)
              selfCheckProbeCounters.inputListeners -= 1
              selfCheckProbeCounters.keydownListeners -= 1
              // 视图已销毁（组件先卸载）时 dispatch 会抛：这一支按「已随 state 一起
              // 消失」处理——`updateListener` 挂在旧 state 的配置里，state 没了它就没了。
              try {
                view.dispatch({ effects: compartment.reconfigure([]) })
              } catch {
                // 视图已销毁：配置随旧 state 一起释放，无残留。
              }
              selfCheckProbeCounters.active -= 1
              selfCheckProbeCounters.updateListeners -= 1
            },
          }
        },
      }),
      [],
    )

    return <div className="editor" ref={containerRef} />
  },
)
