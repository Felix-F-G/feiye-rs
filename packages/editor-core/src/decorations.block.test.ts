import { describe, expect, test } from 'vitest'
import {
  assembleBlockDecorations,
  blockDecorationContext,
  buildBlockDecorations,
  buildDecorations,
  resolveFlatSpecs,
  type BuildDecorationsInput,
} from './decorations'
import { CORPUS, fakeRegistry } from './decorations.corpora'
import { parseDocument } from './scan'

/**
 * M0-34 seam 等价证明（ADR-0001 修订（十六）③⑤）：
 *
 * - `buildBlockDecorations(block, ctx)` 是**单块纯函数**：缓存只能建在它之上，所以
 *   它的结果必须与「其它块什么时候算、ctx 是共享还是现建」无关——这是缓存的前提。
 * - `assembleBlockDecorations(ctx, parts)` 把逐块结果拼回整篇：必须与整篇
 *   `buildDecorations` **逐项相等**（区间、类型、className、属性、顺序）。
 *   StateField 的增量路径拼的就是这两样，拼出来不一样 = 可见行为漂移。
 *
 * 语料 33 份构造文档（票面验收「至少 20 份」），每份配文首 / 文末两档光标，
 * 带 probe 的再加中间块一档：覆盖活动块切换、嵌套引用、块级 widget 压 marker、
 * TOC、脚注、引用定义、front matter、数学块、欠闭合 HTML、CRLF、空文档。
 * `buildDecorations` 本身的行为由 decorations.test.ts 与 M0-32 parity golden 钉住，
 * 这里不重复，只钉 seam 契约。
 */

interface Case {
  readonly name: string
  readonly at: number
  readonly input: BuildDecorationsInput
  readonly blocks: BuildDecorationsInput['blocks']
}

function cases(): Case[] {
  const out: Case[] = []
  for (const entry of CORPUS) {
    const parsed = parseDocument(entry.doc)
    const cursors = [0, entry.doc.length]
    if (entry.probe != null) {
      const at = entry.doc.indexOf(entry.probe)
      if (at >= 0) cursors.push(at)
    }
    for (const at of cursors) {
      out.push({
        name: `${entry.name} @${at}`,
        at,
        blocks: parsed.blocks,
        input: {
          doc: entry.doc,
          blocks: parsed.blocks,
          selection: [{ anchor: at, head: at }],
          widgets: fakeRegistry(entry.widgets ?? []),
          tree: parsed.tree,
          references: parsed.links.references,
          definitions: parsed.links.definitions,
          footnotes: parsed.footnotes,
        },
      })
    }
  }
  return out
}

function lineStartAt(doc: string, pos: number): number {
  return doc.lastIndexOf('\n', Math.max(0, pos - 1)) + 1
}

function lineEndAt(doc: string, pos: number): number {
  let end = doc.indexOf('\n', pos)
  if (end < 0) end = doc.length
  if (end > 0 && doc[end - 1] === '\r') end -= 1
  return end
}

describe('M0-34 seam：单块纯函数与逐块拼接（ADR-0001 十六 ③⑤）', () => {
  test('单块结果与调用顺序、ctx 新旧无关（缓存前提）', () => {
    let nonEmpty = 0
    for (const c of cases()) {
      const ctx = blockDecorationContext(c.input)
      const forward = c.blocks.map((block) => buildBlockDecorations(block, ctx))
      if (forward.some((part) => part.specs.length > 0)) nonEmpty += 1
      // 同参数重复调用必须逐项相等：seam 里不许藏累积状态。
      const repeat = c.blocks.map((block) => buildBlockDecorations(block, ctx))
      expect(repeat, c.name).toEqual(forward)
      // 逆序计算（共享同一 ctx）逐项相等：块与块之间不许有隐藏的先后依赖。
      const backward = [...c.blocks]
        .reverse()
        .map((block) => buildBlockDecorations(block, ctx))
        .reverse()
      expect(backward, c.name).toEqual(forward)
      // 每块现建 ctx 再算一遍仍逐项相等：结果只由（块，ctx 数据）决定。
      const fresh = c.blocks.map((block) =>
        buildBlockDecorations(block, blockDecorationContext(c.input)),
      )
      expect(fresh, c.name).toEqual(forward)
    }
    // 护栏：语料必须真产出块级装饰，否则上面三条性质在空集上恒真。
    expect(nonEmpty).toBeGreaterThan(CORPUS.length / 2)
  })

  test('拼接 ≡ 整篇：assembleBlockDecorations 与 buildDecorations 逐项相等', () => {
    for (const c of cases()) {
      const whole = buildDecorations(c.input)
      const ctx = blockDecorationContext(c.input)
      // StateField 的用法：逐块结果（可能来自缓存）按块序拼回。
      const parts = c.blocks.map((block) => buildBlockDecorations(block, ctx))
      // A1 后归并产出 FlatSpecs（base 锚定＋deltas），与整篇对照前先解析。
      expect(resolveFlatSpecs(assembleBlockDecorations(ctx, parts)), c.name).toEqual(whole)
    }
  })

  test('单块 spec 不越块界（编辑一块只影响该块的行区间）', () => {
    for (const c of cases()) {
      const ctx = blockDecorationContext(c.input)
      const doc = c.input.doc
      for (const block of c.blocks) {
        const from = lineStartAt(doc, block.from)
        const to = lineEndAt(doc, block.to)
        for (const spec of buildBlockDecorations(block, ctx).specs) {
          expect(
            spec.from >= from && spec.to <= to,
            `${c.name}：${spec.type}[${spec.from},${spec.to}] 越出块行区间 [${from},${to}]`,
          ).toBe(true)
        }
      }
    }
  })
})
