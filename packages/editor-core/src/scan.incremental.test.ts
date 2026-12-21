/**
 * M0-34 方案④：增量解析对拍（TDD 先红）。
 *
 * 契约：`parseDocumentIncremental` 在任意编辑序列后的产出与同 doc 的
 * `parseDocument` **逐字段相等**（树 toString、块序列、链接定义/引用、脚注索引）。
 * 语料复用 decorations.corpora.ts（与 seam/缓存对拍同一套 33 份），外加 CRLF 与
 * 链式编辑（fragment 跨帧传递）。
 */
import { describe, expect, test } from 'vitest'
import { ChangeSet, Text } from '@codemirror/state'
import { TreeFragment, type ChangedRange } from '@lezer/common'
import { parseDocument, parseDocumentIncremental } from './scan'
import { CORPUS } from './decorations.corpora'

const rangesOf = (changes: ChangeSet): ChangedRange[] => {
  const out: ChangedRange[] = []
  changes.iterChanges((fromA, toA, fromB, toB) => out.push({ fromA, toA, fromB, toB }))
  return out
}

/** `ChangeSet.apply` 只吃 CM6 `Text`；按行重建再转回字符串（`\r` 挂在行尾，roundtrip 无损）。 */
const applyToString = (doc: string, changes: ChangeSet): string =>
  changes.apply(Text.of(doc.split('\n'))).toString()


function expectMatchesFresh(
  actual: ReturnType<typeof parseDocumentIncremental>,
  doc: string,
): void {
  const fresh = parseDocument(doc)
  expect(actual.tree.toString()).toBe(fresh.tree.toString())
  expect(actual.blocks).toEqual(fresh.blocks)
  expect(actual.links.definitions).toEqual(fresh.links.definitions)
  expect(actual.links.references).toEqual(fresh.links.references)
  expect(actual.footnotes).toEqual(fresh.footnotes)
}

/** 单步编辑后对拍。 */
function stepOnce(doc: string, change: Parameters<typeof ChangeSet.of>[0], label: string): void {
  const changes = ChangeSet.of(change, doc.length)
  const edited = applyToString(doc, changes)
  const prev = parseDocumentIncremental(null, doc)
  const next = parseDocumentIncremental(prev, edited, rangesOf(changes))
  expectMatchesFresh(next, edited)
  void label
}

/** 链式三步编辑：fragment 跨帧传递，每步都对拍；步内位置按当前 doc 长度钳制。 */
function stepChain(doc: string, changesList: ((current: string) => Parameters<typeof ChangeSet.of>[0] | null)[]): void {
  let current = doc
  let prev = parseDocumentIncremental(null, current)
  for (const make of changesList) {
    const change = make(current)
    if (!change) continue
    const cs = ChangeSet.of(change, current.length)
    current = applyToString(current, cs)
    prev = parseDocumentIncremental(prev, current, rangesOf(cs))
    expectMatchesFresh(prev, current)
  }
}

