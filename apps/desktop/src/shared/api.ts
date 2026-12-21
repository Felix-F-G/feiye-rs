/**
 * 主进程与渲染层共享的 IPC 契约（W0-5）。
 * 加接口时同时更新 preload 的 exposeInMainWorld 和这里的类型。
 *
 * 渲染层只拿到这里声明的窄接口，拿不到 `ipcRenderer` 原对象（contextIsolation）。
 */
import type {
  AttachmentImportInput,
  AttachmentWriteInput,
  AttachmentWriteResult,
  ClipboardImage,
  HostMenuSpec,
  JournalEntry,
  OutlineData,
  SearchEvent,
  SettingsProblem,
  WorkspaceCreateInput,
  WorkspaceMutationResult,
  WorkspaceScan,
} from '@md-studio/host'
import type { HostDiagEntry } from './diag'

export interface HostInfo {
  readonly name: string
  readonly version: string
  readonly platform: string
}

/** 主进程返回的文件引用（Windows 绝对路径）。 */
export interface HostFileRef {
  readonly name: string
  readonly path: string
  /**
   * mtime 基线（M1-7）：只在「打开」与「原地保存」场景必带——渲染层拿它做
   * 保存前 mtime 比对。导出产物（HTML/PDF）是派生文件，永不参与冲突比对，不带。
   * 读得到内容但 stat 失败的极端给 0（保存时会判冲突，安全方向）。
   */
  readonly mtimeMs?: number
}

export interface HostFileContent extends HostFileRef {
  readonly text: string
}

export interface HostFileSaveInput {
  /** 已有路径就原地原子写回；没有就弹「另存为」。 */
  readonly path?: string
  readonly suggestedName: string
  readonly text: string
  /**
   * 保存前 mtime 比对基线（M1-7）：磁盘 mtime 比它新 → 不写，返回 conflict。
   * 监听降级与脏标签仲裁都靠这层机械兜底；不传（浏览器模式 / 另存为）跳过比对。
   */
  readonly expectedMtimeMs?: number
}

/**
 * 保存结果（M1-7 起 save 从 `HostFileRef | null` 升级）：冲突不是异常也不是取消，
 * 是「磁盘已被外部改动」的可仲裁状态，渲染层据此弹确认而不是报错。
 */
export type HostSaveOutcome =
  | { readonly kind: 'saved'; readonly file: HostFileRef }
  | { readonly kind: 'conflict'; readonly diskMtimeMs: number }
  | { readonly kind: 'canceled' }

/**
 * 导出 HTML 的保存入参（M0-28）。
 *
 * 单独一个入参而不是复用 `HostFileSaveInput`：导出的落盘目标永远是「弹一次 HTML
 * 过滤器的另存为」，不存在原地覆盖——导出产物是派生文件，覆盖原文是不可能的错。
 */
export interface HostHtmlSaveInput {
  readonly suggestedName: string
  readonly html: string
}

/**
 * 导出 PDF 的入参（M1-4）。
 *
 * 渲染层跑 `renderDocument` 既有管线产出**打印版 HTML**（`print: true` →
 * `md-export--print`，print.css 分页样式已拼进 structural），主进程只负责
 * 隐窗 `printToPDF` → 问路径 → 写字节。渲染层不许手拼 HTML（票面纪律）。
 */
export interface HostPdfSaveInput {
  readonly suggestedName: string
  readonly html: string
  /** 页眉页脚开关：默认关（票面）；开时主进程用 composePrintHeaderFooter 出模板两串。 */
  readonly headerFooter?: boolean
  /** 模板主题档：与导出同源同值（渲染层随请求带上），主进程零选档逻辑。 */
  readonly mode?: 'light' | 'dark'
}

/**
 * 文件桥：main 进程用 dialog + fs + 原子替换实现。
 * 浏览器预览包里不存在（`window.host` 为 undefined），组合根降级到浏览器适配器（ADR-0006）。
 */
