/**
 * 渲染层 ↔ 宿主的唯一契约（ADR-0006 双运行时边界）。
 *
 * 约束：这个文件必须是「纯类型 + 零运行时依赖」。
 * - 浏览器适配器、Electron 适配器、单测都可以直接 import；
 * - 不要在这里 import electron / node:*，也不要放常量、函数或单例。
 */

/**
 * 图片附件扩展名（M1-82 定稿：按 MIME 落，判不出一律 `png`）。
 *
 * 类型定义放这里而不是 `attachment-policy.ts`，是因为本文件必须零依赖
 * （`host-contracts-are-types-only` 规则连 `import type` 也算边），而
 * `attachment-policy.ts` 是运行时模块、要引用这个联合类型。方向只能是
 * contracts ← policy（policy `import type` 本文件），不能反过来。
 */
export type AttachmentExtension = 'png' | 'jpg' | 'webp' | 'gif'

/** 打开的文档。浏览器下拿不到真实路径，pathHint 只用于显示。 */
export interface OpenFile {
  readonly name: string
  /** Electron 下是绝对路径（盘符 + 反斜杠）；浏览器下通常没有。 */
  readonly pathHint?: string
  readonly text: string
  /**
   * 浏览器 File System Access 的 FileSystemFileHandle。
   * 只留在内存里用于写回，不序列化、不当作路径用。
   */
  readonly handle?: unknown
  /**
   * 打开时的磁盘 mtime 基线（M1-7）：保存时作为比对基线传给写回链路，
   * 磁盘比它新 = 外部改过 → 不写，返回 conflict 由渲染层仲裁。
   */
  readonly mtimeMs?: number
}

/** 按路径读到的内容（M1-7 重开重读）：文本 + 新的 mtime 基线。 */
export interface FileContent {
  readonly text: string
  /** 磁盘 mtime；宿主给不出时缺省（该文档的保存比对跳过，靠监听兜底）。 */
  readonly mtimeMs?: number
}

/**
 * 保存结果。
 * - handle：写回了原句柄/原路径；mtimeMs 是写盘后的新基线（下一次比对用它）；
 * - download：浏览器没有写回能力，落到了默认下载目录（UI 必须如实说明）；
 * - conflict（M1-7）：磁盘已被外部改动，保存被 mtime 比对拦下、磁盘内容没动，
 *   由渲染层仲裁（覆盖 / 载入磁盘版本），不是异常也不是取消。
 */
export type SaveResult =
  | {
      readonly mode: 'handle'
      readonly name: string
      readonly pathHint?: string
      /** 写盘后的新 mtime 基线；宿主给不出时缺省。 */
      readonly mtimeMs?: number
    }
  | { readonly mode: 'download'; readonly name: string }
  | { readonly mode: 'conflict'; readonly diskMtimeMs: number }