describe('parseDocumentIncremental：增量 ≡ 全量', () => {
  test('语料 33 份 × 中部插字/插段落/删尾字符', () => {
    for (const entry of CORPUS) {
      const doc = entry.doc
      const mid = Math.floor(doc.length / 2)
      stepOnce(doc, { from: mid, insert: 'x' }, `${entry.name}·插字`)
      stepOnce(doc, { from: mid, insert: '\n\n新段落 x\n' }, `${entry.name}·插段落`)
      if (doc.length > 0) {
        stepOnce(doc, { from: doc.length - 1, to: doc.length }, `${entry.name}·删尾`)
      }
    }
  })

  test('语料 33 份 × 链式三步（插字→删回→插块）', () => {
    for (const entry of CORPUS) {
      stepChain(entry.doc, [
        // 文档中部插三字（插完仍留在原地：下一步从插点删回，模拟撤字）
        (d) => ({ from: Math.floor(d.length / 2), insert: 'xyz' }),
        (d) =>
          d.length >= 3
            ? { from: Math.floor(d.length / 2) - 1, to: Math.min(Math.floor(d.length / 2) + 2, d.length) }
            : null,
        (d) => ({ from: Math.floor(d.length / 4), insert: '\n\n> 引用块\n' }),
      ])
    }
  })

  test('文档首部插入与整行删除（块界移动）', () => {
    const doc = '# 一\n\n段落一\n\n## 二\n\n段落二\n\n```\ncode\n```\n'
    stepOnce(doc, { from: 0, insert: '# 零\n\n' }, '首部插标题')
    const from = doc.indexOf('## 二')
    const to = doc.indexOf('段落二\n') + '段落二'.length
    stepOnce(doc, { from, to }, '整行删除')
  })

  test('CRLF 文档：插字与删行', () => {
    const doc = '一\r\n\r\n*em* 文本\r\n\r\n| a | b |\r\n| --- | --- |\r\n| 1 | 2 |\r\n'
    const mid = doc.indexOf('*em*') + 2
    stepOnce(doc, { from: mid, insert: 'X' }, 'CRLF 插字')
    const lineFrom = doc.indexOf('*em*')
    const lineTo = doc.indexOf('\r\n\r\n| a') + 2
    stepOnce(doc, { from: lineFrom, to: lineTo }, 'CRLF 删行')
  })

  test('中等文档（500 标题）连续十键无漂移', () => {
    const parts: string[] = []
    for (let i = 0; i < 250; i += 1) {
      parts.push(`## 标题 ${i}`, '', `段落 ${i} 有 *强调* 与 [链接](https://e/${i})`, '')
    }
    let doc = parts.join('\n')
    let prev = parseDocumentIncremental(null, doc)
    const at = doc.indexOf('段落 125 ')
    for (let i = 0; i < 10; i += 1) {
      const pos = at + i
      const cs = ChangeSet.of({ from: pos, insert: 'x' }, doc.length)
      doc = applyToString(doc, cs)
      prev = parseDocumentIncremental(prev, doc, rangesOf(cs))
      expectMatchesFresh(prev, doc)
    }
  })

  test('doc 未变（含空变更区间）整份复用，不重解析不重扫', () => {
    const doc = '# 一\n\n段落 [链接](https://a)\n'
    const p0 = parseDocumentIncremental(null, doc)
    expect(parseDocumentIncremental(p0, doc)).toBe(p0)
    expect(parseDocumentIncremental(p0, doc, [])).toBe(p0)
  })

  test('单事务两处变更（多光标，fail-safe 全量回退路径）仍逐字段相等', () => {
    const doc = '段落一 [^1]\n\n[^1]: 定义\n\n段落二 [r]\n\n[r]: https://r.example\n'
    const first = doc.indexOf('段落一') + 1
    const second = doc.indexOf('段落二') + 1
    const cs = ChangeSet.of([{ from: first, insert: 'x' }, { from: second, insert: 'y' }], doc.length)
    const edited = applyToString(doc, cs)
    const prev = parseDocumentIncremental(null, doc)
    const next = parseDocumentIncremental(prev, edited, rangesOf(cs))
    expect(rangesOf(cs).length).toBe(2)
    expectMatchesFresh(next, edited)
  })
})

/**
 * M0-36 ①a（buildParsed 增量化）的复用契约：编辑点之前的块与索引条目**原对象保留**。
 *
 * 值相等由上面的对拍口径保证；这一组钉的是「复用真的发生了」——全量重建每帧产出
 * 全新对象，此组必红。契约同时是下游（块缓存 / 投影缓存）引用稳定性的地基。
 */
