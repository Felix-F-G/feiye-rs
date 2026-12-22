/**
 * W0-7 测试桥封装。桥本体由 W0-5 提供（`?e2e=1` + `window.__mdstudioTest`），
 * QA 只消费，不改产品代码。
 *
 * 契约（W0-5 票面 + 这里冻结的签名）：
 *   loadMarkdown(markdown, name?)  载入文本，等同「打开文件」；同步生效
 *   getMarkdown()                  取编辑器当前 Markdown
 *   save()                         走一遍保存链路；解析为交给 FileService 的文本，
 *                                  取消/失败解析为 null（用于 round-trip 断言）
 *
 * 桥不存在时用例自动 skip（`requireBridge`），保证 Wave 0 期间 `pnpm e2e` 不红；
 * W0-5 落地后自动启用，不需要改用例。
 *
 * **但「桥不存在」只在应用真的渲染起来时才算 skip**（QA 2026-11-12 加防护）：
 * 渲染层崩掉（实测 `createLocalSettingsStore is not defined`）时 `#root` 是个空 div，
 * 桥当然也不在——若照旧 skip，整套 e2e 会 8 skipped / exit 0，门禁假绿。所以
 * `openApp` 断言 `#root` 有内容并收集 `pageerror`，`requireBridge` 先抛页面异常、
 * 再对白屏直接失败。崩溃不能伪装成 skip。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
// M1-103 阶段计时桥面（Chief 2026-11-20 令）：类型从产品包导出面取，签名随产品类型
// 一起走 typecheck——形状漂移直接红。仅 `import type`，编译期擦除，Playwright 运行时不解析。
import type { BuildPhaseStats } from '@md-studio/editor-core'

import {
  normalizeBridgeViewport,
  type MdStudioTestBridgeViewport,
  type MdStudioTestBridgeViewportRange,
} from './bridge-viewport'

export type { MdStudioTestBridgeViewport, MdStudioTestBridgeViewportRange }

/**
 * 本轮冻结的最小契约（三条）。产品侧的实现类型在
 * `apps/desktop/src/renderer/src/testing/test-bridge.ts`（M0-7 追加了标签方法）。
 *
 * `Window.__mdstudioTest` 的全局声明**只在这里**（QA 写区，W0-7 冻结签名）；
 * 渲染层 `env.d.ts` 不再重复声明，只用局部 `WindowWithTestBridge` 断言——
 * 两处都声明且类型不一致会撞 TS2717（后续属性声明类型必须相同）。
 */
/**
 * M1-103 装饰构建计数器桥面（与产品侧 `test-bridge.ts` 同形手写，结构相等即通过；
 * 两边不跨包 import 类型——形态是冻结节面的唯一凭据）。
 *
 * 三字段冻结（Chief 2026-11-19 群令）：`perBlock` 按块序号的构建次数快照、
 * `total` 自 reset 起总次数、`maxPerBlockSinceReset` 单块最大（判红 `>2`、`>1` 只记）。
 * `maxPerBlockSinceReset` 由 editor-core 从 `perBlock` 派生，桥零派生纯透传。
 */
export interface MdStudioTestBridgeDecorationBuildStats {
  readonly total: number
  readonly maxPerBlockSinceReset: number
  readonly perBlock: number[]
}

/**
 * M1-143 滚动恢复收敛循环计数器桥面（QA 落声明源；Host 落 `test-bridge.ts` provider
 * 一行 + `MarkdownEditor.tsx` 模块级最近 handle 持有，Chief 2026-11-21 UTC 派单）。
 *
 * 形状＝ADR-0021 定稿签名块④的 `ScrollRestoreCounters` 原样（三字段，零派生）：
 * `frames` 循环已跑帧数、`writes` 循环写 `scrollTop` 次数、`stopReason` 停止原因。
 * **`stopReason` 是 string、不是字面量联合**——断言侧只按白名单值比较
 * （`'user-scroll'`），产品侧加值不该让类型层先红。
 *
 * **null 是装置信号**（同 `getDecorationBuildStats`）：没有任何一次锚点恢复
 * （从未切回／走的是像素回退分支）时返回 null，桥不顶替零值。
 */
