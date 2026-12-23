import type {
  AttachmentImportInput,
  AttachmentWriteInput,
  AttachmentWriteResult,
  FileContent,
  FileService,
  FileWatchEvent,
  FileWatchTargets,
  OpenFile,
  SaveResult,
} from '@md-studio/host'
import type { HostApi } from '../shared/api'
import { hasTauriHost } from './tauri-file-service'
import { getTauriHostBridge } from './tauri-host-bridge'

/**
 * Electron 适配器（ADR-0006）：渲染层只拿 typed IPC 的窄接口，拿不到 ipcRenderer。
 *
 * 文件桥在 main 进程实现（dialog + fs + 原子替换，见 `main/file-bridge.ts`）；
 * 浏览器预览包里 `window.host` 不存在，组合根整体降级到浏览器适配器。
 */

type WindowWithBridge = Window & { readonly host?: HostApi }

/**
 * 读宿主桥（R1-9 起三腿）：
 * 1. Tauri：`window.__TAURI_INTERNALS__` 在场时返回最小 Tauri 桥（`tauri-host-bridge.ts`，
 *    只实现 `files` + `describe`；其余分组 undefined → 各调用点走既有「无桥」降级）。
 *    优先级与 `createServices` 一致：Tauri 先于 Electron（两者正常不会同时在场）；
 * 2. Electron：preload 注入的 `window.host`（保持既有行为不变）；
 * 3. 浏览器：undefined。
 */
export function readHostBridge(): HostApi | undefined {
  if (typeof window === 'undefined') return undefined
  if (hasTauriHost()) return getTauriHostBridge()
  return (window as WindowWithBridge).host
}

/**
 * 是否具备「原生文件/关窗」桥（W0-5 的 `window.host.files` 或 Tauri 的 close 桥）。
 *
 * R4-1b2（Rust R4-1c 已落 `802a995`：`host://close/prompt` + `host_close_answer`）：
 * Tauri 下 `readHostBridge()?.close` 在场即视为原生桥在场——`App.tsx` 的
 * `installCloseGuard({ native: hasNativeFiles() })` 据此撤掉 beforeunload 兜底，
 * 由 Rust `CloseRequested` 状态机 → `host://close/prompt` → 自绘框 → `host_close_answer`
 * 单一路径确认（不双确认）。Electron 仍只认 `window.host.files`；浏览器腿 false。
 */
export function hasNativeFiles(): boolean {
  if (typeof window === 'undefined') return false
  if ((window as WindowWithBridge).host?.files) return true
  if (!hasTauriHost()) return false
  return readHostBridge()?.close !== undefined
}

/**
 * Electron 的 IPC 失败会把异常包成 `Error invoking remote method 'x': Error: ...`，
 * 直接显示给用户是噪音；这里剥掉包装，只留宿主自己的中文 message。
 */
export function describeHostError(error: unknown): Error {
  if (!(error instanceof Error)) return new Error(String(error))
  const stripped = error.message.replace(
    /^Error invoking remote method '[^']*':\s*(?:[A-Za-z]*Error:\s*)?/,
    '',
  )
  return stripped === error.message ? error : new Error(stripped)
}

