import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { buildDecorations, type DecorationSpec } from './decorations'
import { parseDocument } from './scan'

/**
 * M0-32 等价快照：新实现（`b196189`）必须与旧实现（`b196189^`）产出的装饰 spec
 * **逐项相等**（区间、类型、className、属性、顺序）。
 *
 * golden 由 `b196189^` 的实现生成（`packages/editor-core/src/decorations.ts` 换回旧版后
 * `REGEN=1 pnpm exec vitest run packages/editor-core/src/decorations.parity.test.ts`），
 * 提交进仓库，评审与 QA 直接复跑即可，不依赖 `/tmp`。
 *
 * 覆盖：活动块切换（文首 / 文末）、嵌套行内、表格内行内、引用与列表内标题、
 * 代码块内 `#`（不被当标题）、脚注与未定义脚注、引用定义行、行内公式 / HTML / 注释、
 * Setext 标题、图片、`[TOC]`、任务列表。
 */
const DOCS: readonly string[] = [
  '# 标题\n\n段落 *强调* **加粗** `code` [链接](https://a.example/x)\n',
  '> 引用\n> > 嵌套\n> # 引用里的标题\n\n- 一\n  - 二\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n',
  '正文[^a] 与未定义[^x]\n\n[^a]: 定义 A\n\n[r]: https://ref.example\n\n[see https://x.example][r]\n',
  '段落 $x^2$ 与 <b>粗</b> 与 <!-- 注释 -->\n\n```js\nconst a = 1\n# 不是标题\n```\n',
  'Setext 标题\n===\n\n![图](a.png)\n\n[TOC]\n\n- [ ] 待办\n',
]

const GOLDEN = new URL('./__fixtures__/m0-32-parity.json', import.meta.url)

type Case = { doc: number; at: number; specs: DecorationSpec[] }

function specsOf(doc: string, at: number): DecorationSpec[] {
  const parsed = parseDocument(doc)
  return buildDecorations({
    doc,
    blocks: parsed.blocks,
    selection: [{ anchor: at, head: at }],
    widgets: new Map(),
    tree: parsed.tree,
    references: parsed.links.references,
    definitions: parsed.links.definitions,
    footnotes: parsed.footnotes,
  })
}

function cases(): Case[] {
  const out: Case[] = []
  for (const [i, doc] of DOCS.entries()) {
    // 文首：标题行活动；文末：末段活动。两档覆盖「活动块切换」对隐藏区间的影响。
    for (const at of [0, doc.length]) out.push({ doc: i, at, specs: specsOf(doc, at) })
  }
  return out
}

test('M0-32 新实现与旧实现的装饰 spec 逐项相等', () => {
  const got = cases()
  if (process.env.REGEN === '1') {
    writeFileSync(GOLDEN, `${JSON.stringify(got, null, 2)}\n`)
    return
  }
  const want = JSON.parse(readFileSync(GOLDEN, 'utf-8')) as Case[]
  expect(got.map((c) => [c.doc, c.at])).toEqual(want.map((c) => [c.doc, c.at]))
  for (const [i, wantCase] of want.entries()) {
    expect(got[i].specs, `doc #${wantCase.doc} @${wantCase.at}`).toEqual(wantCase.specs)
  }
  // 快照不能是空的：至少每条用例都有装饰产出。
  expect(got.every((c) => c.specs.length > 0)).toBe(true)
})
