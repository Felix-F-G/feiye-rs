import {
  resolveLocalAssetUrl,
  type ClipboardImage,
  type FileService,
  type HostMenuSpec,
  type RendererHost,
} from '@md-studio/host'
import { createBrowserAssetRoots, createElectronAssetRoots, type AssetRoots } from './assets'
import {
  createHostCloseConfirmPort,
  UNAVAILABLE_CLOSE_CONFIRM,
  type CloseConfirmPort,
} from '../close-confirm/port'
import { createBrowserAssetLoader, createExportDiagram, createHostAssetLoader } from './export-assets'
import { createBrowserFileService } from './browser-file-service'
import { createElectronFileService, hasNativeFiles, readHostBridge } from './electron-file-service'
import {
  createDownloadExportSink,
  createHostExportSink,
  createHtmlExporter,
  type HtmlExporter,
} from './export-html'
import { createPdfExporter, createPrintPdfSink } from './export-pdf'
import { createRendererHost } from './renderer-host'
import {
  createBrowserSearchService,
  createElectronSearchService,
  createTauriSearchService,
  type SearchService,
} from './search-service'
import { createSaveFaultStore, type SaveFaultStore } from './save-fault'
import { createTauriFileService, hasTauriHost, type TauriFileServiceDeps } from './tauri-file-service'
import { toTauriAssetUrl } from './tauri-asset-url'
import { getTauriHostBridge } from './tauri-host-bridge'
import { createVirtualWorkspaceStore } from './virtual-workspace'
import {
  createBrowserWorkspaceService,
  createElectronWorkspaceService,
  type WorkspaceService,
} from './workspace-service'

/**
 * 组合根（ADR-0006）：渲染层入口在这里挑选运行时适配器并注入。
 * 组件与编辑器扩展只接收 `FileService` / `RendererHost`，不 import Electron / Node。
 */

export interface RendererServices {
  readonly runtime: RendererHost['runtime']
  readonly fileService: FileService
  readonly rendererHost: RendererHost
  /** 工作区（M0-7）：选文件夹、只读目录树、点开才读内容；不支持时 `available` 为 false。 */
  readonly workspace: WorkspaceService
  /** 本地图片白名单（M0-16）：Electron 把当前文档目录推给 main，浏览器是空实现。 */
  readonly assets: AssetRoots
  /**
   * 导出 HTML（M0-28）。Electron 走另存为对话框；浏览器降级成下载。
   * 只有一处是 null：单文件预览包（`build:preview` 产物）——那里 singlefile 会把
   * `@md-studio/export` 的 dynamic import 一起内联，shiki 就进产物了，直接撞 W0-9 门禁。
   * e2e 用的 dev server 虽然也跑预览配置，但不是产物，所以照常给下载降级实现。
   */
  readonly exportHtml: HtmlExporter | null
  /**
   * 导出 PDF（M1-4）。Electron：主进程隐窗 printToPDF 直存 .pdf；
   * Tauri（R7-1 2.0.8）：隐藏 iframe 打印版 HTML → window.print 系统打印对话框
   * （可直接打印，或选 PDF 打印机另存；Tauri 无 Electron printToPDF 等价 API）。
   * 浏览器 runtime **一律 null**——没有打印/PDF 通道，入口不出现（不伪装能力）。
   */
  readonly exportPdf: HtmlExporter | null
  /**
   * 全局搜索（M1-5）：Electron 走 main → worker 扫真盘；浏览器喂虚拟表快照。
   * null = 该运行时装配缺失（入口不出现）。浏览器分支恒非 null（无注入文件
   * 就是「空表快照」，run 返回 done 0，面板显示空态）。
   */
  readonly search: SearchService | null
  /**
   * M1-21 保存失败注入 store：仅浏览器 runtime 装配（`take()` 接进 FileService 的
   * `saveFault` deps，见 save-fault.ts）。产品路径不挂桥，仅经测试桥 `saveFailure`
   * 组暴露（App.tsx，`?e2e=1` 才装桥）。Electron 恒 null（适配器不接注入）。
   */
  readonly saveFault: SaveFaultStore | null
  /**
   * 关窗确认端口（M1-152）：Electron 走 `HostApi.close` 的 IPC 握手；浏览器腿
   * （含单文件预览包）恒 `available:false`——没有 main 就没有 close 事件。
   * e2e 的 L2 不靠这条端口：测试桥 `closeConfirm.open` 直接拉起弹窗。
   */
  readonly closeConfirm: CloseConfirmPort
}

