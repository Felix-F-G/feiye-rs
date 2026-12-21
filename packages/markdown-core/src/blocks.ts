/**
 * 全项目共用的「块」词汇表。
 *
 * 两条解析路线（editor-core 的 Lezer、本包的 remark）都产 `BlockInfo[]`，
 * 对齐测试逐块比较 `kind + from/to`。字段增删视为跨包契约变更，先改 ADR-0001。
 *
 * 偏移语义：UTF-16 code unit，0 基，`from` 含块起始标记，`to` 不含块后空行（半开区间）。
 * 与 CodeMirror 的 position 一致，可直接做 `text.slice(from, to)`。
 */

export type BlockKind =
  | 'heading'
  | 'paragraph'
  | 'blockquote'
  | 'list'
  | 'listItem'
  | 'code'
  | 'table'
  | 'thematicBreak'
  | 'html'
  | 'mathBlock'
  | 'frontmatter'

export type BlockAlign = 'left' | 'center' | 'right' | null

export interface BlockAttrs {
  /** heading: 1–6 */
  level?: number
  /** code: 围栏 info string 的第一个词；无则空串 */
  lang?: string
  /** code: 是否围栏（false = 缩进代码块） */
  fenced?: boolean
  /** list: 有序/无序 */
  ordered?: boolean
  /** listItem: 是否任务项 */
  task?: boolean
  /** listItem: 任务项勾选状态（非任务项不出现） */
  checked?: boolean
  /** table: 每列对齐；null = 未指定 */
  align?: readonly BlockAlign[]
  /** table: 列数（= align.length） */
  columns?: number
  /** html: 块级 HTML（行内 HTML 留在段落里，不进块序列） */
  block?: boolean
}

export interface BlockInfo {
  kind: BlockKind
  /** UTF-16 offset，含块起始标记（如 `#`、`>`、`-`、围栏行） */
  from: number
  /** UTF-16 offset，半开区间终点：不含块后的空行 */
  to: number
  /**
   * 嵌套深度 = 祖先容器（list / listItem / blockquote）个数；顶层为 0。
   * 例：`- a` 的 listItem 是 1，其内段落是 2，再嵌一层 list 是 2。
   */
  depth?: number
  attrs: BlockAttrs
}