export function createElectronFileService(
  bridge: HostApi | undefined = readHostBridge(),
): FileService {
  const files = bridge?.files
  if (!files) {
    throw new Error('Electron 文件桥未就绪：组合根应降级到浏览器适配器')
  }

  /** 统一包一层：把 Electron 的 IPC 包装错误还原成宿主错误。 */
  async function call<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation()
    } catch (error) {
      throw describeHostError(error)
    }
  }

  return {
    async openFile(defaultDir?: string): Promise<OpenFile | null> {
      const opened = await call(() => files.open(defaultDir))
      if (!opened) return null
      // mtime 基线一并透传（M1-7）：打开即建档，保存时才有比对依据
      return {
        name: opened.name,
        pathHint: opened.path,
        text: opened.text,
        mtimeMs: opened.mtimeMs,
      }
    },

    async saveFile(file: OpenFile, text: string): Promise<SaveResult> {
      // 有路径就是原地原子写回；没有路径时 main 会弹「另存为」
      // mtime 基线随保存下传（M1-7）：磁盘被外部改过 → main 拦下返回 conflict
      const outcome = await call(() =>
        files.save({
          path: file.pathHint,
          suggestedName: file.name,
          text,
          expectedMtimeMs: file.mtimeMs,
        }),
      )
      if (outcome.kind === 'conflict') return { mode: 'conflict', diskMtimeMs: outcome.diskMtimeMs }
      if (outcome.kind === 'canceled') throw new Error('保存已取消')
      return {
        mode: 'handle',
        name: outcome.file.name,
        pathHint: outcome.file.path,
        mtimeMs: outcome.file.mtimeMs,
      }
    },

    async saveFileAs(text: string, suggestedName: string): Promise<SaveResult | null> {
      // 另存为不带 mtime 基线：目标是新路径，不存在被外部抢先改的问题
      const outcome = await call(() => files.save({ suggestedName, text }))
      if (outcome.kind === 'canceled') return null
      if (outcome.kind === 'conflict') {
        // 不可达：另存为没有比对基线；防御性收窄，类型上仍要处理
        throw new Error('另存为不应出现冲突结果')
      }
      return {
        mode: 'handle',
        name: outcome.file.name,
        pathHint: outcome.file.path,
        mtimeMs: outcome.file.mtimeMs,
      }
    },

    async readText(path: string): Promise<FileContent> {
      const file = await call(() => files.readText(path))
      return { text: file.text, mtimeMs: file.mtimeMs }
    },

    async saveAttachment(input: AttachmentWriteInput): Promise<AttachmentWriteResult> {
      // 桥缺失（预览包/降级装配）不装作写成功：给可展示原因，让调用方走失败提示
      const attachment = bridge?.attachment
      if (!attachment) return { kind: 'failed', reason: '当前运行时不支持图片落盘' }
      // main 侧保证终态 resolve（写失败也给 reason），这里只剥 IPC 包装错误
      return call(() => attachment.save(input))
    },

    /**
     * M1-83 拖入图片文件：主进程复制（`copyFile`，原文件留在原地）。桥缺失时同样
     * 不装作成功——渲染层据此走失败提示，不会插入指向不存在文件的语法。
     */
    async importAttachment(input: AttachmentImportInput): Promise<AttachmentWriteResult> {
      const attachment = bridge?.attachment
      if (!attachment) return { kind: 'failed', reason: '当前运行时不支持把图片文件复制到本地' }
      return call(() => attachment.importFromPath(input))
    },

    /**
     * 拖入文件 → 盘上真实路径（M1-83）：唯一实现在 preload 的
     * `webUtils.getPathForFile`（Electron 45 下 `File.path` 已废）。拿不到返回
     * 空串，调用方据此退回「读字节走 saveAttachment」。
     */
    pathForFile(file: unknown): string {
      const attachment = bridge?.attachment
      if (!attachment) return ''
      try {
        return attachment.pathForFile(file as File)
      } catch {
        return ''
      }
    },

    // M1-7 监听组：main 侧自写忽略已过滤，渲染层收到即「不是自己写的」。
    // watch 桥极端缺失（preload 未就绪）时订阅即报降级，不装作在监听。
    watchDocs(targets: FileWatchTargets): void {
      bridge?.watch?.sync(targets)
    },

    onWatchEvent(listener: (event: FileWatchEvent) => void): () => void {
      const watch = bridge?.watch
      if (!watch) return () => undefined
      return watch.onExternalChange(listener)
    },

    onWatchDegraded(listener: (reason: string) => void): () => void {
      const watch = bridge?.watch
      if (!watch) {
        listener('监听桥未就绪')
        return () => undefined
      }
      return watch.onDegraded(listener)
    },
  }
}