export interface HostFileBridge {
  /**
   * 弹「打开」对话框；用户取消返回 null。
   *
   * `defaultDir`（M1-258）＝渲染层设置里的「上次确认目录」。main 侧先过
   * `existingDirectory` 再挂 `defaultPath`，失效就退回系统默认；渲染层只读不写。
   */
  open(defaultDir?: string): Promise<HostFileContent | null>
  /**
   * 已有路径原地写回（带 mtime 比对），否则「另存为」；取消返回 canceled。
   * 冲突（M1-7）返回 conflict，磁盘内容不动，由渲染层仲裁。
   */
  save(input: HostFileSaveInput): Promise<HostSaveOutcome>
  /**
   * 导出 HTML（M0-28）：弹「保存 HTML」对话框（过滤器 `HTML 文件 (*.html)`）并原子写盘；
   * 用户取消返回 null。导出渲染在渲染层跑，这里只负责「问路径 + 写字节」。
   */
  saveHtml(input: HostHtmlSaveInput): Promise<HostFileRef | null>
  /**
   * 导出 PDF（M1-4）：主进程隐窗加载打印版 HTML 跑 `printToPDF`，弹「保存 PDF」
   * 对话框并原子写盘；用户取消返回 null。打印渲染在渲染层跑，这里只负责
   * 「印成 PDF + 问路径 + 写字节」。
   */
  exportPdf(input: HostPdfSaveInput): Promise<HostFileRef | null>
  /** 按路径读整份文档（含 mtime 基线）：重开重读（M1-7）/菜单/最近文件用。 */
  readText(path: string): Promise<HostFileContent>
  /** 启动参数里带的文件（双击 .md 打开）；没有则 null，只可消费一次。 */
  initialFile(): Promise<HostFileContent | null>
  /** 主进程把「打开这个文件」推给渲染层（第二实例、启动参数）。返回取消订阅函数。 */
  onOpenRequested(listener: (file: HostFileContent) => void): () => void
  /**
   * 菜单「打开…」的意图（M1-258）：主进程没有设置存储，弹框与写回都必须发生在这边，
   * 否则菜单入口拿不到「上次目录」、也记不住这一次。返回取消订阅函数。
   */
  onOpenDialogRequested(listener: () => void): () => void
  /** 菜单里的「保存」→ 渲染层执行保存链路。返回取消订阅函数。 */
  onSaveRequested(listener: () => void): () => void
  /** 菜单里的「另存为…」（Ctrl+Shift+S）→ 渲染层无条件弹保存对话框。返回取消订阅函数。 */
  onSaveAsRequested(listener: () => void): () => void
  /** 菜单里的「导出 HTML…」（Ctrl+Shift+E）→ 渲染层跑同一条导出链路。返回取消订阅函数。 */
  onExportRequested(listener: () => void): () => void
  /** 菜单里的「导出 PDF…」（Ctrl+Shift+P）→ 渲染层跑打印版导出链路。返回取消订阅函数。 */
  onExportPdfRequested(listener: () => void): () => void
  /**
   * 菜单里的「搜索工作区…」（M1-5，无 accelerator——Chief 冻结：只在菜单发意图，
   * 键位归 Ctrl+Shift+F 渲染层自管）。返回取消订阅函数。
   */
  onSearchRequested(listener: () => void): () => void
  /**
   * 菜单里的「专注模式」（M1-86，无 accelerator——键位 F8 归渲染层自管，
   * M1-5 同例）。主进程只推一次意图，开关真值与勾选态都在设置里。返回取消订阅函数。
   */
  onFocusModeRequested(listener: () => void): () => void
  /**
   * 菜单里的「打字机模式」（M1-87，无 accelerator——键位 F9 归渲染层自管，
   * M1-5/M1-86 同例）。主进程只推一次意图，开关真值与勾选态都在设置里。返回取消订阅函数。
   */
  onTypewriterModeRequested(listener: () => void): () => void
  /**
   * 未保存标签数同步给主进程（M1-25 数量化）：关窗确认单一所有者在主进程，
   * 据此弹框（文案给数量）并在「不保存」时显式握手。替代原 setDirty 布尔。
   */
  setDirtyCount(count: number): void
  /**
   * M1-25 握手：主进程关窗确认中用户选「不保存，直接关闭」后推送一次。
   * 渲染层收到即停记账（脏计数归零、journal 停写）——用户已显式授权丢弃，
   * 防抖尾巴不许再报脏，更不许再拦关窗（Electron 腿本就不拦，见 close-guard）。
   */
  onCloseDiscarded(listener: () => void): () => void
  /** 用系统浏览器打开外链。 */
  openExternal(url: string): Promise<void>
}