function createBrowserServices(
  showMessage: (message: string) => void,
  exportHtml: HtmlExporter | null = null,
): RendererServices {
  // M1-5：虚拟工作区表 + 浏览器搜索服务一次装配；表同时喂文件树 overlay
  // （workspace）与搜索引擎（快照），两路同源不会漂。
  const virtual = createVirtualWorkspaceStore()
  const search = createBrowserSearchService(virtual)
  // M1-21：保存失败注入 store 建一次；take() 接进适配器入口（saveFile/saveFileAs
  // 先问），桥面组由 App 经 installTestBridge 暴露（形态照 M1-5 search 先例）
  const saveFault = createSaveFaultStore()
  // M1-144：`readText` 的数据源就是上面那张虚拟表（与喂文件树、搜索的是同一个 store），
  // 不许再建第二张表；不接这张表则浏览器腿没有按路径读盘能力（早退链原样）。
  const base = createBrowserFileService({
    saveFault: () => saveFault.take(),
    virtualWorkspace: virtual,
  })
  return {
    runtime: 'browser',
    fileService: { ...base, search: (options) => search.run(options) },
    rendererHost: createRendererHost('browser', { showMessage }),
    workspace: createBrowserWorkspaceService({ virtual }),
    assets: createBrowserAssetRoots(),
    exportHtml,
    // 浏览器没有 printToPDF：导出 PDF 不暴露（M1-4，票面口径）
    exportPdf: null,
    search,
    saveFault,
    // 浏览器腿没有 main：关窗握手不存在（弹窗仍可经测试桥拉起）
    closeConfirm: UNAVAILABLE_CLOSE_CONFIRM,
  }
}

/**
 * M1-68：两条浏览器腿（dev server/e2e 的 DEV 腿、文件桥缺失降级腿）共用的导出装配。
 * 收敛到这一处后，`createDiagram` 与 Electron 腿（下方 hasNativeFiles 分支）引用的是
 * **同一个** `createExportDiagram`——不许两条腿各写一份；装配层断言见
 * services-assembly.test.ts，缺注（false/undefined）或与 Electron 腿不同源即红
 * （M1-5 式单腿装配漂移防线）。
 * M1-70：`createAssetLoader` 同样两腿都注——与 Electron 腿共用 export-assets.ts 同一套
 * fetch/MIME/base64 机器，只换 URL 解析（Electron 相对文档路径走 `md-asset://`；
 * 浏览器相对 dev server 根走 `window.location`），工厂引用按腿分岔、机器同源，
 * 断言钉在 services-assembly.test.ts（loader 非 null＋同机器＋Electron 相对仍走原协议）。
 */
function createBrowserExportHtml(): HtmlExporter {
  return createHtmlExporter({
    sink: createDownloadExportSink(),
    createAssetLoader: createBrowserAssetLoader,
    createDiagram: createExportDiagram,
  })
}

/**
 * `createServices` 的可注入依赖（仅单测用；产品路径不传）。
 * `tauri`：Tauri 腿的 invoke/listen 假件；注入时同时替换 `readHostBridge()` 的 Tauri 最小桥，
 * 保证组合根与 App/main 走同一套假件。
 */
export interface CreateServicesDeps {
  readonly tauri?: TauriFileServiceDeps
}

/**
 * Tauri 2 腿（R1-9 / R1-2，M1 最小面）：
 * - 文件能力走 `createTauriFileService`（`host_files_open` / `host_files_save` /
 *   `host_files_read` 等），`readHostBridge()` 在 Tauri 下返回最小桥（files + describe）；
 * - 其余能力按「未接」诚实降级：工作区/图片白名单用浏览器实现（无 md-asset 协议、
 *   无文件夹选择器）；全局搜索 null（入口不出现）；设置/日志/大纲（Web Worker 腿）/
 *   菜单/剪贴板走各自无桥分支；
 * - 导出 HTML（R3-7）：`createHostExportSink(files)` 走 `host_files_save_html`（Rust 原生另存为
 *   对话框 + 原子写，取消 → `null` → App 显示「已取消导出」不报红）；渲染仍在渲染层 TS
 *   `@md-studio/export`（ADR-0004 A）；资产/图块装配同 Electron 腿（`createHostAssetLoader`+
 *   `createExportDiagram`；本地相对图 `md-asset://` 协议注册待后续）；
 * - 导出 PDF（R7-1 2.0.8，R1-4 A 路线）：隐藏 iframe 打印版 HTML → window.print 系统
 *   打印对话框（可直接打印，或选 PDF 打印机另存；Tauri 无 Electron printToPDF 等价 API）；
 * - 关窗确认不可用（未接 `host://close/prompt`；`hasNativeFiles()` 在 Tauri 为 false，
 *   App 的 beforeunload 兜底仍在，不丢未保存内容）。
 */
