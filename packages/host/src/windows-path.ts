/**
 * Windows 路径语义（W0-5）。目标平台只有 Windows 11，这里**不做 POSIX 分支**。
 *
 * 纯函数、不碰 fs：反斜杠/盘符/UNC/长路径都可以在 Linux 容器里单测。
 * 长路径前缀规则（微软文档）：绝对路径超过 260 字符时加 `\\?\`；
 * UNC 形式是 `\\?\UNC\server\share\...`；已带前缀的不重复加；相对路径不加（无意义）。
 */

/** MAX_PATH：经典 Windows 路径上限，含结尾 NUL 时是 260，这里按 260 判。 */
export const MAX_PATH = 260

const LONG_PREFIX = '\\\\?\\'
const LONG_UNC_PREFIX = '\\\\?\\UNC\\'

const DRIVE_ABSOLUTE = /^[a-zA-Z]:[\\/]/
const UNC_ABSOLUTE = /^\\\\[^\\/?]+\\[^\\/?]+/

export interface SplitLongPath {
  /** 长路径前缀，`''` / `'\\\\?\\'` / `'\\\\?\\UNC\\'`。 */
  readonly prefix: string
  /** 去掉前缀后的路径。 */
  readonly unqualified: string
}

/** 拆出长路径前缀，其余部分保持原样（用于在保持前缀的前提下做路径运算）。 */
export function splitLongPrefix(path: string): SplitLongPath {
  if (path.startsWith(LONG_UNC_PREFIX)) {
    return { prefix: LONG_UNC_PREFIX, unqualified: path.slice(LONG_UNC_PREFIX.length) }
  }
  if (path.startsWith(LONG_PREFIX)) {
    return { prefix: LONG_PREFIX, unqualified: path.slice(LONG_PREFIX.length) }
  }
  return { prefix: '', unqualified: path }
}

export function isLongPath(path: string): boolean {
  return path.startsWith(LONG_PREFIX)
}

/** 盘符绝对路径（`C:\x`）、UNC（`\\server\share\x`）、已加长路径前缀，都算绝对路径。 */
export function isWindowsAbsolutePath(path: string): boolean {
  return DRIVE_ABSOLUTE.test(path) || UNC_ABSOLUTE.test(path) || isLongPath(path)
}

/**
 * 需要时加长路径前缀。调用方传进来的应该已经是绝对路径；
 * 相对路径原样返回，由调用方先解析成绝对路径。
 */
export function toLongPath(path: string): string {
  if (isLongPath(path)) return path
  if (!isWindowsAbsolutePath(path)) return path
  if (path.length < MAX_PATH) return path
  // UNC 必须转成 \\?\UNC\，直接加 \\?\ 会变成非法路径
  if (path.startsWith('\\\\')) return `${LONG_UNC_PREFIX}${path.slice(2)}`
  return `${LONG_PREFIX}${path}`
}

/** 文件名（最后一段）。盘根返回自身，避免 `C:\` 变成空字符串。 */
export function baseName(path: string): string {
  const { unqualified } = splitLongPrefix(path)
  const segments = unqualified.split(/[\\/]/).filter((segment) => segment !== '')
  if (segments.length === 0) return unqualified
  const last = segments.at(-1)
  return last ?? unqualified
}

/** 所在目录；保持原路径的分隔符风格与长路径前缀。 */
export function dirName(path: string): string {
  const { prefix, unqualified } = splitLongPrefix(path)
  const index = Math.max(unqualified.lastIndexOf('\\'), unqualified.lastIndexOf('/'))
  if (index < 0) return path
  const head = unqualified.slice(0, index)
  // `C:\b.md` → 回到盘根 `C:\`
  if (/^[a-zA-Z]:$/.test(head)) return `${prefix}${head}\\`
  // `\b.md` → `\`
  if (head === '') return `${prefix}${unqualified.slice(0, 1)}`
  return `${prefix}${head}`
}

/**
 * 同一文件的比较键（标签去重、最近文件）。
 *
 * Win32 文件名大小写不敏感，同一个文件还有多种写法：`C:\docs\a.md`、
 * `c:/DOCS/A.md`、`\\?\C:\docs\a.md`、末尾多一个反斜杠。这些必须折叠成同一个
 * key，否则用户会看到同一个文件开出两个标签、撤销历史还各走各的。
 *
 * 返回的是**比较键不是路径**：小写、反斜杠、无长路径前缀、无尾部/重复分隔符。
 * 盘根（`C:\`）与 UNC 根（`\\server\share`）的必要结构保留。不要拿它访问文件系统。
 */
export function toFileKey(path: string): string {
  const { prefix, unqualified } = splitLongPrefix(path)
  // `\\?\UNC\server\share` 还原成普通 UNC `\\server\share`，与未加前缀的写法可比
  const restored = prefix === LONG_UNC_PREFIX ? `\\\\${unqualified}` : unqualified
  const collapsed = restored.replace(/\//g, '\\')

  // 开头两个反斜杠是 UNC 根，不能被「折叠重复分隔符」吃掉
  const head = collapsed.startsWith('\\\\') ? '\\\\' : ''
  const rest = (head ? collapsed.slice(2) : collapsed).replace(/\\{2,}/g, '\\')
  const joined = `${head}${rest}`

  // 盘根 `C:\` 去掉尾分隔符就变成相对语义的 `C:`，必须保留
  const isDriveRoot = /^[a-zA-Z]:\\$/.test(joined)
  const trimmed = joined.length > 1 && !isDriveRoot ? joined.replace(/\\+$/, '') : joined
  return trimmed.toLowerCase()
}

/** 拼接目录与文件名（Windows 风格反斜杠）。 */
export function joinWindows(dir: string, name: string): string {
  if (dir === '') return name
  if (/[\\/]$/.test(dir)) return `${dir}${name}`
  return `${dir}\\${name}`
}
