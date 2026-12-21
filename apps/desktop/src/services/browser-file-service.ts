import { planAttachment, planNamedAttachment } from '@md-studio/host'
import type {
  AttachmentWriteInput,
  AttachmentWriteResult,
  FileContent,
  FileService,
  OpenFile,
  SaveResult,
} from '@md-studio/host'
import {
  DOCUMENT_OPEN_ACCEPT,
  DOCUMENT_OPEN_PICKER_TYPES,
} from '../shared/documents'
import { normalizeVirtualPath, type VirtualWorkspaceStore } from './virtual-workspace'

/**
 * 浏览器适配器（ADR-0006）。
 *
 * 能力降级链：
 * - 打开：`showOpenFilePicker`（安全上下文）→ `<input type=file>`（`file://` 下也能用）；
 * - 保存：`FileSystemFileHandle.createWritable` → `showSaveFilePicker` → 触发下载。
 *
 * 这里只碰 DOM，不 import electron / node:*；所有 DOM 触点都可通过 deps 注入，方便在 Node 下单测。
 */

/** File System Access API 的最小结构类型（lib.dom 尚未收录）。 */
export interface FileHandleLike {
  readonly name: string
  getFile?(): Promise<FileLike>
  createWritable?(): Promise<WritableLike>
}

export interface FileLike {
  readonly name: string
  text(): Promise<string>
}

export interface WritableLike {
  write(data: string): Promise<void>
  close(): Promise<void>
}

export interface PickerType {
  readonly description: string
  readonly accept: Readonly<Record<string, readonly string[]>>
}

export interface OpenPickerOptions {
  readonly multiple?: boolean
  readonly types?: readonly PickerType[]
}

export interface SavePickerOptions {
  readonly suggestedName?: string
  readonly types?: readonly PickerType[]
}

export type OpenPicker = (options: OpenPickerOptions) => Promise<readonly FileHandleLike[]>
export type SavePicker = (options: SavePickerOptions) => Promise<FileHandleLike>

/** `<input type=file>` 的最小结构；测试注入假实现，避免依赖 jsdom。 */
export interface FileInputLike {
  files: ArrayLike<FileLike> | null
  click(): void
  addEventListener(type: 'change' | 'cancel', listener: () => void): void
  removeEventListener(type: 'change' | 'cancel', listener: () => void): void
  remove?(): void
}

export interface BrowserFileServiceDeps {
  readonly picker?: { readonly open?: OpenPicker; readonly save?: SavePicker }
  readonly createFileInput?: () => FileInputLike
  /** 兜底保存：生成下载。测试注入以断言文件名与内容。 */
  readonly download?: (name: string, text: string) => void
  /** 打开文件时读 `FileLike` 内容（纯字节读取，不是按路径读盘）。 */
  readonly readText?: (file: FileLike) => Promise<string>
  /**
   * M1-144：按路径读盘的可用面（浏览器腿＝虚拟工作区表）。**注入即暴露**
   * `fileService.readText(path)`；不注入则该能力缺省（`App.reloadActive` 的
   * `if (!readText) return` 早退语义原样，Electron 分支不走这个适配器）。
   * 键归一口径由 `virtual-workspace.ts` 的 `normalizeVirtualPath` 单点定义，这里不另造。
   */
  readonly virtualWorkspace?: Pick<VirtualWorkspaceStore, 'read'>
  /** 是否具备瞬时用户激活（保存选择器必需）；不注入时自动探测。 */
  readonly hasUserActivation?: () => boolean
  /**
   * M1-21 保存失败注入（票面「接口裁定」节）：`saveFile`/`saveFileAs` 入口先问，
   * 非 null 即以该错误原物 reject——不触真实写盘/下载，无半写状态；不注入零行为
   * 变化。组合根浏览器分支接 `save-fault.ts` 的 store；Electron 适配器不加。
   */
  readonly saveFault?: () => Error | null
  /**
   * M1-82 附件落盘的虚拟盘（浏览器腿）：默认进程内 Set——同一实例内「同秒重名
   * 递增」照真盘语义走；测试可注入以断言「第二次粘贴拿到 -2」。
   */
  readonly virtualAssets?: Set<string>
  /** 当前时刻注入（测试钉文件名）；不注入取 `Date.now()`。 */
  readonly now?: () => number
}

export const MARKDOWN_TYPES: readonly PickerType[] = DOCUMENT_OPEN_PICKER_TYPES

interface ShowFilePickerWindow {
  showOpenFilePicker?: OpenPicker
  showSaveFilePicker?: SavePicker
}

function detectPickers(): BrowserFileServiceDeps['picker'] {
  if (typeof window === 'undefined') return undefined
  const scope = window as unknown as ShowFilePickerWindow
  const open = scope.showOpenFilePicker?.bind(window)
  const save = scope.showSaveFilePicker?.bind(window)
  if (!open && !save) return undefined
  return { open, save }
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'AbortError'
  )
}