function createTauriServices(
  showMessage: (message: string) => void,
  tauriDeps?: TauriFileServiceDeps,
): RendererServices {
  // 注入 deps 时刷新 Tauri 桥单例；产品路径（undefined）沿用 main.tsx 已建好的默认桥。
  const bridge = getTauriHostBridge(tauriDeps)
  const files = bridge.files
  // R4-1b：附件桥（剪贴板取图兜底走 host_attachment_read_clipboard_image；写盘仍走 FileService.saveAttachment）
  const attachment = bridge.attachment
  // R4-2b：全局搜索（桥在场即挂；Tauri 后台线程；空 root/无工作区时服务本地 done 0，面板照常出现空态）
  const search = bridge.search ? createTauriSearchService(bridge.search) : null
  // R4-1c：右键菜单能力组（6 条 host_menu_*；Tauri 自绘/原生实现待 Rust，桥先接）
  const menu = bridge.contextMenu
  // R4-1c：关窗确认端口（host://close/prompt + host_close_answer；Rust 未落时端口可用但不会来 prompt，
  // App 的 beforeunload 兜底仍由 hasNativeFiles()=false 保留——不双确认）
  const close = bridge.close
  return {
    runtime: 'tauri',
    fileService: createTauriFileService(tauriDeps),
    // R3-7：Tauri 导出 HTML 切原生另存为（host_files_save_html）；取消 → null → cancelled
    exportHtml: files
      ? createHtmlExporter({
          sink: createHostExportSink(files),
          // R4-8：Tauri 本地图 URL 归一（Windows → http://md-asset.localhost/...；mac 保持 md-asset://）
          createAssetLoader: (docPath) =>
            createHostAssetLoader(docPath, undefined, toTauriAssetUrl),
          createDiagram: createExportDiagram,
        })
      : createBrowserExportHtml(),
    // R7-1 2.0.8（R1-4 打印/PDF，A 路线）：Tauri 没有 Electron printToPDF 等价 API；
    // 走隐藏 iframe 打印版 HTML → window.print() 系统打印对话框（可直接打印，或选
    // Microsoft Print to PDF / 存储为 PDF 另存）。纯渲染层、零新依赖/零新命令。
    exportPdf: createPdfExporter({
      sink: createPrintPdfSink(),
      createAssetLoader: (docPath) =>
        createHostAssetLoader(docPath, undefined, toTauriAssetUrl),
      createDiagram: createExportDiagram,
    }),
    rendererHost: createRendererHost('tauri', {
      showMessage,
      // R4-8：Tauri 本地图 URL 归一（Windows WebView2 → http://md-asset.localhost/...；mac 保持 md-asset://）
      toAssetUrl: toTauriAssetUrl,
      // R4-1b：剪贴板取图兜底（Rust 平台未接时 Err → 桥静默 null；App 按普通粘贴继续）
      ...(attachment
        ? { readClipboardImage: (): Promise<ClipboardImage | null> => attachment.readClipboardImage() }
        : {}),
      // R4-1c：外链走 host_open_external（白名单 http/https/mailto；Rust 未注册时按真错误走）
      ...(files ? { openExternal: (url: string): Promise<void> => files.openExternal(url) } : {}),
      // R4-1c：右键菜单 6 条能力（host_menu_*；Tauri 下 menuHost 装配条件见 App.tsx，本次不改 App 行为面）
      ...(menu
        ? {
            popupMenu: (items: readonly HostMenuSpec[]) => menu.popup(items),
            copyText: (text: string) => menu.copyText(text),
            openPath: (path: string) => menu.openPath(path),
            showItemInFolder: (path: string) => menu.showItemInFolder(path),
            copyImageToClipboard: (path: string) => menu.copyImageToClipboard(path),
            writeClipboardHtml: (html: string, text: string) =>
              menu.writeClipboardHtml(html, text),
          }
        : {}),
    }),
    // R4-1b2：Tauri 腿工作区从浏览器实现切到 host workspace（9 命令；root 可用 → 搜索 root 非空）
    workspace: bridge.workspace
      ? (createElectronWorkspaceService(bridge) ?? createBrowserWorkspaceService())
      : createBrowserWorkspaceService(),
    // R4-1b：Tauri 腿白名单同步走宿主 host_assets_sync（空/缺省路径过滤同 Electron 适配器；md-asset 协议归 R4-2）
    assets: createElectronAssetRoots(bridge),
    // R4-2b：Tauri 搜索服务（global-search 入口出现；browser 腿仍 createBrowserSearchService）
    search,
    saveFault: null,
    // R4-1c：close 桥在就接真端口（host://close/prompt → App 自绘框 → host_close_answer）
    closeConfirm: close ? createHostCloseConfirmPort(close) : UNAVAILABLE_CLOSE_CONFIRM,
  }
}

