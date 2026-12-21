/**
 * 附件落盘规则单源（M1-82／F1，M1-83／F2、M1-84／F10 共用）。
 *
 * Chief 批复令（北京 2026-11-17 17:35／UTC 09:35）定稿的规则，三票只消费不另写：
 * - 附件目录：文档同目录 `assets/`；
 * - 命名：`image-YYYYMMDD-HHmmss-n.<ext>`，`n` 从 1 起、落盘前存在性检查递增、绝不覆盖；
 * - 扩展名：按 MIME 落 png／jpeg／webp／gif，判不出一律 `.png`；
 * - 未落盘文档：不落游离文件、不插入内容，给「请先保存文档」提示；
 * - 写侧产出的相对路径必须与读侧 `resolveLocalAssetUrl` 互逆（POSIX 斜杠 `assets/xxx.png`）。
 *
 * 本模块是**纯函数**：不碰 fs、不 import electron/node，存在性检查由调用方注入
 * （`exists` 回调），因此能在 Linux 容器里直接单测；真正的写盘在
 * `apps/desktop/src/main` 的 Electron 腿（票面硬要求 a：写入必须在 host 侧）。
 */

import type { AttachmentExtension } from './contracts'
import { dirName, isWindowsAbsolutePath, joinWindows } from './windows-path'

/** 附件目录名（文档同目录下）。 */
export const ATTACHMENT_DIR_NAME = 'assets'

/**
 * 认得的图片扩展名集合（按 MIME 映射；判不出一律 png，见票面定稿）。
 *
 * 类型本体住在 `contracts.ts`：那份文件必须零依赖（连 `import type` 也算边），
 * 所以类型只能放它那儿，这里 import 进来再转出，保证 `@md-studio/host` 出口不变。
 */
export type { AttachmentExtension }

/** 兜底扩展名（Chief 定稿：「判不出类型一律 `.png`」）。 */
export const DEFAULT_ATTACHMENT_EXTENSION: AttachmentExtension = 'png'

/**
 * 剪贴板 MIME → 扩展名。
 *
 * 只认票面点名的四类；`image/svg+xml` 等其它图片类型**也落 png**——剪贴板里的
 * SVG 无法按 PNG 字节写出，所以更准确的说法是：调用方拿到的字节必须已经是
 * 位图；类型判不出时按 png 命名是「宁可名字不准也不错链接」的既定口径（票面原文）。
 */
export function attachmentExtensionFromMime(mime: string | null | undefined): AttachmentExtension {
  if (typeof mime !== 'string') return DEFAULT_ATTACHMENT_EXTENSION
  const normalized = mime.trim().toLowerCase()
  if (normalized === 'image/png') return 'png'
  if (normalized === 'image/jpeg' || normalized === 'image/jpg') return 'jpg'
  if (normalized === 'image/webp') return 'webp'
  if (normalized === 'image/gif') return 'gif'
  return DEFAULT_ATTACHMENT_EXTENSION
}

/** 认得的图片后缀 → 扩展名（拖拽腿的唯一类型线索是盘上文件名，没有可信 MIME）。 */
const EXTENSION_BY_FILE_SUFFIX: Readonly<Record<string, AttachmentExtension>> = {
  png: 'png',
  jpg: 'jpg',
  jpeg: 'jpg',
  webp: 'webp',
  gif: 'gif',
}

/**
 * 文件名 → 扩展名（M1-83 拖拽腿）。**认不出返回 null**，不套兜底 `.png`——
 * 粘贴是「字节已在手里、类型判不出按 png 命名」，拖拽是「拿到的只是一个路径」，
 * 猜错扩展名等于把 .exe 改名成 .png 复制进文档目录，必须由调用方拒绝。
 */
export function attachmentExtensionFromFileName(
  fileName: string | null | undefined,
): AttachmentExtension | null {
  if (typeof fileName !== 'string') return null
  const trimmed = fileName.trim()
  if (trimmed === '') return null
  const dot = trimmed.lastIndexOf('.')
  if (dot < 0 || dot === trimmed.length - 1) return null
  const suffix = trimmed.slice(dot + 1).toLowerCase()
  return EXTENSION_BY_FILE_SUFFIX[suffix] ?? null
}

/**
 * 这个名字是不是可拖入的图片附件（渲染层分流 drag/drop 用）。
 *
 * 与 `attachmentExtensionFromFileName` 同源，不在 UI 侧另写一份扩展名表
 * （M1-82 的教训：两处各写一份必然漂移）。
 */
export function isAttachmentFileName(fileName: string | null | undefined): boolean {
  return attachmentExtensionFromFileName(fileName) !== null
}

/** 两位补零。 */
function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

/**
 * 时间戳段 `YYYYMMDD-HHmmss`，用**本地时间**（文件名要和人对照，UTC 会差 8 小时）。
 * 非法 Date 直接抛：宁可红，不要产出 `image-NaN...png` 这种脏名字。
 */