/**
 * 右键菜单桥（M1-1）：渲染层产出一次性菜单模型，main 转 Electron `Menu.popup`。
 * 主进程零状态——Menu 每次现建，Esc/失焦关闭返回 null。
 * 浏览器预览包里不存在（`window.host.contextMenu` 为 undefined），组合根不装菜单。
 */
export interface HostContextMenuBridge {
  /** 弹出菜单；返回被点项 id，Esc/失焦返回 null。 */
  popup(items: readonly HostMenuSpec[]): Promise<string | null>
  /** 写系统剪贴板纯文本（主进程 clipboard 无焦点要求，菜单点击回调时窗口可能失焦）。 */
  copyText(text: string): Promise<void>
  /** 系统默认方式打开本地文件；http(s)/mailto 由 main 按 openExternal 白名单分流。 */
  openPath(path: string): Promise<void>
  /** 资源管理器中显示文件。 */
  showItemInFolder(path: string): Promise<void>
  /** 把本地图片文件写入系统剪贴板（Electron-only；远程地址 main 侧报错）。 */
  copyImageToClipboard(path: string): Promise<void>
  /** 写 text/html + text/plain 双 flavor（「复制为 HTML」用）。 */
  writeClipboardHtml(html: string, text: string): Promise<void>
}

/**
 * 附件桥（M1-82 粘贴落盘／M1-83 拖入文件复制）：两端都在这一条桥上。
 *
 * 为什么单独一条桥、不塞进 files/contextMenu：这是「附件」这一件事的两端——
 * 写盘（`save` / `importFromPath`）与取图（`readClipboardImage`）。落地规则单源在
 * `@md-studio/host` 的 `attachment-policy.ts`，main 只用 fs 执行，不重写规则；
 * 渲染层拿到的 `written.src` 直接插 Markdown。浏览器预览包不装这条桥。
 */
export interface HostAttachmentBridge {
  /** 把图片字节写成文档同目录 `assets/` 下的文件；三种终态见 `AttachmentWriteResult`。 */
  save(input: AttachmentWriteInput): Promise<AttachmentWriteResult>
  /**
   * 把拖入的盘上图片文件**复制**成文档同目录 `assets/` 下的附件（M1-83）。
   * 原文件留在原地；扩展名从源文件名取，认不出即 `failed`。
   */
  importFromPath(input: AttachmentImportInput): Promise<AttachmentWriteResult>
  /**
   * 拖入文件在盘上的真实路径（M1-83）。Electron 45 起 `File.path` 已废，唯一可靠
   * 入口是 preload 里的 `webUtils.getPathForFile`；拿不到返回 `''`。
   */
  pathForFile(file: File): string
  /**
   * 读系统剪贴板里的图片（paste 事件拿不到字节时的兜底）。
   * 返回 null＝剪贴板里没有图片，渲染层按普通粘贴继续，不吞事件。
   */
  readClipboardImage(): Promise<ClipboardImage | null>
}

/**
 * 外壳标题栏桥（M1-6）：WCO 路线下 overlay 色值由渲染层上报。
 *
 * 渲染层是主题真值的消费端（data-theme 生效处），主题生效后把计算出的
 * 标题栏底色/符号色推给 main，main 调 `win.setTitleBarOverlay` 跟随。
 * main 校验（window-chrome.parseTitlebarColors）不过就按「当前档 solid」回落
 * 并应用（M1-106：不保持初始色），浏览器
 * 预览包里不存在（`window.host.shell` 为 undefined），组合根不装。
 */
export interface HostShellBridge {
  /**
   * Mica 一次性握手值（M1-6，同步、无 IPC）：main 经 additionalArguments 下发
   * `MICA_ARGV_FLAG`、preload 从 argv 读出。true 时渲染层启动即置
   * `html[data-mica='on']`；false（含浏览器/e2e/预览包无桥）降级即现状。
   */
  readonly mica: boolean
  /** 上报当前生效主题的标题栏色（CSS 计算值）。火后不管：非法值 main 侧静默丢弃。 */
  reportTitlebarColors(colors: { readonly color: string; readonly symbolColor: string }): void
}