export function createServices(
  showMessage: (message: string) => void,
  deps: CreateServicesDeps = {},
): RendererServices {
  // 预览包在构建时把 __MD_STUDIO_PREVIEW__ 编译为 true，
  // Electron 分支连同 electron-file-service 会被整体 DCE 掉。
  if (__MD_STUDIO_PREVIEW__) {
    // dev server（e2e、本地调预览页）不是交付产物：导出走浏览器下载降级，
    // @md-studio/export 只在点导出时才动态加载，不落进任何包。
    // 真产物必须是 null：singlefile 会把 dynamic import 一起内联，实测 shiki 4 处命中、
    // 产物涨到 15.3 MB，直接撞 W0-9 门禁（数字记在 M0-28 Notes）。
    return import.meta.env.DEV
      ? createBrowserServices(showMessage, createBrowserExportHtml())
      : createBrowserServices(showMessage)
  }

  // R1-9：Tauri 腿优先于 Electron 的 `hasNativeFiles()`（Tauri 下 `window.host` 不存在，
  // 但 `__TAURI_INTERNALS__` 在场；两者同时在场的混合场景按 Tauri 走）。
  if (hasTauriHost()) {
    return createTauriServices(showMessage, deps.tauri)
  }

  if (hasNativeFiles()) {
    const bridge = readHostBridge()
    const files = bridge?.files
    const menu = bridge?.contextMenu
    // 附件桥（M1-82）：主进程通道在才挂取图兜底；写盘走 FileService.saveAttachment
    const attachment = bridge?.attachment
    // 全局搜索（M1-5）：主进程通道在才建（worker 懒起）；缺了入口不出现。
    const search = bridge?.search ? createElectronSearchService(bridge.search) : null
    return {
      runtime: 'electron',
      fileService: createElectronFileService(),
      exportHtml: files
        ? createHtmlExporter({
            sink: createHostExportSink(files),
            // M1-52：本地相对图走 md-asset:// 读文件、远程图读一次内联；图块走真 Mermaid。
            // 失败面可见：读取/渲染失败由 walk.ts 记 warning，状态栏显示，不许静默缺图。
            createAssetLoader: createHostAssetLoader,
            createDiagram: createExportDiagram,
          })
        : null,
      // 导出 PDF（M1-4）：主进程通道在才建；浏览器分支到不了这里
      exportPdf: files
        ? createPdfExporter({
            files,
            // M1-52：PDF 与 HTML 同一份装配，不许一条腿缺图缺图表
            createAssetLoader: createHostAssetLoader,
            createDiagram: createExportDiagram,
          })
        : null,
      rendererHost: createRendererHost('electron', {
        showMessage,
        // Electron 没有「相对根 URL」：docPath 是 Windows 绝对路径，走 md-asset:// 协议
        toAssetUrl: resolveLocalAssetUrl,
        // M1-82 剪贴板取图兜底：主进程通道在才挂（浏览器腿没有这条通道）
        ...(attachment
          ? { readClipboardImage: (): Promise<ClipboardImage | null> => attachment.readClipboardImage() }
          : {}),
        // M1-1 右键菜单桥：主进程通道在才挂（字段缺失 = RendererHost 上 `?` 可缺语义）
        ...(menu
          ? {
              popupMenu: (items: readonly HostMenuSpec[]) => menu.popup(items),
              copyText: (text: string) => menu.copyText(text),
              openPath: (path: string) => menu.openPath(path),
              showItemInFolder: (path: string) => menu.showItemInFolder(path),
              copyImageToClipboard: (path: string) => menu.copyImageToClipboard(path),
              writeClipboardHtml: (html: string, text: string) =>
                menu.writeClipboardHtml(html, text),
            }
          : {}),
      }),
      workspace: createElectronWorkspaceService() ?? createBrowserWorkspaceService(),
      assets: createElectronAssetRoots(),
      search,
      // M1-21：保存失败注入只进浏览器 runtime 装配；Electron 适配器不加
      saveFault: null,
      // M1-152：close 通道在才接（preload 缺桥时降级成不可用，不崩）
      closeConfirm: bridge?.close
        ? createHostCloseConfirmPort(bridge.close)
        : UNAVAILABLE_CLOSE_CONFIRM,
    }
  }

  // Electron shell 但文件桥还没接（W0-5 之前）/ 浏览器预览（dev、e2e）：
  // 降级到浏览器实现而不是崩；导出退化成下载（浏览器没有另存为对话框）
  return createBrowserServices(showMessage, createBrowserExportHtml())
}