/**
 * `showSaveFilePicker` 受「瞬时用户激活」约束：没有激活时调用直接抛 SecurityError。
 * 菜单、Ctrl+S 之后隔了一拍、脚本触发保存都属于这种情况，先判一下再决定要不要走 picker。
 */
function hasUserActivation(): boolean {
  if (typeof navigator === 'undefined') return false
  const activation = (navigator as Navigator & { userActivation?: { isActive?: boolean } })
    .userActivation
  return activation?.isActive === true
}

function createDomFileInput(): FileInputLike {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = DOCUMENT_OPEN_ACCEPT
  input.style.position = 'fixed'
  input.style.left = '-9999px'
  document.body.append(input)
  return input
}

/** 触发下载；`mime` 只有导出 HTML（M0-28）会传非默认值。 */
export function triggerDownload(
  name: string,
  text: string,
  mime = 'text/markdown;charset=utf-8',
): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  // 给浏览器一点时间发起下载再回收
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 1000)
}

export function createBrowserFileService(deps: BrowserFileServiceDeps = {}): FileService {
  const pickers = deps.picker ?? detectPickers()
  // 注入的 picker（测试）默认当作用户激活过；自动探测到的才真去问浏览器
  const hasActivation =
    deps.hasUserActivation ?? (deps.picker === undefined ? hasUserActivation : () => true)
  const readFileText = deps.readText ?? ((file: FileLike): Promise<string> => file.text())
  const download = deps.download ?? triggerDownload

  async function readHandle(handle: FileHandleLike): Promise<string> {
    if (!handle.getFile) throw new Error(`无法读取文件：${handle.name}`)
    const file = await handle.getFile()
    return readFileText(file)
  }

  async function openViaPicker(open: OpenPicker): Promise<OpenFile | null> {
    let handles: readonly FileHandleLike[]
    try {
      handles = await open({ multiple: false, types: MARKDOWN_TYPES })
    } catch (error) {
      if (isAbortError(error)) return null
      throw error
    }
    const handle = handles[0]
    if (!handle) return null
    const text = await readHandle(handle)
    return { name: handle.name, text, handle }
  }

  function openViaInput(): Promise<OpenFile | null> {
    const createInput = deps.createFileInput ?? createDomFileInput
    return new Promise((resolve, reject) => {
      const input = createInput()
      let settled = false

      const cleanup = (): void => {
        settled = true
        input.removeEventListener('change', onChange)
        input.removeEventListener('cancel', onCancel)
        input.remove?.()
      }

      const onChange = (): void => {
        if (settled) return
        const file = input.files?.[0]
        if (!file) {
          cleanup()
          resolve(null)
          return
        }
        readFileText(file).then(
          (text) => {
            cleanup()
            resolve({ name: file.name, text })
          },
          (error: unknown) => {
            cleanup()
            reject(error)
          },
        )
      }

      const onCancel = (): void => {
        if (settled) return
        cleanup()
        resolve(null)
      }

      input.addEventListener('change', onChange)
      input.addEventListener('cancel', onCancel)
      input.click()
      // 真 DOM 的 input 在 createDomFileInput 里已经点过；注入实现由 click() 负责触发
    })
  }

  async function saveViaHandle(
    handle: FileHandleLike,
    text: string,
    name: string,
  ): Promise<SaveResult> {
    if (!handle.createWritable) throw new Error(`无法写入文件：${name}`)
    const writable = await handle.createWritable()
    await writable.write(text)
    await writable.close()
    return { mode: 'handle', name }
  }

  /** 浏览器腿的虚拟附件盘：只记「这个名字被占了」，不写真盘（没有目录权限）。 */
  const virtualAssets = deps.virtualAssets ?? new Set<string>()

  return {
    /**
     * M1-144：按路径读文本（浏览器腿没有真盘，数据源＝虚拟工作区表）。
     *
     * 键口径：入参过 `normalizeVirtualPath` 后查表，表项侧由 `store.read` 同样归一——
     * 所以 `pathHint` 是 `docs/a.md`、`./docs/a.md` 还是 `C:\qa\docs\a.md`，都是同一个键。
     * 查不到 **reject**，不返回空串：`App.reloadActive`／`probeExternalChange` 的 catch
     * 把它转成 `disk-missing`（保存走另存为），与 Electron 腿读不到真盘同语义。
     *
     * `mtimeMs` 缺省（契约 `FileContent.mtimeMs?` 可缺）：虚拟表没有文件系统 mtime，
     * 也不按注入时刻编一个——伪造的基线会让 `disk-synced` 与保存冲突比对拿虚构值对账，
     * 而「宿主给不出 mtime 时缺省」正是契约已允许的语义（Electron 腿同款降级）。
     *
     * 不注入 `virtualWorkspace` 时整个能力缺省（不暴露 `readText`），早退链原样。
     */
    ...(deps.virtualWorkspace
      ? {
          async readText(path: string): Promise<FileContent> {
            const open = await (deps.virtualWorkspace?.read(path) ?? null)
            if (!open) {
              throw new Error(`虚拟工作区里没有这个文件：${normalizeVirtualPath(path)}`)
            }
            return { text: open.text }
          },
        }
      : {}),
    /**
     * M1-82 浏览器腿：**不写任何真盘**，但按与 Electron 腿同一套规则单源
     * （`planAttachment`）产出虚拟目标，让「粘贴 → saveAttachment → 插入相对路径」
     * 整条链路在 dev/e2e 里可测。返回值形状与 Electron 腿一致（`written`），
     * 差别只有「文件没真的存在」——这条差异在票面写明，真落盘归真机腿。
     */
    async saveAttachment(input: AttachmentWriteInput): Promise<AttachmentWriteResult> {
      if (!(input.bytes instanceof Uint8Array) || input.bytes.byteLength === 0) {
        // 文案不点「剪贴板」：M1-83 拖拽腿的字节兜底也走这条守卫
        return { kind: 'failed', reason: '图片是空的，没有可写入的内容' }
      }
      const existsInAssets = (absolutePath: string): boolean => virtualAssets.has(absolutePath)
      const fileName = typeof input.fileName === 'string' ? input.fileName.trim() : ''
      // M1-84：带原文件名的非图片附件腿走「保留原名 + 重名递增」，与 Electron 腿同一个
      // 策略函数（`planNamedAttachment`），浏览器腿只把结果记进虚拟盘，不落真盘。
      const target =
        fileName === ''
          ? planAttachment({
              docPath: input.docPath,
              mime: input.mime,
              // M1-83：拖拽腿按文件名给显式扩展名，浏览器兜底与 Electron 腿同一条规则
              extension: input.extension,
              now: new Date(input.nowMs ?? deps.now?.() ?? Date.now()),
              exists: existsInAssets,
            })
          : planNamedAttachment({ docPath: input.docPath, fileName, exists: existsInAssets })
      if (target === null) {
        // 与 Electron 腿同口径：非绝对路径/未保存 → unsaved；其余是命名试满
        if (input.docPath === null || input.docPath.trim() === '') return { kind: 'unsaved' }
        if (fileName !== '') {
          if (/[\\/]/.test(fileName) || fileName === '.' || fileName === '..') {
            return { kind: 'failed', reason: `文件名不可用，没法落盘：${fileName}` }
          }
          return {
            kind: 'failed',
            reason: `同一目录里同名附件太多，没能找到可用文件名：${fileName}`,
          }
        }
        return { kind: 'failed', reason: '同一秒内同名附件太多，没能找到可用文件名；请稍后重试' }
      }
      virtualAssets.add(target.absolutePath)
      return {
        kind: 'written',
        path: target.absolutePath,
        src: target.relativeSrc,
        byteLength: input.bytes.byteLength,
      }
    },

    async openFile(): Promise<OpenFile | null> {
      const open = pickers?.open
      if (open) return openViaPicker(open)
      return openViaInput()
    },

    async saveFile(file: OpenFile, text: string): Promise<SaveResult> {
      // M1-21：入口先问失败注入；非 null 即原物 reject，不触真实写盘/下载
      const fault = deps.saveFault?.()
      if (fault) throw fault
      const handle = file.handle as FileHandleLike | undefined
      // 有句柄就必须写回；写不了要如实报错，不能偷偷改成下载
      if (handle) return saveViaHandle(handle, text, handle.name)
      // 没有句柄（拖拽 / input 打开）时没有写回目标：降级为下载，不假装写回
      download(file.name, text)
      return { mode: 'download', name: file.name }
    },

    async saveFileAs(text: string, suggestedName: string): Promise<SaveResult | null> {
      // M1-21：入口先问失败注入；非 null 即原物 reject，不触 picker/下载
      const fault = deps.saveFault?.()
      if (fault) throw fault
      const save = pickers?.save
      // 自动探测到的 picker 需要用户激活；没有激活就别调，否则抛 SecurityError，
      // 直接把「保存」变成失败。降级成下载是这条链路上唯一诚实的退路。
      if (!save || !hasActivation()) {
        download(suggestedName, text)
        return { mode: 'download', name: suggestedName }
      }

      let handle: FileHandleLike
      try {
        handle = await save({ suggestedName, types: MARKDOWN_TYPES })
      } catch (error) {
        if (isAbortError(error)) return null
        throw error
      }
      return saveViaHandle(handle, text, handle.name)
    },
  }
}
