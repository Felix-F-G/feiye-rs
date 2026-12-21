/**
 * 编辑期代码高亮（M0-25）。
 *
 * 口径：
 * - 只给**非活动**代码块染色（活动块显示源码，高亮要撤掉），所以高亮不进 CM6 的
 *   `syntaxHighlighting()` 全局管线，而是按块算装饰区间，与预览装饰同源；
 * - 语言按需 `import()`，解析结果按 `<langId>\0<text>` 记忆化；未加载完成时返回
 *   `null`（该帧不染色），加载完成后通知订阅者重算（同一微任务批的完成合并为
 *   一次通知，M1-29）——一帧空白，不会卡输入；
 * - 解析抛错 / 语言加载失败 → 缓存空数组 = 纯文本降级，不显示错误占位。
 *
 * 颜色一律走 token（`--md-syn-*`，见 `theme.ts`），本模块只管类和区间。
 */
import type { Parser } from '@lezer/common'
import { highlightTree, tagHighlighter, tags } from '@lezer/highlight'
import { loadLanguage, type CodeLanguage } from './languages'

export interface SyntaxSpan {
  readonly from: number
  readonly to: number
  readonly className: string
}

/** `--md-syn-*` 十二组在编辑期的类名映射（与导出期高亮的 scope 组一一对应）。 */
export const SYNTAX_HIGHLIGHTER = tagHighlighter([
  {
    tag: [
      tags.keyword,
      tags.controlKeyword,
      tags.definitionKeyword,
      tags.moduleKeyword,
      tags.operatorKeyword,
      tags.self,
      tags.modifier,
    ],
    class: 'cm-md-syn-keyword',
  },
  {
    tag: [tags.string, tags.special(tags.string), tags.regexp, tags.escape],
    class: 'cm-md-syn-string',
  },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment, tags.meta],
    class: 'cm-md-syn-comment',
  },
  {
    tag: [tags.number, tags.integer, tags.float],
    class: 'cm-md-syn-number',
  },
  {
    tag: [tags.bool, tags.null, tags.atom, tags.constant(tags.variableName)],
    class: 'cm-md-syn-constant',
  },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.macroName],
    class: 'cm-md-syn-function',
  },
  {
    tag: [tags.typeName, tags.className, tags.namespace],
    class: 'cm-md-syn-type',
  },
  {
    tag: [tags.variableName, tags.propertyName, tags.labelName],
    class: 'cm-md-syn-variable',
  },
  {
    tag: [
      tags.operator,
      tags.arithmeticOperator,
      tags.logicOperator,
      tags.compareOperator,
      tags.updateOperator,
      tags.derefOperator,
    ],
    class: 'cm-md-syn-operator',
  },
  {
    tag: [tags.punctuation, tags.bracket, tags.separator],
    class: 'cm-md-syn-punctuation',
  },
  { tag: tags.tagName, class: 'cm-md-syn-tag' },
  { tag: [tags.attributeName, tags.attributeValue], class: 'cm-md-syn-attribute' },
])

/** 纯函数：给定 parser 与文本，出 `SyntaxSpan[]`（偏移相对文本起点）。 */
export function highlightText(parser: Parser, text: string): SyntaxSpan[] {
  const spans: SyntaxSpan[] = []
  highlightTree(parser.parse(text), SYNTAX_HIGHLIGHTER, (from, to, className) => {
    spans.push({ from, to, className })
  })
  return spans
}

/**
 * 缓存上限：源码块文本变化频繁（打字）。超限单条淘汰最老键（Map 插入序 FIFO），
 * 不整表清空（M1-98）：整表清空让 N>上限的文档落进「回填→淘汰→通知→全篇重算」
 * 的微任务级轮转（QA 实测边界 200 块活／201 块三发全挂死）。
 * 上限沿革（Chief 2026-11-18 群令）：200→2048→4096——4096 让 ≤4096 块的文档装载
 * 一轮收敛（50k 实体档 2,255 块入界）。>4096 块的同型不收敛轮转（每轮回填
 * miss＝N−4096 条、淘汰又打掉上轮回填的条目）已由 M1-99 / ADR-0020 终止：淘汰
 * 键登记进 `cappedOut`、重填批静默，轮转失去「回填→广播→重算→再 miss」燃料。
 * 有界降级契约（Decision 3）：>cap 装载只保最后 cap 条，淘汰洞不承诺最终染色
 * （产品消费方有视口门重门兜底，ADR-0020 残余风险①）；0.10.0 交付说明「机理未
 * 根治」的表述由本票收口。
 */
