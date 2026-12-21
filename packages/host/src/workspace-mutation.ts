/**
 * 文件树写操作的规则单源（M1-189，ADR-0025 裁决③④）。
 *
 * 硬约束：**纯函数、不碰 fs**。存在性与目录列表都由调用方注入（照
 * `attachment-policy.ts` 先例），真 fs 执行器在 `workspace-node.ts`。
 * 这样规则可以脱离文件系统单测，也可被渲染层复用来做输入期预校验。
 */
import { splitLongPrefix } from './windows-path'

/** Windows 文件名里不允许出现的八个字符（ADR-0025 裁决③）。 */
export const INVALID_NAME_CHARS = '\\/:*?"<>|'

/**
 * Windows 保留设备名。不分大小写，**带不带扩展名都算**（`con.txt` 与 `CON` 同罪）；
 * 近邻 `COM0`／`LPT10`／`conifer.md` 不是保留名，必须放行。
 */
const RESERVED_DEVICE_NAMES: ReadonlySet<string> = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
])

function nameStem(name: string): string {
  const dot = name.indexOf('.')
  return (dot < 0 ? name : name.slice(0, dot)).trimEnd()
}

/**
 * 校验条目名。合法返回 `null`，非法返回**给用户看的原因**（直接进 `invalid-name.reason`）。
 *
 * 判据：非空、八个非法字符、控制字符、不以空格/句点结尾、不是 `.`／`..`、不是保留设备名。
 * 不改大小写、不做 trim（`" a.md"` 是合法名，前导空格保留）。
 */
export function validateEntryName(name: string): string | null {
  if (name.length === 0) return '名字不能为空'
  // eslint-disable-next-line no-control-regex -- 控制字符本来就是要拦的东西
  if (/[\u0000-\u001f]/.test(name)) return '名字不能包含控制字符'
  const hit = INVALID_NAME_CHARS.split('').find((char) => name.includes(char))
  if (hit !== undefined) return `名字不能包含以下字符：${INVALID_NAME_CHARS.split('').join(' ')}`
  if (name === '.' || name === '..') return '名字不能是 . 或 ..'
  if (/[ .]$/.test(name)) return '名字不能以空格或句点结尾'
  const stem = nameStem(name)
  if (RESERVED_DEVICE_NAMES.has(stem.toLowerCase())) {
    return `「${stem}」是 Windows 保留设备名，不能用作文件名`
  }
  return null
}

/**
 * 同目录下是否已有同名条目。Win32 文件名大小写不敏感，`Readme.md` 与 `readme.md`
 * 是同一个名字——这里按小写折叠比较（不查盘，名单由调用方给）。
 */
export function hasEntryName(existing: readonly string[], name: string): boolean {
  const key = name.toLowerCase()
  return existing.some((entry) => entry.toLowerCase() === key)
}

/**
 * 撞名时定序号：`未命名.md` → `未命名 2.md` → `未命名 3.md`（序号在扩展名前）；
 * 无扩展名的目录 `notes` → `notes 2`。不撞名原样返回。
 */
export function uniqueEntryName(base: string, existing: readonly string[]): string {
  if (!hasEntryName(existing, base)) return base
  const dot = base.lastIndexOf('.')
  // dot === 0 是 `.md` 这类隐藏名，整段当主干，不加扩展名
  const stem = dot > 0 ? base.slice(0, dot) : base
  const extension = dot > 0 ? base.slice(dot) : ''
  let index = 2
  while (hasEntryName(existing, `${stem} ${index}${extension}`)) index += 1
  return `${stem} ${index}${extension}`
}

/** 列某目录下条目名的注入点（真实现是 `readdir`，单测给假名单）。 */
export type ListEntryNames = (directory: string) => Promise<readonly string[]>

/** 查盘版 `uniqueEntryName`：先列目录，再定序号。目录不存在时由注入函数抛错。 */
export async function uniqueName(
  directory: string,
  base: string,
  list: ListEntryNames,
): Promise<string> {
  return uniqueEntryName(base, await list(directory))
}

interface PathParts {
  /** 不可再往上退的锚：`c:` / `\\server\share` / `\`。 */
  readonly anchor: string
  readonly parts: readonly string[]
}

/**
 * 把路径拆成锚 + 段。目标平台只有 Windows，但容器单测用 POSIX 临时目录，
 * 所以正斜杠也按分隔符处理。相对路径返回 `null`（不在任何根下）。
 */
