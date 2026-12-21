/**
 * 启动参数里的文件路径（W0-5）。
 *
 * Windows 上「双击 .md」= `app.exe "C:\a\b.md"`；开发模式下 argv 里还混着
 * electron 可执行文件、项目目录（`.`）和 `--inspect` 这类开关，要挑出真正的文档。
 *
 * 这里刻意不 import node:path / host/node：主进程与单测共用，保持零依赖、可单测。
 *
 * m1-296：绝对路径判断同时认 Windows 语义（盘符或 UNC）与 POSIX 语义（`/` 开头）。
 * mac 上双击 `.md` 传的是 `/Users/…/a.md`，只认盘符会把绝对路径当成相对路径再拼一次
 * cwd，结果打开一个不存在的文件。拼分隔符也跟着 cwd 的形态走（见 `joinPath`）。
 */

import { DOCUMENT_OPEN } from './documents'

const DRIVE_ABSOLUTE = /^[a-zA-Z]:[\\/]/
const UNC_ABSOLUTE = /^\\\\/
/** POSIX 绝对路径：`/` 开头（mac 的文件关联与命令行都是这一形）。 */
const POSIX_ABSOLUTE = /^\//

function isAbsolutePath(path: string): boolean {
  return DRIVE_ABSOLUTE.test(path) || UNC_ABSOLUTE.test(path) || POSIX_ABSOLUTE.test(path)
}

/**
 * 拼 cwd 与相对文件名。分隔符跟着 cwd 走：POSIX 形态（`/` 开头且不夹反斜杠）用 `/`，
 * 其余（Windows 盘符／UNC／纯相对目录）照旧用 `\`——win 侧逐字不变。
 */
function joinPath(dir: string, name: string): string {
  if (dir === '') return name
  if (/[\\/]$/.test(dir)) return `${dir}${name}`
  const sep = dir.startsWith('/') && !dir.includes('\\') ? '/' : '\\'
  return `${dir}${sep}${name}`
}

/**
 * 从 argv 里取出要打开的文档路径，没有就返回 null。
 * 只认第一个：Windows 文件关联一次只传一个文件。
 */
export function extractDocumentPath(argv: readonly string[], cwd: string): string | null {
  // argv[0] 是 electron/app 可执行文件本身
  for (const arg of argv.slice(1)) {
    if (arg === '' || arg === '.') continue
    if (arg.startsWith('-')) continue
    if (!DOCUMENT_OPEN.test(arg)) continue
    return isAbsolutePath(arg) ? arg : joinPath(cwd, arg)
  }
  return null
}
