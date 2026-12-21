/**
 * M1-143 大文档标签切换滚动恢复（ADR-0021 路 A：锚点行恢复＋收敛循环）。
 *
 * 载体（ADR-0021「Decision 1 修订·载体策略」终版，Chief 2026-11-21 UTC 15:07 令，
 * 依据 QA setter 栈归因 `c55479c`；15:13 占位写撤回后的定稿口径）：
 * - 首笔＝`EditorView.scrollIntoView(anchorFrom, {y:'start', yMargin＋deltaPx,
 *   x:'nearest', xMargin:0})` effect（`yMargin＋deltaPx`＝8px 补偿·变体 a，见
 *   「capture 数学」尾段），在 `switchTo`（setState）后**同一同步 tick** 内派发——
 *   本函数体直接派发、内部不插 rAF（dist `:8400-8401`：requestMeasure 即 rAF；
 *   effect 应用在 measure 循环 `:8288-8293`、应用后清 `scrollAnchorHeight` 再
 *   continue，paint 在其后 ⇒ 纯 effect 无闪顶、无占位写）。
 * - 目标是**文档坐标绝对值**（pos＋y:'start'＋yMargin），由构造保证不读当前
 *   `scrollTop` 当基准——进入本函数时 scrollDOM 是跨 state 共享的同一节点，
 *   `scrollTop` 是上一份文档留下的被夹值，不可信；循环读 scrollTop 只用于
 *   误差校验，从不据此推写目标。
 * - 收敛循环＝**校验再派发**：每帧恰一次 `lineBlockAt(anchorFrom)`（硬约束③），
 *   `|误差| > epsilon` 即再派发同一 effect（dist :3489/:8288 两道静默跳过门由
 *   「重派即重试」覆盖）；每帧至多派发一次；像素写在本模块不存在（分支 A/B 的
 *   像素回退归 Host 像素账本，不经此处）。
 * - 单例守卫（P2，Chief 2026-11-21 定）：模块级 `WeakMap<EditorView, Handle>`，
 *   同 view 二次 apply 自动 cancel 旧 handle——连切场景不依赖 Host ref 竞态
 *   记账，引擎侧一处收口；Host ref 写法不动。
 * - **循环节拍＝自持 rAF**（`requestAnimationFrame`，每动画帧恰一次「读→裁→派」），
 *   不用 `view.requestMeasure` 自驱——机读依据（@codemirror/view 6.43.15）：
 *   CM6 measure 循环有 `i > 5` 重入上限（dist :8234-8237），写相里重入的
 *   requestMeasure 会在**同一测量拍内被冲刷至多 6 次**且冲刷期 scrollTarget
 *   不应用（:8287 条件）、读相恒见应用前位置，循环第 6 拍后请求滞留
 *   measureRequests 无人再排（jsdom 探针实证：frames 冻结 6、stopReason 恒
 *   cancelled）——即 ADR 附注⑵「按同一次测量单位计、不额外起第二次测量」的
 *   本意（每帧至多一次校验＋至多一次派发）只有自持 rAF 节拍能满足。校验读
 *   `lineBlockAt` 走 CM 高度图纯查表、不触发第二次布局量测。
 * - 停止：误差 ≤1px 连续 `settleFrames` 帧（'settled'）；用户滚动意图立即让路
 *   （硬约束②）：wheel／touchstart／pointerdown／滚动键 keydown 是直接证据，
 *   事件到达当拍同步 stop('user-scroll')、不等帧（pointerdown 覆盖滚动条拖拽；
 *   Chief 2026-11-21 机理令：让路不靠 scrollTop 差判别——自身每帧重派把用户
 *   位移抹回锚点、判别信号被自身写入清掉，差值判别必然晚 10~11 帧；空格除外
 *   ——contenteditable 聚焦下是打字键，Chief 2026-11-21 判移除）；无事件证据
 *   时靠位移启发式——**生效窗内方向判别**（Architect 2026-11-21 最小改法，修
 *   「重派重开窗吞拖拽」洞）：effect 只向目标移＝距离缩不定罪；距目标反增超 ε
 *   （`|scrollTop − lastTarget| > |lastRead − lastTarget| + ε`）才记 suspect、
 *   下一帧 sh 稳定判 'user-scroll'；首读前无基线宽免（≤1 帧）。生效后
 *   （alignedSinceDispatch）位移＋sh 稳定判 'user-scroll'（ADR 评审附注⑴判据，
 *   两向都有验收用例）；frameCap 帧到顶放弃、counters 照记（硬约束①）。
 * - 停机不变量（Chief 2026-11-21 ②③令）：任一 stop 之后，在途帧由 runCycle
 *   入口 guard、同一拍（measure 缝内同步停）的派发一律跳过、`counters.writes`
 *   冻结；单测钉两条——cancel() 后 writes 零增长、输入事件后下一帧零派发。
 *   载体为 CM effect：已派发未应用的那一笔（≤1）由 CM measure 应用，无公共 API
 *   可撤；帧间到达的输入事件不与其重叠（effect 应用在帧内 measure，事件排在帧间）。
 * - 语义分支 B：`docLength` 失配立即 'doc-changed' 零派发，循环中每帧复验；
 *   长度比对只落本模块一处（Host 据此走像素回退，不重复判）。
 *
 * 捕获数学＝CM ScrollTarget 快照原式（@codemirror/view 6.43.15，dist 机读）：
 * capture 同 `scrollSnapshot()`（dist :8761-8764）——锚块＝视口顶所在行块、
 * `yMargin = 块顶 − scrollTop`（快照语义下 ≤0）；effect 应用同式（dist :3482）
 * `scrollTop = lineBlockAt(anchor).top − yMargin`。锚块解析取
 * `lineBlockAtHeight(max(0, scrollTop − documentPadding.top))`——内部 +12 窥探
 * 与 viewportLines 启发式无法经公共 API 镜像，舍去；「自研公式为零」指恢复式。
 * 8px 补偿（变体 a，Chief 2026-11-21 令；Architect 选路口径票面 Notes 第 4 条）：
 * 载体非快照支对齐的是 coordsAt 文字矩形顶（dist :3498 → scrollRectIntoView
 * :587 `targetTop = rect.top − yMargin`、:618 `scrollTop += moveY`、bounding 取
 * scrollDOM client 盒 :564-568——client 项相消，净式 scrollTop＝文字顶(doc)−yMargin′），
 * capture/校验是 lineBlockAt 块顶系——同一条线块顶与文字顶差半个行距（M1-134
 * 400 行档恒 ≈8px > ε ⇒ 每帧重派打到 frameCap、落点稳定偏 8）。修法＝capture 拍
 * 一次性 `coordsAtPos(block.from)` 记 deltaPx＝**文档系**文字顶 − 块顶
 * （coordsAtPos 返回视口系，须 `rect.top − scrollDOM 视口顶 ＋ scrollTop` 换算），
 * 派发 `yMargin＋deltaPx` 把对齐面搬回块顶系；恒等式 yMargin＋δ＝capture 拍锚文字
 * 相对 scrollDOM 视口顶的偏移 ⇒ 净式落回 scrollTop_capture。读相与 ≤1px 停止判据
 * 原样（lineBlockAt 纯查表）。capture 是一次性事件不在帧循环里（Chief 令原文豁免）；
 * coordsAtPos 的 readMeasured 在 Idle 且有挂起量测时同步冲刷一次（dist :8385-8390），
 * 不新增量测管线，δ 混拍偏差 ≤ 单帧回流、行距量度跨切签不变，残差由收敛循环吸收。
 * 钳制面 dist :3510（yMargin′ 钳 ±offsetHeight）：正确 δ 为行高量级不触钳。
 * 量测不可得（null/异常）⇒ deltaPx 缺省、退回纯块顶语义。
 * 量纲教训（M1-143 终证 738，Chief 2026-11-21 令修，QA 直对账机读坐实）：视口系
 * 读数直接减文档系块顶 ⇒ δ＝−5364 → yMargin′＝−5369.125 被钳 −offsetHeight(−735)
 * → 落点恒 6234.875（＝文字顶 5499.875＋735）、误差恒 738 打满 frameCap。
 * 语义分支 A（capture 返回 null ⇒ Host 走像素账本回退）触发面：doc 为空、视口
 * 几何不可得、量测抛错；「账本无值」（首次打开）由 Host 调用点先行短路。
 *
 * 测试缝（jsdom 无布局）：`measure`＝读相缝（喂几何）；`dispatch`＝派发缝——
 * 缺省即真 effect 派发；注入桩只许作**观察点**（记录 view＋anchor），几何世界
 * 全部经 measure 缝驱动，桩不构成绕过真载体的写入口（无注桩真路径有
 * 「scrollTop 全程零写入」冒烟钉住）。
 */

