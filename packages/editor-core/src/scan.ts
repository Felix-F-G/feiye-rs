/**
 * ① 扫描：lezer 树 → `BlockInfo[]`（markdown-core 的同一套类型）。
 *
 * 纯函数、无 DOM；`@lezer/markdown` 的 GFM 扩展与 markdown-core 的 remark-gfm 对齐，
 * 行内高亮扩展（highlight.ts）与 markdown-core 的 remarkHighlight 同源（ADR-0010）；
 * 上下标 `^x^`／`~x~`（supersub.ts）与 remarkSupersub 同源（M1-287）。
 * 偏移是 UTF-16 code unit，与 CM6 position / `String.prototype.slice` 同坐标系；
 * CRLF 不归一化，`\r` 计入 offset。
 */
import { GFM, parser as markdownParser } from '@lezer/markdown'
import { TreeFragment, type ChangedRange } from '@lezer/common'
import { phaseBegin, phaseEnd } from './build-phase-stats'
import {
  buildFootnotesFromText,
  collectLinkDefinitionsFromTree,
  createLinkReferenceIndex,
  htmlUnclosedTags,
  linkReferenceSignature,
  maskCodeRegions,
  parseFrontMatter,
  splitMathSegments,
} from '@md-studio/markdown-core'
import type {
  BlockAlign,
  BlockAttrs,
  BlockInfo,
  BlockKind,
  FootnoteDef,
  FootnoteIndex,
  FootnoteRef,
  LinkDefinition,
  LinkReference,
} from '@md-studio/markdown-core'
import { Highlight } from './highlight'
import { Supersub } from './supersub'

/** `Tree` 的类型不直接从 `@lezer/common` 取（避免未声明依赖），用解析器返回值反推。 */
export type SyntaxTree = ReturnType<typeof markdownParser.parse>
type SyntaxNode = ReturnType<SyntaxTree['resolve']>

const parser = markdownParser.configure([GFM, Highlight, Supersub])

const CONTAINER_KINDS: ReadonlySet<BlockKind> = new Set(['blockquote', 'list', 'listItem'])

/** 解析 markdown 文本（含 GFM：表格 / 任务列表 / 删除线；行内高亮 `==x==`，ADR-0010）。 */
export function parseMarkdownTree(text: string): SyntaxTree {
  return parser.parse(text)
}

/**
 * 文档级链接引用定义（M0-21）：定义列表供「定义行隐藏」用，索引供引用处查表。
 * 两者与整棵语法树同源、同一帧算一次；编辑期不跑 remark、也不按正则扫全文。
 * `signature` 是索引的**内容键**（M0-30，ADR-0007）：投影缓存的缓存键组成部分，
 * 与 `references` 在 `buildParsed` 里一并算出——每文档版本一次，不是每帧、更不是
 * 每次 widget 投影都重算。索引内容相同（不同帧重新 build）签名逐字节相同。
 */
export interface LinkIndex {
  readonly definitions: readonly LinkDefinition[]
  readonly references: ReadonlyMap<string, LinkReference>
  readonly signature: string
}

let memoDoc: string | null = null
let memoResult: {
  tree: SyntaxTree
  blocks: BlockInfo[]
  links: LinkIndex
  footnotes: FootnoteIndex
  topSpans: ReadonlyArray<TopSpan>
} | null = null

/** 顶层子树区间缓存条目（M1-230 2a）。 */
export interface TopSpan {
  readonly from: number
  readonly to: number
  readonly name: string
}

/**
 * 顶层子树的区间与节点名序列（M1-230 2a）：冷路与增量路共用的遍历底账，下一轮
 * 邻域对位从它取邻域外子树。front matter 块按对位循环同款规则跳过。
 */
function topSpansOf(tree: SyntaxTree, doc: string): ReadonlyArray<TopSpan> {
  const fmEnd = parseFrontMatter(doc)?.to ?? -1
  const spans: TopSpan[] = []
  for (let child = tree.topNode.firstChild; child; child = child.nextSibling) {
    if (child.to <= fmEnd) continue
    spans.push({ from: child.from, to: child.to, name: child.name })
  }
  return spans
}

/** `parseDocument` / `parseDocumentIncremental` 共用的产出构造（树 → 块 + 两个索引）。 */
function buildParsed(tree: SyntaxTree, doc: string): {
  tree: SyntaxTree
  blocks: BlockInfo[]
  links: LinkIndex
  footnotes: FootnoteIndex
  topSpans: ReadonlyArray<TopSpan>
} {
  // M1-103 阶段计时：scanBlocks 构建 BlockInfo。
  const tScan = phaseBegin('scanBlocks')
  const blocks = scanBlocks(tree, doc)
  phaseEnd('scanBlocks', tScan)
  // M1-103 阶段计时：links/footnotes 全文索引（5000 档 ~344ms 未归属的第一嫌疑）。
  const tIndex = phaseBegin('linkFootnoteIndex')
  const links = buildLinks(tree, doc)
  const footnotes = buildFootnotesFromText(doc)
  phaseEnd('linkFootnoteIndex', tIndex)
  return {
    tree,
    blocks,
    links,
    footnotes,
    topSpans: topSpansOf(tree, doc),
  }
}

/** 树 → 文档级链接索引（定义摘掉脚注标记 + 引用查表 + 内容签名）。 */
function buildLinks(tree: SyntaxTree, doc: string): LinkIndex {
  const definitions = collectLinkDefinitionsFromTree(tree.topNode, doc)
  // 脚注定义（`[^a]: …`）先从链接定义里摘出去：lezer 会把 `[^a]: https://x` 当成
  // 引用式链接定义（`LinkReference`），不摘就会同时命中 M0-21 的「定义行隐藏 +
  // 链接渲染」和 M0-26 的「上标 marker」，同一区间两套装饰必然打架。
  // 脚注的隐藏与编号全部归 footnotes 索引，链接侧看不见它们。
  const linkDefinitions = definitions.filter((definition) => !definition.label.startsWith('^'))
  const references = createLinkReferenceIndex(linkDefinitions)
  return {
    definitions: linkDefinitions,
    references,
    signature: linkReferenceSignature(references),
  }
}

/**
 * 同一份 `doc` 只解析一次：块级 widget 的 StateField 与行内装饰的 ViewPlugin 在同一帧
 * 各算一次，共用这份缓存。编辑期的每帧路径走 `parseDocumentIncremental`（M0-34 ④），
 * 这里保留给事件驱动调用方（跳转/点击/导出侧）与「doc 未变」的帧。
 */