const MAX_CACHED_BLOCKS = 4096

const cache = new Map<string, readonly SyntaxSpan[]>()
const pending = new Set<string>()
/**
 * 淘汰登记（M1-99 / ADR-0020 Decision 1）：被 FIFO 淘汰的 key 记在这里，其**重填
 * 批不广播**。N>cap 装载的收敛轮里，回填的 miss 恰是上轮被淘汰的键——不登记的
 * 话每次重填都广播，消费方全篇重调又发起同批 miss，微任务级自激轮转（红测实证：
 * N=cap+1 起每轮恰一洞移动一位、60 轮闸打满）。登记后重填静默，轮转失去燃料；
 * 重填完成即出集恢复正式身份，该 key 下次合法 miss（编辑）照常广播。
 * 与 cache 同生命周期：`clearSyntaxCache`（换文档／整表重建）同清（Decision 2，
 * 换文档腿验收必含——跨文档逐字节相同块的碰撞面靠同清堵死）。
 */
const cappedOut = new Set<string>()
const listeners = new Set<() => void>()

/**
 * 通知合批（M1-29 层 a）：同一轮微任务里完成的块只通知一次。
 *
 * 同一语言的 N 个块挂在同一个 `loadLanguage` promise 上，完成时在同一个微任务
 * 批里逐个落缓存；逐条通知会让预览管线对每条都全篇重算（1+N 放大器）。改为
 * 第一个完成者排一个微任务 flush——排在所有已入队完成回调之后，本批全部落缓存
 * 后统一通知一次；不同语言/不同时刻完成各自成批，各通知一次。
 */
let flushScheduled = false

function notifyBatched(): void {
  if (flushScheduled) return
  flushScheduled = true
  queueMicrotask(() => {
    flushScheduled = false
    for (const listener of [...listeners]) listener()
  })
}

/** 订阅「有语言加载完成」；返回退订函数。预览插件用它触发重算。 */
export function onSyntaxUpdate(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * 取某个代码块的染色区间。
 *
 * - 命中缓存 → 直接返回（可能为空数组 = 纯文本降级）；
 * - 首次调用 → 启动加载并返回 `null`，加载完成后回调订阅者；
 * - 命中「加载中」→ 也返回 `null`，不重复发起。
 */
export function syntaxSpans(language: CodeLanguage, text: string): readonly SyntaxSpan[] | null {
  const key = `${language.id}\u0000${text}`
  const cached = cache.get(key)
  if (cached) return cached
  if (pending.has(key)) return null

  pending.add(key)
  void loadLanguage(language).then((support) => {
    pending.delete(key)
    let spans: readonly SyntaxSpan[] = []
    if (support) {
      try {
        spans = highlightText(support.language.parser, text)
      } catch {
        // 解析抛错 = 该块纯文本，不弹窗、不阻塞输入。
        spans = []
      }
    }
    if (cache.size >= MAX_CACHED_BLOCKS) {
      // 单条 FIFO 淘汰：Map 迭代序＝插入序，第一个 key 即最老。miss 的 key 不在
      // 缓存、不会重复 set，插入序稳定。整表 clear() 是 M1-88 活锁病根，别改回去。
      const oldest = cache.keys().next().value
      if (oldest !== undefined) {
        cache.delete(oldest)
        cappedOut.add(oldest) // 淘汰登记（ADR-0020 Decision 1）：其重填批静默。
      }
    }
    cache.set(key, spans)
    // 重填判（ADR-0020 Decision 1）：key 曾被淘汰＝收敛轮重填，静默不广播（终止
    // 自激轮转的唯一燃料面）；合法 fill 照常广播。delete 即出集＝恢复正式身份，
    // 下次编辑该块的合法 miss 照常广播。混批语义（Decision 4）：批内任一合法
    // fill 已排 flush，本批照常广播一次；全重填批才静默。
    if (!cappedOut.delete(key)) notifyBatched()
  })
  return null
}

/** 测试与主题切换用：清空染色缓存（加载器缓存另在 `languages.ts`）。 */
export function clearSyntaxCache(): void {
  cache.clear()
  pending.clear()
  cappedOut.clear() // 同清（ADR-0020 Decision 2）：换文档不留旧淘汰史，堵跨文档碰撞面。
}
