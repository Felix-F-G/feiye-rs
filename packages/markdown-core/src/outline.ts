/**
 * 大纲与标题锚点：remark AST → 标题树 / 标题 id 序列。
 *
 * 纯函数，不碰 DOM / CodeMirror / Electron。输入只读 AST，不缓存、不持有文档状态：
 * 文档一变就整棵重建，调用方按 `version` 丢弃过期结果。
 *
 * **id 的唯一来源是 `headingIds()`**：大纲侧栏和导出 HTML 都调它，不各写一套
 * slug 逻辑。关键约束：**每个 heading 都占一个 id，包括空标题**——否则大纲跳过
 * 空标题后，导出侧同一文档的 `-1`/`-2` 序号会错位，点侧栏就跳到错误锚点。
 *
 * 语义（DESIGN §5）：
 * - 只认 AST 里的 `heading`，代码块里的 `#` 天然不算；递归整棵树，块引用/列表内标题也算。
 * - 层级归一化：`#` 后直接跟 `###` 时 `###` 挂到 `#` 下；跳级不补空节点。
 * - 空标题（去标记后无可见文本）不进大纲树，但仍占 id。
 * - `id` 为 GitHub 风格锚点，同一文档内唯一且稳定（重复标题加 `-1`、`-2`）。
 */
import GithubSlugger, { slug } from 'github-slugger'
import type { Heading, Nodes, Root } from 'mdast'

export interface OutlineNode {
  /** GitHub 风格锚点，文档内唯一（重复标题追加 `-1`、`-2`…）。 */
  id: string
  /** 1–6。 */
  level: number
  /** 去掉行内标记的纯文本。 */
  text: string
  /** 标题所在行，1 基。 */
  line: number
  /** 标题节点起点（含 `#` / setext 下划线行；UTF-16 offset）。 */
  from: number
  /** 标题节点终点，半开区间。 */
  to: number
  children: OutlineNode[]
}

/** 单个标题的锚点信息（内部中间产物，公开契约见 `headingIds`）。 */
interface HeadingAnchor {
  /** 文档内唯一，与 `OutlineNode.id` 同一规则、同一实例。 */
  id: string
  level: number
  text: string
  line: number
  from: number
  to: number
}

/** 行内 HTML：`<b>x</b>` 留 `x`，注释与自闭合标签不留文本。 */
function stripHtml(value: string): string {
  return value.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '')
}

function textOf(node: Nodes): string {
  switch (node.type) {
    case 'text':
    case 'inlineCode':
    case 'code':
      return node.value
    // 公式取 TeX 原文（DESIGN §5），不是渲染后的符号。
    case 'inlineMath':
    case 'math':
      return node.value
    case 'image':
    case 'imageReference':
      return node.alt ?? ''
    case 'html':
      return stripHtml(node.value)
    // setext 标题里的软换行按空格接，别把两个词粘成一个。
    case 'break':
      return ' '
    default: {
      if (!('children' in node)) return ''
      let text = ''
      for (const child of node.children) text += textOf(child)
      return text
    }
  }
}

function normalizeText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

/** 文档顺序收集所有 heading（含容器内的）。 */
function collectHeadings(node: Nodes, out: Heading[]): void {
  if (node.type === 'heading') {
    out.push(node)
    return
  }
  if (!('children' in node)) return
  for (const child of node.children) collectHeadings(child, out)
}

/**
 * 按文档顺序给**每个** heading 分配 id。
 *
 * `from` 是同一 AST 内的稳定键：导出侧按 `from` 查锚点即可，不用依赖对象身份，
 * 也不需要两份遍历顺序假设。空标题、纯标点标题照样占位（兜底 `section`）。
 */
function headingAnchors(ast: Root): HeadingAnchor[] {
  const headings: Heading[] = []
  collectHeadings(ast, headings)

  const slugger = new GithubSlugger()
  return headings.map((heading) => {
    const start = heading.position?.start
    const end = heading.position?.end
    // 位置缺失 = 调用方违约（手搓 AST）：`from` 还是 Map 的 key，兜底 0 会互相覆盖。
    if (start?.offset == null || end?.offset == null) {
      throw new Error('headingIds(): 标题缺少 position.offset，AST 必须由 parseDocument 产出')
    }

    const text = normalizeText(textOf(heading))
    return {
      id: slug(text) === '' ? slugger.slug('section') : slugger.slug(text),
      level: heading.depth,
      text,
      line: start.line,
      from: start.offset,
      to: end.offset,
    }
  })
}

/**
 * 文档内标题 id 序列：`key` = 标题节点的 `from` 偏移（mdast 内稳定定位）。
 *
 * **必须遍历所有 heading**：空标题与纯标点标题同样消耗一次 slug 占位，
 * 否则大纲跳过空标题后与导出侧的 `-1` / `-2` 序号错位，侧栏会跳到错误锚点。
 * 导出 HTML 与大纲共用本函数；不许另写 slug 逻辑，也不许靠「两边遍历顺序一致」对齐。
 */
export function headingIds(ast: Root): Map<number, string> {
  return new Map(headingAnchors(ast).map((anchor) => [anchor.from, anchor.id]))
}

/**
 * AST → 标题树。`from` / `to` 直接取 mdast 位置，可直接交给 editor-core 的 `goToBlock`。
 *
 * 空标题不进树，但它的 id 已被 `headingIds` 占掉，所以树里各节点的 id
 * 与导出的 `<h* id>` 完全一致。
 */
export function buildOutline(ast: Root): OutlineNode[] {
  const roots: OutlineNode[] = []
  const stack: OutlineNode[] = []

  for (const anchor of headingAnchors(ast)) {
    if (anchor.text === '') continue

    const node: OutlineNode = {
      id: anchor.id,
      level: anchor.level,
      text: anchor.text,
      line: anchor.line,
      from: anchor.from,
      to: anchor.to,
      children: [],
    }

    while (stack.length > 0 && stack[stack.length - 1]!.level >= node.level) stack.pop()
    const parent = stack[stack.length - 1]
    if (parent) parent.children.push(node)
    else roots.push(node)
    stack.push(node)
  }

  return roots
}