function splitPath(path: string): PathParts | null {
  const { prefix, unqualified } = splitLongPrefix(path)
  // `\\?\UNC\server\share` 还原成 `\\server\share` 再拆，否则锚会丢
  const restored = prefix === '\\\\?\\UNC\\' ? `\\\\${unqualified}` : unqualified
  const normalized = restored.replace(/\//g, '\\')
  if (normalized.startsWith('\\\\')) {
    const rest = normalized
      .slice(2)
      .split('\\')
      .filter((segment) => segment !== '')
    // UNC 根至少要有 server + share 两段，少一段不是合法绝对路径
    if (rest.length < 2) return null
    return { anchor: `\\\\${rest[0] ?? ''}\\${rest[1] ?? ''}`, parts: rest.slice(2) }
  }
  const drive = /^[a-zA-Z]:/.exec(normalized)
  if (drive) {
    return {
      anchor: drive[0],
      parts: normalized
        .slice(drive[0].length)
        .split('\\')
        .filter((segment) => segment !== ''),
    }
  }
  if (normalized.startsWith('\\')) {
    return {
      anchor: '\\',
      parts: normalized
        .slice(1)
        .split('\\')
        .filter((segment) => segment !== ''),
    }
  }
  return null
}

/**
 * 根内判定的比较口径（m1-296）。
 *
 * `caseFold` **默认 true**：Win32 路径大小写不敏感，这也是 1.10.1 现网的全部行为，
 * 既有调用与测试一个字不用改。mac／Linux 的路径按字面比较——把 `/Users/me` 折叠成
 * `/users/me` 会把**另一个目录**当成工作区根（票面点名的 `/users/x` 撞 `/Users`）：
 * 轻则误报 outside-root，重则把不属于工作区的路径放进写闸门。平台由执行器注入，
 * 本文件保持纯函数、不读 `process`。
 */
export interface PathCompareOptions {
  /** 段名（含盘/UNC 锚）是否按小写折叠比较；缺省 true＝Win32 语义。 */
  readonly caseFold?: boolean
}

/** 吃掉 `.`、解掉 `..`；`..` 退到锚外面即判出（返回 `null`）。 */
function resolveParts(parts: readonly string[], caseFold: boolean): string[] | null {
  const resolved: string[] = []
  for (const part of parts) {
    if (part === '.') continue
    if (part === '..') {
      if (resolved.length === 0) return null
      resolved.pop()
      continue
    }
    resolved.push(caseFold ? part.toLowerCase() : part)
  }
  return resolved
}

/**
 * `target` 相对 `root` 的剩余段；判不出（相对路径、盘/UNC 锚不同、跳出锚）返回 `null`。
 * 走段解析而不是字符串前缀比较——`C:\docs` 不是 `C:\docs2` 的前缀，中段 `..` 要真解析。
 */
function relativeToRoot(
  root: string,
  target: string,
  options: PathCompareOptions = {},
): string[] | null {
  const caseFold = options.caseFold ?? true
  const rootPath = splitPath(root)
  const targetPath = splitPath(target)
  if (!rootPath || !targetPath) return null
  const rootAnchor = caseFold ? rootPath.anchor.toLowerCase() : rootPath.anchor
  const targetAnchor = caseFold ? targetPath.anchor.toLowerCase() : targetPath.anchor
  if (rootAnchor !== targetAnchor) return null
  const rootTail = resolveParts(rootPath.parts, caseFold)
  const targetTail = resolveParts(targetPath.parts, caseFold)
  if (!rootTail || !targetTail) return null
  if (targetTail.length < rootTail.length) return null
  for (let index = 0; index < rootTail.length; index += 1) {
    if (targetTail[index] !== rootTail[index]) return null
  }
  return targetTail.slice(rootTail.length)
}

/**
 * `target` 是否在 `root` 内（含根自身）。吃长路径前缀、UNC 原生支持；
 * 大小写按 `options.caseFold`（缺省不敏感＝Win32）。
 * 根自身也算「在根内」——「不许删/改根自己」由执行器单独拦，别在这里混成一件事。
 */
export function isWithinRoot(
  root: string,
  target: string,
  options: PathCompareOptions = {},
): boolean {
  return relativeToRoot(root, target, options) !== null
}

/** `target` 是否就是工作区根（`C:\docs` 与 `c:\DOCS\` 同真；口径同 `isWithinRoot`）。 */
export function isWorkspaceRoot(
  root: string,
  target: string,
  options: PathCompareOptions = {},
): boolean {
  const relative = relativeToRoot(root, target, options)
  return relative !== null && relative.length === 0
}
