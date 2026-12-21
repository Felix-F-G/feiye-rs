/**
 * M1-230 红测：增量对位循环随文档长度线性变长（每键付全文档钱）。
 *
 * 素材：tests/manual/fixtures-1.5.1/long-doc-with-table.md（16.7 KB）原文与其 ×4
 * 同形拼接两档。编辑点取中段第一条纯段落行的行内中点，插一个无触发字符的 `x`
 *（不走 PAIR/REF/DEF/FENCE 触发器、不走总闸，纯增量对位路）。
 *
 * 断言（绿笔后即为常驻邻域界）：
 * 1. 一次单键编辑的对位循环迭代总数（groupSpanVisits + groupBlockVisits +
 *    pairVisits，见 alignmentProbe）≤ 64 —— 窗口＝受影响子树 ±1，单键触碰 1–2 棵
 *    顶层子树，窗口 ≤3 棵、每棵常数次访问，64 为大幅余量；改前全文档跑，×1 档
 *    千级、×4 档约 ×4 倍（failed 原文即线性证据）。
 * 2. windowedFrames ≥ 1 —— 邻域帧真实成功；防「永远回退全量」的静默退化
 *   （全量正确但慢，树对拍测不出，只有这个计数能测出）。
 * 3. 增量 ≡ 全量（树 toString + 块序列逐字段），编辑点之外的行不对位由既有
 *    随机差分护栏与 33 语料对拍守，这里只钉本 fixture 的窗口路对拍。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { ChangeSet, Text } from '@codemirror/state'
import type { ChangedRange } from '@lezer/common'
import { alignmentProbe, parseDocument, parseDocumentIncremental } from './scan'

const FIXTURE_URL = new URL('../../../tests/fixtures/manual/fixtures-1.5.1/long-doc-with-table.md', import.meta.url)

const rangesOf = (changes: ChangeSet): ChangedRange[] => {
  const out: ChangedRange[] = []
  changes.iterChanges((fromA, toA, fromB, toB) => out.push({ fromA, toA, fromB, toB }))
  return out
}

/** `ChangeSet.apply` 只吃 CM6 `Text`；按行重建再转回字符串（与 incremental 测试同款）。 */
const applyToString = (doc: string, changes: ChangeSet): string =>
  changes.apply(Text.of(doc.split('\n'))).toString()

/** 中段（行序中点向后）第一条纯段落行：非标题/表格/围栏/引用/列表/分隔线，返回行内中点。 */
function midParagraphPos(doc: string): number {
  const lines = doc.split('\n')
  const starts: number[] = []
  let offset = 0
  for (const line of lines) {
    starts.push(offset)
    offset += line.length + 1
  }
  const plain = /^(#|>|`|~|\||[-*+] |\d+[.)] |[-=*_'"]{3,})/
  for (let i = Math.floor(lines.length / 2); i < lines.length; i += 1) {
    const line = lines[i]!
    if (line.length < 8 || plain.test(line)) continue
    return starts[i]! + Math.floor(line.length / 2)
  }
  throw new Error('fixture 中段未找到纯段落行')
}

describe('M1-230 对位循环邻域界（红→绿）', () => {
  const fixture = readFileSync(FIXTURE_URL, 'utf8')

  /** 在给定文档上做一次中段单键插字，重置仪表后断言邻域界与增量≡全量。 */
  function stepOnceOn(doc: string): void {
    const pos = midParagraphPos(doc)
    const cs = ChangeSet.of({ from: pos, insert: 'x' }, doc.length)
    const edited = applyToString(doc, cs)
    const prev = parseDocumentIncremental(null, doc)
    alignmentProbe.groupSpanVisits = 0
    alignmentProbe.groupBlockVisits = 0
    alignmentProbe.pairVisits = 0
    alignmentProbe.windowedFrames = 0
    const next = parseDocumentIncremental(prev, edited, rangesOf(cs))
    const fresh = parseDocument(edited)
    expect(next.tree.toString()).toBe(fresh.tree.toString())
    expect(next.blocks).toEqual(fresh.blocks)
    const total =
      alignmentProbe.groupSpanVisits + alignmentProbe.groupBlockVisits + alignmentProbe.pairVisits
    expect(
      total,
      `M1-230 单键对位迭代总数（groupSpan=${alignmentProbe.groupSpanVisits} ` +
        `groupBlock=${alignmentProbe.groupBlockVisits} pair=${alignmentProbe.pairVisits}）`,
    ).toBeLessThanOrEqual(64)
    expect(alignmentProbe.windowedFrames).toBeGreaterThanOrEqual(1)
  }

  test('×1 档（fixture 原文）：单键对位迭代 ≤ 64 且邻域帧成功', () => {
    stepOnceOn(fixture)
  })

  test('×4 档（同形 4 倍长）：单键对位迭代 ≤ 64 且邻域帧成功', () => {
    stepOnceOn(fixture + fixture + fixture + fixture)
  })
})