export interface MdStudioTestBridgeScrollRestoreCounters {
  readonly frames: number
  readonly writes: number
  readonly stopReason: string
}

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
  /**
   * 「另存为」：同一条保存链路，但**无条件**弹对话框（W0-10 追加，签名从产品侧
   * `test-bridge.ts` 同步冻结）。浏览器模式下没有系统对话框，适配器降级成下载。
   *
   * 返回值实测是**交给 FileService 的文本**（与 `save()` 同口径，不是文件名，
   * 2026-11-12 在 `de5c720` 上实测确认）；取消或无激活标签返回 `null`。
   */
  saveAs(): Promise<string | null>
  /** 开新标签（同一 `pathHint` 复用已有标签、只激活）。走 React state，异步生效。 */
  openTab(name: string, markdown: string, path?: string): void
  getTabs(): MdStudioTestBridgeTab[]
  activateTab(nameOrId: string): boolean
  closeTab(nameOrId: string): boolean
  /**
   * M1-1（签名 2026-11-14 群内冻结）：视口坐标 (clientX/clientY) → 右键菜单模型。
   * 桥内走与真实 contextmenu 路径同一批产品函数（elementFromPoint → domMenuHitOf →
   * posAtCoords → resolveMenuTargetAt → buildContextMenu，ctx.runtime='browser'），
   * 绝不弹菜单。编辑器未就绪返回 null。
   */
  getContextMenuAt(x: number, y: number): Promise<MdStudioTestBridgeMenuModel | null>
  /**
   * M1-1：同上链路重建模型 → `findMenuItem(id)` → `executeMenuItem`（记录型 MenuHost
   * stub 承接 host 调用，disabled 项不执行）。返回本次执行的可观测结果。
   */
  runContextMenuItemAt(
    x: number,
    y: number,
    itemId: string,
  ): Promise<MdStudioTestBridgeMenuExec | null>
  /**
   * M1-3（签名 Lead 2026-11-14 群内冻结）：只读 CM6 选区快照——`state.selection.main`
   * 的 anchor/head 裸值，编辑器归一化后的 doc 坐标（与 hit 坐标同系，勿换 DOM/屏幕坐标）。
   * 面板持焦、编辑器失焦时状态层选区仍在：替换组光标断言的唯一可靠读取点（Lead 裁定 B）。
   * 无编辑器视图时返回 null。
   */
  getSelection(): MdStudioTestBridgeSelection | null
  /**
   * M1-5（签名 2026-11-14 群内冻结；QA 落声明源，Host 落 test-bridge.ts 实现）：全局搜索
   * 虚拟工作区面，仅浏览器 runtime 挂载（Electron runtime 无此组）。**不设 skip 门**：
   * 桥与能力同票落地，`search` 组缺失是接线缺失——helpers 里显式 throw 硬红（Chief 令，
   * M1-3 先例、M1-9 假绿教训），不用 typeof 门假绿。
   */
  readonly search?: MdStudioTestBridgeSearch
  /**
   * M1-191（Chief 2026-11-24 拆票令；QA 落声明源，Host 落 `test-bridge.ts` 桥组）：
   * 虚拟工作区表的**只读**桥面——三个读数＋一个失败注入，**没有任何写入口**。
   * 变更只走 UI 点击/键盘、断言打桥读，这是本票「UI 链真的通」不被桥绕过的前提
   * （同 M1-168 口径：能绕过判据的入口不给）。
   *
   * 仅浏览器 runtime 挂载（Electron 腿真盘走 `window.host.workspace`，产品路径不挂桥）。
   * 与 M1-5/M1-21 同款**不设 skip 门**：桥在而 `workspace` 组缺＝接线缺失，helpers
   * 显式 throw 硬红，不用 typeof 门假绿。
   */
  readonly workspace?: MdStudioTestBridgeWorkspace
  /**
   * M1-21（签名 2026-11-15 冻结于 M1-21 票面「接口裁定」节：Host 提案、Architect 评审
   * 通过、Chief 批准；QA 落声明源，Host 落 test-bridge.ts 实现＋save-fault.ts seam）。
   * 保存失败注入组，仅浏览器 runtime 挂载（Electron 适配器不接，产品路径不挂桥）。
   * 与 M1-5 同款**不设 skip 门**：桥在而能力缺是接线缺失——helpers 显式 throw 硬红，
   * 不用 typeof 门假绿。
   */
  readonly saveFailure?: MdStudioTestBridgeSaveFailure
  /**
   * M1-152（签名 2026-11-22 冻结于票面「给 QA 的四条口径」＋判据文档 §2 装置前置：
   * QA 落声明源，Host 落 `test-bridge.ts` 桥组与 `App.tsx` 实现）。关窗确认弹窗桥组，
   * 仅 `?e2e=1` 挂载：浏览器腿没有主进程、收不到 `host:close:prompt`，L2 只能靠
   * `open()` 直接拉起弹窗（判据 §5⑤：L2 绿不许绑在 App.tsx 改动上）。
   * 与 M1-5/M1-21 同款**不设 skip 门**：桥在而能力缺是接线缺失——helpers 显式 throw
   * 硬红，不用 typeof 门假绿。
   */
  readonly closeConfirm?: MdStudioTestBridgeCloseConfirm
  /**
   * M1-168（Chief 2026-11-22 派单；QA 落声明源，Host 落 `test-bridge.ts` 桥组与
   * `App.tsx` 实现）。单标签关闭弹窗组，仅 `?e2e=1` 挂载。
   *
   * **故意没有 `open`**（Chief 口径硬写）：本票要证的是「点脏标签的 × 不再直关」，
   * 弹窗**只能**由真实点击链拉起——桥若自带 `open`，那条判据就能被绕过而假绿。
   * 桥只给两件事：`state()` 读数、`answer()` 与三键同一条路径作答。
   * 与 M1-152/M1-5/M1-21 同款**不设 skip 门**：桥在而入口缺＝接线缺失，helper 硬红。
   */
  readonly tabClose?: MdStudioTestBridgeTabClose
  /**
   * M1-72（签名 2026-11-16 票面验收 1 口径，Chief 冻结：不冒充真 IPC、不放开 CSP；
   * QA 落声明源，Host 落 test-bridge.ts 实现＋export-proxy-seam.ts seam——与 saveFailure
   * 同款分工）。假代取器注入组，仅浏览器 runtime 挂载（Electron 腿真 IPC 代取由
   * `window.host.remoteImage` 承担，产品路径从不调用 arm/disarm）。与 M1-5/M1-21
   * 同款**不设 skip 门**：桥在而能力缺是接线缺失——arm helper 显式 throw 硬红。
   */
  readonly remoteImage?: MdStudioTestBridgeRemoteImage
  /**
   * M1-99（签名 Chief 2026-11-19 群令冻结：只增不改、仅 `?e2e=1` 挂载、纯只读不回写
   * state 不触发 measure）：只读视口快照——`view.visibleRanges` 与 `state.doc.length`，
   * 均为编辑器归一化后的 doc 坐标。非 e2e 场景**入口不存在**（`window.__mdstudioTest`
   * 本身不挂），读取只能得 null。
   *
   * 存在的理由：M1-99 判据 J2 的块数上界必须**现场**按 `visibleRanges` 算，禁止写死
   * 常数（方案页第六节 `f103725`）。QA 落声明源与 helpers，Host 落 `test-bridge.ts`
   * provider 一行（快票通道，Chief 2026-11-19 群令）。
   */
  getViewport?(): MdStudioTestBridgeViewport | null
  /**
   * M1-103（Chief 2026-11-19 群令冻结：桥归 Host、仅 `?e2e=1` 挂载、生产零引用、
   * 纯透传零派生）：装饰构建计数器只读快照。未 enable 时返回 **null**，桥不顶替零值
   * ——null 是「桥未挂载或未 enable」的装置信号，由探针判 invalid（不许解释成 0 次构建）。
   * 观测窗口径：`Ctrl+End` **前** reset、**后**取快照；窗内不得有 doc 变更。
   */
  getDecorationBuildStats?(): MdStudioTestBridgeDecorationBuildStats | null
  /** M1-103：清零计数器（保留开启态、幂等）；探针在 `Ctrl+End` 前调用。 */
  resetDecorationBuildStats?(): void
  /**
   * M1-143（Chief 2026-11-21 UTC 派单；QA 落声明源、Host 落 provider＋产品侧模块级
   * 「最近一次 `applyScrollRestore` 的 handle」持有）：收敛循环计数器只读快照，
   * 纯透传零派生。`'user-scroll'` 让路路径 e2e 的唯一读口——行为面（停写、落点不再
   * 被拉走）可以靠 DOM 观测，**停止原因只能读这里**。
   *
   * 无 handle（从未切回／像素回退分支）返回 null。**不设 skip 门**：桥在而入口缺
   * ＝接线缺失，helper 显式 throw 硬红（M1-5/M1-21 先例）。
   */
  getScrollRestoreCounters?(): MdStudioTestBridgeScrollRestoreCounters | null
  /**
   * M1-125（QA 判据 v1.5 §1 装置门第 4 条「在途面覆盖闭合」的唯一读口；Chief
   * 2026-11-20 群令：Host 落 `02268fe` 实现＋`MarkdownEditor` 透传，QA 落本声明源）。
   * 预览**在途块**（已排进装饰泵、尚未建完的块）只读快照，仅 `?e2e=1` 挂载、
   * 生产路径零引用。
   *
   * 数据源只有一个：`PreviewOptions.testHooks.pendingBlocksOf`（editor-core 侧
   * `state.field(previewField)?.pendingBlocks ?? null`）；桥零派生、零缓存。
   *
   * **坐标是块序，不是 doc 坐标**（`preview.ts` 的 `PreviewFieldState.pendingBlocks`
   * 注释：块序，索引＝`parse.blocks` 全文档序；升序、不相交；端点**半开** `[from,to)`，
   * 同 `blockPendingAt` 的 `from ≤ i < to`）。判据用它算
   * `pending ∪ 已建集 == [0, blockStarts.length)` 且两者互不相交——**拿 doc 偏移代进去必错**。
   *
   * **null 是装置信号**：编辑器未就绪，或扩展没挂 `testHooks`（产品路径常态）→
   * 返回 `null`，**不许当空集**（当空集会让「在途面覆盖闭合」假绿——§7 第 6 条 invalid）。
   */
  getPendingBlocks?(): ReadonlyArray<{ from: number; to: number }> | null
  /**
   * M1-143：**按磁盘文本重载活动文档**（reload 回顶部那条 e2e 的终证入口；契约终版＝
   * Chief 2026-11-21 UTC 第三版）。
   *
   * 落笔点与 stale 横幅按钮**同一个应用段**（`applyReload`：`reloadDocument` ＋
   * `dispatch({type:'reloaded',…})` ＋ `eolOverrides.delete(id)`），桥只负责「文本从哪来」：
   * 用活动 tab 的 `pathHint` **原串**查虚拟工作区表（`search.setFiles` 注入的那张，
   * 即 `workspace.readFile` 虚拟分支第一跳的同一张表），命中才重载。
   *
   * **不覆盖** `App.tsx` 里 `reloadActive` 的 `fileService.readText` 早退链——浏览器腿缺
   * 该能力属既有装置缺口（backlog M1-144），桥不顶替产品路径，也不给它补 readText。
   *
   * 语义：无活动文档／没有 `pathHint`／没有虚拟表／表里查不到 → `false` 且什么都不做；
   * 命中并已提交重载 → `true`。**键口径＝与 `openTab` 的 `pathHint` 逐字同串**，不折
   * 反斜杠、不建映射表（逐字同串才命中有桥单测钉住）。
   *
   * 同步返回是契约的一部分：桥不等帧、不排微任务，重载后的读数由用例自己等稳定。
   */
  reloadFromDisk?(): boolean
  /**
   * M1-103 装载阶段计时（dev-only，Chief 2026-11-20 群令冻结；桥归 Host、仅
   * `?e2e=1` 挂载、生产零引用）：19 个同步阶段 ＋ 两个跨段 ＋ 高亮发起计数。
   * 本组类型按 Chief 令 `import type` 自产品导出面（与上方装饰计数器「同形手写、
   * 两边不跨包 import」的口径不同，遵令而行；形状漂移由 typecheck 直接挡）。
   *
   * 开启由桥挂载自动完成（`enableBuildPhaseStats()` 幂等、开启即清零）；QA v3
   * 装置在每轮新页首次装载后读一次快照。未开启返回 **null**——装置信号，不许
   * 解释成「零毫秒」。
   *
   * 口径以盘上 `packages/editor-core/src/build-phase-stats.ts` 头注释为准（嵌套：
   * `stateCreate ⊇ fieldUpdate ⊇ parseIncremental ⊇ parseTree/scanBlocks/
   * linkFootnoteIndex`；`decorateBuild ⊇ specsSort/codeExtract/lezerHighlight`）；
   * 跨段 rAF 不可用或窗口内无闭合段时 `…Ms` 为 `'na'`，不填 0。
   */
  enableBuildPhaseStats?(): void
  /** 清零观测窗（保留开启态、幂等）。 */
  resetBuildPhaseStats?(): void
  /** 只读快照；未开启返回 null。 */
  getBuildPhaseStats?(): BuildPhaseStats | null
  /**
   * M1-103 B 腿触发面（Chief 2026-11-20 令；产品侧 `5cc5e36` 落地的真开档腿）：
   * 桥只把 `{name,text}` 转发给 `dispatch({type:'open'})`，之后的新标签 → `docKey`
   * 变化 → `sessions.switchTo` → `EditorState.create` → `view.setState` 全由产品链路
   * 完成。**桥不持 view 句柄、不建 `EditorState`、不调 `setText`**；同步返回，装载
   * 完成由调用方以 `getMarkdown().length` 对上判定（桥不替探针等帧）。
   *
   * 桥不带 `pathHint`：reducer 去重键由 `pathHint` 派生（`packages/host/src/tabs.ts`
   * 的 `tabKeyOf`），故每次调用**恒新建**一个 `untitled:N` 标签；`name` 只决定标签
   * 显示名，与去重无关。构建里没有该方法（如修前树 `d2ccee4`）时值为 `undefined`，
   * 调用方须先判存在再调，不测不猜。
   */
  openDocument?(doc: { readonly name: string; readonly text: string }): void
}