export interface FileService {
  /**
   * 打开文件；用户取消返回 null。
   *
   * `defaultDir`（M1-258）＝上次确认目录的**提示**，只有 Electron 腿用得上：
   * main 侧 stat 后决定挂不挂 `defaultPath`；浏览器腿忽略（选择器不归我们管）。
   */
  openFile(defaultDir?: string): Promise<OpenFile | null>
  /** 写回已打开的文件；没有写回能力时由适配器决定语义。 */
  saveFile(file: OpenFile, text: string): Promise<SaveResult>
  /** 另存为；用户取消返回 null。 */
  saveFileAs(text: string, suggestedName: string): Promise<SaveResult | null>
  /** 按路径读文本与 mtime 基线（M1-7 重开重读；Electron 专属能力，浏览器不实现）。 */
  readText?(path: string): Promise<FileContent>
  /**
   * 附件落盘（M1-82，照 `readText` 的 `?` 可缺先例）：Electron 写真盘；
   * 浏览器适配器给出虚拟结果（e2e 可测链路，真落盘归真机腿——票面已写明该差异）。
   * 缺省 = 该运行时没有落盘能力，渲染层按「不支持」提示，不静默吞掉粘贴。
   */
  saveAttachment?(input: AttachmentWriteInput): Promise<AttachmentWriteResult>
  /**
   * 拖入文件 → 复制成附件（M1-83，`?` 可缺）：Electron 下拿盘上真实路径复制，
   * 浏览器适配器缺省＝没有该能力，渲染层回退到「读字节走 saveAttachment」（虚拟盘）。
   */
  importAttachment?(input: AttachmentImportInput): Promise<AttachmentWriteResult>
  /**
   * 拖入文件在盘上的真实路径（M1-83，Electron-only）。
   *
   * 入参是拖拽事件里的 `File`（`unknown` 是为了让本文件保持零 DOM 依赖，实现侧
   * 收窄成 `File`）。拿不到路径返回 `''`——Electron 45 起 `File.path` 已废，
   * 唯一可靠入口是 preload 里的 `webUtils.getPathForFile`。
   */
  pathForFile?(file: unknown): string
  /**
   * 工作区监听组（M1-7，照 RendererHost 菜单组的 `?` 可缺先例）：Electron 实现，
   * 浏览器不实现——缺省即恒降级，渲染层按「无监听」处理；保存链路仍有
   * mtime 比对兜底（那是 saveFile 的职责，不依赖监听在不在）。
   */
  /** 整体替换监听面（工作区根一层 + 已打开文件所在目录）；面没变时适配器内部 no-op。 */
  watchDocs?(targets: FileWatchTargets): void
  /** 外部变更推送：自写事件已在宿主侧过滤，渲染层收到即「不是自己写的」。 */
  onWatchEvent?(listener: (event: FileWatchEvent) => void): () => void
  /** 监听降级（注册失败/运行中报错），带中文原因。 */
  onWatchDegraded?(listener: (reason: string) => void): () => void
  /**
   * 跨文件全局搜索组（M1-5，照监听组的 `?` 可缺先例）：Electron 走 worker 通道、
   * 浏览器走虚拟表适配器；其它运行时缺省即不支持，渲染层按「无搜索能力」处理。
   * 一次 run 一个会话：事件流 + 取消；重复 start 由渲染层负责取消上一会话。
   */
  search?(run: SearchRunOptions): SearchSession
}

/**
 * M1-82 附件落盘（F1；M1-83/M1-84 复用同一套规则单源 `attachment-policy.ts`）。
 *
 * 边界由票面硬要求钉死：
 * - a) **写入只发生在 host 侧**（Electron IPC），渲染层只递交字节与目标文档路径，
 *      渲染层不得 import node fs；
 * - b) 写失败必须有可见提示，绝不静默（结果里 `failed` 带中文原因）。
 *
 * 未保存文档不许调用：渲染层先判 `pathHint`，宿主侧再以 `unsaved` 兜一层
 * （票面「不落游离文件」是双保险，不是二选一）。
 */
export interface AttachmentWriteInput {
  /**
   * 目标文档的 Windows 绝对路径（文档所在目录决定附件目录）。
   * `null`＝未保存文档：宿主侧据此返回 `unsaved`，一个字节都不写。
   */
  readonly docPath: string | null
  /** 图片字节（剪贴板给的是位图：PNG/JPEG/WebP/GIF 之一）。 */
  readonly bytes: Uint8Array
  /** 剪贴板 MIME；判不出传 null —— 按票面定稿落 `.png`。 */
  readonly mime: string | null
  /**
   * 显式扩展名（M1-83 拖拽腿，尤其浏览器腿的字节兜底）：源文件在盘上、类型只能
   * 从文件名看，且必须**认不出就拒绝**而不是落 `.png`。不传/传 null 仍按 MIME。
   */
  readonly extension?: AttachmentExtension | null
  /**
   * M1-84 非图片附件：原始文件名（**保留原名**，重名递增不覆盖）。
   *
   * 传了就走「非图片」命名与原子落盘（临时名 → 改名），传 null/不传仍是图片腿
   * （时间戳命名）。浏览器腿没有盘上源路径，只能从 `File.name` 把原名带过来；
   * Electron 腿由 `sourcePath` 取 basename，不需要这个字段。
   *
   * 接口形状未变（仍是可选字段，与 M1-83 的 `extension?` 同一条先例），不另出 ADR。
   */
  readonly fileName?: string | null
  /** 文件名时间戳用的钟点（epoch ms）。缺省取当前时刻；测试注入固定值。 */
  readonly nowMs?: number
}

