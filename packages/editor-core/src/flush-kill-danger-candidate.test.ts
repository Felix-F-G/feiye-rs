/**
 * M1-232 第 1 步：`flushKillDanger` 候选定位（用 `topSpans` 把每键全表扫缩到「与变更
 * 窗口相交的顶层子树内的块」）。
 *
 * 等价性是硬要求：本笔是纯成本改写，不是收窄 ADR-0009 A 宽门的判定面。测试内保留
 * 改前实现的逐行 oracle（全表扫），对真实解析出的 `blocks`／`topSpans` 逐例对拍；
 * 随机腿定种子，进普通回归钉。
 */
import { describe, expect, test } from 'vitest'
import { type ChangedRange } from '@lezer/common'
import { flushKillDangerOf, parseDocument, type IncrementalParse } from './scan'

type Prev = Pick<IncrementalParse, 'doc' | 'blocks' | 'topSpans'>

/** 改前实现（逐行复制自 M1-230 落地版 `flushKillDanger`）：全表扫，判据一条不改。 */
function oracle(prev: Pick<IncrementalParse, 'doc' | 'blocks'>, changed: readonly ChangedRange[]): boolean {
  const touches = (from: number, to: number, hitFrom: number, hitTo: number): boolean =>
    from - 1 <= hitTo && hitFrom <= to + 1
  const blocks = prev.blocks
  for (let i = 1; i < blocks.length; i += 1) {
    const block = blocks[i]!
    const previous = blocks[i - 1]!
    if (previous.depth !== block.depth) continue
    if (previous.kind !== 'paragraph' && previous.kind !== 'mathBlock') continue
    const gap = prev.doc.slice(previous.to, block.from)
    if ((gap.match(/\r\n|\n/g) ?? []).length >= 2) continue
    for (const ch of changed) {
      if (touches(block.from, block.to, ch.fromA, ch.toA)) return true
    }
  }
  return false
}

function prevOf(doc: string): Prev {
  const parsed = parseDocument(doc)
  return { doc, blocks: parsed.blocks, topSpans: parsed.topSpans }
}

const mulberry32 = (seed: number): (() => number) => {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 随机文档：块种类 × 缝隙换行数 ×（可选）容器嵌套，专打「同层相邻＋缝隙」判定面。 */
function randomDoc(random: () => number): string {
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(random() * xs.length)]!
  const para = (n: number): string => pick([`段落${n}一行`, `段落${n}首行\n第二行${n}`, `**粗**${n}与\`code${n}\``])
  const pieces: string[] = []
  const count = 1 + Math.floor(random() * 8)
  for (let n = 0; n < count; n += 1) {
    const roll = random()
    if (roll < 0.4) pieces.push(para(n))
    else if (roll < 0.55) pieces.push(`${'#'.repeat(1 + Math.floor(random() * 3))} 标题${n}`)
    else if (roll < 0.66) pieces.push('```js\nconst a' + n + ' = ' + n + '\n```')
    else if (roll < 0.74) pieces.push('$$\nx' + n + ' = ' + n + '\n$$')
    else if (roll < 0.81) pieces.push('| a | b |\n| --- | --- |\n| ' + n + ' | ' + n + ' |')
    else if (roll < 0.87) pieces.push(`> 引用${n}一\n> 引用${n}二`)
    else if (roll < 0.93) pieces.push(`- 项${n}一\n- 项${n}二`)
    // 未闭合 html：`mergeUnclosedHtml` 把紧随其后的兄弟并进同一个 html 块，块区间跨多棵
    // 顶层子树（QA 反例的形态来源）。漏掉这一档，随机构造就打不出「块跨 span」。
    else pieces.push(`<div class="m${n}">\n\nhtml${n}段\n\n</div>`)
    // 缝隙：0／1／2 个换行——单换行是 flush 吸收可成立的那类形态。
    const gapRoll = random()
    pieces.push(gapRoll < 0.45 ? '\n' : gapRoll < 0.85 ? '\n\n' : '\n\n\n')
  }
  return pieces.join('')
}

function randomChanges(random: () => number, len: number): readonly ChangedRange[] {
  const make = (): ChangedRange => {
    const at = Math.floor(random() * (len + 1))
    const roll = random()
    if (roll < 0.5) return { fromA: at, toA: at, fromB: at, toB: at }
    if (roll < 0.8) {
      const del = 1 + Math.floor(random() * 24)
      const toA = Math.min(len, at + del)
      return { fromA: at, toA, fromB: at, toB: at }
    }
    const toA = Math.min(len, at + Math.floor(random() * 8))
    return { fromA: at, toA, fromB: at, toB: at + 3 }
  }
  const n = random() < 0.75 ? 1 : 2
  return Array.from({ length: n }, make)
}