import { EditorView } from '@codemirror/view'

/** 硬约束①：收敛循环帧数上限（≈1.5s @ 60fps），到顶放弃并记 counters。 */
export const SCROLL_RESTORE_FRAME_CAP = 90
/** 硬约束③：校验误差 ≤1px 不再派发。 */
export const SCROLL_RESTORE_EPSILON_PX = 1
/** 停止条件：误差 ≤epsilon 连续两帧才判停（Chief 协同②）。 */
export const SCROLL_RESTORE_SETTLE_FRAMES = 2

/** 锚点快照：锚行块起点＋行顶相对视口顶偏移（CM 快照式，≤0）＋文档长度守卫。
 * deltaPx＝capture 拍块顶↔文字顶差值（文档系，视口系读数换算；8px 补偿·变体 a，
 * 见文件头「capture 数学」）；缺省＝capture 时量测不可得，派发退回纯块顶语义。 */
export interface ScrollRestoreAnchor {
  anchorFrom: number
  yMargin: number
  docLength: number
  deltaPx?: number
}

/** 单帧几何读数（measure 缝返回；null＝量测失败，循环按 cancelled 弃）。 */
export interface ScrollRestoreMeasure {
  anchorTop: number
  scrollTop: number
  scrollHeight: number
}

export type ScrollRestoreStopReason =
  | 'settled'
  | 'user-scroll'
  | 'frame-cap'
  | 'doc-changed'
  | 'cancelled'