/**
 * 诊断桥（M1-24）：渲染层把未捕获异常/错误边界条目交主进程落盘。
 * 条目形状与上限在 shared/diag.ts 单源（白名单校验，坏条目 main 丢弃并记坏行）。
 * 浏览器预览包里不存在（`window.host.diag` 为 undefined），取证面退 console。
 */
export interface HostDiagBridge {
  /** 火后不管（send）：诊断不许因 IPC 反压影响渲染层。 */
  report(entry: HostDiagEntry): void
  /**
   * #W527 按键取证件专用：同形条目由 main 落 **main.log**（`host:keyprobe:report`）。
   * 为什么另开一路：真机上 `renderer.log` 历史一直为空（main.log 才有流水），
   * 只走 `report` 等于取证件没验过。可选：旧包/浏览器腿没有这个方法，探针静默跳过。
   * 正式构建无调用方（探针整段被 DCE），主进程侧只留一条无害接收器。
   */
  reportMain?(entry: HostDiagEntry): void
  /** 在资源管理器中打开日志目录；返回是否成功。 */
  openLogsDir(): Promise<boolean>
  /** 日志目录绝对路径（错误卡展示用）。 */
  logsPath(): Promise<string>
}

/**
 * 启动计时桥（M1-139）：渲染层把「首帧 / 可输入 / 首个文档装载完」三个时刻报给
 * main，由 main 合成一行 JSON 落平台数据目录下的 `HEHYMD/startup-timings.log`
 * （Windows `%APPDATA%\HEHYMD\startup-timings.log`、macOS
 * `~/Library/Application Support/HEHYMD/startup-timings.log`；手册 §8）。
 *
 * 火后不管（send）：插桩不许因 IPC 反压进关键路径。浏览器预览包不装此桥，
 * 渲染层 no-op（无文件可写＝现状，不影响任何产品行为）。
 * 传的是**时刻种类**不是时间戳：渲染层与 main 各有各的时钟基准，混用会算出差值；
 * 统一由 main 在收到回调那一刻取时间。
 */
export interface HostStartupBridge {
  mark(
    mark: 'firstFrame' | 'interactive' | 'document',
    doc?: { readonly kind: 'none' | 'file'; readonly name: string | null; readonly bytes: number },
  ): void
}

/**
 * 关窗请求事件（M1-152）：main → 渲染层。
 *
 * 只带数量：main 手里只有渲染层经 `set-dirty` 上报的计数，标签级明细（名字、
 * 路径、文本）都在渲染层——两个来源只留一个，不重复维护。
 */
export interface HostClosePromptEvent {
  readonly unsaved: number
}

/**
 * 关窗三选一的回话值（M1-152）。
 *
 * `save-all` ＝「全部脏标签已经存完，可以真关」：只由渲染层在保存序列**全部成功**
 * 之后发出；任何一步失败都留在弹窗里换失败态，不发这个值（红线第 1 条）。
 */
export type HostCloseAnswer = 'cancel' | 'discard' | 'save-all'

/**
 * 关窗确认桥（M1-152）：main 拦截 close → 发 prompt → 渲染层自绘弹窗 → answer 回话。
 *
 * 浏览器腿不装（没有 main，也就没有 close 事件）；关窗的「未知一律按取消」口径
 * 在 main 侧（`main/close-confirm.ts`），preload 只透传。
 */
export interface HostCloseBridge {
  onPrompt(listener: (event: HostClosePromptEvent) => void): () => void
  answer(choice: HostCloseAnswer): Promise<void>
}

/**
 * 单入口应用菜单桥（M1-157）。
 *
 * 渲染层只发**命令 id**（＋最近打开的 path），执行在主进程：下拉点「撤销」与按
 * Ctrl+Z 共用同一处逻辑。失败带机读 `reason`，不许静默吞。
 */