describe('parseDocumentIncremental：未变区域对象复用（①a 契约）', () => {
  test('编辑前的块、链接定义、脚注定义/引用保持对象同一', () => {
    const doc = [
      '# 标题',
      '',
      '段落一有 *强调*。',
      '',
      '[ref]: https://example.com',
      '',
      '正文引用 [^1] 与 [ref]。',
      '',
      '[^1]: 脚注定义内容',
      '',
      '段落二',
    ].join('\n')
    const at = doc.indexOf('段落二') + 1
    const cs = ChangeSet.of({ from: at, insert: 'x' }, doc.length)
    const edited = applyToString(doc, cs)
    const p0 = parseDocumentIncremental(null, doc)
    const next = parseDocumentIncremental(p0, edited, rangesOf(cs))
    expectMatchesFresh(next, edited)

    // 编辑点之前（含尾随换行的安全间距）的条目原对象保留；先钉住前置条件防真空断言。
    const before = (to: number): boolean => to + 1 < at
    expect(p0.blocks.some((b) => before(b.to))).toBe(true)
    expect(p0.links.definitions.some((d) => before(d.to))).toBe(true)
    expect([...p0.footnotes.defs.values()].some((d) => before(d.to))).toBe(true)
    expect(p0.footnotes.refs.some((r) => before(r.to))).toBe(true)
    for (const block of p0.blocks) if (before(block.to)) expect(next.blocks).toContain(block)
    for (const definition of p0.links.definitions) {
      if (before(definition.to)) expect(next.links.definitions).toContain(definition)
    }
    const nextDefs = [...next.footnotes.defs.values()]
    for (const def of p0.footnotes.defs.values()) {
      if (before(def.to)) expect(nextDefs).toContain(def)
    }
    for (const ref of p0.footnotes.refs) if (before(ref.to)) expect(next.footnotes.refs).toContain(ref)
  })

  test('M1-76 谱系：after 平移块记「新引用 → 旧引用」，before 复用块与重扫块不进表', () => {
    const doc = ['# 标题', '', '段落一。', '', '段落二。', '', '段落三。'].join('\n')
    const at = doc.indexOf('段落二') + 1
    const cs = ChangeSet.of({ from: at, insert: 'x' }, doc.length)
    const edited = applyToString(doc, cs)
    const p0 = parseDocumentIncremental(null, doc)
    const next = parseDocumentIncremental(p0, edited, rangesOf(cs))
    expectMatchesFresh(next, edited)

    const carried = next.carried
    expect(carried, '单变更平移路径必须产出谱系表').toBeDefined()
    const prevSet = new Set(p0.blocks)
    const table = carried!
    let reused = 0
    let shifted = 0
    let rescanned = 0
    for (const block of next.blocks) {
      if (prevSet.has(block)) {
        // before 复用块：原引用直走 memo 腰带，不进谱系表。
        expect(table.has(block), 'before 复用块不得进谱系表').toBe(false)
        reused += 1
        continue
      }
      const old = table.get(block)
      if (!old) {
        // 重扫块（编辑点所在子树）：新引用且无旧对应，必须恰好罩住编辑点。
        expect(block.from, '无谱系的新块只能是编辑点所在块').toBeLessThanOrEqual(at)
        expect(block.to, '无谱系的新块只能是编辑点所在块').toBeGreaterThanOrEqual(at)
        rescanned += 1
        continue
      }
      // after 平移块：旧引用必须是上一帧原对象；kind/attrs/内容逐位同、区间整体平移。
      expect(prevSet.has(old), '谱系旧引用必须是上一帧的原对象').toBe(true)
      expect(old.kind).toBe(block.kind)
      expect(old.attrs).toEqual(block.attrs)
      expect(edited.slice(block.from, block.to)).toBe(doc.slice(old.from, old.to))
      const delta = block.from - old.from
      expect(delta, '本例为插入，平移必为正').toBeGreaterThan(0)
      expect(block.to - old.to).toBe(delta)
      shifted += 1
    }
    // 前置条件防真空：三类块在本例都必须实际出现；表里不许有多余条目。
    expect(reused).toBeGreaterThan(0)
    expect(shifted).toBeGreaterThan(0)
    expect(rescanned).toBeGreaterThan(0)
    for (const key of table.keys()) expect(next.blocks).toContain(key)
  })
})

/**
 * M0-36 ①a 的 fail-safe 定向钉（Chief 硬条件一）：这些场景里「编辑点之外」的索引
 * 必须被重建或正确平移——增量实现漏判任何一条就是静默渲错。全部走既有对拍口径。
 */