/** 机读计数器：可经 options.counters 注入外部对象，原地累加、逐值可断言。
 * 终证读数回显（Chief 2026-11-21 批，只读、零行为改动）：last* 四项＝每帧读相
 * 快照（runCycle 内 measure 成功后更新）；anchorFrom/yMargin/deltaPx/lineNumber
 * ＝capture 侧入口一次性回显，经既有 lastCountersRef 桥透出（QA 直接对照
 * 「lineBlockAt 高度图系 vs DOM 实测系」）。注入对象缺这些字段时照写（optional）。 */
export interface ScrollRestoreCounters {
  frames: number
  /** effect 派发次数（首笔＋重派）。 */
  writes: number
  stopReason: ScrollRestoreStopReason
  /** 当帧 `lineBlockAt(anchorFrom).top` 原值（高度图系）。 */
  lastAnchorTop?: number
  /** 当帧 `scrollDOM.scrollTop`。 */
  lastScrollTop?: number
  /** 当帧校验目标 `anchorTop − yMargin`。 */
  lastTarget?: number
  /** 当帧误差 `anchorTop − yMargin − scrollTop`。 */
  lastError?: number
  /** capture 回显：锚点字符偏移。 */
  anchorFrom?: number
  /** capture 回显：块顶相对视口顶偏移（≤0，CM scrollSnapshot 同式）。 */
  yMargin?: number
  /** capture 回显：文档系块顶↔文字顶差值（变体 a；量测不可得时 undefined）。 */
  deltaPx?: number
  /** capture 回显：锚块行号 `doc.lineAt(anchorFrom).number`（doc-changed 早退时缺省）。 */
  lineNumber?: number
}

export interface ScrollRestoreOptions {
  /** 缺省 `SCROLL_RESTORE_FRAME_CAP`（90）。 */
  frameCap?: number
  /** 缺省 `SCROLL_RESTORE_EPSILON_PX`（1px）。 */
  epsilonPx?: number
  /** 缺省 `SCROLL_RESTORE_SETTLE_FRAMES`（2）。 */
  settleFrames?: number
  /** 读相缝：缺省恰一次 `view.lineBlockAt(anchorFrom)`（硬约束③）。 */
  measure?: (view: EditorView, anchorFrom: number) => ScrollRestoreMeasure | null
  /**
   * 派发缝：缺省派发 `EditorView.scrollIntoView` effect（真载体）。注入桩
   * 只作观察点，不许当写入口（见文件头「测试缝」）。
   */
  dispatch?: (view: EditorView, anchor: ScrollRestoreAnchor) => void
  /** 注入计数器对象（机读验收用）；缺省内部新建。 */
  counters?: ScrollRestoreCounters
}