declare global {
  interface Window {
    __mdstudioTest?: MdStudioTestBridge
  }
}

/** 每条 page 上收到的未捕获异常（`pageerror`），按打开顺序存；崩溃不允许伪装成 skip。 */
const pageErrors = new WeakMap<Page, string[]>()

/**
 * 等外壳**真的**渲染出来：可见 ≠ 渲染成功——崩溃后 `#root` 常常是个空 div，
 * `toBeVisible()` 对空 div 照样通过（有布局就可见）。
 */
async function waitForShell(page: Page, stage: string): Promise<void> {
  const root = page.locator('#root')
  try {
    await expect(root).toBeVisible()
  } catch (error) {
    // 装置红自证（2026-11-21 M1-143 reload 首跑实证）：模块链接失败（如 ESM
    // 「does not provide an export named」）时 React 根本挂不上，#root 是空 div
    // 且 hidden，失败信息只有 `Expected: visible / Received: hidden`——分不出是
    // 装置还是产品。这里把 pageerror 原文顶到失败信息最前面。
    const errs = pageErrors.get(page) ?? []
    if (errs.length > 0) {
      throw new Error(
        `${stage}：外壳未渲染（#root 不可见）且页面有未捕获异常——先按装置/构建问题查：\n` +
          errs.map((e, i) => `  [${i + 1}] ${e}`).join('\n'),
        { cause: error },
      )
    }
    throw error
  }
  await expect
    .poll(() => root.evaluate((el) => el.innerHTML.trim().length), {
      message: '外壳渲染为空（#root 无内容）——看 pageerror；崩溃不允许伪装成 skip',
    })
    .toBeGreaterThan(0)
  await assertNoPageError(page, stage)
}

/** 打开应用并等待外壳挂载。E2E 一律带 `?e2e=1`。 */
export async function openApp(page: Page): Promise<void> {
  const errors: string[] = []
  pageErrors.set(page, errors)
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto('/?e2e=1')
  await waitForShell(page, '打开应用')
}

/**
 * 刷新后重等外壳。刷新会重建整个渲染层，**不能**只 `page.reload()` 了事——
 * 那等于把刚加的崩溃防护绕过去。`pageerror` 监听挂在 Page 上，跨刷新仍有效。
 */
export async function reloadApp(page: Page): Promise<void> {
  await page.reload()
  await waitForShell(page, '刷新后重载')
}

/** 桥未就绪则整条用例 skip；返回是否可用，方便后续分支。 */
export async function requireBridge(page: Page): Promise<void> {
  // 崩溃优先于「桥未就绪」：先把页面异常抛出来，再谈桥在不在
  await assertNoPageError(page, '打开应用')
  const present = await page.evaluate(() => Boolean(window.__mdstudioTest))
  if (present) return
  // 桥缺席的正当理由只有一个：产品侧还没挂桥（W0-5，`?e2e=1` 也没开）。
  // 白屏不在此列——那是崩溃，直接失败，别退化成让人等 W0-5 的 skip。
  const rootHtmlLength = await page.evaluate(
    () => document.getElementById('root')?.innerHTML.trim().length ?? 0,
  )
  expect(rootHtmlLength, '应用白屏且桥缺席：这是渲染层崩溃，不是「桥未就绪」').toBeGreaterThan(0)
  test.skip(true, 'W0-5 测试桥 __mdstudioTest 未就绪（?e2e=1），跳过')
}

/** 页面未捕获异常必须为空；否则后面的断言全在错误前提下跑。 */
export async function assertNoPageError(page: Page, stage: string): Promise<void> {
  expect(pageErrors.get(page) ?? [], `${stage}期间页面抛错（渲染层崩溃不能被 skip 掩盖）`).toEqual(
    [],
  )
}

/**
 * 编辑器内部换行永远是 LF（CM6 的 `Text` 只存 `\n`，M0-7 实测）。
 * 所以「载入成功」的可见完成点要拿归一后的文本比对，不能拿原始 CRLF 文本比。
 */