export type AttachmentWriteResult =
  /**
   * 已写盘。`path` 是绝对路径（写盘目标），`src` 是插入 Markdown 的
   * POSIX 相对路径（`assets/image-YYYYMMDD-HHmmss-n.ext`），两者同源同一次规划。
   */
  | {
      readonly kind: 'written'
      readonly path: string
      readonly src: string
      readonly byteLength: number
    }
  /** 文档未保存 / 路径不是绝对路径：不写任何东西，渲染层据此提示「请先保存文档」。 */
  | { readonly kind: 'unsaved' }
  /** 写失败（无权限、磁盘满、目录建不出来…）：`reason` 必须能直接展示给用户。 */
  | { readonly kind: 'failed'; readonly reason: string }

/** 系统剪贴板里的一张图（M1-82）：Electron 主进程读，浏览器无此能力。 */
export interface ClipboardImage {
  readonly bytes: Uint8Array
  readonly mime: string
}

/**
 * M1-83 拖拽图片落盘：入参是**盘上源文件路径**，不是字节。
 *
 * 与 `AttachmentWriteInput` 分开而不是合并成可选字段，是因为两条腿的失败面不同：
 * 字节腿只需「字节非空」，路径腿还要判「路径绝对/源文件非空/后缀认得」。规则仍只
 * 消费 `attachment-policy` 单源；主进程只做复制（`copyFile`，原文件留在原地）。
 */
export interface AttachmentImportInput {
  /**
   * 目标文档的 Windows 绝对路径（决定附件目录）。`null`＝未保存文档：
   * 宿主侧返回 `unsaved`，一个字节都不复制。
   */
  readonly docPath: string | null
  /** 拖入文件的真实绝对路径（Electron 走 `webUtils.getPathForFile`）。 */
  readonly sourcePath: string
  /**
   * 分流类别（M1-84 三分类）：`'image'`（缺省）＝M1-83 图片腿，扩展名认不出即拒绝；
   * `'attachment'`＝非图片附件腿，**保留原文件名**、重名递增、原子落盘，任何扩展名都收。
   * 分流由渲染层按 drop 三分类决定（图片→图片腿；md 家族→外层打开；其余→本腿）。
   */
  readonly kind?: 'image' | 'attachment'
  /** 文件名时间戳用的钟点（epoch ms）；缺省取当前时刻，测试注入固定值。 */
  readonly nowMs?: number
}

/** 一次全局搜索的发起参数（M1-5）。query 为空/含换行由引擎回 invalid-query。 */
export interface SearchRunOptions {
  readonly query: string
  readonly caseSensitive?: boolean
  readonly word?: boolean
  readonly regex?: boolean
  /** Electron：工作区根绝对路径；浏览器虚拟表忽略。缺省由适配器取当前工作区。 */
  readonly root?: string | null
}

/** 一轮搜索会话：终态事件（invalid-query/cancelled/done）后不再有事件。 */
export interface SearchSession {
  onEvent(listener: (event: SearchEvent) => void): () => void
  /** 取消本轮；终态后调用是 no-op（幂等）。 */
  cancel(): void
}

/** 文件监听事件（M1-7）：已归一并去掉自写事件的外部变更。 */
export interface FileWatchEvent {
  /** 全路径；filename 退化时是监听目录本身。 */
  readonly path: string
  readonly kind: 'change' | 'rename' | 'unknown'
}

/** 监听面（M1-7）：工作区根一层 + 已打开文件所在目录，适配器内部去重。 */
export interface FileWatchTargets {
  readonly root: string | null
  readonly files: readonly string[]
}

/**
 * 工作区树节点（M0-7）。扫描只产出元数据：名字、路径、类型，目录带子节点。
 * 文件内容不在这里——点开标签时才读（OneDrive 占位文件不许在扫描时被预取）。
 */
export interface WorkspaceEntry {
  readonly name: string
  /** 绝对路径（盘符 + 反斜杠，不带 `\\?\` 前缀）。 */
  readonly path: string
  readonly kind: 'file' | 'directory'
  /** 只有 directory 有；读不了的目录是空数组。 */
  readonly children?: readonly WorkspaceEntry[]
}

export interface WorkspaceScan {
  readonly root: string
  readonly entries: readonly WorkspaceEntry[]
  /** 文件数超过上限被截断（巨型目录的保护，不是错误）。 */
  readonly truncated: boolean
}

