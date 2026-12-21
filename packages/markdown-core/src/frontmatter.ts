/**
 * front matter 块界扫描（M0-19）。
 *
 * `---` 在 Markdown 里有三种含义，这里**只按位置判，不按内容猜**（票面歧义裁定）：
 *
 * 1. 文件第 0 偏移（允许 UTF-8 BOM）且开行是单独的 `---`，后面能找到闭合行 → front matter；
 * 2. 找不到闭合行 → 不是 front matter，回退原行为（hr / Setext）；
 * 3. 不在文件第 0 偏移 → 一律按 hr / Setext（ADR-0001：判定只在第 0 偏移成立）。
 *
 * YAML 合法性用 `yaml` 库只读校验，**永不抛错**：非法 YAML 仍然整段按 front matter 处理
 * （票面歧义裁定第 4 条——回落成正文会让后面的内容整体错位，比报错更糟），
 * 校验失败只带一条 `error` 给状态栏展示。
 */
import { parseDocument as parseYamlDocument } from 'yaml'

const BOM = '\uFEFF'

/** 开行只认 `---`；闭合行认 `---` 或 `...`（YAML 文档结束符）。允许行尾空格/制表符。 */
const OPEN_RE = /^---[ \t]*$/
const CLOSE_RE = /^(?:---|\.\.\.)[ \t]*$/

export interface FrontMatter {
  /**
   * 块起点：恒为 0（BOM 归块内——它是不可见字符，留在块外只会让后续偏移与正文对不上）。
   * 含开头 `---` 行。
   */
  from: number
  /** 块终点（半开）：闭合行最后一个字符之后，**不含**闭合行自己的换行与块后空行。 */
  to: number
  /** 开行与闭合行之间的原文（保留原始换行符，不做归一化）。 */
  value: string
  /** 闭合行是 `---` 还是 `...`（YAML 文档结束符）；原文用于回写时保持原样。 */
  close: '---' | '...'
  /** YAML 是否可解析。空 front matter（`value === ''`）也算合法。 */
  valid: boolean
  /** 非法时的单行原因，带 1 基**文件**行号（开头 `---` 占第 1 行）；合法时不存在。 */
  error?: string
  /**
   * YAML 顶层映射的解析结果（与合法性校验同一趟 `parseDocument`，不重复解析）。
   *
   * 只在**合法且顶层是映射**时存在：非法 YAML、空 front matter、顶层是标量或数组时都没有。
   * 字段形状不承诺——`title` 之类的取用与回退策略归消费方（如导出取 `<title>`）。
   * **只读**：解析结果按 `value` 单槽缓存复用，别就地改这个对象。
   */
  data?: Record<string, unknown>
}

/** 闭开行的行数偏移：`value` 的第 1 行是文件第 2 行。 */
const VALUE_LINE_OFFSET = 1

/**
 * 单槽缓存：`scanBlocks` 每次选区变化都会重扫同一份文本，而 YAML 值是少数几个大字符串
 * 之一，缓存一份就能把「只移光标」的重扫变成纯查表。
 *
 * 连解析结果（`data`）一起缓存：同一份 value 只走一趟 `parseDocument`，`toJS()` 也只调一次，
 * 于是「每次重扫都新建一个对象」的开销也省掉。代价是这个对象被多处共享——`data` 约定只读。
 */
let cachedValue: string | null = null
let cachedCheck: YamlCheck = { valid: true }

type YamlCheck = { valid: boolean; error?: string; data?: Record<string, unknown> }

function checkYaml(value: string): YamlCheck {
  if (cachedValue === value) return cachedCheck
  const result = validateYaml(value)
  cachedValue = value
  cachedCheck = result
  return result
}

/** `value` 里最后一个有内容的行为 1 基行号；空值返回 0。 */
function lastContentLine(value: string): number {
  const lines = value.split(/\r\n|\n|\r/)
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index]!.trim() !== '') return index + 1
  }
  return 0
}