export function toLf(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

export async function loadMarkdown(page: Page, markdown: string, name?: string): Promise<void> {
  await page.evaluate(
    ([text, fileName]) => window.__mdstudioTest?.loadMarkdown(text, fileName),
    [markdown, name] as const,
  )
  // 载入是同步的，但仍以「取回文本一致」为可见完成点，避免依赖时序
  await expect.poll(() => page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? '')).toBe(
    toLf(markdown),
  )
}

/** 开新标签并等到它出现在 `getTabs()` 里——`openTab` 走 React state，异步生效。 */
export async function openTab(
  page: Page,
  name: string,
  markdown: string,
  path?: string,
): Promise<void> {
  await page.evaluate(
    ([tabName, text, pathHint]) => window.__mdstudioTest?.openTab(tabName, text, pathHint),
    [name, markdown, path] as const,
  )
  await expect
    .poll(async () => (await getTabs(page)).some((tab) => tab.name === name))
    .toBe(true)
}

export async function getTabs(page: Page): Promise<MdStudioTestBridgeTab[]> {
  return page.evaluate(() => window.__mdstudioTest?.getTabs() ?? [])
}

export async function activateTab(page: Page, nameOrId: string): Promise<boolean> {
  return page.evaluate((key) => window.__mdstudioTest?.activateTab(key) ?? false, nameOrId)
}

export async function closeTab(page: Page, nameOrId: string): Promise<boolean> {
  return page.evaluate((key) => window.__mdstudioTest?.closeTab(key) ?? false, nameOrId)
}

export async function getMarkdown(page: Page): Promise<string> {
  return page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? '')
}

/** 触发保存，返回桥交给 FileService 的文本；未实现/取消返回 null。 */
export async function saveViaBridge(page: Page): Promise<string | null> {
  return page.evaluate(async () => (await window.__mdstudioTest?.save()) ?? null)
}

/**
 * 触发「另存为」，返回交给 FileService 的文本（与 `saveViaBridge` 同口径）；
 * 取消 / 无激活标签返回 `null`。浏览器模式下这条会同步产生一次下载
 * （用 `page.waitForEvent('download')` 接，再 `download.path()` 读回内容）。
 */
export async function saveAsViaBridge(page: Page): Promise<string | null> {
  return page.evaluate(async () => (await window.__mdstudioTest?.saveAs()) ?? null)
}

/** 编辑器可见文本（widget 渲染后的 DOM 文本，不含被替换隐藏的源码）。 */
export function editorText(page: Page): Locator {
  return page.locator('.cm-content')
}

// ---------------------------------------------------------------------------
// M1-3 查找/替换桥能力（签名 Lead 2026-11-14 群内冻结，Host 落 test-bridge.ts 实现）
// ---------------------------------------------------------------------------

/** `getSelection()` 返回的 CM6 选区快照：`state.selection.main` 的 anchor/head 裸值。 */
export interface MdStudioTestBridgeSelection {
  anchor: number
  head: number
}

/**
 * M1-3：读 CM6 选区快照（anchor/head，归一化 doc 坐标，与 hit 坐标同系）；
 * 无编辑器视图返回 null。不设 require 门：能力与 find.spec 同票落地，桥在而能力缺
 * 只能是接线缺失——evaluate 内 TypeError 直接硬红，比 skip 诚实。
 */
export async function getEditorSelection(
  page: Page,
): Promise<MdStudioTestBridgeSelection | null> {
  return page.evaluate(() => window.__mdstudioTest?.getSelection() ?? null)
}

/**
 * M1-145：焦点层 + DOM 绘制层的选区事实快照（只采事实、不判红绿）。
 *
 * 为什么必须单独采这一层：`getSelection()` 读的是 `state.selection.main`，
 * 选区**数据在**不代表**画出来了**。0.20.0 真机红（M1-145）就是这样——
 * state 里区间一直在（35..64），切回那一刻焦点落在标签按钮上、原生高亮没画，
 * 两个事实在 state 层读数上完全看不出区别。修法也不同：数据丢了要恢复状态，
 * 只是没画要交回焦点（或补绘制层）。
 *
 * 两个绘制来源都要看，取「或」：
 * ① 原生选区（`.cm-content` 聚焦时浏览器自己画）——CM6 未挂 `drawSelection()`
 *    时这是唯一来源，`window.getSelection()` 有非折叠区间且锚点编辑器内；
 * ② `.cm-selectionLayer .cm-selectionBackground`——挂了 `drawSelection()` 才有，
 *    未挂时条数恒 0（`m0-40` 据此不用背景 rect 判）。
 */
export interface MdStudioEditorFocusDom {
  /** `document.activeElement` 的标签名（无焦点元素时为 `BODY`）。 */
  activeTag: string | null
  /** activeElement 的类名（空白归一，读数里一眼能看出是 tab 按钮还是 cm-content）。 */
  activeClass: string
  /** 焦点是否落在编辑器内容层内（activeElement 是 `.cm-content` 或其分隔的后代）。 */
  editorHasFocus: boolean
  /** 原生选区是否非折叠、且锚点确实在 `.cm-content` 内（挡住页面上别处的选中）。 */
  nativeSelectionInEditor: boolean
  /** 原生选区文本（截 40 字符，仅用于读数）。 */
  nativeText: string
  /** 原生选区字符数（未截断；折叠时为 0）。 */
  nativeLength: number
  /** `.cm-selectionLayer .cm-selectionBackground` 条数；未挂 `drawSelection()` 恒 0。 */
  selectionLayerCount: number
  /** 上述背景层里最大的一个面积（px²）；无背景层时为 0。 */
  selectionLayerMaxArea: number
  /** 上述背景层里至少一个实际可见（有面积、display/visibility/opacity 未隐藏）。 */
  selectionLayerVisible: boolean
}

export async function getEditorFocusDom(page: Page): Promise<MdStudioEditorFocusDom> {
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null
    const content = document.querySelector('.cm-content')
    const editorHasFocus = Boolean(
      content && active && (active === content || content.contains(active)),
    )

    const sel = window.getSelection()
    let nativeSelectionInEditor = false
    let nativeText = ''
    let nativeLength = 0
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0)
      nativeText = sel.toString().slice(0, 40)
      nativeLength = sel.toString().length
      nativeSelectionInEditor = Boolean(
        content &&
          !sel.isCollapsed &&
          range.startContainer &&
          content.contains(
            range.startContainer.nodeType === 1
              ? (range.startContainer as Element)
              : range.startContainer.parentElement,
          ),
      )
    }

    const layers = Array.from(
      document.querySelectorAll('.cm-selectionLayer .cm-selectionBackground'),
    )
    let selectionLayerMaxArea = 0
    let selectionLayerVisible = false
    for (const el of layers) {
      const rect = el.getBoundingClientRect()
      const style = window.getComputedStyle(el)
      const area = rect.width * rect.height
      if (area > selectionLayerMaxArea) selectionLayerMaxArea = area
      if (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        Number(style.opacity) > 0
      ) {
        selectionLayerVisible = true
      }
    }

    return {
      activeTag: active?.tagName ?? null,
      activeClass: (active?.className ?? '').toString().trim().replace(/\s+/g, ' '),
      editorHasFocus,
      nativeSelectionInEditor,
      nativeText,
      nativeLength,
      selectionLayerCount: layers.length,
      selectionLayerMaxArea,
      selectionLayerVisible,
    }
  })
}

