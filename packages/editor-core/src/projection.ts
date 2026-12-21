/**
 * `MdNode` 投影：把「block kind + 源码」变成 widget 契约里的 `node`。
 *
 * 编辑期**不自己解析 Markdown**：片段交给 markdown-core 的同一套 remark 解析取真节点
 * （ADR-0001：项目里只有 lezer / remark 两条解析路线，widgets 不引第三条，editor-core 也不）。
 * 片段解析按 `kind + source + 定义内容` 缓存；`source` 或定义变了才重解析。
 */
import {
  mathBlockTex,
  parseFragmentWithReferences,
  scanInlineMath,
} from '@md-studio/markdown-core'
import type { LinkReference } from '@md-studio/markdown-core'
import type { MdNode } from './widget-api'
import type { WidgetKind } from './widget-api'

type Fragment = ReturnType<typeof parseFragmentWithReferences>

/**
 * 投影用的文档级引用定义（M0-30，ADR-0007）：`references` 供片段内引用式语法查表，
 * `signature` 是引用定义的**内容键**——同签名 = 同定义内容，缓存可复用；
 * 定义行编辑但内容没变时（如末尾回车）不产生新缓存条目。
 */
export interface ProjectionLinks {
  readonly references: ReadonlyMap<string, LinkReference>
  readonly signature: string
}

/** 投影用的脚注定义（M0-39，ADR-0007 修订（二））：markdown-core 只收 `defsText`/`numbers` 结构子集，`signature` 归缓存键。 */
export interface ProjectionFootnotes {
  /** 脚注定义块的原文拼接（编辑期首胜集的 doc 切片）。 */
  readonly defsText: string
  /** 规范化 label → 1-based 编号（与编辑期 `FootnoteIndex.order` 同源）。 */
  readonly numbers: ReadonlyMap<string, number>
  readonly signature: string
}

/**
 * `projectWidgetNode` 第四参（ADR-0007 修订（二）一条参数通道）：文档级定义组合。
 * 缺省（无定义文档）等价于两个签名都为空串，走 `parseFragmentWithReferences` 的直通路径。
 */
export interface ProjectionDefs {
  readonly links?: ProjectionLinks
  readonly footnotes?: ProjectionFootnotes
}

const CACHE_LIMIT = 256
const cache = new Map<string, MdNode>()

function cached(key: string, make: () => MdNode): MdNode {
  const hit = cache.get(key)
  if (hit) return hit
  const node = make()
  if (cache.size >= CACHE_LIMIT) cache.clear()
  cache.set(key, node)
  return node
}

/** 单块片段里的第一个图片（`![a](u)` 会包在段落里）。 */
function findImage(root: Fragment): MdNode | null {
  for (const block of root.children) {
    if (block.type !== 'paragraph') continue
    for (const child of block.children) {
      if (child.type === 'image') return child
    }
  }
  return null
}

function findBlock<T extends Fragment['children'][number]['type']>(
  root: Fragment,
  type: T,
): Extract<Fragment['children'][number], { type: T }> | null {
  for (const block of root.children) {
    if (block.type === type) return block as Extract<Fragment['children'][number], { type: T }>
  }
  return null
}

/** 解析失败（或片段里没有目标节点）时的兜底：字段齐全、类型合法，widget 按 `source` 显示原文。 */
const FALLBACK = {
  image: (source: string): MdNode => ({ type: 'image', url: '', alt: source.trim() }),
  code: (source: string): MdNode => ({ type: 'code', lang: 'mermaid', value: source }),
  html: (source: string): MdNode => ({ type: 'html', value: source }),
  table: (): MdNode => ({ type: 'table', align: [], children: [] }),
} as const

export function projectWidgetNode(
  kind: WidgetKind,
  source: string,
  _attrs: Readonly<unknown>,
  defs?: ProjectionDefs,
): MdNode {
  const key = `${kind}\u0000${source}\u0000${defs?.links?.signature ?? ''}\u0000${defs?.footnotes?.signature ?? ''}`
  const fragmentDefs =
    defs == null ? undefined : { links: defs.links?.references, footnotes: defs.footnotes }
  return cached(key, () => {
    switch (kind) {
      case 'image':
        return findImage(parseFragmentWithReferences(source, fragmentDefs)) ?? FALLBACK.image(source)
      case 'math-inline': {
        const tex = scanInlineMath(source)[0]?.tex ?? source.trim()
        return { type: 'inlineMath', value: tex }
      }
      case 'math-block':
        return { type: 'math', value: mathBlockTex(source) }
      case 'mermaid':
        return (
          findBlock(parseFragmentWithReferences(source, fragmentDefs), 'code') ??
          FALLBACK.code(source)
        )
      case 'html':
        return (
          findBlock(parseFragmentWithReferences(source, fragmentDefs), 'html') ?? FALLBACK.html(source)
        )
      case 'table':
        return (
          findBlock(parseFragmentWithReferences(source, fragmentDefs), 'table') ?? FALLBACK.table()
        )
    }
  })
}