describe('flushKillDanger 候选定位：与改前全表扫逐例等价（M1-232）', () => {
  test('随机差分 2,000 例：返回值逐例相同，且真/假两侧都有覆盖', () => {
    const random = mulberry32(0x232)
    let trueCount = 0
    let falseCount = 0
    for (let round = 0; round < 2000; round += 1) {
      const doc = randomDoc(random)
      const prev = prevOf(doc)
      const changed = randomChanges(random, doc.length)
      const expected = oracle(prev, changed)
      const actual = flushKillDangerOf(prev, changed)
      expect(actual, `doc=${JSON.stringify(doc)} changed=${JSON.stringify(changed)}`).toBe(expected)
      if (expected) trueCount += 1
      else falseCount += 1
    }
    // 两侧都要有：否则「全 false」也能让对拍全绿，等于没测判定面。
    expect(trueCount).toBeGreaterThan(200)
    expect(falseCount).toBeGreaterThan(200)
  })

  test('定向：缝隙单换行的同层相邻块（段落＋紧贴标题），命中后续块 → true；差一字符不命中 → false', () => {
    // 连续两行纯文本会并入同一段落（软换行），造不出「同层两块隔 1 个换行」——
    // 用段落＋紧贴标题：blocks = [para 0-4, heading 5-11]，缝隙 "\n" 恰 1 个换行。
    const doc = 'aaaa\n# bbbb'
    const prev = prevOf(doc)
    // 第二块 from = 5（`touches` 下界 from-1 = 4）。
    expect(oracle(prev, [{ fromA: 4, toA: 4, fromB: 4, toB: 5 }])).toBe(true)
    expect(flushKillDangerOf(prev, [{ fromA: 4, toA: 4, fromB: 4, toB: 5 }])).toBe(true)
    expect(oracle(prev, [{ fromA: 3, toA: 3, fromB: 3, toB: 4 }])).toBe(false)
    expect(flushKillDangerOf(prev, [{ fromA: 3, toA: 3, fromB: 3, toB: 4 }])).toBe(false)
  })

  test('定向：缝隙含空行（≥2 换行）→ 两版都 false', () => {
    const doc = 'aaaa\n\nbbbb'
    const prev = prevOf(doc)
    const ch: readonly ChangedRange[] = [{ fromA: 6, toA: 6, fromB: 6, toB: 7 }]
    expect(oracle(prev, ch)).toBe(false)
    expect(flushKillDangerOf(prev, ch)).toBe(false)
  })

  test('定向：嵌套容器内的编辑（祖先块相交、候选跨 span）与改前同值', () => {
    const doc = '> 引用一\n> 引用二\n> 引用三\n\n段落尾'
    const prev = prevOf(doc)
    for (let at = 0; at <= doc.length; at += 1) {
      const ch: readonly ChangedRange[] = [{ fromA: at, toA: at, fromB: at, toB: at }]
      expect(flushKillDangerOf(prev, ch), `at=${at}`).toBe(oracle(prev, ch))
    }
  })

  test('定向：删除区间（toA < fromA）跨块时与改前同值', () => {
    const doc = '段落甲\n段落乙一行\n段落丙\n\n段落丁'
    const prev = prevOf(doc)
    for (let at = 0; at < doc.length; at += 1) {
      const toA = Math.min(doc.length, at + 6)
      const ch: readonly ChangedRange[] = [{ fromA: at, toA, fromB: at, toB: at }]
      expect(flushKillDangerOf(prev, ch), `at=${at}`).toBe(oracle(prev, ch))
    }
  })

  test('定向：front matter／嵌套容器逐位置对拍（覆盖「候选为空退回全表」与跨 span 两条路）', () => {
    const docs = [
      '---\na: 1\n---\n正文甲\n# 紧贴',
      '---\ntitle: x\n---\n\npara\n# 紧贴',
      '> 引用一\n> 引用二\n\n- 项一\n- 项二\n\n段落尾',
      '前段\n# 标题\n```js\nx\n```\n$$\ny\n$$\n| a |\n| --- |\n| 1 |',
    ]
    for (const doc of docs) {
      const prev = prevOf(doc)
      for (let at = 0; at <= doc.length; at += 1) {
        const ch: readonly ChangedRange[] = [{ fromA: at, toA: at, fromB: at, toB: at }]
        expect(flushKillDangerOf(prev, ch), `${JSON.stringify(doc)} at=${at}`).toBe(oracle(prev, ch))
      }
    }
  })

  test('定向：空文档与单块文档 → false（候选区间为空不误判）', () => {
    for (const doc of ['', '只有一个段落']) {
      const prev = prevOf(doc)
      const ch: readonly ChangedRange[] = [{ fromA: 0, toA: doc.length, fromB: 0, toB: 0 }]
      expect(flushKillDangerOf(prev, ch)).toBe(false)
      expect(oracle(prev, ch)).toBe(false)
    }
  })

  test('定向：多变更区间取并，任一相交即 true，与改前同值', () => {
    const doc = '甲甲甲\n乙乙乙\n丙丙丙'
    const prev = prevOf(doc)
    const ch: readonly ChangedRange[] = [
      { fromA: 0, toA: 0, fromB: 0, toB: 1 },
      { fromA: 8, toA: 8, fromB: 9, toB: 10 },
    ]
    expect(flushKillDangerOf(prev, ch)).toBe(oracle(prev, ch))
  })

  // 回归钉（QA 反例，M1-232 复验）：`mergeUnclosedHtml` 把多个顶层兄弟并成一个 html
  // 块，该块的 `from` 落在更早的顶层子树里。只按 `from` 二分夹候选时，块被整段切掉，
  // 宽门漏判（改前 true、改后 false）。候选区间必须按 `to` 向前回退。
  test('钉：合并未闭合 html 块跨顶层子树时，窗口贴住块尾仍判 true（QA 反例最小形）', () => {
    const doc = 'a\n<div>\n\nb\n</div>\n\nc\n'
    const prev = prevOf(doc)
    // 形态前提：块只有一个 html 块，却横跨两棵以上的顶层子树（否则这条钉测不到东西）。
    const html = prev.blocks.filter((block) => block.kind === 'html')
    expect(html).toHaveLength(1)
    expect(prev.topSpans.filter((span) => span.from >= html[0]!.from && span.to <= html[0]!.to).length).toBeGreaterThan(1)
    // 编辑点在文末段落（18），窗口 lo=17 恰好贴住合并块尾 17。
    const ch: readonly ChangedRange[] = [{ fromA: 18, toA: 18, fromB: 18, toB: 18 }]
    expect(oracle(prev, ch)).toBe(true)
    expect(flushKillDangerOf(prev, ch)).toBe(true)
  })

  test('定向：合并未闭合 html 语料逐位置对拍（点插／删区间／替换）', () => {
    const docs = [
      // QA 反例三形态：`<div>` 未闭合、关闭标签隔多空行、文末无换行。
      'a\n<div>\n\nb\n</div>\n\nc\n',
      'aa\n<div>\n\nbb\n</div>\n\ncc\n',
      'a\n<div>\n\nb\n\n\n</div>\n\nc',
      // `<details>` 形态：合并块跨更多兄弟。
      'lede\n<details>\n\n一\n\n二\n\n</details>\n\ntail\n',
      // 合并块后紧跟紧贴标题（宽门最易命中的同层相邻形态）。
      'a\n<div>\n\nb\n</div>\n# 紧贴\n',
      // 合并块出现在文档中部、前后都有段落。
      '头段\n中段\n<div>\n\n内一\n\n内二\n</div>\n尾段\n# 标题\n',
    ]
    for (const doc of docs) {
      const prev = prevOf(doc)
      for (let at = 0; at <= doc.length; at += 1) {
        // 点插
        const ins: readonly ChangedRange[] = [{ fromA: at, toA: at, fromB: at, toB: at }]
        expect(flushKillDangerOf(prev, ins), `${JSON.stringify(doc)} ins@${at}`).toBe(oracle(prev, ins))
        // 删除区间（跨块、跨合并块）
        for (const len of [1, 4, 12]) {
          const del: readonly ChangedRange[] = [
            { fromA: at, toA: Math.min(doc.length, at + len), fromB: at, toB: at },
          ]
          expect(flushKillDangerOf(prev, del), `${JSON.stringify(doc)} del@${at}+${len}`).toBe(oracle(prev, del))
        }
      }
    }
  })
})