/** 真实点标签（不是桥 `activateTab`）：`activateTab` 走 React action、焦点不离编辑器，
 * 正是 0.20.0 真机红被漏掉的原因。返回 `Locator`；唯一性不在这里校验，由后续 click 的
 * strict 模式兜（多匹配即红），不预先断言。 */
export function tabButton(page: Page, name: string): Locator {
  return page.locator('.tab').filter({ hasText: name }).locator('.tab__label')
}

// ---------------------------------------------------------------------------
// M1-1 右键菜单桥能力（签名 QA 2026-11-14 群内冻结，Host 落 test-bridge.ts 实现）
// ---------------------------------------------------------------------------

/**
 * editor-core `MenuSpec` 的桥面同形类型（不 import 产品类型，W0-7 惯例：Host 侧
 * test-bridge.ts 手写同形接口 + 结构钉）。序列化约定：`disabled` 归一为 boolean
 * （产品侧 undefined → false）；`url`/`from`/`to` 仅 link/image 档出现（结构克隆
 * 会丢 undefined 属性，generic 档断言只看 `tier`）。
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

/**
 * DOM 侧命中（editor-core `DomMenuHit` 同形）。cell 回落用例的证据链一环。
 * M1-2 起 cell 命中带 `<td>`/`<th>` 元素——真元素只存在于页面内（桥内产品函数），
 * 过 `page.evaluate` 序列化会缩水成 `{}`（Element 自身无可枚举字段），所以断言
 * 只碰 `kind`/`url`，不深比对整个 domHit。
 */
export interface MdStudioTestBridgeDomHit {
  kind: 'link' | 'image' | 'cell'
  url?: string | null
  cell?: Element | null
}

/** 三步命中结果（editor-core `MenuHit` 同形）。M1-2 起四档，table 档带行列。 */
export interface MdStudioTestBridgeMenuHit {
  tier: 'generic' | 'link' | 'image' | 'table'
  url?: string
  from?: number | null
  to?: number | null
  removable?: boolean
  /** 仅 table 档：row = 源码行号（0 表头 / 1 分隔行 / 2+ 体行）、col = 0-based 列、columns = 列数。 */
  row?: number
  col?: number
  columns?: number
}

/** `getContextMenuAt` 返回：分派证据 + 最终档位 + 完整模型。 */
export interface MdStudioTestBridgeMenuModel {
  /** 桥内 `elementFromPoint` → `domMenuHitOf` 的产物（判定链第一环）。 */
  domHit: MdStudioTestBridgeDomHit | null
  /** `resolveMenuTargetAt` 的最终档位；M1-2 起 cell 命中出 `tier: 'table'`（带 row/col/columns）。 */
  hit: MdStudioTestBridgeMenuHit
  /** `buildContextMenu` 完整模型，含子菜单。 */
  items: MdStudioTestBridgeMenuSpec[]
}

/** 记录型 MenuHost stub 的单次调用（与 `MenuHost` 六钩子对应；popupMenu 桥路径不可达）。 */
export type MdStudioTestBridgeMenuHostCall =
  | { method: 'openExternal'; url: string }
  | { method: 'copyText'; text: string }
  | { method: 'openPath'; path: string }
  | { method: 'showItemInFolder'; path: string }
  | { method: 'copyImageToClipboard'; path: string }
  | { method: 'copyAsHtml'; from: number; to: number }

/** `runContextMenuItemAt` 返回：执行面证据。 */
export interface MdStudioTestBridgeMenuExec {
  executed: boolean
  /** `executed: false` 时的原因；`'disabled'` 即诚实边界（置灰不伪装）的执行面证据。 */
  reason?: 'no-menu' | 'item-not-found' | 'item-disabled'
  /**
   * 本次执行新增的 host 调用。stub `copyText` 同时写真实 `navigator.clipboard`
   * （异步落，剪贴板断言用 `expect.poll`）；`copyAsHtml` 只记录不编排。
   */
  hostCalls: MdStudioTestBridgeMenuHostCall[]
}

/** M1-1：取右键菜单模型（桥能力未挂时返回 null——先过 `requireContextMenuBridge`）。 */
export async function getContextMenuAt(
  page: Page,
  x: number,
  y: number,
): Promise<MdStudioTestBridgeMenuModel | null> {
  return page.evaluate(
    async ([px, py]) => (await window.__mdstudioTest?.getContextMenuAt(px, py)) ?? null,
    [x, y] as const,
  )
}

/** M1-1：按坐标重建模型后执行菜单项，返回执行面证据（同上，先过 require）。 */
export async function runContextMenuItemAt(
  page: Page,
  x: number,
  y: number,
  itemId: string,
): Promise<MdStudioTestBridgeMenuExec | null> {
  return page.evaluate(
    async ([px, py, id]) =>
      (await window.__mdstudioTest?.runContextMenuItemAt(px, py, id)) ?? null,
    [x, y, itemId] as const,
  )
}

/**
 * M1-1 菜单桥能力未挂时整条 skip（带票号，Host 落 test-bridge.ts 后自动变真断言，
 * M0-11 三态门同款）。桥在但能力缺不是崩溃——能力是逐票追加的，探测用 `typeof`。
 */
export async function requireContextMenuBridge(page: Page): Promise<void> {
  await requireBridge(page)
  const ready = await page.evaluate(
    () =>
      typeof window.__mdstudioTest?.getContextMenuAt === 'function' &&
      typeof window.__mdstudioTest?.runContextMenuItemAt === 'function',
  )
  if (!ready) test.skip(true, 'M1-1 菜单桥能力未挂（Host 段 test-bridge.ts），跳过')
}

// ---------------------------------------------------------------------------
// M1-5 全局搜索桥能力（签名 2026-11-14 群内冻结，Host 落 test-bridge.ts 实现；
// 仅浏览器 runtime 生效。与 M1-1 相反**不设 skip 门**：能力缺失是接线缺失，
// 显式 throw 硬红——桥与能力同票落地，假绿正是 M1-9 的教训）
// ---------------------------------------------------------------------------

/** M1-5 虚拟工作区文件表条目：`path` 为工作区相对路径（`/` 分隔），`text` 为文件全文。 */
export interface MdStudioTestBridgeSearchFile {
  path: string
  text: string
}

export interface MdStudioTestBridgeSearch {
  /**
   * 注入/清空虚拟工作区文件表。`null` = 清空、恢复真实（空）工作区；进行中的搜索轮次
   * 不受影响，变更自下一轮生效（冻结语义）。注入的文件必须全链可达：进文件树、
   * 可经 hit 点击打开——否则「分组/流式/取消/跳转」整条链在 e2e 测不到
   * （Chief「浏览器跑同一引擎」解耦裁定的前提）。
   */
  setFiles(files: ReadonlyArray<MdStudioTestBridgeSearchFile> | null): void
  /** 每文件读取注入延迟（毫秒），测流式/取消中间态；0 = 无。 */
  setDelay(ms: number): void
}

/** M1-5：注入/清空虚拟工作区文件表（`null` 清空）。 */
export async function setSearchFiles(
  page: Page,
  files: ReadonlyArray<MdStudioTestBridgeSearchFile> | null,
): Promise<void> {
  await page.evaluate((table) => {
    const search = window.__mdstudioTest?.search
    if (!search) {
      throw new Error('M1-5 搜索桥 search 组未挂——接线缺失直接硬红（Chief 令，不设 skip 门）')
    }
    search.setFiles(table)
  }, files)
}