/**
 * 文件树写操作的结果（M1-189，ADR-0025 §2）。七态用 **`kind`** 判别（不是 `status`）：
 * 调用方穷尽 switch 就多一道编译期防线，加新分支时不会静默落进兜底。
 *
 * `conflict` / `outside-root` / `not-found` 不带原因——它们各自是一种可判定的局面，
 * 文案在 UI（190 的编排）；`invalid-name` / `trash-failed` / `failed` 带 `reason`，
 * 因为原因来自规则或系统错误，UI 不该自己编。
 */
export type WorkspaceMutationResult =
  | { readonly kind: 'ok'; readonly path: string }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'invalid-name'; readonly reason: string }
  | { readonly kind: 'outside-root' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'trash-failed'; readonly reason: string }
  | { readonly kind: 'failed'; readonly reason: string }

/**
 * 新建条目的入参（M1-189）：`dir` 是目标目录绝对路径，`name` 是用户填的条目名。
 *
 * `unique`＝撞名时自动定序号（`未命名.md` → `未命名 2.md`，190 的默认名流程用它）；
 * 不传／false＝撞名回 `conflict` 由 UI 提示。显式布尔而不是「默认宽容」，
 * 是因为两条路对应两种真实交互，靠一个开关区分比分两个方法清楚。
 */
export interface WorkspaceCreateInput {
  readonly dir: string
  readonly name: string
  readonly unique?: boolean
}

/**
 * 跨文件全局搜索（M1-5）：事件与命中是纯数据形状，单源在这里——本文件保持
 * 零运行时依赖，引擎（search-engine.ts）从这里 import type；Node worker 与
 * 浏览器适配器共用同一套形状，两路跑同一个引擎。
 */

/** 搜索的一个文件输入：引擎只认 `read()`，谁供数它搜谁（worker 读盘 / 浏览器虚拟表）。 */
export interface SearchFileInput {
  /** 工作区相对路径（分组键 + 展示），统一正斜杠。 */
  readonly path: string
  /** 调用方已知的字节数；引擎据此短路超尺寸文件（字节≠字符，边界差见引擎注释）。 */
  readonly size?: number
  /** 绝对路径，供调用方诊断 / 跳转用；引擎本身不消费。 */
  readonly absPath?: string
  read(): Promise<string>
}

/**
 * 一条命中：行 1 基。from/to 是**该行内的绝对偏移**（0 基、对归一化后的行内容，
 * 未截窗也不受 preview 截窗影响）——跳转用它换算 doc 坐标：doc.line(line).from + from。
 * preview 是展示串：超长行已截窗，此时 previewFrom/previewTo 是高亮在 preview 里的
 * 窗内偏移；未截窗时 preview === 整行、previewFrom/previewTo === from/to。
 */
export interface SearchMatch {
  readonly path: string
  readonly line: number
  readonly from: number
  readonly to: number
  readonly preview: string
  readonly previewFrom: number
  readonly previewTo: number
}

type SearchEventKind =
  | { readonly type: 'batch'; readonly matches: readonly SearchMatch[] }
  | { readonly type: 'progress'; readonly scanned: number; readonly total: number }
  | { readonly type: 'invalid-query'; readonly reason: 'empty' | 'newline' }
  | { readonly type: 'cancelled'; readonly scanned: number }
  | {
      readonly type: 'done'
      readonly matchCount: number
      readonly fileCount: number
      readonly truncated: boolean
    }

/**
 * 搜索事件流（冻结契约）：终态事件（invalid-query / cancelled / done）之后
 * 不再 emit 任何事件。generation 是调用方的轮次令牌，引擎原样回显，
 * 用于丢弃旧轮次的迟到事件。
 */
export type SearchEvent = SearchEventKind & { readonly generation?: number }

/**
 * 右键菜单的纯数据形状（M1-1）。与 editor-core 的 `MenuSpec` 结构同源——
 * 本契约保持「零运行时依赖」，不 import editor-core；TS 结构类型让两侧
 * 双向可赋值（apps/desktop 渲染层有 assignability 钉测试，结构漂移编译即红）。
 */