export interface HostAppMenuBridge {
  invoke(request: HostAppMenuInvokeRequest): Promise<HostAppMenuInvokeResult>
  /**
   * 主进程推来的菜单意图（M1-157）：原生菜单项（设置／关于／清空最近打开）与顶栏
   * 下拉走同一条通道，渲染层按 `id` 分派——面板开关只有渲染层一份状态。
   */
  onRequested(listener: (request: HostAppMenuInvokeRequest) => void): () => void
  /**
   * 最近打开里的失效路径（文件被删／改名）：主进程判存在性失败后推一次，
   * 渲染层提示「文件不存在，已从最近打开移除」并写设置剔除。
   */
  onRecentMissing(listener: (path: string) => void): () => void
  /**
   * M1-240 全屏现状：挂载时问一次。真值只在窗口上（`win.isFullScreen()`），
   * 渲染层不自己记、也不从别的状态推出来（否则连按两次就与窗口脱钩）。
   */
  isFullScreen(): Promise<boolean>
  /**
   * 主进程进出全屏时推一次（`enter/leave-full-screen`）：顶栏下拉的勾选态镜像。
   * 原生菜单栏自 M1-157 起隐藏，所以可见勾选态只有渲染层这一处。
   */
  onFullScreenChanged(listener: (fullscreen: boolean) => void): () => void
}

export interface HostAppMenuInvokeRequest {
  readonly id: string
  /** 仅 `recent.open` 需要。 */
  readonly path?: string
}

/** 与主进程 `menu-invoke.ts` 的 `MenuInvokeResult` 同形（这里只声明渲染层可见的那半）。 */
export type HostAppMenuInvokeResult =
  { readonly ok: true } | { readonly ok: false; readonly reason: string }

/**
 * 应用身份桥（M1-157 ②）：关于弹窗的版本号**唯一来源**是运行时的 `app.getVersion()`。
 *
 * 禁止渲染层 `import package.json`：打包态那份 JSON 与安装包 FileVersion 可能不同步，
 * 而 `app.getVersion()` 就是安装包自己的身份，天然一致。
 */
export interface HostAppInfoBridge {
  version(): Promise<string>
}

/**
 * 剪贴板纯文本桥（m1-288「粘贴为纯文本」，Host #W576）。
 *
 * 为什么必须同步：Core 的 reader seam（`paste-plain.ts` 的 `PlainTextClipboardReader`）
 * 是同步签名——右键「粘贴为纯文本」走 250ms 兜底，在一个同步调用里就要拿到原文；
 * 异步 `invoke` 拿不到，只能 `ipcRenderer.sendSync`（先例 `host:settings:snapshot`
 * 的启动同步快照）。
 *
 * 键路径（`Ctrl-Shift-V`）**不走这条桥**：它在 `paste` 事件里同步读
 * `clipboardData.getData('text/plain')`。本桥只喂菜单路径。
 * 浏览器预览包不装（`window.host.clipboard` 为 undefined），渲染层 reader 返回 null。
 */
export interface HostClipboardBridge {
  /**
   * 读系统剪贴板纯文本。空剪贴板返回 `''`，读失败也返回 `''`（本方法不 reject）。
   * 主进程侧在 `main/clipboard-ipc.ts`；通道 `host:clipboard:read-text`。
   */
  readTextSync(): string
}