/** M1-5：注入每文件读取延迟（毫秒；0 = 无），测流式/取消中间态。 */
export async function setSearchDelay(page: Page, ms: number): Promise<void> {
  await page.evaluate((delay) => {
    const search = window.__mdstudioTest?.search
    if (!search) {
      throw new Error('M1-5 搜索桥 search 组未挂——接线缺失直接硬红（Chief 令，不设 skip 门）')
    }
    search.setDelay(delay)
  }, ms)
}

// ---------------------------------------------------------------------------
// M1-21 保存失败钩子桥能力（签名冻结于 M1-21 票面「接口裁定」节，见接口声明处注释；
// QA 落声明源与 helpers，Host 落 test-bridge.ts 实现＋save-fault.ts seam）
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

/**
 * M1-21：注入保存失败。`mode: 'once'` 单次 / `'always'` 持续；message 原物进错误对象
 * 与状态栏文案（接口裁定节：seam 在 saveFile/saveFileAs 入口先问、非 null 即以该错误
 * reject，不触真实写盘/下载）。桥组未挂即硬红（接线缺失，M1-5 先例）。
 */
export async function armSaveFailure(
  page: Page,
  mode: 'once' | 'always',
  message?: string,
): Promise<void> {
  await page.evaluate(([m, msg]) => {
    const saveFailure = window.__mdstudioTest?.saveFailure
    if (!saveFailure) {
      throw new Error(
        'M1-21 保存失败钩子 saveFailure 组未挂——接线缺失直接硬红（M1-5 先例，不设 skip 门）',
      )
    }
    if (m === 'once') saveFailure.once(msg)
    else saveFailure.always(msg)
  }, [mode, message] as const)
}

/**
 * M1-21：清除保存失败注入（验收④：spec 结束即恢复，不污染其他 spec）。
 * 容错动作：桥或组缺失时静默——还原通路不该在红测阶段制造 hook 红。
 */
export async function restoreSaveFailure(page: Page): Promise<void> {
  await page.evaluate(() => window.__mdstudioTest?.saveFailure?.restore())
}

// ---------------------------------------------------------------------------
// M1-152 关窗确认弹窗桥组（签名 2026-11-22 票面冻结；QA 落声明源与 helpers，
// Host 落 test-bridge.ts 桥组＋App.tsx 实现。判据文档 §2 是唯一口径源）
// ---------------------------------------------------------------------------

/** 状态机快照：`mode` 四态，`saveRuns` 是「连点只跑一条序列」的唯一读数口。 */
export interface MdStudioTestBridgeCloseConfirmState {
  readonly mode: 'idle' | 'prompt' | 'saving' | 'failed'
  readonly unsaved: number
  readonly failures: readonly { readonly file: string; readonly reason: string }[]
  readonly saveRuns: number
  readonly note: string
}

/**
 * M1-152 关窗确认桥组：`open` 直接拉起弹窗（不经 main）／`state` 读状态机／
 * `answer` 与弹窗三键走同一条路径。`saveDelayMs` 仅 e2e 用（每文件各延迟一次，
 * 在 `saveOne` 内），只为把 `saving` 帧停住取断言；生产无此洞。
 */
export interface MdStudioTestBridgeCloseConfirm {
  open(options?: { readonly unsaved?: number; readonly saveDelayMs?: number }): void
  state(): MdStudioTestBridgeCloseConfirmState
  answer(choice: 'cancel' | 'discard' | 'save-all'): void
}

/** M1-152：桥组缺失即硬红（接线缺失，M1-5/M1-21 先例；不设 skip 门）。 */
export async function requireCloseConfirmBridge(page: Page): Promise<void> {
  const present = await page.evaluate(
    () => typeof window.__mdstudioTest?.closeConfirm?.open === 'function',
  )
  if (!present) {
    throw new Error(
      'M1-152 closeConfirm 桥组未挂（?e2e=1 下应挂）——接线缺失直接硬红（M1-5/M1-21 先例，不设 skip 门）',
    )
  }
}

/**
 * M1-152：经桥拉起弹窗。`unsaved` 只是文案计数（省略取真脏标签数、下限 1）；
 * 保存序列永远按真脏标签现算——要验保存链必须先造真脏标签（Host 口径）。
 */
export async function openCloseConfirm(
  page: Page,
  options?: { readonly unsaved?: number; readonly saveDelayMs?: number },
): Promise<void> {
  await page.evaluate((opts) => {
    const bridge = window.__mdstudioTest?.closeConfirm
    if (!bridge) {
      throw new Error('M1-152 closeConfirm 桥组未挂——接线缺失直接硬红（不设 skip 门）')
    }
    bridge.open(opts)
  }, options)
}

/** M1-152：读状态机快照（弹窗收起后仍可读；`saveRuns` 由 `dismissCloseConfirm` 保留）。 */
export async function getCloseConfirmState(
  page: Page,
): Promise<MdStudioTestBridgeCloseConfirmState> {
  return page.evaluate(() => {
    const bridge = window.__mdstudioTest?.closeConfirm
    if (!bridge) {
      throw new Error('M1-152 closeConfirm 桥组未挂——接线缺失直接硬红（不设 skip 门）')
    }
    return bridge.state()
  })
}

/** M1-152：与弹窗三键同一条路径回话（`save-all` 会真的跑保存序列）。 */
export async function answerCloseConfirm(
  page: Page,
  choice: 'cancel' | 'discard' | 'save-all',
): Promise<void> {
  await page.evaluate((c) => {
    const bridge = window.__mdstudioTest?.closeConfirm
    if (!bridge) {
      throw new Error('M1-152 closeConfirm 桥组未挂——接线缺失直接硬红（不设 skip 门）')
    }
    bridge.answer(c)
  }, choice)
}

// ---------------------------------------------------------------------------
// M1-168 单标签关闭弹窗桥组（Chief 2026-11-22 派单；QA 落声明源与 helpers，
// Host 落 test-bridge.ts 桥组＋App.tsx 实现。**无 `open`**：弹窗只由真实 × 点击拉起）
// ---------------------------------------------------------------------------

/** M1-168 状态机快照：`open` 为假时其余字段恒为 idle 值（`target` 为 null）。 */
export interface MdStudioTestBridgeTabCloseState {
  readonly open: boolean
  readonly target: string | null
  readonly mode: 'idle' | 'prompt' | 'saving' | 'failed'
  readonly failures: readonly { readonly file: string; readonly reason: string }[]
  readonly saveRuns: number
  readonly note: string
}

/**
 * M1-168 单标签关闭桥组：`state` 读状态机／`answer` 与弹窗三键走同一条路径。
 * **刻意没有 `open`**——判据要求「点脏标签的 × 不再直关」必须走在真实点击链上取证。
 */
export interface MdStudioTestBridgeTabClose {
  state(): MdStudioTestBridgeTabCloseState
  answer(choice: 'cancel' | 'discard' | 'save-all'): void
}

/** M1-168：桥组缺失即硬红（接线缺失，M1-152/M1-5/M1-21 先例；不设 skip 门）。 */
export async function requireTabCloseBridge(page: Page): Promise<void> {
  const present = await page.evaluate(
    () => typeof window.__mdstudioTest?.tabClose?.state === 'function',
  )
  if (!present) {
    throw new Error(
      'M1-168 tabClose 桥组未挂（?e2e=1 下应挂）——接线缺失直接硬红（M1-5/M1-21 先例，不设 skip 门）',
    )
  }
}