export interface HostMenuItem {
  readonly kind: 'item'
  /** 一次性模型的找回键：popup 返回被点项 id，闭包里按 id 查回动作。 */
  readonly id: string
  readonly label: string
  /** Electron accelerator 显示串（如 `Ctrl+B`）；非法串主进程侧丢弃（只丢显示）。 */
  readonly shortcut?: string
  readonly disabled?: boolean
  /** R7-6 2.1.1：选区字体项（行内 span 字族名；空串＝清除）。与 editor-core `MenuItemSpec` 同源。 */
  readonly fontFamily?: string
  /** R7-6 2.1.1：「自定义…」项（向宿主问字族名）。 */
  readonly fontCustom?: boolean
}

export interface HostMenuSeparator {
  readonly kind: 'separator'
}

export interface HostMenuSubmenu {
  readonly kind: 'submenu'
  readonly id: string
  readonly label: string
  // 与 editor-core 的 MenuSubmenuSpec.items 同为可变数组：双向 assignability 钉
  // （apps/desktop）要两向都真成立，这里不能加 readonly——readonly → mutable 不可赋值。
  // R7-6 2.1.1：子菜单可再含子菜单（右键「格式 → 字体」），与 editor-core 同型。
  items: (HostMenuItem | HostMenuSeparator | HostMenuSubmenu)[]
}

export type HostMenuSpec = HostMenuItem | HostMenuSeparator | HostMenuSubmenu

export interface RendererHost {
  /**
   * 运行时腿（M1 起三值）：`browser` = 浏览器预览/e2e；`electron` = Electron preload 桥；
   * `tauri` = Tauri 2 壳（R1-9 接线，M1 最小面，见 apps/desktop/README.md §9）。
   * 只扩联合类型，不改既有分支语义；editor-core 的 `MenuRuntime` 仍只有 electron/browser
   * ——Tauri 下 `menuHost` 为 null，不会把 `'tauri'` 传进 context-menu。
   */
  readonly runtime: 'electron' | 'browser' | 'tauri'
  openExternal(url: string): Promise<void>
  /**
   * 把文档里的相对资源解析成可加载 URL（M1-90 契约）：`docPath` 是**文档文件路径**，
   * base 取它的 dirname；拿不到或不是合法 URL 时返回 null（widget 落
   * `.md-image--unresolved` 占位，这是期望行为）。永不返回带盘符反斜杠的伪 URL。
   */
  toAssetUrl(src: string, docPath: string | null): string | null
  showMessage(message: string): void
  /** 关窗/刷新前询问；返回 true 表示允许关闭。 */
  onBeforeClose?(hasUnsaved: boolean): Promise<boolean>
  /**
   * M1-1 右键菜单能力组（browser runtime 不实现，`?` 可缺——editor-core 的
   * MenuHost 同名 `?` 语义一致；浏览器保留原生右键菜单）。
   * - popupMenu：一次性菜单模型 → 主进程 Electron Menu.popup；返回被点项 id，
   *   Esc/失焦关闭返回 null。主进程零状态，Menu 每次现建。
   * - copyText：写系统剪贴板纯文本。走主进程而非 navigator.clipboard：
   *   原生菜单点击回调时窗口焦点不保证，主进程 clipboard 无焦点要求。
   * - openPath：系统默认方式打开本地文件；http(s)/mailto 交 openExternal 白名单。
   * - showItemInFolder：资源管理器中显示文件。
   * - copyImageToClipboard：把本地图片文件写入系统剪贴板（Electron-only，
   *   浏览器 runtime 置灰不伪装——票面诚实边界）。
   * - writeClipboardHtml：写 text/html + text/plain 双 flavor（复制为 HTML 用）。
   */
  popupMenu?(items: readonly HostMenuSpec[]): Promise<string | null>
  copyText?(text: string): Promise<void>
  openPath?(path: string): Promise<void>
  showItemInFolder?(path: string): Promise<void>
  copyImageToClipboard?(path: string): Promise<void>
  writeClipboardHtml?(html: string, text: string): Promise<void>
  /**
   * 读系统剪贴板里的图片（M1-82，Electron-only）。粘贴事件里拿不到图片字节时
   * 的兜底通道；返回 null＝剪贴板里没有图片（纯文本粘贴照常走编辑器默认行为）。
   */
  readClipboardImage?(): Promise<ClipboardImage | null>
}