export function attachmentTimestamp(now: Date): string {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new Error('attachmentTimestamp: 需要有效的 Date')
  }
  const y = now.getFullYear()
  const mo = pad2(now.getMonth() + 1)
  const d = pad2(now.getDate())
  const h = pad2(now.getHours())
  const mi = pad2(now.getMinutes())
  const s = pad2(now.getSeconds())
  return `${y}${mo}${d}-${h}${mi}${s}`
}

/** 文件名主体（不含扩展名与序号）：`image-YYYYMMDD-HHmmss`。 */
export function attachmentBaseName(now: Date): string {
  return `image-${attachmentTimestamp(now)}`
}

/** 完整文件名：`image-YYYYMMDD-HHmmss-n.<ext>`（n 从 1 起，调用方保证不越界）。 */
export function attachmentFileName(now: Date, extension: AttachmentExtension, index: number): string {
  if (!Number.isInteger(index) || index < 1) {
    throw new Error('attachmentFileName: 序号必须是从 1 起的整数')
  }
  return `${attachmentBaseName(now)}-${index}.${extension}`
}

/**
 * 文档路径 → 附件目录绝对路径（Windows 反斜杠）。未保存文档／非绝对路径返回 null。
 *
 * 未保存文档这里就直接 null 是刻意的：票面硬要求「不落游离文件」，把它挡在
 * 规划阶段比让调用方记得检查更可靠。
 */
export function attachmentDirectoryOf(docPath: string | null | undefined): string | null {
  if (typeof docPath !== 'string') return null
  const trimmed = docPath.trim()
  if (trimmed === '') return null
  if (!isWindowsAbsolutePath(trimmed)) return null
  return joinWindows(dirName(trimmed), ATTACHMENT_DIR_NAME)
}

/** 相对路径口径（与读侧互逆，POSIX 斜杠）：`assets/image-….png`。 */
export function attachmentRelativeSrc(fileName: string): string {
  return `${ATTACHMENT_DIR_NAME}/${fileName}`
}

/**
 * 路径段里必须转义的字符（M1-84 定稿细节 3）：URL 里会改语义的 `% # ? ( ) [ ]`、
 * 空白、引号尖括号反引号竖线反斜杠花括号与控制字符。**中文不转义**（票面原话：
 * 中文保留原样），所以不能用 `encodeURIComponent` 整段套（它会把中文也编成 UTF-8 百分号）。
 */