/**
 * 顶层是映射才给 `data`。标量/数组虽然也是合法 YAML，但不是 front matter 的常规形状，
 * 与其让消费方猜「拿到的是哪个」，不如这里就明确「没有可取的字段」。
 */
function frontMatterData(doc: ReturnType<typeof parseYamlDocument>): Record<string, unknown> | undefined {
  const parsed: unknown = doc.toJS()
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
  return parsed as Record<string, unknown>
}

function validateYaml(value: string): YamlCheck {
  if (value.trim() === '') return { valid: true }
  try {
    const doc = parseYamlDocument(value, { prettyErrors: true })
    const first = doc.errors[0]
    if (!first) return { valid: true, data: frontMatterData(doc) }
    // 未闭合的流式集合报在下一个（空的）行上，用户看不懂；夹到最后一个有内容的行为止。
    const reported = first.linePos?.[0]?.line
    const line = reported == null ? null : Math.min(reported, lastContentLine(value))
    const where = line == null ? '' : `第 ${line + VALUE_LINE_OFFSET} 行：`
    return { valid: false, error: `front matter YAML 非法（${where}${first.message}）` }
  } catch (cause) {
    // 库自身抛出属于不该发生的情况，但坏 YAML 绝不能把整篇文档变成错误页。
    const message = cause instanceof Error ? cause.message : String(cause)
    return { valid: false, error: `front matter YAML 无法解析：${message}` }
  }
}

interface Line {
  /** 行内容（不含换行符）。 */
  text: string
  /** 本行起点。 */
  start: number
  /** 下一行起点；末行且无换行时等于本行终点。 */
  next: number
}

/** 读一行：`\r\n` / `\n` / `\r` 都算换行（文件层按 Windows 假设，但混合换行要能读）。 */
function readLine(text: string, start: number): Line | null {
  if (start > text.length) return null
  let end = start
  while (end < text.length) {
    const ch = text[end]
    if (ch === '\n') return { text: text.slice(start, end), start, next: end + 1 }
    if (ch === '\r') {
      const next = text[end + 1] === '\n' ? end + 2 : end + 1
      return { text: text.slice(start, end), start, next }
    }
    end += 1
  }
  return { text: text.slice(start, end), start, next: end }
}

/**
 * 扫描文首 front matter 的块界。
 *
 * @returns 命中时给出 `{ from, to, value, close }`；不命中返回 `null`（调用方按原行为解析）。
 */
export function parseFrontMatter(text: string): FrontMatter | null {
  const offset = text.startsWith(BOM) ? BOM.length : 0
  const open = readLine(text, offset)
  if (!open || !OPEN_RE.test(open.text)) return null

  const valueStart = open.next
  let cursor = open.next
  // 开行后还有内容才算「有闭合行的机会」；`---` 单行文档找不到闭合行。
  while (cursor <= text.length) {
    const line = readLine(text, cursor)
    if (!line) break
    if (CLOSE_RE.test(line.text)) {
      const close = line.text.startsWith('...') ? '...' : '---'
      const value = text.slice(valueStart, line.start)
      return { from: 0, to: line.start + line.text.length, value, close, ...checkYaml(value) }
    }
    if (line.next === line.start) break
    cursor = line.next
  }
  return null
}

/**
 * 把 front matter 区间遮蔽成等长空白行，供 remark 解析。
 *
 * 不删不截：**每个换行符原样保留**，只把非换行字符换成空格，于是遮蔽后文本长度与所有
 * 偏移都和原文逐字一致（行号、`position.offset` 全部可继续用）。整行只有空格在
 * CommonMark 里就是空行，于是 front matter 区域在 AST 里彻底消失——导出/大纲不需要
 * 再记一条「遇到 yaml 节点就跳过」的规则。
 */
export function maskFrontMatter(text: string, fm: FrontMatter): string {
  let masked = ''
  for (let index = 0; index < text.length; index += 1) {
    if (index < fm.from || index >= fm.to) {
      masked += text[index]
      continue
    }
    const ch = text[index]
    masked += ch === '\n' || ch === '\r' ? ch : ' '
  }
  return masked
}