export interface HostApi {
  /**
   * 宿主平台（m1-296）：preload 同步读的 `process.platform` **原值**（`win32`／`darwin`／`linux`）。
   *
   * 渲染层只从这一处拿平台、只在这一处设 editor-core 的键位 seam
   * （`main.tsx` 首帧前 `setKeymapPlatform`）——不许再读 `navigator.platform` 二次判断，
   * 两套判据在 mac 上必然分叉。取不到桥（浏览器预览包／e2e 浏览器腿）时为 undefined，
   * 键位落 editor-core 自带的探测口径，与 m1-296 之前一致。
   */
  readonly platform?: string
  describe(): Promise<HostInfo>
  /** 单入口应用菜单桥（M1-157）：顶栏下拉把命令 id 发回主进程执行；浏览器腿不装。 */
  readonly appMenu?: HostAppMenuBridge
  /** 应用身份桥（M1-157）：关于弹窗版本号；浏览器腿不装（显示占位）。 */
  readonly appInfo?: HostAppInfoBridge
  readonly files?: HostFileBridge
  readonly workspace?: HostWorkspaceBridge
  readonly assets?: HostAssetBridge
  /** 远程图代取桥（M1-72）：导出链 http(s) 图主进程代取；浏览器预览包不装。 */
  readonly remoteImage?: HostRemoteImageBridge
  /** 大纲构建桥（M1-64）：整篇解析在 main worker 线程；浏览器腿不装（走 Web Worker）。 */
  readonly outline?: HostOutlineBridge
  readonly settings?: HostSettingsBridge
  readonly journal?: HostJournalBridge
  readonly contextMenu?: HostContextMenuBridge
  readonly watch?: HostWatchBridge
  /** 全局搜索桥（M1-5）：worker 扫描，事件带 generation 回显；浏览器预览包不装。 */
  readonly search?: HostSearchBridge
  /** 外壳标题栏桥（M1-6）：overlay 色上报；浏览器预览包不装。 */
  readonly shell?: HostShellBridge
  /** 诊断桥（M1-24）：崩溃/无响应取证面；浏览器预览包不装。 */
  readonly diag?: HostDiagBridge
  /** 附件桥（M1-82）：粘贴图片落盘 + 剪贴板取图；浏览器预览包不装（走虚拟实现）。 */
  readonly attachment?: HostAttachmentBridge
  /** 启动计时桥（M1-139）：渲染层三个时刻上报；浏览器预览包不装（no-op）。 */
  readonly startup?: HostStartupBridge
  /** 剪贴板纯文本桥（m1-288）：右键「粘贴为纯文本」的同步读；浏览器预览包不装。 */
  readonly clipboard?: HostClipboardBridge
  /** 关窗确认桥（M1-152）：自绘弹窗的请求与回话；浏览器腿不装。 */
  readonly close?: HostCloseBridge
}

/**
 * 全局搜索桥（M1-5）：一次 run 一个 generation，事件原样带回引擎的
 * `SearchEvent`（含 generation）；渲染层按 generation 丢弃旧轮迟到事件。
 * cancel 幂等：终态后由 worker 侧自然 no-op。
 */
export interface HostSearchBridge {
  /** 发起一轮扫描；main 校验入参后转 worker。 */
  start(input: HostSearchStartInput): Promise<void>
  /** 取消一轮；generation 无效时静默丢弃。 */
  cancel(generation: number): void
  /** 订阅扫描事件（worker → main → 渲染层，全窗口广播，自按 generation 过滤）。 */
  onEvent(listener: (event: SearchEvent) => void): () => void
}

/**
 * 发起扫描的入参（M1-5）。root 由渲染层保证非空：没有工作区时渲染层本地
 * 给空 done（不发现场 IPC）；parseSearchStart 在 main 侧再防御一次。
 */
export interface HostSearchStartInput {
  readonly generation: number
  readonly query: string
  readonly caseSensitive?: boolean
  readonly word?: boolean
  readonly regex?: boolean
  readonly root: string
}

/** main ↔ worker 的消息协议（worker_threads postMessage，M1-5）。 */
export type HostSearchWorkerIn =
  | (HostSearchStartInput & { readonly kind: 'scan' })
  | { readonly kind: 'cancel'; readonly generation: number }

/** worker → main 的唯一出参形状：事件原样转发。 */
export interface HostSearchWorkerOut {
  readonly kind: 'event'
  readonly event: SearchEvent
}

/**
 * 工作区监听桥（M1-7）：main 进程对「工作区根一层 + 已打开文件所在目录」建
 * `fs.watch` 一层监听，归一 + 去抖 + 自写忽略后把外部变更推给渲染层。
 *
 * - 自写忽略的登记点在 main 内部（file-bridge 唯一写入口写盘成功后 mark），
 *   渲染层不参与、也没法绕过。
 * - 监听建立失败（权限/网络盘/句柄上限）走 `onDegraded`：渲染层提示并依赖
 *   保存前 mtime 比对兜底，**不阻塞打开文件**。
 * - 浏览器预览包里不存在（`window.host.watch` 为 undefined），组合根不装。
 */
export interface HostWatchBridge {
  /** 整体替换监听面（照 HostAssetBridge.sync 先例）：面没变 main 内部 no-op。 */
  sync(targets: HostWatchTargets): void
  /** 外部变更推送。`kind: 'unknown'` = filename 退化，渲染层按「可能全变」处理。 */
  onExternalChange(listener: (event: HostWatchEvent) => void): () => void
  /** 监听降级信号（注册失败 / 运行中报错），带中文原因。 */
  onDegraded(listener: (reason: string) => void): () => void
}