export function parseDocument(doc: string): {
  tree: SyntaxTree
  blocks: BlockInfo[]
  links: LinkIndex
  footnotes: FootnoteIndex
  topSpans: ReadonlyArray<TopSpan>
} {
  if (memoDoc === doc && memoResult) return memoResult
  memoResult = buildParsed(parseMarkdownTree(doc), doc)
  memoDoc = doc
  return memoResult
}

/**
 * 增量解析（M0-34 方案④）：`prev` 携带上一帧的树与 fragment，`changed` 是本次事务的
 * 变更区间（`ChangeSet.iterChanges` 的 {fromA,toA,fromB,toB}），复用未变子树、只重解析
 * 受影响区域（fragment 两侧标 open，解析器不在边界盲复用节点；距编辑 128 字符内的
 * fragment 一并丢弃重析，`applyChanges` 默认 minGap）。产出与同 doc 的 `parseDocument`
 * 逐字段相等——`scan.incremental.test.ts` 用 33 份语料 × 编辑序列对拍保证；
 * `changed` 缺省为全量；`prev.doc === doc`（纯光标帧）整份复用、不重解析不重扫。
 * fragment 用完即换：每次产出后 `TreeFragment.addTree(tree)` 整树喂下一帧。
 */
export interface IncrementalParse {
  readonly doc: string
  readonly tree: SyntaxTree
  readonly blocks: readonly BlockInfo[]
  readonly links: LinkIndex
  readonly footnotes: FootnoteIndex
  /** 顶层子树区间缓存（M1-230 2a）：本帧树顶层子树的区间与节点名，FM 块跳过。 */
  readonly topSpans: ReadonlyArray<TopSpan>
  /** 内部态：下一帧原样传回 `prev`。 */
  readonly fragments: readonly TreeFragment[]
  /**
   * scan 谱系（M1-76）：本轮平移复用块的新引用 → 上一帧同内容旧块引用。只在单变更
   * 增量路径的 after 平移分支产出——重扫块无旧对应、before 复用块原引用直走 memo
   * 腰带，都不进表；全量回退不带（undefined）。内部态：随 `prev` 链逐帧传递，
   * 消费方只有块级缓存（buildDecorationsCached），正确性由 scan.incremental 谱系 pin。
   */
  readonly carried?: ReadonlyMap<BlockInfo, BlockInfo>
}

export function parseDocumentIncremental(
  prev: IncrementalParse | null,
  doc: string,
  changed?: readonly ChangedRange[],
): IncrementalParse {
  if (prev && prev.doc === doc) return prev
  // A 宽门：flush kill 危险帧不喂 fragments，整树重析（索引侧随多变更路径全量回退）。
  // M1-103 阶段计时：Lezer 树解析（笔A 的 P 段）。
  let tree: SyntaxTree
  const tTree = phaseBegin('parseTree')
  if (prev && changed && changed.length > 0 && !flushKillDanger(prev, changed)) {
    tree = parser.parse(doc, TreeFragment.applyChanges(prev.fragments, changed))
  } else {
    tree = parseMarkdownTree(doc)
  }
  phaseEnd('parseTree', tTree)
  // M0-36 ①a：单变更区间走索引增量化，任何拿不准的情形返回 null 回退全量 `buildParsed`。
  const parsed =
    prev && changed && changed.length === 1
      ? buildParsedIncremental(prev, tree, doc, changed[0]!)
      : null
  return { doc, fragments: TreeFragment.addTree(tree), ...(parsed ?? buildParsed(tree, doc)) }
}

/** 增量路径的旧块分组：一棵顶层子树 ↔ 一组块（含不产块的子树，空组参与对位）。 */
interface BlockGroup {
  /** 旧顶层子树节点名：块定性可以由节点外的行首缩进决定（lezer 的 CodeBlock
   * 从首个非空格字符起），位置对上不等于定性没变，配对时名字也须全等。 */
  readonly name: string
  readonly from: number
  readonly to: number
  readonly blocks: BlockInfo[]
}

/**
 * paragraph → mathBlock 改判（M1-28 A 案，三处改判点共用：M0-36 逐位一致纪律）。
 * `splitMathSegments`（markdown-core，规则单点）拆段：
 * - **全 math 段**（M1-28）：无空行相邻的多对围栏拆成 N 个 mathBlock，对齐 remark
 *   的顶层 math 节点序列；恰一对围栏输出单块，from/to/attrs 与旧的整段改判逐位同
 *   （helper 的 N=1 兼容锚）。math 段 `to` = 闭围栏行终点（不含换行）。
 * - **混合段**（M1-31）：text 段维持 paragraph 定性（attrs/depth 沿用原段落）、
 *   math 段出 mathBlock——对齐 remark 的 mathFlow 打断语义（列表/段落后无空行紧跟
 *   块公式，`$$` 行不再折进段落当惰性续行）。行内链路只扫 paragraph 块，拆段后
 *   跨行行内 span 从源头消失，M1-30 守卫对该构造不再触发（其票面登记的已知差距）。
 *   depth 沿用编辑侧容器深度，与 remark 顶层逃逸有意不同（M1-31 报备，Architect
 *   2026-11-15 认）：remark 对「围栏列 < 容器内容列」的打断构造把 math 逃逸到
 *   顶层，拆出块 kind/from/to 与 remark 对应节点逐位一致而 depth 有意分歧；depth
 *   消费方仅 [TOC] 判定与分窗归组，均不受影响。将来若出现 depth 的渲染消费方，
 *   回头补逃逸语义（票面遗留注记）。
 *   同批报备：打断构造下容器（list/listItem）范围也是两树各说各话——lezer 惰性
 *   续行把 `$$` 行折进容器（范围到文档尾），remark 按 mathFlow 在段落尾打断；
 *   scan 如实报告 lezer 事实，不做容器钳制（Chief 裁定 2026-11-15），渲染消费方
 *   （marker 隐藏、块 widget 发射、loose/spread 判定）不依赖容器 to 与拆分前的
 *   包含关系，构造族 jsdom 渲染腿实测正确。
 * 纯文本与空输入返回 null，调用方维持段落定性。attrs 由调用方按原段落算好传入
 * （paragraph 走 attrsOf 的 default 分支，各拆块沿用）。
 */