export interface ScrollRestoreHandle {
  cancel(): void
  readonly counters: ScrollRestoreCounters
}

/**
 * 滚动意图按键面（Architect 复眼：检测面属实现细节，验收测）。空格不在列：
 * CM6 正文是 contenteditable，聚焦下 Space 是打字键不是滚动意图，切完即打字
 * 会误停收敛循环（Chief 2026-11-21 判移除，有「不停」回归钉）。
 */
const SCROLL_INTENT_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'])

/** 单例守卫（P2，Chief 2026-11-21 定）：同 view 旧 handle 自动 cancel——连切
 * 场景不依赖 Host ref 竞态记账，引擎侧一处收口；Host ref 写法不动。 */
const activeHandles = new WeakMap<EditorView, ScrollRestoreHandle>()

/**
 * 切走前记锚点（ADR 分支 A：返回 null ⇒ 调用方走像素账本回退）。
 * 数学＝CM `scrollSnapshot()` 同式（dist :8761-8764）；另记块顶↔文字顶差值
 * deltaPx（8px 补偿·变体 a，一次性 DOM 读，见文件头「capture 数学」尾段）。
 */
export function captureScrollRestore(view: EditorView): ScrollRestoreAnchor | null {
  try {
    const docLength = view.state.doc.length
    if (docLength === 0) return null
    const { scrollTop } = view.scrollDOM
    const height = Math.max(0, scrollTop - view.documentPadding.top)
    const block = view.lineBlockAtHeight(height)
    const yMargin = block.top - scrollTop
    if (!Number.isFinite(block.from) || !Number.isFinite(yMargin)) return null
    // 变体 a（Chief 2026-11-21 令）：capture 拍一次性 DOM 读，记块顶↔文字顶差值；
    // 派发侧 yMargin＋deltaPx 抵消载体的文字顶对齐面。不可得 ⇒ 缺省（纯块顶）。
    // 量纲（M1-143 终证 738 教训，Chief 2026-11-21 令修）：coordsAtPos 返回视口
    // （client）系、block.top 是文档系，禁止直接相减——先换算文档系再作差：
    // 文档系文字顶 ＝ rect.top − scrollDOM 视口顶（页内偏移）＋ scrollTop。
    let deltaPx: number | undefined
    try {
      const rect = view.coordsAtPos(block.from)
      if (rect && Number.isFinite(rect.top)) {
        const domTop = view.scrollDOM.getBoundingClientRect().top
        deltaPx = rect.top - domTop + scrollTop - block.top
      }
    } catch {
      deltaPx = undefined
    }
    return deltaPx === undefined
      ? { anchorFrom: block.from, yMargin, docLength }
      : { anchorFrom: block.from, yMargin, docLength, deltaPx }
  } catch {
    return null
  }
}

/**
 * 切回后按锚点落位＋收敛（首笔同步派发，随后每帧校验、>1px 再派发直至静默）。
 * 立即返回 handle；首笔派发在本函数体内同步完成（同一测量拍，无内部 rAF），
 * 循环按自持 rAF 节拍逐帧跑（见文件头「循环节拍」）。
 */
