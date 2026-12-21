/**
 * 换行保全（M0-7）。
 *
 * 背景：CodeMirror 6 在 `EditorState.create({ doc })` 时会把 `\r\n` / `\r`
 * **归一成 `\n`**（实测 `state.doc.toString()` 取回的是 LF）。目标平台是 Windows，
 * 打开一个 CRLF 文件、什么都不改、保存，不该把整个文件的换行换掉。
 *
 * 所以打开时把原始换行记下来（`captureLineEndings`），保存时再还原
 * （`applyLineEndings`）。规则（M0-7 票面口径）：
 * - 纯 LF / 纯 CRLF：编辑后仍保持同一种换行（新增行用原风格）；
 * - 混合换行且**未改动**：原样写回原始字节；
 * - 混合换行且**已改动**：统一成主导换行（逐行还原要维护「行号 → 换行」映射，
 *   编辑后行号会漂，不划算，记已知限制）；
 * - 纯函数、不碰 fs，编辑器里始终用归一后的 LF。
 */

export type LineEnding = '\r\n' | '\n' | '\r'

export interface CapturedLineEndings {
  /** 归一成 LF 的文本，编辑器内部用的就是它。 */
  readonly normalized: string
  /** 原文件里出现次数最多的换行；新增行用它。 */
  readonly dominant: LineEnding
  /** 原文件里是否混用了多种换行。 */
  readonly mixed: boolean
  /** 原文件每行内容（不含换行），用于判断「这一行有没有被改过」。 */
  readonly lines: readonly string[]
  /** 每行后面的换行串；文件末尾没有换行时最后一行为 null。 */
  readonly separators: readonly (string | null)[]
}

/**
 * 按原始换行切行，同时记录每行的换行串。
 *
 * `fallback` 是**文件里没有任何换行时**的主导换行（m1-296）：空文档、单行文件都落到
 * 这一档，决定以后新敲的行用什么换行。缺省 `'\r\n'`＝Windows 现网逐字不变；
 * mac 由调用方传 `'\n'`（scope §9）。文件里已有换行时仍以文件自己的主导换行为准——
 * 打开始终尊重原文件。
 */
export function captureLineEndings(
  text: string,
  fallback: LineEnding = '\r\n',
): CapturedLineEndings {
  const lines: string[] = []
  const separators: (string | null)[] = []
  const counts: Record<LineEnding, number> = { '\r\n': 0, '\n': 0, '\r': 0 }

  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char !== '\n' && char !== '\r') continue

    const isCrLf = char === '\r' && text[index + 1] === '\n'
    const separator: LineEnding = isCrLf ? '\r\n' : (char as LineEnding)
    counts[separator] += 1
    lines.push(text.slice(start, index))
    separators.push(separator)
    index += isCrLf ? 1 : 0
    start = index + 1
  }
  lines.push(text.slice(start))
  separators.push(null)

  // 有换行时按原文件的多数派（平票顺序 crlf → lf → cr，与 m1-296 之前逐字一致）；
  // 一处换行都没有才用调用方给的平台缺省。
  const most = Math.max(counts['\r\n'], counts['\n'], counts['\r'])
  const dominant: LineEnding =
    most === 0 ? fallback : counts['\r\n'] === most ? '\r\n' : counts['\n'] === most ? '\n' : '\r'

  const used = new Set(
    separators.filter((separator): separator is LineEnding => separator !== null),
  )
  return {
    normalized: text.replace(/\r\n?/g, '\n'),
    dominant,
    mixed: used.size > 1,
    lines,
    separators,
  }
}

/**
 * 把编辑器里的 LF 文本按原文件换行贴回去。
 *
 * `captured` 为 null（未命名/测试桥新建文本）时原样返回。
 */
export function applyLineEndings(normalized: string, captured: CapturedLineEndings | null): string {
  if (!captured) return normalized
  // 混合换行且改过：统一成主导换行，不留半混合的文件
  if (captured.mixed && normalized !== captured.normalized) {
    return normalized.split('\n').join(captured.dominant)
  }

  const lines = normalized.split('\n')
  const lastIndex = lines.length - 1
  let result = ''
  for (let index = 0; index < lines.length; index += 1) {
    result += lines[index]
    if (index === lastIndex) break
    const original = captured.separators[index]
    const unchanged = captured.lines[index] === lines[index]
    result += unchanged && original != null ? original : captured.dominant
  }
  return result
}