function mathBlocksFromParagraph(
  doc: string,
  from: number,
  to: number,
  depth: number,
  attrs: BlockAttrs,
): BlockInfo[] | null {
  const segments = splitMathSegments(doc.slice(from, to))
  if (segments.length === 0 || !segments.some((segment) => segment.kind === 'math')) return null
  return segments.map(
    (segment): BlockInfo => ({
      kind: segment.kind === 'math' ? 'mathBlock' : 'paragraph',
      from: from + segment.from,
      to: from + segment.to,
      depth,
      attrs,
    }),
  )
}

/**
 * 顶层子树 → 块序列（M0-36 ①a）：与 `scanBlocks` 的单子树口径逐位一致
 * （classify / mathBlock 改判 / attrsOf / 容器递归 / `\r` 去尾）。
 * 两处刻意不同：① 不做未闭合 HTML 合并——`mergeUnclosedHtml` 的判定读「块尾之后的
 * 全文」，是全局读，增量路径遇到 html 一律回退全量；② front matter 不在这里处理。
 * 子树内出现 html 块时返回 null（调用方回退全量）。
 */
function scanSubtreeBlocks(root: SyntaxNode, doc: string): BlockInfo[] | null {
  const blocks: BlockInfo[] = []
  const endOf = (node: SyntaxNode): number =>
    node.to > node.from && doc[node.to - 1] === '\r' ? node.to - 1 : node.to

  const visit = (node: SyntaxNode, depth: number): boolean => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      const info = classify(child.name)
      if (!info) continue
      const to = endOf(child)
      if (info.kind === 'paragraph') {
        const mathBlocks = mathBlocksFromParagraph(doc, child.from, to, depth, attrsOf(child, info.kind, doc))
        if (mathBlocks) {
          for (const block of mathBlocks) blocks.push(block)
          continue
        }
      }
      if (info.kind === 'html') return false
      blocks.push({ kind: info.kind, from: child.from, to, depth, attrs: attrsOf(child, info.kind, doc) })
      if (CONTAINER_KINDS.has(info.kind) && !visit(child, depth + 1)) return false
    }
    return true
  }

  const info = classify(root.name)
  if (!info) return blocks
  const to = endOf(root)
  if (info.kind === 'paragraph') {
    const mathBlocks = mathBlocksFromParagraph(doc, root.from, to, 0, attrsOf(root, info.kind, doc))
    if (mathBlocks) {
      for (const block of mathBlocks) blocks.push(block)
      return blocks
    }
  }
  if (info.kind === 'html') return null
  blocks.push({ kind: info.kind, from: root.from, to, depth: 0, attrs: attrsOf(root, info.kind, doc) })
  if (CONTAINER_KINDS.has(info.kind) && !visit(root, 1)) return null
  return blocks
}

/** 闭区间相交（含边界相贴）：条目命中判定统一用它。 */
const touches = (from: number, to: number, hitFrom: number, hitTo: number): boolean =>
  from - 1 <= hitTo && hitFrom <= to + 1