export function applyScrollRestore(
  view: EditorView,
  anchor: ScrollRestoreAnchor,
  options: ScrollRestoreOptions = {},
): ScrollRestoreHandle {
  // 单例守卫（P2）：同 view 上在役 handle 先 cancel，防双收敛循环并发互抢。
  activeHandles.get(view)?.cancel()
  const counters: ScrollRestoreCounters = options.counters ?? {
    frames: 0,
    writes: 0,
    stopReason: 'cancelled',
  }
  const frameCap = options.frameCap ?? SCROLL_RESTORE_FRAME_CAP
  const epsilonPx = options.epsilonPx ?? SCROLL_RESTORE_EPSILON_PX
  const settleFrames = options.settleFrames ?? SCROLL_RESTORE_SETTLE_FRAMES
  const measure = options.measure ?? defaultMeasure
  const dispatch = options.dispatch ?? defaultDispatch

  // 终证读数回显（capture 侧三项，入口一次写入、只读）：QA 经测试桥读同一对象。
  counters.anchorFrom = anchor.anchorFrom
  counters.yMargin = anchor.yMargin
  counters.deltaPx = anchor.deltaPx

  let stopped = false
  /** 生效窗：派发后到校验读到落位（误差 ≤epsilon）前——窗口内位移按方向判别
   * （向目标＝effect 回声宽免；距目标反增超 ε＝拖离 suspect）。 */
  let alignedSinceDispatch = false
  /** 非窗口位移待归因：sh 稳定＝用户拖拽，sh 在变＝CM6 重锚（放行）。 */
  let suspectUserScroll = false
  let lastScrollHeight: number | null = null
  let lastReadScrollTop = 0
  /** 校验目标（文档坐标绝对值 anchorTop − yMargin），与 lastRead 同帧记录。 */
  let lastTarget = 0
  let hasRead = false
  /** 误差 ≤epsilon 的连续帧数（派发清零＝落位需重新确认）。 */
  let alignedFrames = 0

  const scrollDOM = view.scrollDOM

  const onGestureIntent = (): void => stop('user-scroll')
  const onKeyDown = (event: KeyboardEvent): void => {
    if (SCROLL_INTENT_KEYS.has(event.key)) stop('user-scroll')
  }
  const onScrollDOMScroll = (): void => {
    if (stopped) return
    if (alignedSinceDispatch) {
      // 落位后：任何超 ε 位移待归因——sh 稳定＝拖拽，sh 在变＝CM6 重锚（runCycle）。
      if (Math.abs(scrollDOM.scrollTop - lastReadScrollTop) > epsilonPx) suspectUserScroll = true
      return
    }
    // 生效窗内方向判别（Architect 2026-11-21 最小改法，修「重派重开窗吞拖拽」
    // 洞）：effect 只向目标移＝距离缩（回声宽免）；距目标反增超 ε 只能是外部
    // 拖离 → suspect，下一帧 sh 稳定判 'user-scroll'。首读前无基线，宽免（≤1 帧）。
    if (!hasRead) return
    if (
      Math.abs(scrollDOM.scrollTop - lastTarget) >
      Math.abs(lastReadScrollTop - lastTarget) + epsilonPx
    ) {
      suspectUserScroll = true
    }
  }

  const stop = (reason: ScrollRestoreStopReason): void => {
    if (stopped) return
    stopped = true
    counters.stopReason = reason
    scrollDOM.removeEventListener('wheel', onGestureIntent)
    scrollDOM.removeEventListener('touchstart', onGestureIntent)
    scrollDOM.removeEventListener('pointerdown', onGestureIntent)
    scrollDOM.removeEventListener('scroll', onScrollDOMScroll)
    view.dom.removeEventListener('keydown', onKeyDown)
  }

  const handle: ScrollRestoreHandle = {
    cancel: () => stop('cancelled'),
    get counters() {
      return counters
    },
  }
  activeHandles.set(view, handle)

  // 分支 B：文档被外部覆盖 → 立即停、零派发零测量（ADR 语义分支 B）。
  if (view.state.doc.length !== anchor.docLength) {
    stop('doc-changed')
    return handle
  }
  // 行号回显：docLength 已验同 ⇒ lineAt 必在界内；防御性 try 不改主流程。
  try {
    counters.lineNumber = view.state.doc.lineAt(anchor.anchorFrom).number
  } catch {
    // 回显失败不阻断恢复
  }

  /** 每动画帧恰一次：读（恰一次 lineBlockAt）→ 裁 → 至多一派。 */
  const runCycle = (): void => {
    if (stopped) return
    let m: ScrollRestoreMeasure | null
    try {
      m = measure(view, anchor.anchorFrom)
    } catch {
      m = null
    }
    counters.frames += 1
    if (!m) {
      stop('cancelled')
      return
    }
    if (view.state.doc.length !== anchor.docLength) {
      stop('doc-changed')
      return
    }
    lastReadScrollTop = m.scrollTop
    lastTarget = m.anchorTop - anchor.yMargin
    hasRead = true
    const shStable = lastScrollHeight !== null && m.scrollHeight === lastScrollHeight
    lastScrollHeight = m.scrollHeight
    if (suspectUserScroll) {
      if (shStable) {
        // 生效后落点被带走且高度稳定：滚动条拖拽（ADR 附注⑴判据）。
        stop('user-scroll')
        return
      }
      suspectUserScroll = false // sh 在变＝CM6 重锚，放行
    }
    const error = m.anchorTop - anchor.yMargin - m.scrollTop
    // 终证读数回显（每帧四项，只读）：lastTarget 与本帧 lastRead 同帧记录。
    counters.lastAnchorTop = m.anchorTop
    counters.lastScrollTop = m.scrollTop
    counters.lastTarget = lastTarget
    counters.lastError = error
    if (Math.abs(error) <= epsilonPx) {
      alignedSinceDispatch = true
      alignedFrames += 1
      if (alignedFrames >= settleFrames) {
        stop('settled')
        return
      }
    } else {
      // 同拍停机守卫（Chief 2026-11-21 ②令）：measure 缝／事件可能在本次调用
      // 内同步 stop——取消后同一拍里的派发一律跳过；在途帧由入口 `if (stopped)`
      // guard。停后 counters.writes 冻结（单测钉「cancel() 后零增长」）。
      if (stopped) return
      // 校验再派发（>1px 即派，无 sh 前置——防抢写写窗是像素写时代规则）。
      alignedSinceDispatch = false
      alignedFrames = 0
      counters.writes += 1
      try {
        dispatch(view, anchor)
      } catch {
        stop('cancelled')
        return
      }
    }
    if (counters.frames >= frameCap) {
      stop('frame-cap')
      return
    }
    scheduleFrame()
  }

  const scheduleFrame = (): void => {
    // 自持 rAF 节拍：不用 view.requestMeasure 自驱（同拍冲刷至多 6 次＋饿死，
    // 机读依据见文件头「循环节拍」）。停后至多多跑一帧，入口 guarded。
    try {
      requestAnimationFrame(runCycle)
    } catch {
      stop('cancelled')
    }
  }

  scrollDOM.addEventListener('wheel', onGestureIntent, { passive: true })
  scrollDOM.addEventListener('touchstart', onGestureIntent, { passive: true })
  scrollDOM.addEventListener('pointerdown', onGestureIntent, { passive: true })
  scrollDOM.addEventListener('scroll', onScrollDOMScroll)
  view.dom.addEventListener('keydown', onKeyDown)
  // 首笔：同一同步 tick 派发（switchTo 后紧邻的同一测量拍；目标为文档坐标
  // 绝对值，不读 scrollTop 当基准）。之后才起校验循环。
  counters.writes += 1
  try {
    dispatch(view, anchor)
  } catch {
    stop('cancelled')
    return handle
  }
  scheduleFrame()
  return handle
}

function defaultMeasure(view: EditorView, anchorFrom: number): ScrollRestoreMeasure | null {
  try {
    const block = view.lineBlockAt(anchorFrom)
    return {
      anchorTop: block.top,
      scrollTop: view.scrollDOM.scrollTop,
      scrollHeight: view.scrollDOM.scrollHeight,
    }
  } catch {
    return null
  }
}

/** 真载体：文档位置 effect（锚点非光标），CM6 自己的 measure 管线落位。
 * yMargin＋deltaPx＝8px 补偿（变体 a）：载体对齐面是 coordsAt 文字顶（净式
 * scrollTop＝文字顶(doc)−yMargin′，dist :586-589/:618），yMargin＋δ 恒等于 capture
 * 拍锚文字相对 scrollDOM 视口顶的偏移 ⇒ 落回 scrollTop_capture；deltaPx 缺省即
 * 纯块顶语义。 */
function defaultDispatch(view: EditorView, anchor: ScrollRestoreAnchor): void {
  view.dispatch({
    effects: EditorView.scrollIntoView(anchor.anchorFrom, {
      y: 'start',
      yMargin: anchor.yMargin + (anchor.deltaPx ?? 0),
      x: 'nearest',
      xMargin: 0,
    }),
  })
}