/** 外部变更事件（M1-7）：main 归一后的 watch 事件。 */
export interface HostWatchEvent {
  /** 全路径；filename 退化时是监听目录本身。 */
  readonly path: string
  readonly kind: 'change' | 'rename' | 'unknown'
}

/** 监听面（M1-7）：工作区根一层 + 已打开文件所在目录，main 内部去重。 */
export interface HostWatchTargets {
  readonly root: string | null
  readonly files: readonly string[]
}

/**
 * 设置桥（M0-8）：真值在 main 进程的 `userData/settings.json`，渲染层只持有一份镜像。
 *
 * - `snapshot()` 是**同步**的（preload 阶段走一次 `sendSync`）：首帧就要按用户宽度/主题渲染，
 *   等一轮异步 IPC 会先闪一下默认布局。只有启动这一次同步调用。
 * - `write()` 传整份 JSON；main 再用 `@md-studio/host` 的同一套校验归一后落盘并广播，
 *   所以渲染层改坏的内存值不会污染磁盘。
 * - 多窗口：`onChanged` 收别的窗口的改动。
 */
export interface HostSettingsBridge {
  /** 启动瞬间的原文（`null` = 没有配置文件）。 */
  snapshot(): string | null
  /** 启动诊断：读文件的结果 + 是否损坏/迁移过（UI 需要告警）。 */
  read(): Promise<{ readonly raw: string | null; readonly problem: SettingsProblem }>
  /** 整份写回；返回 main 归一后的原文。 */
  write(raw: string): Promise<string>
  onChanged(listener: (raw: string) => void): () => void
  /**
   * 退出路径 flush（M1-20）：pagehide 时整份 send，main 走同一校验归一同步落盘。
   * 火后不管（send）——send 无回执，坏载荷 main 告警保留现状。浏览器腿不装。
   */
  flush?(raw: string): void
}

/**
 * 崩溃恢复日志桥（M0-8）：journal 存 userData，渲染层负责决定「记什么、何时清」。
 * 写失败（只读盘）只是丢兜底，调用方不必处理。
 */
export interface HostJournalBridge {
  read(): Promise<readonly JournalEntry[]>
  write(entries: readonly JournalEntry[]): Promise<void>
  clear(): Promise<void>
  /**
   * 退出路径 flush（M1-20）：pagehide 时把当前投影 send 过去，main 同步原子写——
   * 补「保存成功后 1s 内退出、防抖尾巴没跑」的假恢复窗口。火后不管；丢弃授权后
   * 渲染层（exit-flush）负责跳过，不许把丢弃内容记回。浏览器腿不装。
   */
  flush?(entries: readonly JournalEntry[]): void
}

/**
 * 本地图片协议桥（M0-16）：把「当前打开的全部文档路径」整体推给 main。
 *
 * main 只允许 `md-asset://` 读这些文档所在目录及其子目录，其余一律 404；
 * 推空数组表示没有可服务目录（只剩未保存标签是正常状态）。
 * 用整体替换而不是逐条增删，少一个「关标签忘了删」的泄漏点。
 */
export interface HostAssetBridge {
  sync(docPaths: readonly string[]): void
}

/**
 * 远程图代取结果（M1-72，ADR-0014）：main 代取器的统一返回形状。
 *
 * 失败一律 `ok: false` + `reason`（拒绝面 reason 词表见 packages/host
 * `remote-image-guard.ts` ＋ handler 层补充的 `mime`/`too-large`/`too-many-redirects`/
 * `http-status`/`timeout`/`network`/`bad-request`），不 reject——渲染层据此包成非 ok
 * Response，走 loader 既有 catch→null→IMAGE_NOT_EMBEDDED 链，失败形状不因换传输改变。
 */
export interface RemoteImageResult {
  ok: boolean
  status: number
  mime?: string
  /** 独占 ArrayBuffer 的字节（`new Uint8Array(Buffer.concat(chunks))` 拷贝产出；IPC structured clone 传回渲染层同形）——可直接作 `BodyInit`。 */
  bytes?: Uint8Array<ArrayBuffer>
  reason?: string
}