/** 升序数组二分：第一个 `key(item) >= x` 的下标（全小则返回长度）。 */
function lowerBoundBy<T>(arr: readonly T[], key: (item: T) => number, x: number): number {
  let lo = 0
  let hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (key(arr[mid]!) < x) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * 候选块下标区间（M1-232）：让宽门返回 true 的块必须与变更窗口相交（`touches` 是唯一
 * 出口），相交块的顶层祖先子树也必然与窗口相交；顶层子树互不嵌套、按 `from` 升序，
 * 相交的那段是连续的 `[sLo, sEnd)`，故候选可由两次二分夹出。
 *
 * 左端按 `to` 前退是**必须**的（缺即漏判，反例钉在 flush-kill-danger-candidate.test.ts）：
 * `mergeUnclosedHtml` 会把多个**顶层兄弟并成一个 html 块**，该块没有自己的子块条目、
 * 块区间跨多棵顶层子树——它的 `from` 落在更早的子树里，`to` 与窗口相贴时按 `from`
 * 二分就会把它（以及它的前兄弟）整段切掉，故向前退到「不再相贴」为止。回退条件
 * `to >= lo` 正是 `touches` 的必要条件，只会放宽、不会收窄；`blocks[i].to` 随先序遍历
 * 非降，退到第一个 `to < lo` 即停，更早的块由 `touches` 反证不可能命中。删除区间
 * （`toA < fromA`）取 min/max 包络，同样是超集。
 *
 * 右端**不需要**对称回退：二分位 `to` 停在「`from <= spans[sEnd-1].to` 的最后一个块」，
 * 而任一 `from <= hi` 的块必落在 `from <= hi` 的某棵顶层子树内（子树互不嵌套、按
 * `from` 升序），其 `from` 又必 `<= spans[sEnd-1].to`，故 `(spans[sEnd-1].to, hi]`
 * 上无块可达。曾按对称写过右端回退，属不可达死代码（触发面读数见 M1-232 票尾），
 * 已删，勿再加回。
 */
function candidateBlockRange(
  prev: Pick<IncrementalParse, 'blocks' | 'topSpans'>,
  ch: ChangedRange,
): { from: number; to: number } | null {
  const blocks = prev.blocks
  const spans = prev.topSpans
  if (blocks.length < 2) return null
  const lo = Math.min(ch.fromA - 1, ch.toA + 1)
  const hi = Math.max(ch.fromA - 1, ch.toA + 1)
  const sLo = lowerBoundBy(spans, (span) => span.to, lo)
  const sEnd = lowerBoundBy(spans, (span) => span.from, hi + 1)
  if (sLo >= sEnd) return null
  let from = Math.max(1, lowerBoundBy(blocks, (block) => block.from, spans[sLo]!.from))
  const to = lowerBoundBy(blocks, (block) => block.from, spans[sEnd - 1]!.to + 1) - 1
  // `touches` ⇒ `to >= fromA - 1 >= lo`；跨子树的合并块 `from` 更早，向前退到位。
  while (from > 1 && blocks[from - 1]!.to >= lo) from -= 1
  return to < from ? null : { from, to }
}

/**
 * A 宽门（M0-36 ①a；ADR-0009）：@lezer/markdown 1.8.1 的 fragment 复用不查「闭合
 * 该节点的打断构造还活着」——表格分隔行被表内编辑打失效（flush kill）时，当年被
 * 表格闭合的旧段落会被当成「已完成块」错误复用，增量树 ≢ 全量树（随机护栏 0x9999
 * 家族实证，具名固定用例钉在 scan.incremental.test.ts，上游 1.8.1 之后无修复可升）。
 * 宽门口径（Chief 拍板）：变更区间（±1，`touches` 同款）命中任意「前兄弟是段落且
 * 无空行相隔」的同层块 → 本帧不喂 fragments、整树重析（①a 索引增量化一并回退，
 * 与多变更全量回退同路径）。flush 吸收只发生在同层相邻块之间；嵌套容器内的编辑
 * 必然命中其顶层祖先块区间，故只判顶层块序列（`prev.blocks` 本就先序含全深度）
 * 即可覆盖嵌套面。引用/标题 flush 的 kill 点必然紧贴段落末尾、实证不复现，宽门
 * 一并挡下——代价是紧贴段落编辑的帧回全量 parse，触发率与帧成本实测记票尾，
 * 明显则另立窄化票（截断 fragment、让出危险段落）。
 *
 * 判定本体（导出供差分测试对拍）：候选定位只改「扫多少块」，不改判定面——判定面由
 * 上面的宽门口径与下面的 `touches`／段落前兄弟／无空行三条给定，候选区间是它的超集
 * （论证见 `candidateBlockRange`），故与原全表扫逐例同值。
 */
export function flushKillDangerOf(
  prev: Pick<IncrementalParse, 'doc' | 'blocks' | 'topSpans'>,
  changed: readonly ChangedRange[],
): boolean {
  const blocks = prev.blocks
  const all = { from: 1, to: blocks.length - 1 }
  for (const ch of changed) {
    // 候选为空只可能出现在 front matter 区空隙等极端形态：退回全表，成本同改前。
    const range = candidateBlockRange(prev, ch) ?? all
    for (let i = range.from; i <= range.to; i += 1) {
      const block = blocks[i]!
      const previous = blocks[i - 1]!
      // 同层相邻：不同 depth 的条目隔着一个容器边界，flush 不跨层。
      if (previous.depth !== block.depth) continue
      // 前兄弟须是段落（mathBlock 是 `$$` 内容的段落改判，flush 语义相同）。
      if (previous.kind !== 'paragraph' && previous.kind !== 'mathBlock') continue
      // 缝隙含空行则段落由空行闭合，flush 吸收不成立。
      const gap = prev.doc.slice(previous.to, block.from)
      if ((gap.match(/\r\n|\n/g) ?? []).length >= 2) continue
      if (touches(block.from, block.to, ch.fromA, ch.toA)) return true
    }
  }
  return false
}

function flushKillDanger(prev: IncrementalParse, changed: readonly ChangedRange[]): boolean {
  return flushKillDangerOf(prev, changed)
}

/** 变更区间所在的完整行（删行时跨两行）；定义语法是行锚定的，按行测才不漏。 */
function touchedLine(text: string, from: number, to: number): string {
  const start = text.lastIndexOf('\n', from - 1) + 1
  const end = text.indexOf('\n', to)
  return text.slice(start, end === -1 ? text.length : end)
}

/** 变更切片里配对类字符（反引号、围栏、html、转义、缩进）出现即触发重建（遮蔽侧）。 */
const PAIR_TRIGGER = /[`~<>\\\t]|^ {2,}/m

/** ref 类语法字符（方括号、脱字符、转义）进出变更切片即可能改写 ref 配对。 */
const REF_CHAR_TRIGGER = /[[\]^\\]/

/**
 * ref 语法整行测：脚注引用 label 是 `[^\]\s]+`（不含空白、不含 `]`，`[^` 与 `]` 必同
 * 行），所以 ref 集合的生灭必然让**变更整行**（编辑前或编辑后）出现 `[^… ]` 形态——
 * label 内部删空格、`[`/`^` 跨删除区拼接、空 label 补字、转义翻转全都落在这一条里。
 * 任一侧命中就整体重建（宁可多重建）；随机差分护栏实证这层不漏。
 */
const REF_LINE_TRIGGER = /\[\^[^\]\s]+\]/

/** 定义语法（行锚定）：`[label]:` / `[^…`。 */
const DEF_TRIGGER = /\[[^\]\n]*\]:/

/**
 * 围栏行（行首 3+ 反引号/波浪线，markdown-core regions.ts `FENCE` 同口径，不查
 * info 串）。脚注扫描的代码遮蔽来自 regions 的行扫描，围栏开合翻转会让下游全文
 * 重新定性（随机护栏 0xdead 步 28：文档开头插入使 ```` ```mer`mai ```` 不再开栏，
 * 全文 ref 复活——变更切片无语法字符，只有变更整行测得住）。注意 regions 的 FENCE
 * 与 lezer 对 info 串含反引号的围栏判定不一致（既有行为，全量同口径），这里只求
 * 触发器盖住 regions 的口径，不改语义。
 */
const FENCE_TRIGGER = /^`{3,}|^~{3,}/

/**
 * M1-230：增量对位邻域。返回被变更区间（A 侧 [changeFrom, changeTo]，闭端点相交）
 * 碰到的顶层子树下标区间向两侧各扩 1 棵的闭区间（clamp 到首尾）；一棵都没碰到
 * （含点插入严格落在两块间空行缝内）返回 null；尚未接入，接线后由调用方沿旧路
 * 回退全量对位。
 */
export function neighborRange(
  spans: ReadonlyArray<{ from: number; to: number }>,
  changeFrom: number,
  changeTo: number,
): { start: number; end: number } | null {
  let first = -1
  let last = -1
  for (let i = 0; i < spans.length; i += 1) {
    const span = spans[i]!
    if (span.from <= changeTo && span.to >= changeFrom) {
      if (first < 0) first = i
      last = i
    }
  }
  if (first < 0) return null
  return { start: Math.max(0, first - 1), end: Math.min(spans.length - 1, last + 1) }
}

/**
 * M1-230：块数组按 `from` 升序，二分定位「第一个 `from >= pos` 的块」下标。
 * 窗口化后窗口起点不再靠从头 cursor 推进（那是 O(文档)），改按窗口首棵子树
 * 的 from 直接定位。块不跨顶层子树（原 cursor 顺序推进依赖同一前提）。
 */
function firstBlockAtOrAfter(blocks: readonly BlockInfo[], pos: number): number {
  let lo = 0
  let hi = blocks.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (blocks[mid]!.from >= pos) hi = mid
    else lo = mid + 1
  }
  return lo
}

/**
 * M1-230 对位仪表：最近一次 `buildParsedIncremental` 的对位循环迭代计数（测试与
 * 诊断用，邻域化红绿判据与每键读数都从这里取；生产路径无分支、只做累加）。
 * - `groupSpanVisits` / `groupBlockVisits`：旧分组构建访问的旧顶层子树数 / 归组块数；
 * - `pairVisits`：新树对位遍历访问的子树数（含命中重扫）；
 * - `windowedFrames`：M1-230 邻域窗口路径成功的帧数（红笔阶段恒 0，绿笔接窗后 >0；
 *   防「永远回退全量」的静默退化——全量正确但慢，只有这个计数能测出）。
 */
export const alignmentProbe = {
  groupSpanVisits: 0,
  groupBlockVisits: 0,
  pairVisits: 0,
  windowedFrames: 0,
}

/**
 * ①a（M0-36）：`buildParsed` 的增量路径。编辑点之前的块与索引条目**原对象复用**，
 * 之后的按 delta 平移；命中区（变更区间与条目/块区间相交**或相邻**，见 `touches`）
 * 重扫、重建。安全网是三层 fail-safe，任何一层不满足就返回 null，调用方回退全量：
 *
 * 1. 总闸：旧块里出现过 html（`mergeUnclosedHtml` 读块尾后全文）、front matter 界
 *    变动、编辑落在 FM 邻域、单事务多变更（外层判定）——直接全量；
 * 2. 对位：新树顶层子树与旧分组**逐一精确配对**（平移后区间全等**且节点名全等**），
 *    配不上就全量——围栏吞并、段落合并等结构变动必然导致区间对不上；节点外的
 *    行首缩进重定性（缩进代码 ↔ 段落，随机护栏 0x4242 抓到过 4→3 空格删一格）位置
 *    会对上但名字对不上，同样落到全量路径；
 * 3. 触发：命中条目（脚注定义右侧 +2：定义可隔一个空行吸收缩进续行）、命中/新增
 *    代码块（围栏翻转会让远处定义/引用重新定性）、删改切片含配对类字符或 ref/def
 *    语法字符、变更整行含 ref（`[^…]`，label 不含空白故必同行）或定义语法或围栏
 *    行首（regions 的 FENCE 不查 info 串，围栏行文本一变下游全文重新定性）、删改含
 *    换行（行结构编辑：删空行并块等）、命中子树在旧分组里**无同名同位对应**
 *    （structureChanged：新块出现 = 结构变动，索引平移前提被打破）——链接与脚注
 *    两索引整体重建（O(条目) 的平移只在全部不命中时走）。ref 整行测是 ref 漏判的
 *    主闸：随机护栏抓到过「删除拼接使上游 `[^` 合法化、吞并下游 ref」——切片无
 *    任何配对字符、与旧 ref 不相贴，只有整行测得住。结构对应测是 def 漏判的主闸：
 *    随机护栏抓到过「空行行首补字使段落连片、编辑点上游多行 label 的 def 成形
 *    （0x7ea）」和「空行插入把段落尾部的 def 形文本切成段落开头、编辑点不在
 *    def 块内（0x1234）」——lezer 的 LinkReference label 可跨行，成形不伴随变更
 *    整行出现 `[…]:`。围栏行测是遮蔽漏判的主闸：随机护栏抓到过「开头插入使
 *    ````mer`mai` 不再开栏、全文 ref 复活」。
 *
 * 正确性契约（`scan.incremental.test.ts`）：产出与全量 `parseDocument` 逐字段相等，
 * 随机差分护栏 + 邻接危险点钉 + 复用同一性钉三组测试守着。
 */
function buildParsedIncremental(
  prev: IncrementalParse,
  tree: SyntaxTree,
  doc: string,
  ch: ChangedRange,
): {
  tree: SyntaxTree
  blocks: BlockInfo[]
  links: LinkIndex
  footnotes: FootnoteIndex
  topSpans: ReadonlyArray<TopSpan>
  /** M1-76 谱系：after 平移块的新引用 → 旧引用，懒分配（无平移块时不出键）。 */
  carried?: ReadonlyMap<BlockInfo, BlockInfo>
} | null {
  const delta = ch.toB - ch.toA - (ch.fromB - ch.fromA)

  // ---- fail-safe 总闸 ----
  if (prev.blocks.some((block) => block.kind === 'html')) return null
  const fmOld = parseFrontMatter(prev.doc)
  const fmNew = parseFrontMatter(doc)
  if ((fmOld?.to ?? -1) !== (fmNew?.to ?? -1)) return null
  if (fmNew && ch.fromA - 1 <= fmNew.to) return null

  // ---- M1-230 邻域窗口：全文级触发器任一命中即整笔回退全量 ----
  // 窗口化的安全前提＝结构变动只发生在编辑点邻域。围栏翻转、ref/def 成形、配对类
  // 字符、行结构编辑这几类都可能让远处子树重新定性（原对位循环靠逐个精确配对兜住，
  // 窗口化后远处不再逐个校验），故这些源一律回退全量——与「对位配不上就全量」同一
  // 口径：宁可多重建。
  const removed = prev.doc.slice(ch.fromA, ch.toA)
  const inserted = doc.slice(ch.fromB, ch.toB)
  const lineNew = touchedLine(doc, ch.fromB, ch.toB)
  const lineOld = touchedLine(prev.doc, ch.fromA, ch.toA)
  const remoteRisk =
    PAIR_TRIGGER.test(removed) ||
    PAIR_TRIGGER.test(inserted) ||
    REF_CHAR_TRIGGER.test(removed) ||
    REF_CHAR_TRIGGER.test(inserted) ||
    REF_LINE_TRIGGER.test(lineNew) ||
    REF_LINE_TRIGGER.test(lineOld) ||
    DEF_TRIGGER.test(lineNew) ||
    DEF_TRIGGER.test(lineOld) ||
    FENCE_TRIGGER.test(lineNew) ||
    FENCE_TRIGGER.test(lineOld) ||
    removed.includes('\n')
  const windowRange = remoteRisk ? null : neighborRange(prev.topSpans, ch.fromA, ch.toA)
  if (!windowRange) return null
  const winStart = windowRange.start
  const winEnd = windowRange.end
  const winFrom = prev.topSpans[winStart]!.from
  const winTo = prev.topSpans[winEnd]!.to

  // ---- 旧分组：只构建窗口内子树（窗口外按「结构不变」整段复用）----
  if (fmNew) {
    const fmBlock = prev.blocks[0]
    if (!fmBlock || fmBlock.kind !== 'frontmatter' || fmBlock.to !== fmNew.to) return null
    // FM 组不进 groups：FM 邻域编辑已在总闸拦下，FM 块在对位循环恒复用；
    // 进了 groups 会被当成 before 组，正文编辑永远配不上、整笔回退全量。
  }
  const blockStart = winStart === 0 ? (fmNew ? 1 : 0) : firstBlockAtOrAfter(prev.blocks, winFrom)
  let cursor = blockStart
  const windowGroups: BlockGroup[] = []
  for (let i = winStart; i <= winEnd; i += 1) {
    const child = prev.topSpans[i]!
    alignmentProbe.groupSpanVisits += 1
    const blocksIn: BlockInfo[] = []
    while (cursor < prev.blocks.length) {
      const block = prev.blocks[cursor]!
      if (block.from >= child.from && block.to <= child.to) {
        blocksIn.push(block)
        alignmentProbe.groupBlockVisits += 1
        cursor += 1
      } else break
    }
    windowGroups.push({ name: child.name, from: child.from, to: child.to, blocks: blocksIn })
  }
  const blockEnd = cursor

  // ---- 窗口内旧分组按命中三分：前 / 命中 / 后 ----
  const beforeGroups: BlockGroup[] = []
  const afterGroups: BlockGroup[] = []
  let hitCodeOrHtml = false
  for (const group of windowGroups) {
    if (touches(group.from, group.to, ch.fromA, ch.toA)) {
      if (group.blocks.some((block) => block.kind === 'code')) hitCodeOrHtml = true
      continue
    }
    if (group.to + 1 < ch.fromA) beforeGroups.push(group)
    else afterGroups.push(group)
  }

  // ---- 新树顶层子树对位：窗口内逐个精确配对/重扫，窗口外整段复用/平移 ----
  const blocks: BlockInfo[] = []
  let freshCodeOrHtml = false
  let structureChanged = false
  let beforeIndex = 0
  let afterIndex = 0
  // M1-76 谱系：after 平移分支逐块填「新引用 → 旧引用」；无平移块保持 undefined。
  let carried: Map<BlockInfo, BlockInfo> | undefined
  // M1-230 2b-1：对位遍历顺手收集顶层子树 spans，收尾复用，省一趟 topSpansOf。
  const nextSpans: TopSpan[] = []
  // 窗口前段（含 FM 块）逐块同序、区间不变，整段落位一次；窗口后段循环外整体平移。
  const preBlocks = prev.blocks.slice(0, blockStart)
  let prePlaced = false
  let preChildren = 0
  const placePre = (): void => {
    if (prePlaced) return
    prePlaced = true
    for (const block of preBlocks) blocks.push(block)
  }
  const winToNew = winTo + delta
  for (
    let child = tree.topNode.firstChild;
    child;
    child = child.nextSibling
  ) {
    if (fmNew && child.to <= fmNew.to) continue
    nextSpans.push({ from: child.from, to: child.to, name: child.name })
    if (child.to < winFrom) {
      // 窗口前段：结构未受影响，只数子树数（下方校验与旧窗口起点一致）。
      preChildren += 1
      placePre()
      continue
    }
    if (child.from > winToNew) continue
    placePre()
    alignmentProbe.pairVisits += 1
    if (touches(child.from, child.to, ch.fromB, ch.toB)) {
      // 命中子树重扫之外，还须在旧分组里找到「平移后区间 + 节点名」全等的对应：
      // 找不到说明这块是新的或被重新定性（结构变动），索引平移的前提被打破——
      // 随机护栏抓到过两类：空行行首补字使编辑点上游多行 def 成形（0x7ea）；空行
      // 插入把段落尾部的 def 形文本切成段落开头、编辑点不在 def 块内（0x1234）。
      const preFrom = child.from >= ch.toB ? child.from - delta : child.from
      const preTo = child.to >= ch.toB ? child.to - delta : child.to
      if (
        !windowGroups.some((g) => g.name === child.name && g.from === preFrom && g.to === preTo)
      )
        structureChanged = true
      const fresh = scanSubtreeBlocks(child, doc)
      if (!fresh) return null
      if (fresh.some((block) => block.kind === 'code')) freshCodeOrHtml = true
      blocks.push(...fresh)
      continue
    }
    const isBefore = child.to + 1 < ch.fromB
    const mappedFrom = isBefore ? child.from : child.from - delta
    const mappedTo = isBefore ? child.to : child.to - delta
    const group = isBefore ? beforeGroups[beforeIndex++] : afterGroups[afterIndex++]
    if (!group || group.from !== mappedFrom || group.to !== mappedTo || group.name !== child.name)
      return null
    if (isBefore) blocks.push(...group.blocks)
    else
      // M1-76 谱系：平移产出新引用（M0-36 纪律：不原地变异），逐个记「新 → 旧同内容
      // 引用」映射，块级缓存据此复用旧键串 memo（懒分配：无平移块的帧不建表）。
      for (const block of group.blocks) {
        const shifted = { ...block, from: block.from + delta, to: block.to + delta }
        ;(carried ??= new Map<BlockInfo, BlockInfo>()).set(shifted, block)
        blocks.push(shifted)
      }
  }
  placePre()
  // 窗口前段子树数必须与旧窗口起点一致：结构变动若发生在窗口外，块会错位。
  if (preChildren !== winStart) return null
  // 窗口后段：结构未受影响，旧块整段平移（M1-76 谱系逐块记 carried）。
  for (const block of prev.blocks.slice(blockEnd)) {
    const shifted = { ...block, from: block.from + delta, to: block.to + delta }
    ;(carried ??= new Map<BlockInfo, BlockInfo>()).set(shifted, block)
    blocks.push(shifted)
  }
  if (beforeIndex !== beforeGroups.length || afterIndex !== afterGroups.length) return null
  alignmentProbe.windowedFrames += 1

  // ---- 链接与脚注：四类触发任一命中就整体重建，否则 O(条目) 平移 ----
  // （removed／inserted／lineNew／lineOld 已在邻域窗口判定处算好。）
  const footnoteDefs = [...prev.footnotes.defs.values()]
  const rebuildIndexes =
    hitCodeOrHtml ||
    freshCodeOrHtml ||
    PAIR_TRIGGER.test(removed) ||
    PAIR_TRIGGER.test(inserted) ||
    REF_CHAR_TRIGGER.test(removed) ||
    REF_CHAR_TRIGGER.test(inserted) ||
    REF_LINE_TRIGGER.test(lineNew) ||
    REF_LINE_TRIGGER.test(lineOld) ||
    DEF_TRIGGER.test(lineNew) ||
    DEF_TRIGGER.test(lineOld) ||
    FENCE_TRIGGER.test(lineNew) ||
    FENCE_TRIGGER.test(lineOld) ||
    // 行结构编辑（删空行并块等）保守重建；结构变动（新块无旧对应）由上面的
    // structureChanged 兜底，def 消亡一侧另有 touches 兜底。
    removed.includes('\n') ||
    structureChanged ||
    prev.links.definitions.some((d) => touches(d.from, d.to, ch.fromA, ch.toA)) ||
    prev.footnotes.refs.some((r) => touches(r.from, r.to, ch.fromA, ch.toA)) ||
    footnoteDefs.some((d) => d.from - 1 <= ch.toA && ch.fromA <= d.to + 2)

  let links: LinkIndex
  let footnotes: FootnoteIndex
  if (rebuildIndexes) {
    links = buildLinks(tree, doc)
    footnotes = buildFootnotesFromText(doc)
  } else {
    const defs: LinkDefinition[] = []
    for (const definition of prev.links.definitions) {
      if (definition.to < ch.fromA) defs.push(definition)
      else if (definition.from >= ch.toA)
        defs.push({
          ...definition,
          from: definition.from + delta,
          to: definition.to + delta,
        })
      else return null
    }
    const references = createLinkReferenceIndex(defs)
    links = { definitions: defs, references, signature: linkReferenceSignature(references) }

    const footnoteDefMap = new Map<string, FootnoteDef>()
    for (const [label, definition] of prev.footnotes.defs) {
      if (definition.to < ch.fromA) footnoteDefMap.set(label, definition)
      else if (definition.from >= ch.toA)
        footnoteDefMap.set(label, {
          ...definition,
          from: definition.from + delta,
          to: definition.to + delta,
          contentFrom: definition.contentFrom + delta,
          contentTo: definition.contentTo + delta,
        })
      else return null
    }
    const refs: FootnoteRef[] = []
    for (const ref of prev.footnotes.refs) {
      if (ref.to < ch.fromA) refs.push(ref)
      else if (ref.from >= ch.toA)
        refs.push({ ...ref, from: ref.from + delta, to: ref.to + delta })
      else return null
    }
    footnotes = { order: prev.footnotes.order, defs: footnoteDefMap, refs }
  }

  const topSpans = nextSpans
  return carried
    ? { tree, blocks, links, footnotes, topSpans, carried }
    : { tree, blocks, links, footnotes, topSpans }
}

interface Classified {
  kind: BlockKind
  attrs: BlockAttrs
}

function classify(name: string): Classified | null {
  const atx = /^ATXHeading([1-6])$/.exec(name)
  if (atx) return { kind: 'heading', attrs: { level: Number(atx[1]) } }
  const setext = /^SetextHeading([12])$/.exec(name)
  if (setext) return { kind: 'heading', attrs: { level: Number(setext[1]) } }

  switch (name) {
    case 'Paragraph':
      return { kind: 'paragraph', attrs: {} }
    case 'Blockquote':
      return { kind: 'blockquote', attrs: {} }
    case 'BulletList':
      return { kind: 'list', attrs: { ordered: false } }
    case 'OrderedList':
      return { kind: 'list', attrs: { ordered: true } }
    case 'ListItem':
      return { kind: 'listItem', attrs: { task: false } }
    case 'Task':
      // GFM 任务项的内容包装：`- [ ] foo` 的首行在 lezer 里是 Task(TaskMarker+行内)，
      // 不是 Paragraph（TaskList 扩展把首行段落换掉了）。remark 路线里这就是
      // listItem > paragraph（parse.ts 同构），改判成 paragraph 块后两块模型同构：
      // 行内扫描门（INLINE_SCAN_KINDS 含 paragraph）放行，blockRootOf 落在与块
      // 同区间的 Task 节点上，既有 paragraph 路径全走通（M1-136）。checked 仍归
      // listItem 块的 attrsOf（沿 TaskMarker 判定），这里不带任务属性，与 remark
      // 的 paragraph 子节点一致。
      return { kind: 'paragraph', attrs: {} }
    case 'FencedCode':
      return { kind: 'code', attrs: { fenced: true, lang: '' } }
    case 'CodeBlock':
      return { kind: 'code', attrs: { fenced: false, lang: '' } }
    case 'Table':
      return { kind: 'table', attrs: {} }
    case 'HorizontalRule':
      return { kind: 'thematicBreak', attrs: {} }
    case 'HTMLBlock':
      return { kind: 'html', attrs: { block: true } }
    // 独立的 HTML 注释块在 lezer 里是 `CommentBlock`，在 remark 里仍是 `html` 节点；
    // 两条路线要对齐就都算 `html` 块（注释不渲染由 decorations 判定，见 M0-23 TY-15）。
    case 'CommentBlock':
      return { kind: 'html', attrs: { block: true } }
    default:
      return null
  }
}

function findDescendant(node: SyntaxNode, name: string): SyntaxNode | null {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === name) return child
    const nested = findDescendant(child, name)
    if (nested) return nested
  }
  return null
}