describe('parseDocumentIncremental：邻接与危险点（①a fail-safe）', () => {
  test('脚注定义行尾紧贴插字（定义内容延长）', () => {
    const doc = '正文 [^1] 引用\n\n[^1]: 脚注定义\n\n尾段\n'
    stepOnce(doc, { from: doc.indexOf('脚注定义') + 4, insert: '续' }, '定义行尾插字')
  })

  test('定义后隔一个空行的行首插缩进（吸收为续行，命中窗 +2 的场景）', () => {
    const doc = '正文 [^1] 引用\n\n[^1]: 脚注定义\n\n尾段\n'
    stepOnce(doc, { from: doc.indexOf('尾段'), insert: '  ' }, '空行后行首缩进续行化')
  })

  test('删代码块开头围栏（块内 `[a]: b` 变成真定义）', () => {
    const doc = '前文\n\n```\n[a]: https://in-code.example\n```\n\n尾段 [x]\n'
    stepOnce(doc, { from: 5, to: 9 }, '删开头围栏放定义出笼')
  })

  test('文首加未闭合围栏（下方定义被吞进代码块）', () => {
    const doc = '段落\n\n[a]: https://x.example\n\n尾段\n'
    stepOnce(doc, { from: 0, insert: '```\n' }, '加围栏吞定义')
  })

  test('文末补一个反引号（行内代码配对翻转远处脚注引用的遮蔽）', () => {
    const doc = '正文 [^1] 引用\n\n尾段 ` 开引号\n'
    stepOnce(doc, { from: doc.length - 1, insert: '`' }, '反引号配对翻转遮蔽')
  })

  test('html 未闭合合并块内编辑（合并决策读块尾之后的全文）', () => {
    const doc = '<div>\n内容一\n\n内容二\n</div>\n\n尾段 [y]\n\n[y]: https://y.example\n'
    stepOnce(doc, { from: doc.indexOf('内容二') + 1, insert: 'x' }, 'html 合并块内编辑')
  })

  test('front matter 闭合行删除（FM 判定翻转，正文重新遮蔽）', () => {
    const doc = '---\ntitle: x\n---\n\n# 后文\n'
    stepOnce(doc, { from: 13, to: 17 }, 'FM 闭合行删除')
  })

  test('删空格使上游 [^ 合法化、吞并下游 ref（随机护栏 0x5eed 步 3 的最小复现）', () => {
    // 前文档 `[^ 与…[^x]]`：上游 `[^` 因 label 前导空格非法；删除空格后上游 ref 成形，
    // 把下游 `[^x]` 整个吞进 label——变更切片无配对字符、与旧 ref 不相贴，纯平移必漏。
    const doc = '正文[^ 与未定义[^x] 尾\n'
    const from = doc.indexOf('^ ') + 1
    stepOnce(doc, { from, to: from + 2 }, '上游 [^ 合法化吞并下游 ref')
  })

  test('删字符拼接 [ 与 ^ 成新 ref（对偶方向：两个括号都在变更区外）', () => {
    // `[a^x]` 不是 ref；删 `a` 后 `[` 与 `^` 拼接成 `[^x]`。切片只有普通字符。
    const doc = '前 [a^x] 后\n'
    stepOnce(doc, { from: doc.indexOf('a'), to: doc.indexOf('a') + 1 }, '[ 与 ^ 拼接成 ref')
  })

  test('[^] 空 label 补字成新 ref（插入方向，切片无括号）', () => {
    // `[^]` 空 label 不匹配 `[^\]\s]+`（至少 1 字符）；紧贴 `^` 插入 `x` 后成 ref。
    const doc = '前 [^] 后\n'
    stepOnce(doc, { from: doc.indexOf('^') + 1, insert: 'x' }, '空 label 补字成 ref')
  })

  test('空行行首补字使段落连片、编辑点上游多行 label 的 def 成形（随机护栏 0x7ea 步 26 的最小复现）', () => {
    // 前文档空行阻断段落：`[\nab` 与 `cd]: e` 各自成段、def 不成形。空行行首插入
    // `x` 后段落连片，lezer 的 LinkReference label 可跨行（软换行拼接），多行 def
    // 从编辑点上游的 `[` 成形——变更切片无语法字符、变更整行无 `[…]:`，只有
    // 落点顶层块名是 LinkReference 测得住。
    const doc = '[\nab\n\ncd]: e\n'
    stepOnce(doc, { from: doc.indexOf('\ncd') + 1, insert: 'x' }, '空行补字促成多行 def')
  })

  test('缩进 4→3 空格：缩进代码块变段落（随机护栏 0x4242 步 0 的最小复现）', () => {
    // lezer 的 CodeBlock 从首个非空格字符起，行首缩进不在节点内——删一格落在节点
    // 外的间隙，平移后区间完全对上，但块定性翻了（CodeBlock→Paragraph）。
    // 配对必须连节点名一起比，否则旧的 kind:"code" 被原样复用。
    const doc = '段前\n\n    const a = 1\n'
    stepOnce(doc, { from: 4, to: 5 }, '缩进 4→3 空格翻定性')
  })

  test('文档开头插入使首行不再开栏、全文 ref 复活（随机护栏 0xdead 步 28 的最小复现）', () => {
    // regions.ts 的 FENCE（行首 3+ 反引号/波浪线，不查 info 串）比 lezer 宽：
    // ````mer`mai` 在 regions 眼里开栏、lezer 眼里是段落。行首补 `*em*` 后不再
    // 开栏，下游全文的脚注遮蔽重算——变更切片无语法字符，只有变更整行测得住。
    const doc = '```mer`mai\n\n粘\n[^ew]\n``\n'
    stepOnce(doc, { from: 0, insert: '*em*' }, '首行开栏翻转')
  })
})