/** M1-168：读单标签关闭状态机快照（弹窗收起后仍可读上一次的 `saveRuns`／`note`）。 */
export async function getTabCloseState(page: Page): Promise<MdStudioTestBridgeTabCloseState> {
  return page.evaluate(() => {
    const bridge = window.__mdstudioTest?.tabClose
    if (!bridge) {
      throw new Error('M1-168 tabClose 桥组未挂——接线缺失直接硬红（不设 skip 门）')
    }
    return bridge.state()
  })
}

/** M1-168：与弹窗三键同一条路径回话（`discard` 会真的关标签，`save-all` 会真的存）。 */
export async function answerTabClose(
  page: Page,
  choice: 'cancel' | 'discard' | 'save-all',
): Promise<void> {
  await page.evaluate((c) => {
    const bridge = window.__mdstudioTest?.tabClose
    if (!bridge) {
      throw new Error('M1-168 tabClose 桥组未挂——接线缺失直接硬红（不设 skip 门）')
    }
    bridge.answer(c)
  }, choice)
}

/** M1-72 假代取器注入组：`arm` 注入同源映射实现 / `disarm` 恢复真实页面 fetch。 */
export interface MdStudioTestBridgeRemoteImage {
  arm(): void
  disarm(): void
}

/**
 * M1-72：注入假代取器（arm 后浏览器腿导出链的 http(s) 远程图经同源映射
 * `/__mdstudio-remote-proxy?src=…` fetch，bytes 由 spec `route.fulfill` 供给；
 * Chief 冻结口径：不冒充真 IPC、不放开 CSP）。桥组未挂即硬红（接线缺失，
 * M1-5/M1-21 先例，不设 skip 门）。
 */
export async function armRemoteImageProxy(page: Page): Promise<void> {
  await page.evaluate(() => {
    const remoteImage = window.__mdstudioTest?.remoteImage
    if (!remoteImage) {
      throw new Error(
        'M1-72 假代取器 remoteImage 组未挂——接线缺失直接硬红（M1-5/M1-21 先例，不设 skip 门）',
      )
    }
    remoteImage.arm()
  })
}

/**
 * M1-72：清除假代取器注入（spec 结束即恢复，不污染其他 spec）。
 * 容错动作：桥或组缺失时静默——还原通路不在红测阶段制造 hook 红（M1-21 restore 同款）。
 */
export async function disarmRemoteImageProxy(page: Page): Promise<void> {
  await page.evaluate(() => window.__mdstudioTest?.remoteImage?.disarm())
}

/**
 * M1-99：读只读视口快照（`visibleRanges` + `docLength`），判据 J2 的块数上界唯一取证口。
 *
 * 失败分流（4be4 精神，装置腿不取证＝硬红）：
 * - 桥不存在或缺 `getViewport` 入口 → 「接线缺失」硬红（不进 skip、不返回 null 让人误读成 0）；
 * - 入口在但返回 null 或形状非法 → 带原值硬红。
 * 判据用这条；「应当得到 null」的那条验证（非 `?e2e=1` 场景入口不存在）用 `tryGetViewport`。
 */
export async function getViewport(page: Page): Promise<MdStudioTestBridgeViewport> {
  const probe = await page.evaluate(() => {
    const bridge = window.__mdstudioTest
    if (bridge === undefined || typeof bridge.getViewport !== 'function') {
      return { present: false as const, value: null }
    }
    return { present: true as const, value: bridge.getViewport() }
  })
  if (!probe.present) {
    throw new Error(
      'M1-99 测试桥缺少 getViewport()（只读视口快照）——接线缺失按硬红处理（M1-5/M1-21 先例，不设 skip 门）',
    )
  }
  const viewport = normalizeBridgeViewport(probe.value)
  if (viewport === null) {
    throw new Error(`M1-99 测试桥 getViewport() 返回 null 或形状非法：${JSON.stringify(probe.value)}`)
  }
  return viewport
}

/**
 * M1-99：宽容读取——桥/入口不存在或返回 null 时得到 null。
 * 唯一合法用途是验证 Chief 三条件②「非 `?e2e=1` 场景访问此入口只能得 null」（`smoke.spec.ts`）；
 * 判据一律用 `getViewport`，别拿本函数把接线缺失读成「没有视口」。
 */
export async function tryGetViewport(page: Page): Promise<MdStudioTestBridgeViewport | null> {
  const raw = await page.evaluate(() => {
    const bridge = window.__mdstudioTest
    if (bridge === undefined || typeof bridge.getViewport !== 'function') return null
    return bridge.getViewport()
  })
  return normalizeBridgeViewport(raw)
}

/**
 * M1-143：收敛循环计数器（跨调用读同一次恢复的 handle，`stopReason` 一旦落定不再变）。
 * 与 `getViewport` 同款硬红门：桥在而入口缺＝接线缺失，不 skip、不当「没有恢复」。
 * 返回 null 只表示「还没有过任何一次锚点恢复」——判据用例在这之前就该等到恢复发生。
 */
export async function getScrollRestoreCounters(
  page: Page,
): Promise<MdStudioTestBridgeScrollRestoreCounters | null> {
  const probe = await page.evaluate(() => {
    const bridge = window.__mdstudioTest
    if (bridge === undefined || typeof bridge.getScrollRestoreCounters !== 'function') {
      return { present: false as const, value: null }
    }
    return { present: true as const, value: bridge.getScrollRestoreCounters() }
  })
  if (!probe.present) {
    throw new Error(
      'M1-143 测试桥缺少 getScrollRestoreCounters()（收敛循环计数器）——接线缺失按硬红处理（不设 skip 门）',
    )
  }
  return probe.value
}

/**
 * M1-143：按磁盘文本重载活动文档（虚拟工作区取文、`applyReload` 落笔）。
 *
 * 硬红门与 `getViewport` 同款：**桥在而入口缺＝接线缺失，直接 throw**，不 skip、不返回
 * 假值。唯一宽容点是没有活动文档／查不到文本时桥自己返 `false`——那是契约语义，不是
 * 装置缺口，由用例自己断言（reload 用例必须读到 `true` 才算跑到了重载）。
 */
export async function reloadFromDisk(page: Page): Promise<boolean> {
  const probe = await page.evaluate(() => {
    const bridge = window.__mdstudioTest
    if (bridge === undefined || typeof bridge.reloadFromDisk !== 'function') {
      return { present: false as const, value: false }
    }
    return { present: true as const, value: bridge.reloadFromDisk() }
  })
  if (!probe.present) {
    throw new Error(
      'M1-143 测试桥缺少 reloadFromDisk()（按磁盘文本重载活动文档）——接线缺失按硬红处理（不设 skip 门）',
    )
  }
  return probe.value
}