function parseAlign(delimiterRow: string): BlockAlign[] {
  const cells = delimiterRow.split('|')
  if (cells.length > 0 && cells[0].trim() === '') cells.shift()
  if (cells.length > 0 && cells[cells.length - 1].trim() === '') cells.pop()
  return cells.map((cell) => {
    const trimmed = cell.trim()
    if (!/^:?-+:?$/.test(trimmed)) return null
    const left = trimmed.startsWith(':')
    const right = trimmed.endsWith(':')
    if (left && right) return 'center'
    if (left) return 'left'
    if (right) return 'right'
    return null
  })
}

function attrsOf(node: SyntaxNode, kind: BlockKind, doc: string): BlockAttrs {
  const attrs = classify(node.name)?.attrs ?? {}
  switch (kind) {
    case 'code': {
      const info = findDescendant(node, 'CodeInfo')
      const lang = info ? (doc.slice(info.from, info.to).trim().split(/\s+/)[0] ?? '') : ''
      return { ...attrs, lang }
    }
    case 'table': {
      // 分隔行本身是 Table 的直接子节点；表头里也有 TableDelimiter（单元格的 `|`），按内容区分。
      let delimiter: SyntaxNode | null = null
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.name === 'TableDelimiter' && doc.slice(child.from, child.to).includes('-')) {
          delimiter = child
          break
        }
      }
      const align = delimiter ? parseAlign(doc.slice(delimiter.from, delimiter.to)) : []
      return { ...attrs, align, columns: align.length }
    }
    case 'listItem': {
      const marker = findDescendant(node, 'TaskMarker')
      if (!marker) return { task: false }
      const checked = /\[[xX]\]/.test(doc.slice(marker.from, marker.to))
      return { task: true, checked }
    }
    default:
      return attrs
  }
}