/**
 * M1-31 混合拆段族对拍（Architect 评审要求，钉 M0-36 三路一致纪律）：
 * 列表/段落 + 无空行 `$$` 的混合段是 scan 改判层新增的拆段路径，增量侧
 * fragment 复用必须与全量逐字段相等——编辑打在拆出面内（公式体/列表文字）、
 * 打在围栏上（拆段翻转）都要对拍。哨兵先验拆段确实发生，防空转全绿。
 */
describe('parseDocumentIncremental：M1-31 混合拆段族对拍', () => {
  const FAMILY = [
    { name: '四行件', doc: '- 项 7\n$$\nx=8\n$$\n' },
    { name: '有序列表', doc: '1. 第一项\n$$\nx=1\n$$\n' },
    { name: '嵌套列表', doc: '- 外层\n  - 内层\n$$\nx=1\n$$\n' },
    { name: '顶层夹正文', doc: '前文\n$$\na^2\n$$\n后文' },
  ]

  test('哨兵：四族 doc 全量侧都拆出 mathBlock（防空转全绿）', () => {
    for (const { doc } of FAMILY) {
      expect(parseDocument(doc).blocks.some((b) => b.kind === 'mathBlock')).toBe(true)
    }
  })

  test('族内四件 × 段内插字/删开栏/公式体插字：增量 ≡ 全量', () => {
    for (const { name, doc } of FAMILY) {
      stepOnce(doc, { from: 2, insert: 'x' }, `${name}·段内插字`)
      stepOnce(doc, { from: doc.indexOf('$$'), to: doc.indexOf('$$') + 2 }, `${name}·删开栏`)
      const body = doc.indexOf('\n', doc.indexOf('$$')) + 1
      stepOnce(doc, { from: body, insert: 'y' }, `${name}·公式体插字`)
    }
  })

  test('链式三步：公式体插字→删回→删闭栏（fragment 跨帧传拆段块）', () => {
    for (const { name, doc } of FAMILY) {
      stepChain(doc, [
        (d) => ({ from: d.indexOf('$$') + 3, insert: 'k' }),
        (d) => ({ from: d.indexOf('$$') + 3, to: d.indexOf('$$') + 4 }),
        (d) => {
          const close = d.lastIndexOf('$$')
          return close >= 0 ? { from: close, to: close + 2 } : null
        },
      ])
      void name
    }
  })
})

/**
 * M0-36 ①a 的随机差分护栏（Chief 硬条件二）：33 语料 × 定种子随机编辑序列，
 * 每步对拍「增量 ≡ 全量」逐字段相等。定种子（mulberry32）保证 CI 可复现；
 * 30% 的编辑位置偏置到 `[^` / `]:` 邻域，专打定义/脚注附近的误判。
 * 进普通回归钉，不是绊线。
 */