/**
 * 远程图代取桥（M1-72）：渲染层导出链的 http(s) 图经主进程代取（CSP 不放开，
 * ADR-0014）。URL 判定在 main 侧纯函数逐跳执行，桥面不做判定。
 */
export interface HostRemoteImageBridge {
  fetch(url: string): Promise<RemoteImageResult>
}

/**
 * 大纲构建桥（M1-64）：键入路径上的整篇解析移到主进程 worker_threads，渲染层
 * 只发请求（postMessage/IPC ~ms 级）。Electron 产线是 file:// origin（渲染层
 * Web Worker 被 Chromium 拦），所以 Electron 腿走这里；返回形状就是 host 引擎的
 * `OutlineData`（键已按 `tabId:id` 打好）。浏览器腿（e2e/预览包）`window.host`
 * 不存在，渲染层调度器走 Web Worker 腿，两腿共用同一份引擎。
 */
export interface HostOutlineBridge {
  build(input: { readonly tabId: string; readonly text: string }): Promise<OutlineData>
}

/** main ↔ worker 的消息协议（worker_threads postMessage，M1-64；单请求单响应）。 */
export interface HostOutlineWorkerIn {
  readonly kind: 'build'
  readonly requestId: number
  readonly tabId: string
  readonly text: string
}

/** worker → main 的出参：按 requestId 回结果或错误（错误不崩线程）。 */
export type HostOutlineWorkerOut =
  | { readonly kind: 'result'; readonly requestId: number; readonly data: OutlineData }
  | { readonly kind: 'error'; readonly requestId: number; readonly message: string }

/**
 * 工作区桥（M0-7）：选文件夹 + 只读目录树 + 按需读文本。
 *
 * 约束：`scan` 只返回元数据（名字/类型），**不许**在这里读文件内容——
 * OneDrive 占位文件一旦被读就会触发云端下载。内容只走 `readText`，
 * 而且只在用户点开标签时调。
 */
export interface HostWorkspaceBridge {
  /**
   * 弹「选择文件夹」对话框；取消返回 null。成功时 main 内部同时登记写通道的根。
   *
   * `defaultDir`（M1-258）口径同 `HostFileBridge.open`：起始目录由渲染层记录带过来，
   * main 侧 stat 失效即退回系统默认。
   */
  choose(defaultDir?: string): Promise<string | null>
  /** 只读元数据地列目录树（显式传根，只读面不受写通道登记的根影响）。 */
  scan(root: string): Promise<WorkspaceScan>
  /** 按路径读一个文档（点开标签时才调）。 */
  readText(path: string): Promise<HostFileContent>

  /**
   * 登记／清空写通道的根（M1-189，通道 0）。
   *
   * 写操作（create／rename／trash／deleteHard）**不吃**渲染层传的根，只用 main
   * 侧这一个变量：根未登记时一律 `outside-root`。这条是票面后补的缺口——没有它，
   * 「在根内写」就退化成「渲染层说哪就是哪」。`choose` 成功时 main 已经自己登记，
   * 这里供「恢复上次工作区／关闭文件夹／最近文件」等路径补齐（由 M1-190 接力）。
   *
   * 单向 send：登记没有回执，渲染层不需要等它。
   */
  setRoot(root: string | null): void
  /** 新建文件。`unique:true` 撞名自动定序号，否则撞名回 `conflict`。 */
  createFile(input: WorkspaceCreateInput): Promise<WorkspaceMutationResult>
  /** 新建文件夹（同目录同命名空间，撞名语义与 createFile 一致）。 */
  createFolder(input: WorkspaceCreateInput): Promise<WorkspaceMutationResult>
  /** 改名／移动同目录（只换名字，不换目录）。 */
  rename(path: string, name: string): Promise<WorkspaceMutationResult>
  /** 移到回收站（`shell.trashItem`）；失败回 `trash-failed`，由 UI 决定是否走硬删。 */
  trash(path: string): Promise<WorkspaceMutationResult>
  /** 永久删除。**唯一合法入口**是 trash 失败后的二次确认（190 编排）。 */
  deleteHard(path: string): Promise<WorkspaceMutationResult>
}