/**
 * 块序列：覆盖所有块级节点（不只顶层），`depth` = 祖先容器个数，顶层 0。
 * 文档顺序，容器在子块之前；叶子块不再向下扫描（行内 HTML 不会变成 html 块）。
 */
export function scanBlocks(tree: SyntaxTree, doc: string): BlockInfo[] {
  const blocks: BlockInfo[] = []

  /** lezer 的块终点会带上行尾的 `\r`；块区间约定不含换行（半开区间），去掉它。 */
  const endOf = (node: SyntaxNode): number =>
    node.to > node.from && doc[node.to - 1] === '\r' ? node.to - 1 : node.to

  /**
   * HTML 块欠闭合时把后续兄弟并进来（M0-23 CB-13）。
   *
   * CommonMark 的 HTML block type 6（`<details>`/`<div>`/`<table>` …）在**空行**处结束，
   * 所以 `<details>` 里夹空行会被 lezer 切成「html 块 + 段落 + `</details>` 正文」。
   * Typora 的口径是整块到自己的闭合标签：这里按 `htmlUnclosedTags` 的标签栈往后吞兄弟，
   * 直到平衡为止，只留一个 `html` 块——与 `parse.ts` 对 remark AST 的合并同一条规则。
   *
   * 后文根本没有同名闭合标签时不合并（保持 CommonMark 到空行为止），
   * 免得一个 `<div` 打错就把整篇文档吞成一个块。
   */
  const mergeUnclosedHtml = (
    siblings: readonly SyntaxNode[],
    index: number,
  ): { to: number; last: number } | null => {
    const first = siblings[index]!
    const start = first.from
    let last = endOf(first)

    // M0-27：代码区（FencedCode / CodeBlock 缩进 / InlineCode 行内）对标签扫描不透明——
    // 否则代码里的同名标签被当成真实开标签，`unclosed` 清不掉，整块放弃合并。
    // 树说哪些区间不透明；遮罩是等长替换，偏移不变，合并出的块区间仍是原文。
    const codeRanges: Array<{ from: number; to: number }> = []
    const collectCodeRanges = (node: SyntaxNode): void => {
      if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'InlineCode') {
        codeRanges.push({ from: node.from, to: node.to })
        return
      }
      for (let child = node.firstChild; child; child = child.nextSibling) collectCodeRanges(child)
    }
    const unclosedOf = (to: number): readonly string[] =>
      htmlUnclosedTags(maskCodeRegions(doc.slice(start, to), start, codeRanges))

    collectCodeRanges(first)
    let unclosed = unclosedOf(last)
    if (unclosed.length === 0) return null

    const rest = doc.slice(last).toLowerCase()
    if (!unclosed.some((name) => rest.includes(`</${name}`))) return null

    let lastIndex = index
    while (unclosed.length > 0 && lastIndex + 1 < siblings.length) {
      lastIndex += 1
      const next = siblings[lastIndex]!
      collectCodeRanges(next)
      last = endOf(next)
      unclosed = unclosedOf(last)
    }
    if (unclosed.length > 0) return null
    return { to: last, last: lastIndex }
  }

  const visit = (node: SyntaxNode, depth: number): void => {
    const siblings: SyntaxNode[] = []
    for (let child = node.firstChild; child; child = child.nextSibling) siblings.push(child)

    for (let index = 0; index < siblings.length; index += 1) {
      const child = siblings[index]!
      const info = classify(child.name)
      if (!info) continue
      const to = endOf(child)
      // lezer 没有数学扩展：`$$…$$` 会是普通段落，这里按与 remark-math 对齐的规则改判
      // （M1-28 A 案拆段；M1-31 起改判门为「有 math 段就拆」，全 math 与混合段都走
      // 块路径，纯文本段仍 null 维持 paragraph——口径详见 mathBlocksFromParagraph）。
      if (info.kind === 'paragraph') {
        const mathBlocks = mathBlocksFromParagraph(doc, child.from, to, depth, attrsOf(child, info.kind, doc))
        if (mathBlocks) {
          for (const block of mathBlocks) blocks.push(block)
          continue
        }
      }
      if (info.kind === 'html') {
        const merged = mergeUnclosedHtml(siblings, index)
        if (merged) {
          blocks.push({ kind: info.kind, from: child.from, to: merged.to, depth, attrs: info.attrs })
          index = merged.last
          continue
        }
      }
      blocks.push({
        kind: info.kind,
        from: child.from,
        to,
        depth,
        attrs: attrsOf(child, info.kind, doc),
      })
      if (CONTAINER_KINDS.has(info.kind)) visit(child, depth + 1)
    }
  }

  visit(tree.topNode, 0)

  // 文首 front matter（M0-19）：lezer 会把它当 hr / Setext 标题，这里改判成一个块，
  // 并把落在这个区间里的块（那条假 hr、那个假标题）丢掉。块界来自 markdown-core 的
  // `parseFrontMatter`，与 remark 路线共用同一套判定，不另扫一遍。
  const frontMatter = parseFrontMatter(doc)
  if (!frontMatter) return blocks
  const outside = blocks.filter((block) => block.from < frontMatter.from || block.to > frontMatter.to)
  return [
    { kind: 'frontmatter', from: frontMatter.from, to: frontMatter.to, depth: 0, attrs: {} },
    ...outside,
  ]
}
