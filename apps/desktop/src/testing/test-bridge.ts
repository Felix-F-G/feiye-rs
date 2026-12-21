/**
 * W0-7 E2E 测试桥（W0-5 提供，QA 只消费）。
 *
 * 签名由 `tests/e2e/bridge.ts` 冻结，改签名等于改 W0-7 的验收面：
 * - `loadMarkdown(markdown, name?)` 载入文本，等同「打开文件」，同步生效；
 * - `getMarkdown()` 同步取自 CM6 文档（不是 React state，避免拿到上一帧）；
 * - `save()` 走一遍真实保存链路，解析为交给 `FileService` 的文本，取消/失败为 null。
 *
 * 只在 `?e2e=1` 时挂到 `window.__mdstudioTest`，产品路径拿不到这个对象。
 *
 * M0-7 只**追加**多标签方法（老三条签名不动）：`openTab` / `getTabs` /
 * `activateTab` / `closeTab`。`openTab` 是异步生效的（走 React state），
 * 断言前请 `expect.poll` 或等 `.tab` 数量。
 */

import type { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import {
  buildContextMenu,
  domMenuHitOf,
  enableBuildPhaseStats,
  enableDecorationBuildStats,
  executeMenuItem,
  findMenuItem,
  getBuildPhaseStats,
  getDecorationBuildStats,
  isMultiBlockSelection,
  resetBuildPhaseStats,
  resetDecorationBuildStats,
  resolveMenuTargetAt,
  type BuildPhaseStats,
  type DomMenuHit,
  type MenuHit,
  type MenuItemSpec,
  type MenuHost,
  type MenuSpec,
  type ScrollRestoreCounters,
} from '@md-studio/editor-core'

import { resolveVirtualFile } from '../services/virtual-workspace'

export interface MdStudioTestBridgeTab {
  readonly id: string
  readonly name: string
  readonly active: boolean
  readonly dirty: boolean
}

export interface MdStudioTestBridge {
  loadMarkdown(markdown: string, name?: string): void
  getMarkdown(): string
  save(): Promise<string | null>
  /** 「另存为」走同一条保存链路，但无条件弹对话框（浏览器里降级为下载）。 */
  saveAs(): Promise<string | null>
  /** 打开（同一 `path` 复用已有标签、只激活）。`path` 省略按未命名文档处理。 */
  openTab(name: string, markdown: string, path?: string): void
  getTabs(): MdStudioTestBridgeTab[]
  /** 按 id 或名字激活；找不到返回 false。 */
  activateTab(nameOrId: string): boolean
  /** 按 id 或名字关闭，**不弹确认**（测试桥）；找不到返回 false。 */
  closeTab(nameOrId: string): boolean
  /**
   * M1-1（签名 QA 2026-11-14 群内冻结，同形声明在 `tests/e2e/bridge.ts`）：视口坐标
   * → 右键菜单模型。桥内走与真实 contextmenu 路径同一批产品函数（elementFromPoint →
   * domMenuHitOf → posAtCoords → resolveMenuTargetAt → buildContextMenu，
   * ctx.runtime='browser'），绝不弹菜单。编辑器未就绪返回 null。
   */
  getContextMenuAt(x: number, y: number): Promise<MdStudioTestBridgeMenuModel | null>
  /**
   * M1-1：同上链路重建模型 → `findMenuItem` → `executeMenuItem`（记录型 MenuHost
   * stub 承接 host 调用，disabled 项不执行）。返回本次执行的可观测结果。
   */
  runContextMenuItemAt(
    x: number,
    y: number,
    itemId: string,
  ): Promise<MdStudioTestBridgeMenuExec | null>
  /**
   * M1-3（Lead 2026-11-14 令）：只读当前 CM6 主选区的 anchor/head（doc 坐标）。
   * 查找/替换操作后面板持有焦点，编辑器不持有 DOM selection，DOM 探针读不到——
   * 这条通道是唯一可靠读取点（QA 侧探针由此改读 CM6 状态）。编辑器未就绪返回
   * null。
   */
  getSelection(): { anchor: number; head: number } | null
  /**
   * M1-5（签名 QA 冻结，同形声明在 `tests/e2e/bridge.ts`）：虚拟工作区表注入。
   * `setFiles(null)` 清空恢复真实语义；进行中改 setFiles/setDelay 不影响本轮、
   * 下轮生效（实现=浏览器搜索服务 start 时刻快照，见 search-service.ts）。
   * 桥不设 skip 门，缺桥 evaluate 硬红。产品路径（非 e2e）不挂这个字段。
   */
  search?: {
    setFiles(files: readonly { readonly path: string; readonly text: string }[] | null): void
    setDelay(ms: number): void
  }
  /**
   * M1-191（QA 2026-11-24 定稿于 `tests/e2e/bridge.ts`，本文件只落实现）：虚拟工作区
   * 表的**只读**桥面——三个读数＋一个失败注入，**没有任何写入口**。变更只走 UI
   * 点击/键盘，断言打桥读；能绕过判据的入口不给（同 M1-168 口径）。
   */
  readonly workspace?: MdStudioTestBridgeWorkspace
  /**
   * M1-21（签名 2026-11-15 冻结于 M1-21 票面「接口裁定」节：Host 提案、Architect 评审
   * 通过、Chief 批准；QA 落声明源，本文件落实现＋save-fault.ts seam）。
   * 保存失败注入组，仅浏览器 runtime 挂载（Electron 适配器不接，产品路径不挂桥）。
   * 与 M1-5 同款**不设 skip 门**：桥在而能力缺是接线缺失——helpers 显式 throw 硬红，
   * 不用 typeof 门假绿。
   */
  readonly saveFailure?: MdStudioTestBridgeSaveFailure
  /**
   * M1-152（签名 2026-11-22，Chief 令：桥挂本文件、仅 `?e2e=1`、生产零引用可证）：
   * 关窗确认弹窗组。`open` 直接拉起弹窗——**不依赖 main 的 close 事件**，所以浏览器
   * 腿也能跑 L2（判据文档硬约束：L2 必须在 `App.tsx` 未改状态下可跑）；`answer` 与
   * 弹窗按钮同一条回话路径（cancel/discard 立刻回话，save-all 先跑真保存序列）。
   * `saveDelayMs` 只在桥入参里，生产桥没有这个洞，用来把 saving 帧停住取断言。
   */
  readonly closeConfirm?: MdStudioTestBridgeCloseConfirm
  /**
   * M1-168（签名 2026-11-22，Host 加）：单标签关闭弹窗组。**没有 `open`**——判据要求
   * 「点脏标签的 × 不再直关」必须在真实点击链上取证，桥只暴露读数与作答。
   */
  readonly tabClose?: MdStudioTestBridgeTabClose
  /**
   * M1-72（签名 2026-11-16 票面验收 1 口径，Chief 冻结：不冒充真 IPC、不放开 CSP；
   * 与 `tests/e2e/bridge.ts` 同形手写——QA 落声明源，本文件落实现＋export-proxy-seam.ts
   * seam）。假代取器注入组：arm 后浏览器腿导出链的 http(s) 远程图经**同源映射**
   * fetch（`/__mdstudio-remote-proxy?src=…`，`connect-src 'self'` 本就放行），bytes
   * 由 e2e `route.fulfill` 供给。产品路径从不调用 arm/disarm。
   */
  readonly remoteImage?: MdStudioTestBridgeRemoteImage
  /**
   * M1-99（Chief 2026-11-19 群令「允许甲」：只读扩桥，快票通道）：当前 CM6 视口读数
   * ——可见区间（doc 坐标）与文档长度。J2 判据「染色块数上界」必须现场按
   * `visibleRanges` 算，不许写死数。**纯只读**：不回写 editor state、不触发 measure。
   * 只在 `?e2e=1` 下随桥挂载；编辑器未就绪返回 null。
   */
  getViewport(): MdStudioTestBridgeViewport | null
  /**
   * M1-103（Chief 2026-11-19 群令：桥归 Host、仅 `?e2e=1` 挂载、生产零引用）：装饰
   * 构建计数器只读快照——**纯透传**，`maxPerBlockSinceReset` 由 editor-core 侧从
   * `perBlock` 派生，桥不另算一份（两处计数必然漂移）。未开启时返回 null，桥不做
   * 零值顶替：null 是「桥未挂载或未 enable」的装置信号，判 invalid 由探针负责。
   */
  getDecorationBuildStats(): MdStudioTestBridgeDecorationBuildStats | null
  /** M1-103：清零观测窗（保留开启态）——探针在 `Ctrl+End` 前 reset、后取快照。 */
  resetDecorationBuildStats(): void
  /**
   * M1-103（Chief 2026-11-20 令：桥归 Host、仅 `?e2e=1` 挂载、生产零引用）：装载阶段
   * 计时只读快照——19 个同步阶段累计、2 个异步跨段（`dispatchToFirstFrame` /
   * `viewToFirstFrame`）与高亮发起计数。**纯透传**：形状直接用 editor-core 导出的
   * `BuildPhaseStats`（`import type`，编译期擦除、运行时零解析），签名随产品类型走
   * typecheck；`tests/e2e/bridge.ts` 的声明源同取这个类型。未开启返回 null，桥不做
   * 零值顶替（null 是装置信号，判 invalid 由探针负责）。
   */
  getBuildPhaseStats(): BuildPhaseStats | null
  /** M1-103：清零观测窗（保留开启态）——探针取样前 reset、装载后取快照。 */
  resetBuildPhaseStats(): void
  /** M1-103：开启计时（幂等，开启即清零）；桥构造时已调一次，探针一般无需再调。 */
  enableBuildPhaseStats(): void
  /**
   * M1-103（Chief 2026-11-20 令：产品真实开档腿＝B 腿，归因只认它）：走真实开档路径
   * `dispatch({ type: 'open' })` → 新标签 → `MarkdownEditor` docKey 变化 →
   * `sessions.switchTo` → `EditorStateFactory.create` → `view.setState`。
   *
   * 两条硬边界：①**不许内部 `setText` 冒充**、不许在桥里直接 `new EditorState`——桥只
   * 转发开档动作，建 state 必须由产品链路完成；②`name` 必须每轮唯一（`app-store` 的
   * `open` 按标签 key 去重，重名只激活不新建，`stateCreate.count` 会为 0、读数退化）。
   *
   * 同步返回（与产品「打开文件」的 fork 动作同形）：装载完成由探针以
   * `getMarkdown().length` 对上为准，桥不替它等帧。
   */
  openDocument(doc: { readonly name: string; readonly text: string }): void
  /**
   * M1-234（Host #W112 令）：**跨文档带锚点打开**的真身透传——与 Electron 腿
   * menuHost 的 `openDocument(path, { fragment })` 指向**同一个函数**（App 的
   * `openDocumentRef.current`），不是渲染侧另写的一条实现。
   *
   * 为什么必须有这条缝：浏览器腿不装配 menuHost（`?e2e=1` 下 menuHost 恒 null），
   * `a.md#sec` 的点击链在浏览器里落 `rendererHost.openExternal`，进不到文档通道——
   * 「首屏就绪后才滚」「脏标签不滚」「未命中不静默」三条判据就没有可观测入口。
   * 声明源在 `tests/e2e/bridge.ts`（QA 写区，本票未改）：e2e 里按局部断言调用，
   * 待 QA 复核后收进声明源。
   */
  openDocumentWithFragment(path: string, fragment: string): Promise<void>
  /**
   * M1-125（QA 判据 v1.4 §1 第 4 条「在途面覆盖闭合」的唯一读口；Chief 2026-11-20
   * 令与签名收窄同批落）：预览**在途块**（已排进装饰泵、尚未建完的块）只读快照。
   *
   * 数据源只有一个：`PreviewOptions.testHooks.pendingBlocksOf`——editor-core 侧
   * 实现就是 `state.field(previewField)?.pendingBlocks ?? null`。桥不派生、不缓存、
   * 不顶替零值：编辑器未就绪、或扩展没挂 `testHooks`（产品路径常态）都返回 null；
   * **null 是装置信号**（「桥未挂载／扩展没装上缝」），探针判 invalid，不许当空集。
   *
   * 区间是**块序区间**，不是 doc 偏移（QA 2026-11-20 纠错）：`from ≤ i < to` 半开，
   * `i` ＝ `parse.blocks` 全文档序索引；升序、互不相交。**与 `visibleRanges` 的 doc
   * 坐标不可混用**——探针要把 `perBlock` 的非零块号与本集合判交时，只能块序对块序。
   * 已展开成普通对象数组（跨结构克隆安全，探针可直接取走）。
   * 集合语义见判据：`pending ∪ 已建 == [0, blockStarts.length)` 且两者互不相交。
   */
  getPendingBlocks(): ReadonlyArray<{ from: number; to: number }> | null
  /**
   * M1-143：**按磁盘文本重载活动文档**（reload 回顶部那条 e2e 的终证入口；Chief
   * 2026-11-21 UTC 15:15 第三版契约）。
   *
   * 走的落笔点与 stale 横幅按钮**同一个**（`applyReload`：`reloadDocument` ＋
   * `dispatch({type:'reloaded'})` ＋ `eolOverrides.delete`），桥只负责「文本从哪来」：
   * 用活动 tab 的 `pathHint` 查虚拟工作区表，命中才重载。
   *
   * M1-144 起浏览器腿已有 `fileService.readText`（横幅按钮那条产品链在浏览器腿可达），
   * 桥仍保留的原因只剩**同步契约**：`reloadFromDisk(): boolean` 同步返回、e2e 不等帧，
   * 而 `reloadActive` 是 async。
   *
   * 语义：无活动文档／没有 `pathHint`／没有虚拟表／表里查不到 → `false` 且什么都不做；
   * 命中并已提交重载 → `true`。**键口径与浏览器腿 `fileService.readText` 同一套**（M1-143
   * 回修，Chief 2026-11-24 令）：`pathHint` 过 `virtual-workspace` 的 `resolveVirtualFile`
   * 定位表项——双侧归一、三级判定、**多命中不猜**（并列返回 null → `false`）。原先的
   * 「逐字同串」契约经真实注入通道不可能满足：`store.setFiles` 注入即归一（`/qa/x` →
   * `qa/x`），而 `pathHint` 是宿主原始串，两串永不相等。
   */
  reloadFromDisk(): boolean
  /**
   * M1-143：最近一次滚动恢复（`applyScrollRestore`）的收敛计数器（QA 2026-11-21 契约
   * 三条，Chief 认）：① 跨调用返回**同一个对象**（收敛循环在对象上原地改 `stopReason`），
   * ② 还没发生过任何一次恢复返回 `null`，③ 缺这个入口＝硬红（`tests/e2e/bridge.ts`
   * 的 helper 直接 throw，不设 skip 门）。
   *
   * 只读透传：源就是 `MarkdownEditor` 里 `applyScrollRestore` 返回的 `handle.counters`，
   * 桥不派生、不新建、不清零。
   */
  getScrollRestoreCounters(): ScrollRestoreCounters | null
}

/** M1-99 视口读数桥面（`?e2e=1` 专属；与 `tests/e2e/bridge.ts` 同形手写）。 */
export interface MdStudioTestBridgeViewport {
  /** CM6 `view.visibleRanges` 快照（doc 坐标，已展开成普通对象数组，跨结构克隆安全）。 */
  visibleRanges: { from: number; to: number }[]
  /** `view.state.doc.length`，随快照同帧读出。 */
  docLength: number
}

/**
 * M1-103 装饰构建计数器桥面（`?e2e=1` 专属；与 `tests/e2e/bridge.ts` 同形手写）。
 *
 * 三字段与 editor-core `DecorationBuildStats` 同形，但桥侧不跨包 import 类型：
 * 形态是冻结节面的唯一凭据，两边各自手写、结构相等即通过。
 */
export interface MdStudioTestBridgeDecorationBuildStats {
  /** 自 reset 起的块构建总次数。 */
  readonly total: number
  /** 自 reset 起单块最大构建次数（由 `perBlock` 派生；判红 `>2`）。 */
  readonly maxPerBlockSinceReset: number
  /** 按块序号的构建次数快照（索引＝块序号；观测窗内不得有 doc 变更）。 */
  readonly perBlock: number[]
}

/** M1-72 假代取器注入组：`arm` 注入同源映射实现 / `disarm` 恢复真实页面 fetch。 */
export interface MdStudioTestBridgeRemoteImage {
  arm(): void
  disarm(): void
}

// ---------------------------------------------------------------------------
// M1-21 保存失败钩子桥能力（签名冻结于 M1-21 票面「接口裁定」节，与 `tests/e2e/bridge.ts`
// 同形手写，不跨包 import tests——本实现接组合根 `saveFault` store，App.tsx 装配）
// ---------------------------------------------------------------------------

/** M1-21 保存失败注入组：`once` 单次（消费即归零）/ `always` 持续（到 restore）。 */
export interface MdStudioTestBridgeSaveFailure {
  /** 注入单次失败：下一次 saveFile/saveFileAs 以该错误 reject，被消费后自动归零。 */
  once(message?: string): void
  /** 注入持续失败：此后每次保存都 reject，直到 restore()。 */
  always(message?: string): void
  /** 清除注入（once/always 通用），恢复真实保存路径。 */
  restore(): void
}

/** M1-152 弹窗状态快照（`data-mode` 是同源物：桥读的就是渲染层状态机）。 */
export interface MdStudioTestBridgeCloseConfirmState {
  readonly mode: 'idle' | 'prompt' | 'saving' | 'failed'
  readonly unsaved: number
  readonly failures: readonly { readonly file: string; readonly reason: string }[]
  /** 保存序列启动次数：连点只跑一条序列的取证面（`saveRuns === 1`）。 */
  readonly saveRuns: number
  readonly note: string
}

/** M1-152 关窗确认桥组：`open` 拉起 / `state` 读状态机 / `answer` 回话。 */
export interface MdStudioTestBridgeCloseConfirm {
  /** 直接拉起弹窗（不经过 main）。`saveDelayMs` 仅 e2e 用，给每步保存加延迟。 */
  open(options?: { readonly unsaved?: number; readonly saveDelayMs?: number }): void
  state(): MdStudioTestBridgeCloseConfirmState
  /** 与弹窗三键同一条路径：`save-all` 会真的跑保存序列（可配 `saveFailure` 造失败）。 */
  answer(choice: 'cancel' | 'discard' | 'save-all'): void
}

/** M1-168 单标签关闭弹窗快照：`open` 为假时其余字段恒为 idle 值。 */
export interface MdStudioTestBridgeTabCloseState {
  /** 是否正有一张单标签关闭弹窗；对应 `tabCloseConfirm` 非 idle 且目标非空。 */
  readonly open: boolean
  /** 被问的标签名（`open` 为假时 null）。 */
  readonly target: string | null
  readonly mode: 'idle' | 'prompt' | 'saving' | 'failed'
  readonly failures: readonly { readonly file: string; readonly reason: string }[]
  readonly saveRuns: number
  readonly note: string
}

/** M1-168 单标签关闭桥组：`state` 读状态机 / `answer` 回话（三键与弹窗同一条路径）。 */
export interface MdStudioTestBridgeTabClose {
  state(): MdStudioTestBridgeTabCloseState
  answer(choice: 'cancel' | 'discard' | 'save-all'): void
}

type WindowWithTestBridge = Window & { __mdstudioTest?: MdStudioTestBridge }

/** 只有显式 `?e2e=1` 才装桥；正常打开页面时 `window.__mdstudioTest` 不存在。 */
export function isE2E(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('e2e') === '1'
}

export function installTestBridge(bridge: MdStudioTestBridge): () => void {
  const target = window as WindowWithTestBridge
  target.__mdstudioTest = bridge
  return () => {
    if (target.__mdstudioTest === bridge) delete target.__mdstudioTest
  }
}

/**
 * `?e2e=1` 时关掉浏览器存储选择器。
 *
 * headless Chromium 没有选择器 UI，真调 `showSaveFilePicker` 会立刻抛 `AbortError`，
 * 适配器按契约把它当「用户取消」，`save()` 就只能返回 null，round-trip 断言永远失败。
 * E2E 要的是确定性，所以退回适配器文档里的下载兜底（依然是真实保存链路）。
 *
 * 必须在组合根创建 `FileService` 之前调用：picker 是在构造时探测的。
 */
export function disableBrowserSavePicker(): void {
  const scope = window as Window & { showSaveFilePicker?: unknown }
  delete scope.showSaveFilePicker
}

// ---------------------------------------------------------------------------
// M1-1 右键菜单桥能力（签名 QA 2026-11-14 群内冻结；与 `tests/e2e/bridge.ts` 同形
// 手写，不跨包 import tests——类型漂移由 test-bridge.menu.test.ts 结构钉看住）
// ---------------------------------------------------------------------------

/**
 * editor-core `MenuItemSpec` 桥面同形。序列化约定：`disabled` 归一 boolean
 * （undefined→false；结构克隆丢 undefined，断言面必须是显式值）；`builtin` 收窄为
 * string。
 */
export interface MdStudioTestBridgeMenuItem {
  kind: 'item'
  id: string
  label: string
  disabled: boolean
  command?: string
  builtin?: string
  shortcut?: string
}

export interface MdStudioTestBridgeMenuSeparator {
  kind: 'separator'
}

/** 产品子菜单不嵌套子菜单（editor-core `MenuSubmenuSpec`），桥面同构。 */
export interface MdStudioTestBridgeMenuSubmenu {
  kind: 'submenu'
  id: string
  label: string
  items: (MdStudioTestBridgeMenuItem | MdStudioTestBridgeMenuSeparator)[]
}

export type MdStudioTestBridgeMenuSpec =
  | MdStudioTestBridgeMenuItem
  | MdStudioTestBridgeMenuSeparator
  | MdStudioTestBridgeMenuSubmenu

/** editor-core `DomMenuHit` 桥面同形（M1-2 起 cell 带 `<td>`/`<th>` 元素）。 */
export interface MdStudioTestBridgeDomHit {
  kind: 'link' | 'image' | 'cell'
  url?: string | null
  cell?: Element | null
}

/** editor-core `MenuHit` 桥面：四档扁平化（url/from/to 仅 link/image 档出现，row/col/columns 仅 table 档出现）。 */
export interface MdStudioTestBridgeMenuHit {
  tier: 'generic' | 'link' | 'image' | 'table'
  url?: string
  from?: number | null
  to?: number | null
  removable?: boolean
  row?: number
  col?: number
  columns?: number
}

/** `getContextMenuAt` 返回：判定链三环证据 + 完整菜单模型。 */
export interface MdStudioTestBridgeMenuModel {
  domHit: MdStudioTestBridgeDomHit | null
  hit: MdStudioTestBridgeMenuHit
  items: MdStudioTestBridgeMenuSpec[]
}

/** stub `MenuHost` 收到的调用，六态 discriminated union；每次执行新建单次收集。 */
export type MdStudioTestBridgeMenuHostCall =
  | { method: 'openExternal'; url: string }
  | { method: 'copyText'; text: string }
  | { method: 'openPath'; path: string }
  | { method: 'showItemInFolder'; path: string }
  | { method: 'copyImageToClipboard'; path: string }
  | { method: 'copyAsHtml'; from: number; to: number }

/** `runContextMenuItemAt` 返回；reason 只在「有明确证据」时给出（不冒充置灰）。 */
export interface MdStudioTestBridgeMenuExec {
  executed: boolean
  reason?: 'no-menu' | 'item-not-found' | 'item-disabled'
  hostCalls: MdStudioTestBridgeMenuHostCall[]
}

export interface ContextMenuBridgeDeps {
  /** 活动标签的 CM6 view；编辑器未就绪（启动中/无标签）为 null。 */
  readonly getView: () => EditorView | null
}

/** 产品 `MenuItemSpec` → 桥面：`disabled` 归一，可选字段仅在存在时展开（保 undefined 语义）。 */
function serializeItem(spec: MenuItemSpec): MdStudioTestBridgeMenuItem {
  return {
    kind: 'item',
    id: spec.id,
    label: spec.label,
    disabled: spec.disabled === true,
    ...(spec.command !== undefined ? { command: spec.command } : {}),
    ...(spec.builtin !== undefined ? { builtin: spec.builtin } : {}),
    ...(spec.shortcut !== undefined ? { shortcut: spec.shortcut } : {}),
  }
}

function serializeSpec(spec: MenuSpec): MdStudioTestBridgeMenuSpec {
  if (spec.kind === 'separator') return spec
  if (spec.kind === 'submenu') {
    return {
      kind: 'submenu',
      id: spec.id,
      label: spec.label,
      // 产品子菜单只含 item/separator，递归结果按桥面子菜单项收窄
      items: spec.items.map(serializeSpec) as MdStudioTestBridgeMenuSubmenu['items'],
    }
  }
  return serializeItem(spec)
}

/**
 * M1-1 菜单桥工厂：判定链与执行链全部复用 editor-core 产品函数（零另写判定），
 * 桥自己只做三件事——视口坐标取点、记录型 MenuHost、序列化。
 */
export function createContextMenuBridge(
  deps: ContextMenuBridgeDeps,
): Pick<MdStudioTestBridge, 'getContextMenuAt' | 'runContextMenuItemAt'> {
  /** 与真实 contextmenu 事件壳同口径的判定链（产品函数原样串联）。 */
  const buildMenuAt = (
    view: EditorView,
    x: number,
    y: number,
  ): { domHit: DomMenuHit | null; hit: MenuHit; items: MenuSpec[] } => {
    const domHit = domMenuHitOf(document.elementFromPoint(x, y))
    // posAtCoords（@codemirror/view 6.43.15）返回 number | null；null 回落选区头，与事件壳同口径
    const pos = view.posAtCoords({ x, y }) ?? view.state.selection.main.head
    const hit = resolveMenuTargetAt(view, pos, domHit)
    const items = buildContextMenu(hit, {
      // 真实值：浏览器 runtime 下 copyImage 必置灰（诚实边界断言的正源）
      runtime: 'browser',
      multiBlockSelection: isMultiBlockSelection(view),
    })
    return { domHit, hit, items }
  }

  /** 记录型 MenuHost stub：copyText 记录 + 写真实剪贴板，其余只记录，popupMenu 不可达。 */
  const makeRecordingHost = (
    hostCalls: MdStudioTestBridgeMenuHostCall[],
    pendingWrites: Promise<unknown>[],
  ): MenuHost => ({
    runtime: 'browser',
    popupMenu() {
      // 防御：桥路径不弹菜单；抛出即说明有人把产品 popupMenu 误接到了桥 host 上
      throw new Error('M1-1 测试桥不弹菜单（popupMenu 桥路径不可达）')
    },
    openExternal(url) {
      hostCalls.push({ method: 'openExternal', url })
    },
    copyText(text) {
      hostCalls.push({ method: 'copyText', text })
      try {
        const written = navigator.clipboard.writeText(text)
        pendingWrites.push(written)
        return written
      } catch (error) {
        // clipboard 不可用等同步异常也保持异步失败语义，不让 executeMenuItem 同步炸
        pendingWrites.push(Promise.reject(error))
        return Promise.resolve()
      }
    },
    openPath(path) {
      hostCalls.push({ method: 'openPath', path })
    },
    showItemInFolder(path) {
      hostCalls.push({ method: 'showItemInFolder', path })
    },
    copyImageToClipboard(path) {
      hostCalls.push({ method: 'copyImageToClipboard', path })
    },
    copyAsHtml(from, to) {
      hostCalls.push({ method: 'copyAsHtml', from, to })
    },
  })

  return {
    async getContextMenuAt(x, y) {
      const view = deps.getView()
      if (!view) return null
      const { domHit, hit, items } = buildMenuAt(view, x, y)
      return { domHit, hit, items: items.map(serializeSpec) }
    },

    async runContextMenuItemAt(x, y, itemId) {
      const view = deps.getView()
      if (!view) return null
      const { hit, items } = buildMenuAt(view, x, y)
      if (items.length === 0) return { executed: false, reason: 'no-menu', hostCalls: [] }
      const item = findMenuItem(items, itemId)
      if (!item) return { executed: false, reason: 'item-not-found', hostCalls: [] }
      const hostCalls: MdStudioTestBridgeMenuHostCall[] = []
      const pendingWrites: Promise<unknown>[] = []
      const executed = executeMenuItem(view, item, makeRecordingHost(hostCalls, pendingWrites), hit)
      // copyText 的剪贴板写入是异步的：等它落定（含失败），调用方拿到即可断言
      await Promise.allSettled(pendingWrites)
      if (!executed) {
        // disabled 有显式证据；非 disabled 失败（如空选区 copyAsMarkdown）不冒充置灰
        return item.disabled === true
          ? { executed: false, reason: 'item-disabled', hostCalls }
          : { executed: false, hostCalls }
      }
      return { executed: true, hostCalls }
    },
  }
}

// ---------------------------------------------------------------------------
// M1-99 视口读数桥能力（Chief 2026-11-19 群令：只读扩桥、快票通道；仅在 ?e2e=1 挂载）
// ---------------------------------------------------------------------------

export interface ViewportBridgeDeps {
  /** 活动标签的 CM6 view；编辑器未就绪（启动中/无标签）为 null。 */
  readonly getView: () => EditorView | null
}

/**
 * M1-99 视口桥工厂：只读 `view.visibleRanges` 与 `state.doc.length`。
 *
 * 三条边界（Chief 令）：①只新增、不碰已有方法；②只在 e2e 挂载（由 `installTestBridge`
 * ＋ App 的 `isE2E()` 门决定），编辑器未就绪返回 null；③纯只读——不 dispatch、不调
 * `requestMeasure`、不写 editor state，`visibleRanges` 是 view 的现成读数。
 */
export function createViewportBridge(
  deps: ViewportBridgeDeps,
): Pick<MdStudioTestBridge, 'getViewport'> {
  return {
    getViewport(): MdStudioTestBridgeViewport | null {
      const view = deps.getView()
      if (!view) return null
      return {
        visibleRanges: view.visibleRanges.map(({ from, to }) => ({ from, to })),
        docLength: view.state.doc.length,
      }
    },
  }
}

/**
 * M1-125 在途块读口桥工厂。
 *
 * 与视口桥同构：吃一个 `getView`＋一个「怎么拿到 `pendingBlocksOf`」。后者由 App 侧
 * 在 `MarkdownEditor` 的 `testHooks` 回调里存下来（扩展每次（重）建都会重新回调一次，
 * 存最新那份即可——活动标签的 state 必然由最新那次建／重配装进去的 field 承载）。
 *
 * 桥侧纪律（照 M1-103 先例）：①纯透传，读数语义全在 editor-core（无 field → 该回调
 * 返回 null）；②任何一环缺失都返回 null、不顶替空数组——null 是装置信号，探针判
 * invalid；③只在 App 的 `isE2E()` 门内构造，生产路径零引用。
 *
 * 读数语义：返回的是**块序区间**（`from ≤ i < to` 半开，i＝`parse.blocks` 全文档序），
 * 不是 doc 坐标——桥只把 editor-core 的 `{from,to}` 原样展成普通对象，坐标含义归
 * editor-core（`preview.ts` `pendingBlocks`），桥不换算、不重排。
 */
export interface PendingBlocksBridgeDeps {
  /** 活动标签的 CM6 view；编辑器未就绪为 null。 */
  readonly getView: () => EditorView | null
  /** 最近一次装配拿到的 `pendingBlocksOf`；扩展没装缝（产品路径）为 null。 */
  readonly getPendingBlocksOf: () =>
    | ((state: EditorState) => readonly { from: number; to: number }[] | null)
    | null
}

export function createPendingBlocksBridge(
  deps: PendingBlocksBridgeDeps,
): Pick<MdStudioTestBridge, 'getPendingBlocks'> {
  return {
    getPendingBlocks(): ReadonlyArray<{ from: number; to: number }> | null {
      const view = deps.getView()
      if (!view) return null
      const pendingBlocksOf = deps.getPendingBlocksOf()
      if (!pendingBlocksOf) return null
      const pending = pendingBlocksOf(view.state)
      // 展开成普通对象：探针可能经 Playwright 序列化带走，别把手写进的产品数组交出去
      return pending === null ? null : pending.map(({ from, to }) => ({ from, to }))
    },
  }
}

/**
 * M1-103 装饰构建计数器桥工厂：纯透传，零派生。
 *
 * Chief 2026-11-19 令：挂载时**先** `enableDecorationBuildStats()`（幂等、开启即清零），
 * **再**挂 get/reset。工厂只在 App 的 `isE2E()` 门内构造，生产路径零引用零开销。
 *
 * 桥侧三条纪律：①`maxPerBlockSinceReset` 不在桥内复算（实现侧已从 `perBlock` 派生，
 * 两处维护必漂移）；②未开启时 get 原样返回 null，不顶替为零——null 是装置信号
 * （「桥未挂载或未 enable」），由探针判 invalid；③reset 只清零不关计数。
 */
export function createDecorationBuildStatsBridge(): Pick<
  MdStudioTestBridge,
  'getDecorationBuildStats' | 'resetDecorationBuildStats'
> {
  enableDecorationBuildStats()
  return {
    getDecorationBuildStats(): MdStudioTestBridgeDecorationBuildStats | null {
      return getDecorationBuildStats()
    },
    resetDecorationBuildStats(): void {
      resetDecorationBuildStats()
    },
  }
}

/**
 * M1-103 装载阶段计时桥工厂：构造即 `enableBuildPhaseStats()`（幂等、开启即清零），
 * 再挂 enable/reset/get 三个方法（Chief 2026-11-20 令，写法照装饰计数器先例）。
 *
 * 桥侧纪律：①纯透传，读数形状与 editor-core 同源（`import type`），桥内不派生字段；
 * ②未开启时 get 原样返回 null，不顶替零值；③只在 App 的 `isE2E()` 门内构造，
 * 生产路径既不 enable 也不挂桥。
 */
export function createBuildPhaseStatsBridge(): Pick<
  MdStudioTestBridge,
  'enableBuildPhaseStats' | 'resetBuildPhaseStats' | 'getBuildPhaseStats'
> {
  enableBuildPhaseStats()
  return {
    enableBuildPhaseStats(): void {
      enableBuildPhaseStats()
    },
    resetBuildPhaseStats(): void {
      resetBuildPhaseStats()
    },
    getBuildPhaseStats(): BuildPhaseStats | null {
      return getBuildPhaseStats()
    },
  }
}

/**
 * M1-103 产品真实开档腿桥工厂（Chief 2026-11-20 令）。
 *
 * 桥只做一件事：把 `{ name, text }` 原样转发给组合根的 `dispatch({ type: 'open' })`——
 * 与「打开文件」（`openWithReread` 的 fork 动作）同一条 reducer 路径，之后的
 * 新标签 → `MarkdownEditor` docKey 变化 → `sessions.switchTo` → `EditorState.create` →
 * `view.setState` 全是产品代码，桥不参与。
 *
 * 三条边界：①不持有编辑器句柄，物理上不可能 `setText`；②不建 `EditorState`；③同步
 * 返回，装载完成由探针以 `getMarkdown().length` 对上为准（不替探针等帧，避免把探针
 * 自己的观测窗算进 `callMs`）。
 */
export interface OpenDocumentBridgeDeps {
  /** 产品真实开档动作：`dispatch({ type: 'open', doc })`（与「打开文件」同一条路径）。 */
  readonly dispatchOpen: (doc: { readonly name: string; readonly text: string }) => void
}

export function createOpenDocumentBridge(
  deps: OpenDocumentBridgeDeps,
): Pick<MdStudioTestBridge, 'openDocument'> {
  return {
    openDocument(doc: { readonly name: string; readonly text: string }): void {
      deps.dispatchOpen({ name: doc.name, text: doc.text })
    },
  }
}

/**
 * M1-234 跨文档带锚点打开的桥工厂（Host #W112 令）。
 *
 * 桥里**零语义**：不读盘、不解析 slug、不等帧、不滚——只把 `(path, fragment)` 原样
 * 交给产品真身 `openDocumentRef.current`（Electron 腿 menuHost 指的同一支）。
 * 「等首屏就绪再滚」「脏标签不滚」全部由产品代码负责，e2e 要断言的正是那条链。
 */
export interface OpenDocumentWithFragmentBridgeDeps {
  /** App 的 `openDocumentRef.current`；未赋值时（首帧前）返回 null。 */
  readonly openDocument: (
    path: string,
    meta: { readonly fragment: string },
  ) => Promise<void> | null
}

export function createOpenDocumentWithFragmentBridge(
  deps: OpenDocumentWithFragmentBridgeDeps,
): Pick<MdStudioTestBridge, 'openDocumentWithFragment'> {
  return {
    openDocumentWithFragment(path: string, fragment: string): Promise<void> {
      return deps.openDocument(path, { fragment }) ?? Promise.resolve()
    },
  }
}

/**
 * M1-143「按磁盘文本重载活动文档」桥工厂（Chief 2026-11-21 UTC 15:15 令，第三版契约）。
 *
 * 为什么是桥自取文本、而不是转调 `reloadActive`：**同步契约**——`reloadFromDisk()`
 * 在调用帧内返回布尔，e2e 不等帧、不排微任务，而 `reloadActive` 是 async。落笔点仍复用
 * `applyReload`，产品语义不另造；文本从虚拟工作区表取，键口径与浏览器腿 `readText`
 * 同一套解析器（`resolveVirtualFile`，M1-143 回修）。原先「浏览器腿缺 `readText`、
 * 横幅链在 `App.tsx` 读盘那一步静默早退」的装置缺口已由 M1-144 补上，这里只剩同步入口
 * 这一个理由。
 *
 * 同步返回是契约的一部分（`reloadFromDisk(): boolean`）：虚拟表快照同步可读，桥不等帧、
 * 不排微任务——重载后的读数由探针自己等稳定（与 `openDocument` 同口径）。
 */
export interface ReloadFromDiskBridgeDeps {
  /** 活动文档的 id 与 `pathHint`（原始串，不做路径归一化）；无活动文档或没路径 → null。 */
  readonly activeDocument: () => { readonly id: string; readonly pathHint: string } | null
  /** 虚拟工作区表快照（`search.setFiles` 注入的那张）；浏览器腿以外为 null。 */
  readonly virtualFiles: () => ReadonlyArray<{ readonly path: string; readonly text: string }> | null
  /**
   * 与横幅按钮同一个应用段（App 的 `applyReload`）：重载编辑器 + 撤销栈清空 + 基线
   * 账本同步 + eol 清账。桥不在这里补任何语义。
   */
  readonly reloadDocument: (id: string, text: string) => void
}

export function createReloadFromDiskBridge(
  deps: ReloadFromDiskBridgeDeps,
): Pick<MdStudioTestBridge, 'reloadFromDisk'> {
  return {
    reloadFromDisk(): boolean {
      const active = deps.activeDocument()
      if (!active) return false
      const files = deps.virtualFiles()
      if (!files) return false
      // 键口径与浏览器腿 readText 同一套（M1-143 回修，Chief 2026-11-24 令）：
      // `resolveVirtualFile` 双侧归一、唯一命中才认，多命中不猜（null → false）。
      const hit = resolveVirtualFile(files, active.pathHint)
      if (!hit) return false
      deps.reloadDocument(active.id, hit.text)
      return true
    },
  }
}

/**
 * M1-143 收敛计数器只读桥（QA 2026-11-21 契约，Chief 同日认）。
 *
 * 契约三条就在上面接口注释里：同一个对象、恢复前 null、缺入口硬红。桥这里零逻辑，
 * 只把「编辑器最近一次 handle 的 counters」原样透出——任何派生（拷贝、按字段重组）
 * 都会切开 `stopReason` 的原地更新，把「用户一滚就停写」那条判据变成假读数。
 */
export interface ScrollRestoreCountersBridgeDeps {
  /** `MarkdownEditor.getScrollRestoreCounters()`；编辑器未挂载时为 null。 */
  readonly getCounters: () => ScrollRestoreCounters | null
}

export function createScrollRestoreCountersBridge(
  deps: ScrollRestoreCountersBridgeDeps,
): Pick<MdStudioTestBridge, 'getScrollRestoreCounters'> {
  return {
    getScrollRestoreCounters(): ScrollRestoreCounters | null {
      return deps.getCounters()
    },
  }
}

/**
 * M1-191：虚拟工作区表（文件树 CRUD）只读桥面。类型形状由 QA 冻结在
 * `tests/e2e/bridge.ts`（声明源），这里同形落一份给工厂签名用（同 `search` 口径）。
 *
 * 四条口径是契约，实现不许走样：
 * 1. `getTable()` 直读 `buildEntries()` 派生树——桥里**零派生、零排序、零缓存**，
 *    注入序就是断言序；
 * 2. `canMutate()` 必须与 `WorkspaceService.available` 同一个值（同一条谓词同时决定
 *    UI 上 CRUD 入口的可见性），不另立第二个布尔；
 * 3. `setTrashFailure(reason)` 与虚拟表 `trashFailure` 同源，只影响 `trash()`，
 *    `deleteHard()` 不受影响（M1-190 契约），`null` 恢复；
 * 4. `getMutationCount()` 是「发了几次写调用」的唯一口径（含失败），断言用差分。
 */
export interface MdStudioTestBridgeWorkspaceEntry {
  readonly name: string
  readonly path: string
  readonly kind: 'file' | 'directory'
  /** 只有 directory 有；空目录是空数组（不是缺字段）。 */
  readonly children?: ReadonlyArray<MdStudioTestBridgeWorkspaceEntry>
}

export interface MdStudioTestBridgeWorkspace {
  getTable(): ReadonlyArray<MdStudioTestBridgeWorkspaceEntry>
  canMutate(): boolean
  setTrashFailure(reason: string | null): void
  getMutationCount(): number
}

export interface WorkspaceBridgeDeps {
  /** 虚拟表派生树快照（`VirtualWorkspaceStore.buildEntries`）；没有表时 `[]`。 */
  readonly getTable: () => ReadonlyArray<MdStudioTestBridgeWorkspaceEntry>
  /** 产品同一条谓词（`services.workspace.available`），不是另算的布尔。 */
  readonly canMutate: () => boolean
  /** 虚拟表 `trashFailure` 注入；`null` 恢复。 */
  readonly setTrashFailure: (reason: string | null) => void
  /** 虚拟表写调用计数（含失败）。 */
  readonly getMutationCount: () => number
}

/**
 * 桥工厂只做转发：四个成员全是 dep 的直通。任何加工（拷贝、按名重排、缓存快照、
 * 自算 available）都会让读数离开产品真实语义，正是本票要防的假绿。
 */
export function createWorkspaceBridge(
  deps: WorkspaceBridgeDeps,
): Pick<MdStudioTestBridge, 'workspace'> {
  return {
    workspace: {
      getTable: () => deps.getTable(),
      canMutate: () => deps.canMutate(),
      setTrashFailure: (reason: string | null) => deps.setTrashFailure(reason),
      getMutationCount: () => deps.getMutationCount(),
    },
  }
}