// eslint-disable-next-line no-control-regex -- 控制字符（\u0000-\u001f）必须按 URL 语义转义，这条正则故意的
const PATH_SEGMENT_UNSAFE = /[%\s#?()[\]<>"'`|\\^{}\u0000-\u001f]/gu

/**
 * 单个路径段按 URL 语义转义（空格 → `%20`，中文原样）。
 *
 * **不能直接用 `encodeURIComponent(char)`**：它对 `( ) ' ! ~ * -` 一律不编码
 * （这几个字符不在它的保留集之外），而 `(`／`)` 在 Markdown 链接目标里会提前
 * 结束 URL，必须自己算百分号。
 */
export function escapeAttachmentPathSegment(segment: string): string {
  return segment.replace(PATH_SEGMENT_UNSAFE, (char) => {
    const codePoint = char.codePointAt(0) ?? 0
    if (codePoint < 0x80) return `%${codePoint.toString(16).toUpperCase().padStart(2, '0')}`
    return encodeURIComponent(char)
  })
}

/** Markdown 链接文字里要转义的方括号（否则 `[a[b].txt]` 会把链接写坏）。 */
function escapeLinkLabel(label: string): string {
  return label.replace(/[[\]]/g, (char) => `\\${char}`)
}

/**
 * 非图片附件的插入语法（M1-84）：`[原名](assets/原名转义)`。
 *
 * 链接文字保留原名（用户要认得出是哪个文件），URL 只转义会改语义的字符；
 * 读侧 `resolveLocalAssetUrl` 与浏览器 `new URL` 都按百分号语义解析，两者互逆。
 */
export function attachmentLinkSyntax(fileName: string, src?: string): string {
  // `src` 由调用方传**实际落盘**的相对路径（重名时是 `notes-2.txt`，与原名不同）；
  // 不传则按原名推导，供「没落过盘、只有文件名」的纯函数场景与单测使用。
  const target =
    typeof src === 'string' && src !== ''
      ? src
      : attachmentRelativeSrc(escapeAttachmentPathSegment(fileName))
  return `[${escapeLinkLabel(fileName)}](${target})`
}


/** 一次落盘的目标三元组：绝对路径（写盘用）、文件名、写进 Markdown 的相对路径。 */
export interface AttachmentTarget {
  /** `D:\docs\assets` —— 目录绝对路径（Windows 反斜杠）。 */
  readonly directory: string
  /** `image-20261117-173012-1.png` */
  readonly fileName: string
  /** `D:\docs\assets\image-20261117-173012-1.png` —— 写盘用。 */
  readonly absolutePath: string
  /** `assets/image-20261117-173012-1.png` —— 插入 Markdown 用。 */
  readonly relativeSrc: string
}

export interface PlanAttachmentOptions {
  /** 文档绝对路径；未保存传 null。 */
  readonly docPath: string | null | undefined
  /** 剪贴板 MIME；判不出传 null／不传即可（落 png）。 */
  readonly mime?: string | null
  /**
   * 显式扩展名（M1-83 拖拽腿）：源文件在盘上，类型只能从文件名看，且必须
   * **认不出就拒绝**而不是落 png。传了就优先于 `mime`，不传/传 null 仍按 MIME。
   */
  readonly extension?: AttachmentExtension | null
  /** 当前时刻（测试注入固定时钟）。 */
  readonly now: Date
  /**
   * 存在性检查：同秒已有同名文件就递增序号，**绝不覆盖**。
   * 调用方传 `existsSync` 之类；不碰 fs 本模块才能纯函数单测。
   */
  readonly exists: (absolutePath: string) => boolean
  /** 序号试到多少为止（默认 1000；试满即放弃，不无限循环）。 */
  readonly maxAttempts?: number
}

/**
 * 规划一次落盘目标；未保存文档／路径不是 Windows 绝对路径返回 null
 * （调用方据此给「请先保存文档」提示，不写任何东西）。
 */
export function planAttachment(options: PlanAttachmentOptions): AttachmentTarget | null {
  const directory = attachmentDirectoryOf(options.docPath)
  if (directory === null) return null
  const extension = options.extension ?? attachmentExtensionFromMime(options.mime)
  const maxAttempts = options.maxAttempts ?? 1000
  for (let index = 1; index <= maxAttempts; index += 1) {
    const fileName = attachmentFileName(options.now, extension, index)
    const absolutePath = joinWindows(directory, fileName)
    if (!options.exists(absolutePath)) {
      return { directory, fileName, absolutePath, relativeSrc: attachmentRelativeSrc(fileName) }
    }
  }
  return null
}

/** 文件名拆成「主名 + 扩展名（含点）」；无扩展名时扩展名为空串。 */
function splitAttachmentFileName(fileName: string): { stem: string; extension: string } {
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0 || dot === fileName.length - 1) return { stem: fileName, extension: '' }
  return { stem: fileName.slice(0, dot), extension: fileName.slice(dot) }
}

export interface PlanNamedAttachmentOptions {
  /** 文档绝对路径；未保存传 null。 */
  readonly docPath: string | null | undefined
  /**
   * 拖入文件的原始文件名（**保留原名**，M1-84 定稿细节 2）。含路径分隔符/空白/`..`
   * 一律返回 null——那是调用方传错了，不许拿它拼出 `assets/../x` 这种落点。
   */
  readonly fileName: string | null | undefined
  /** 存在性检查：重名递增序号，**绝不覆盖**（与 `planAttachment` 同一条查重思路）。 */
  readonly exists: (absolutePath: string) => boolean
  /** 序号试到多少为止（默认 1000）。 */
  readonly maxAttempts?: number
  /** 当前时刻（本函数不用时间戳命名，保留参数位仅供调用方/测试对齐；不参与计算）。 */
  readonly now?: Date
}

/**
 * 规划一次**非图片附件**落盘（M1-84）：目录与图片腿同一处（`assets/`），
 * 差别只在命名——保留原文件名，重名从 `-2` 起递增（第一份占原名，用户认得出）。
 *
 * 返回的 `relativeSrc` 已按 URL 语义转义（空格 `%20`、中文原样），可直接插进
 * `[原名](…)`；`fileName`／`absolutePath` 是未转义的真名与真路径（写盘用）。
 */
export function planNamedAttachment(options: PlanNamedAttachmentOptions): AttachmentTarget | null {
  const directory = attachmentDirectoryOf(options.docPath)
  if (directory === null) return null
  const raw = typeof options.fileName === 'string' ? options.fileName.trim() : ''
  if (raw === '' || raw === '.' || raw === '..') return null
  if (raw.includes('/') || raw.includes('\\')) return null
  const { stem, extension } = splitAttachmentFileName(raw)
  const maxAttempts = options.maxAttempts ?? 1000
  for (let index = 1; index <= maxAttempts; index += 1) {
    const fileName = index === 1 ? `${stem}${extension}` : `${stem}-${index}${extension}`
    const absolutePath = joinWindows(directory, fileName)
    if (!options.exists(absolutePath)) {
      return {
        directory,
        fileName,
        absolutePath,
        relativeSrc: attachmentRelativeSrc(escapeAttachmentPathSegment(fileName)),
      }
    }
  }
  return null
}