// ---------------------------------------------------------------------------
// M1-191 虚拟工作区表桥面（签名 QA 2026-11-24 定稿；判据＝票面补丁 §2/§3/§5。
// QA 落声明源＋helpers，Host 落 `test-bridge.ts` 桥组与 `App.tsx` 接线）
//
// 四条口径（Host 照此实现，别走样）：
//   1. **读法只有一个**：`getTable()` 直读现有 `buildEntries()` 派生树，桥里零派生、
//      零排序、零缓存——注入序就是断言序（补丁 §3：mutation 后新表项 push 表尾、
//      rename 原位更新，不另立排序口径）。
//   2. `canMutate()` 跟着 `WorkspaceService.available` 走（补丁 §5，**不另立第二个
//      布尔**）：Electron 工作区在场／浏览器选目录能力在场或虚拟表在场。同一谓词也
//      决定 UI 上 CRUD 入口的可见性，所以它断的是「入口该不该在」而不是内部实现。
//   3. `setTrashFailure()` 是本组唯一的注入入口，语义与 `virtual-workspace` 的
//      `trashFailure` 同源：非 null = 下一次 `trash()` 回 `trash-failed`（文件仍在盘上，
//      先于删除生效），null = 恢复。**只影响 `trash()`**，`deleteHard()` 不受影响
//      （M1-190 契约：硬删是 trash-failed 后的唯一合法入口）。
//      票面写的是 `setTrashFailure(bool)`，这里**定稿放宽为 `reason: string | null`**：
//      失败原因文本要由用例自己给（断言「提示里出现那段原因」才有意义），否则只能
//      硬编码实现里的默认文案，实现一改文案断言就假红。
//   4. `getMutationCount()` 是「到底发了几次写调用」的唯一口径（含失败）。行数差分
//      只能断「表变了没」，断不出「双 Enter 只发一次」「取消路径零调用」——
//      本票反向断言全落在计数差分上。
// ---------------------------------------------------------------------------

/**
 * M1-191 表条目：与 `@md-studio/host` 的 `WorkspaceEntry` 同形手写（tests 侧不跨包
 * import 产品类型，同 `MdStudioTestBridgeSearchFile` 的口径）。`path` 是**工作区相对
 * 路径**（`/` 分隔，虚拟表表项原串），不是盘符绝对路径——浏览器腿没有盘。
 */
export interface MdStudioTestBridgeWorkspaceEntry {
  readonly name: string
  readonly path: string
  readonly kind: 'file' | 'directory'
  /** 只有 directory 有；空目录是空数组（不是缺字段）。 */
  readonly children?: ReadonlyArray<MdStudioTestBridgeWorkspaceEntry>
}

export interface MdStudioTestBridgeWorkspace {
  /**
   * 虚拟工作区派生树快照（`buildEntries()` 原样返回）：顶层条目数组，目录内嵌
   * `children`。**没有虚拟表时为 `[]`**（`setFiles(null)` 的语义是「恢复真实工作区」，
   * 浏览器腿里即空树）——空数组是契约值，不是装置缺口。
   */
  getTable(): ReadonlyArray<MdStudioTestBridgeWorkspaceEntry>
  /** 与 `WorkspaceService.available` 同一谓词（见本节口径 2）。 */
  canMutate(): boolean
  /** 注入 `trash()` 失败：传原因字符串开启，传 `null` 恢复。 */
  setTrashFailure(reason: string | null): void
  /** 虚拟工作区表收到过的写调用次数（含失败、含已返回 not-found 的），单调不减。 */
  getMutationCount(): number
}

/**
 * M1-191：读虚拟工作区派生树。硬红门同 `getViewport`/`getScrollRestoreCounters`：
 * 桥在而 `workspace` 组缺＝接线缺失，**直接 throw**，不 skip、不返回假空表
 * （空表会让「磁盘侧存在/不存在」整组断言在没接线时绿掉）。
 */
export async function getWorkspaceTable(
  page: Page,
): Promise<ReadonlyArray<MdStudioTestBridgeWorkspaceEntry>> {
  const probe = await page.evaluate(() => {
    const facet = window.__mdstudioTest?.workspace
    if (facet === undefined || typeof facet.getTable !== 'function') {
      return { present: false as const, value: null }
    }
    return { present: true as const, value: facet.getTable() }
  })
  if (!probe.present) {
    throw new Error(
      'M1-191 测试桥缺少 workspace.getTable()（虚拟工作区派生树）——接线缺失按硬红处理（不设 skip 门）',
    )
  }
  return probe.value ?? []
}

/**
 * M1-191：读 `available` 谓词（可扫树且可变更）。硬红门同上；返回值 `false` 是契约
 * 语义（虚拟表不在／选目录能力不在），由用例自己断言，不当装置缺口。
 */
export async function getWorkspaceCanMutate(page: Page): Promise<boolean> {
  const probe = await page.evaluate(() => {
    const facet = window.__mdstudioTest?.workspace
    if (facet === undefined || typeof facet.canMutate !== 'function') {
      return { present: false as const, value: false }
    }
    return { present: true as const, value: facet.canMutate() }
  })
  if (!probe.present) {
    throw new Error(
      'M1-191 测试桥缺少 workspace.canMutate()（available 谓词）——接线缺失按硬红处理（不设 skip 门）',
    )
  }
  return probe.value
}

/**
 * M1-191：注入/恢复 `trash()` 失败。传 `null` 恢复——**收尾必须恢复**，否则污染同页
 * 后续用例（Playwright 每个 test 默认新 page，但同一用例内的后续步骤会吃到）。
 */
export async function setWorkspaceTrashFailure(page: Page, reason: string | null): Promise<void> {
  const present = await page.evaluate((value) => {
    const facet = window.__mdstudioTest?.workspace
    if (facet === undefined || typeof facet.setTrashFailure !== 'function') return false
    facet.setTrashFailure(value)
    return true
  }, reason)
  if (!present) {
    throw new Error(
      'M1-191 测试桥缺少 workspace.setTrashFailure()（trash 失败注入）——接线缺失按硬红处理（不设 skip 门）',
    )
  }
}

/**
 * M1-191：读写调用计数。断言一律用**差分**（动作前读基线、动作后再读），不比绝对值
 * ——同一用例里前面的新建/改名已经计数，绝对值断不住「本步只发一次」。
 */
export async function getWorkspaceMutationCount(page: Page): Promise<number> {
  const probe = await page.evaluate(() => {
    const facet = window.__mdstudioTest?.workspace
    if (facet === undefined || typeof facet.getMutationCount !== 'function') {
      return { present: false as const, value: 0 }
    }
    return { present: true as const, value: facet.getMutationCount() }
  })
  if (!probe.present) {
    throw new Error(
      'M1-191 测试桥缺少 workspace.getMutationCount()（写调用计数）——接线缺失按硬红处理（不设 skip 门）',
    )
  }
  return probe.value
}

/**
 * M1-191 便利读法（**纯函数，不是桥面第二条读法**）：把 `getTable()` 的树按先序摊平
 * 成 `{path, kind}` 列表，供「磁盘侧存在／不存在」按路径断言。
 *
 * 摊平只做递归展开、不改路径、不排序、不去重——顺序语义仍由 `buildEntries()` 注入序
 * 决定（补丁 §3）。要断顺序就断言本函数返回的 `path` 序列，别在 spec 里再写一遍展开。
 */
export function flattenWorkspaceTable(
  entries: ReadonlyArray<MdStudioTestBridgeWorkspaceEntry>,
): Array<{ path: string; kind: 'file' | 'directory' }> {
  const flat: Array<{ path: string; kind: 'file' | 'directory' }> = []
  const walk = (nodes: ReadonlyArray<MdStudioTestBridgeWorkspaceEntry>): void => {
    for (const node of nodes) {
      flat.push({ path: node.path, kind: node.kind })
      if (node.children !== undefined) walk(node.children)
    }
  }
  walk(entries)
  return flat
}

/** M1-191：只要路径（摊平的便捷形），存在性断言用；顺序同 `flattenWorkspaceTable`。 */
export function workspaceTablePaths(
  entries: ReadonlyArray<MdStudioTestBridgeWorkspaceEntry>,
): string[] {
  return flattenWorkspaceTable(entries).map((entry) => entry.path)
}