describe('parseDocumentIncremental：随机差分护栏（①a）', () => {
  const mulberry32 = (seed: number): (() => number) => {
    let state = seed >>> 0
    return () => {
      state = (state + 0x6d2b79f5) | 0
      let t = Math.imul(state ^ (state >>> 15), 1 | state)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  // 触发字符与结构变化都在内：反引号/波浪线（配对与围栏）、尖括号（html 块）、
  // 反斜杠（转义）、缩进（续行/缩进代码）、定义与脚注语法本身。
  const SNIPPETS = [
    'x',
    '汉字',
    '*em*',
    '`code`',
    '`',
    '[new]: https://s.example',
    '  缩进',
    '\n> 引用\n',
    '\n```\n围栏\n',
    '\n[^n]: 新脚注\n',
    '\\',
    '<div>\n',
    '\t',
  ] as const

  const markersOf = (doc: string): number[] => {
    const out: number[] = []
    for (const marker of [/\[\^/g, /\]:/g]) {
      for (const match of doc.matchAll(marker)) out.push(match.index)
    }
    return out
  }

  const pickPosition = (random: () => number, doc: string): number => {
    const markers = markersOf(doc)
    if (markers.length > 0 && random() < 0.3) {
      const base = markers[Math.floor(random() * markers.length)]!
      return Math.max(0, Math.min(doc.length, base + Math.floor(random() * 7) - 3))
    }
    return Math.floor(random() * (doc.length + 1))
  }

  const runSequence = (seed: number): void => {
    const random = mulberry32(seed)
    for (const entry of CORPUS) {
      const steps = entry.doc.length > 4000 ? 5 : 14
      let doc = entry.doc
      let prev = parseDocumentIncremental(null, doc)
      for (let step = 0; step < steps; step += 1) {
        const pos = pickPosition(random, doc)
        const roll = random()
        let change: Parameters<typeof ChangeSet.of>[0]
        if (roll < 0.38) {
          change = { from: pos, insert: SNIPPETS[Math.floor(random() * SNIPPETS.length)]! }
        } else if (roll < 0.66 && doc.length > 2) {
          const span = Math.min(1 + Math.floor(random() * 5), doc.length - pos)
          if (span <= 0) continue
          change = { from: pos, to: pos + span }
        } else if (roll < 0.94) {
          change = { from: pos, insert: '\n\n粘贴\n\n多行段落\n' }
        } else {
          // 5%：单事务两处变更，走 fail-safe 全量回退路径也要对拍相等。
          const other = Math.floor(random() * (doc.length + 1))
          const [low, high] = pos <= other ? [pos, other] : [other, pos]
          change = [{ from: low, insert: 'x' }, { from: high, insert: 'y' }]
        }
        const cs = ChangeSet.of(change, doc.length)
        const edited = applyToString(doc, cs)
        prev = parseDocumentIncremental(prev, edited, rangesOf(cs))
        expectMatchesFresh(prev, edited)
        doc = edited
      }
    }
  }

  test('种子 0x5eed：每步增量 ≡ 全量（含定义/脚注邻域偏置）', () => {
    runSequence(0x5eed)
  })

  test('种子 0xbeef：同口径第二组，防单一种子侥幸', () => {
    runSequence(0xbeef)
  })

  test('种子 0x9999：掀出 fragment 复用树门盲区（表格 flush kill）的种子，常驻防回归', () => {
    runSequence(0x9999)
  })
})

/**
 * M0-36 ①a 树串护栏的具名固定用例（Chief 附加条件②）：0x9999 家族的实证形状。
 *
 * 背景（ADR-0009）：@lezer/markdown 1.8.1 的 fragment 复用不查「闭合该节点的打断
 * 构造还活着」。表格分隔行被表内编辑打失效（flush kill）时，当年被表格闭合的旧
 * 段落作为「已完成块」被错误复用——F1a 实证：增量保留旧 `Paragraph[210,214)` 并把
 * 表格溶解后的内容重析成新 `Paragraph[215,228)`，全量是合并的 `Paragraph[210,228)`，
 * 树串从结构处分叉。既有随机护栏（0x5eed/0xbeef）的编辑序列踩不到这个形状：
 * 对拍口径（含树串 toString）早就测得住，缺的是踩得到它的用例，这组就是。
 *
 * 加垫说明：文档离编辑点 minGap（128 字符量级）内没有足够旧内容时，整个 fragment
 * 被丢弃、复用路径根本不参与、对拍必然相等——用例会空转全绿。所以每个用例两侧
 * 垫独立小段落（`w\n\n`，空行相隔、不会与被测结构合并），哨兵用例另断言编辑窗内
 * fragment 确实存活。F1 四变体全部分叉（垫前/垫后/垫量/忠实形），S1/S2 对照与
 * F3/H1/F2 证伪组逐一对过：对照的 fragment 两侧 piece 都活着，不是空转的绿。
 */
describe('parseDocumentIncremental：表格 flush kill 家族（0x9999，具名固定用例）', () => {
  const PAD = 'w\n\n'
  const pad = (n: number): string => PAD.repeat(n)
  // '-|' 在 shape[9,11)；'-|' 行行尾插 y 使分隔行失效 → 表格溶解、前段应吞并其后各行
  const shape = 'para\n| h\n-|\n| 1\n'
  const shapeBlank = 'para\n\n| h\n-|\n| 1\n' // 对照：空行隔开，插点 +1
  const quoteShape = 'para\n> q\n' // '> ' 在 [5,7)
  const headShape = 'para\n# h\n' // '# ' 在 [5,7)
  const fenceShape = '```\ncode\n```\nafter\n' // 闭合围栏行 [9,13)
  const faithful = '粘贴\n\n多行落`c]ode`\n|-  -<d iv>\n-|\n| 1\n\n粘贴\n\n' // '-|' 在 [27,29)，插 29

  test('哨兵：F1a 的编辑窗内 fragment 存活、pre 顶层含表格（防空转全绿）', () => {
    const doc = pad(70) + shape + pad(10)
    const pos = 70 * PAD.length + 11
    const prev = parseDocumentIncremental(null, doc)
    const cs = ChangeSet.of({ from: pos, insert: 'y' }, doc.length)
    const window = [pos - 40, pos + 40] as const
    const frags = TreeFragment.applyChanges(prev.fragments, rangesOf(cs))
    expect(
      frags.some((f) => f.to >= window[0] && f.from <= window[1]),
    ).toBe(true)
    let hasTable = false
    for (let node = prev.tree.topNode.firstChild; node; node = node.nextSibling) {
      if (node.name === 'Table' && node.from <= pos && pos <= node.to) hasTable = true
    }
    expect(hasTable).toBe(true)
  })

  test('F1a 表格 flush kill（垫70+10）：增量 ≡ 全量', () => {
    stepOnce(pad(70) + shape + pad(10), { from: 70 * PAD.length + 11, insert: 'y' }, 'F1a')
  })

  test('F1b 表格 flush kill（只垫前70）：增量 ≡ 全量', () => {
    stepOnce(pad(70) + shape, { from: 70 * PAD.length + 11, insert: 'y' }, 'F1b')
  })

  test('F1c 表格 flush kill（垫50+50）：增量 ≡ 全量', () => {
    stepOnce(pad(50) + shape + pad(50), { from: 50 * PAD.length + 11, insert: 'y' }, 'F1c')
  })

  test('F1d 表格 flush kill（doc_173 忠实形）：增量 ≡ 全量', () => {
    stepOnce(pad(70) + faithful + pad(10), { from: 70 * PAD.length + 29, insert: 'y' }, 'F1d')
  })

  test('S1 对照：空行隔开的表格，同位插字增量 ≡ 全量', () => {
    stepOnce(pad(70) + shapeBlank + pad(10), { from: 70 * PAD.length + 12, insert: 'y' }, 'S1')
  })

  test('F3 证伪组：引用 flush（删 >）不复现树分叉', () => {
    const pos = 70 * PAD.length + 5
    stepOnce(pad(70) + quoteShape + pad(10), { from: pos, to: pos + 2 }, 'F3')
  })

  test('H1 证伪组：标题 flush（删 #）不复现树分叉', () => {
    const pos = 70 * PAD.length + 5
    stepOnce(pad(70) + headShape + pad(10), { from: pos, to: pos + 2 }, 'H1')
  })

  test('F2 证伪组：删闭合围栏（吞并方向）不复现树分叉', () => {
    const pos = 70 * PAD.length + 9
    stepOnce(pad(70) + fenceShape + pad(10), { from: pos, to: pos + 4 }, 'F2')
  })

  test('S2 对照：围栏正常收尾、代码内容内编辑增量 ≡ 全量', () => {
    stepOnce(pad(70) + fenceShape + pad(10), { from: 70 * PAD.length + 7, insert: 'x' }, 'S2')
  })
})
