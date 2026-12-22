/**
 * R2-6 性能基线：旧 TS 基线（`@md-studio/markdown-core` + `@md-studio/export`）侧读数。
 *
 * 与 Rust 侧 `tests/perf/rust-bench` 读同一份大文档（`tests/perf/large-doc.md`，300 节）与
 * 同一批 34 例 oracle 输入（`crates/md-core/tests/oracle/snapshots/inputs`）、同一批 search
 * targets/queries（`snapshots/search`），用同一套循环（warmup + N 次计时，报 min/median/mean ms）。
 * 只记读数、不设脆性断言；结果写 `tests/perf/readings/ts.json`。
 *
 * 运行（工作区根；单 worker；Pod 内存上限）：
 *   FEIYE_PERF=1 pnpm exec vitest run tests/perf/ts-baseline.perf.test.ts \
 *     --maxWorkers=1 --no-file-parallelism --maxConcurrency=1
 * 不设 `FEIYE_PERF=1` 时（例如 `pnpm test:web` 全量）只跑 N=3 的快速冒烟读数、不写基线文件，
 * 避免拖慢常规单测；基线口径以 `FEIYE_PERF=1`（默认 N=50 / warmup=10）为准。
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { it } from 'vitest'
import {
  buildFootnotes,
  buildFootnotesFromText,
  buildOutline,
  collectSearchTargets,
  headingIds,
  parseDocument,
  searchTargets,
} from '@md-studio/markdown-core'
import { exportHtml } from '@md-studio/export'
import { tokensFor } from '@md-studio/themes'

interface Stats {
  minMs: number
  medianMs: number
  meanMs: number
}

interface Case {
  name: string
  source: string
}

const ROOT = process.cwd()
const SNAP = resolve(ROOT, 'crates/md-core/tests/oracle/snapshots')
const FULL = process.env.FEIYE_PERF === '1'
const N = Number(process.env.FEIYE_PERF_N ?? (FULL ? '50' : '3'))
const WARMUP = Number(process.env.FEIYE_PERF_WARMUP ?? (FULL ? '10' : '1'))

const escapeHtml = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

/** oracle 固定 profile 的 fake 渲染器（与 Rust `tests/perf/rust-bench` 及 export oracle 同形）。 */
const FAKE_MATH = {
  renderToString: (tex: string, options: { displayMode: boolean }): string =>
    `<span class="oracle-math${options.displayMode ? ' oracle-math--display' : ''}">${escapeHtml(tex)}</span>`,
}
const FAKE_DIAGRAM = {
  render: async (code: string, key: string): Promise<string> =>
    `<svg data-oracle-key="${escapeHtml(key)}">${escapeHtml(code)}</svg>`,
}
const FAKE_CODE = { highlight: (): string => '' }

function exportOptions(): Parameters<typeof exportHtml>[0] {
  return {
    markdown: '',
    theme: { id: 'light', mode: 'light' as const, tokens: tokensFor('light') },
    docPath: 'C:\\docs\\oracle.md',
    lang: 'zh-CN',
    math: FAKE_MATH,
    diagram: FAKE_DIAGRAM,
    code: FAKE_CODE,
  }
}

/**
 * TS profile 的 fake 代码高亮器（与 `crates/export/tests/oracle/gen.oracle.test.ts` 的 `FAKE_CODE`
 * 形状一致：**同步**返回空串）。`exportHtml` 的 walk 里 `await highlighter.highlight(...)` 即使返回
 * 空串也会排一次微任务：大文档 321 个代码块 → 321 次微任务调度，`exportHtml` 计时含这部分；
 * 而 Rust `CodeHighlighter::highlight` 是同步调用、export 全同步。两份读数都记录（`exportHtml` 为
 * 主机 API 口径，`exportHtmlSyncCode` 用同步 fake 去掉微任务抖动）。
 */
const FAKE_CODE_SYNC = { highlight: (): string => '' }

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000
}

function stats(samples: number[]): Stats {
  const sorted = [...samples].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length
  return { minMs: round4(sorted[0]!), medianMs: round4(median), meanMs: round4(mean) }
}

/** 同步操作：warmup 次不计时 + N 次计时（ms）。 */
function measure(run: () => number, warmup: number, n: number): Stats {
  for (let index = 0; index < warmup; index += 1) void run()
  const samples: number[] = []
  for (let index = 0; index < n; index += 1) {
    const start = process.hrtime.bigint()
    const out = run()
    const elapsed = Number(process.hrtime.bigint() - start) / 1e6
    void out
    samples.push(elapsed)
  }
  return stats(samples)
}

/** 异步操作（`exportHtml` 是 async API）：warmup 次不计时 + N 次计时（ms）。 */
async function measureAsync(run: () => Promise<number>, warmup: number, n: number): Promise<Stats> {
  for (let index = 0; index < warmup; index += 1) void (await run())
  const samples: number[] = []
  for (let index = 0; index < n; index += 1) {
    const start = process.hrtime.bigint()
    const out = await run()
    const elapsed = Number(process.hrtime.bigint() - start) / 1e6
    void out
    samples.push(elapsed)
  }
  return stats(samples)
}

function readJson(path: string): any {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function loadCases(): Case[] {
  const dir = resolve(SNAP, 'inputs')
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length))
    .sort()
    .map((name) => {
      const snap = readJson(resolve(dir, `${name}.json`))
      return { name, source: snap.input as string }
    })
}

interface SearchCase {
  targets: any[]
  queries: { query: string; options: { regex?: boolean; word?: boolean; caseSensitive?: boolean } }[]
}

function loadSearchCases(cases: Case[]): SearchCase[] {
  const dir = resolve(SNAP, 'search')
  return cases.map((c) => {
    const snap = readJson(resolve(dir, `${c.name}.json`))
    return { targets: snap.expected.targets, queries: snap.expected.queries }
  })
}

it('TS 基线性能读数（R2-6；只记读数不设脆性断言）', async () => {
  const big = readFileSync(resolve(ROOT, 'tests/perf/large-doc.md'), 'utf8')
  const bigParsed = parseDocument(big)
  const bigAst = bigParsed.ast
  const cases = loadCases()
  const searchCases = loadSearchCases(cases)
  const parsedCases = cases.map((c) => parseDocument(c.source))
  const asts = parsedCases.map((p) => p.ast)
  const queriesTotal = searchCases.reduce((sum, sc) => sum + sc.queries.length, 0)

  // 校验被测工作真实发生（与 Rust 侧 checks 对齐；不设耗时断言）。
  let bigExportOk = false
  let bigExportHtmlBytes = 0
  let bigExportHtmlUtf16 = 0
  let bigExportWarnings = 0
  {
    const result = await exportHtml({ ...exportOptions(), markdown: big })
    if (!result.ok) throw new Error(`大文档 exportHtml 失败：${result.code}: ${result.message}`)
    bigExportOk = true
    // 长度双口径：UTF-8 字节（与 Rust `String::len` 同口径）与 UTF-16 code unit（JS `String.length`）。
    bigExportHtmlBytes = Buffer.byteLength(result.value.html, 'utf8')
    bigExportHtmlUtf16 = result.value.html.length
    bigExportWarnings = result.value.warnings.length
    if (process.env.FEIYE_PERF_DUMP_HTML) writeFileSync(process.env.FEIYE_PERF_DUMP_HTML, result.value.html)
  }
  let exportOk = 0
  let exportWarnings = 0
  let exportHtmlBytes = 0
  let exportHtmlUtf16 = 0
  for (const c of cases) {
    const result = await exportHtml({ ...exportOptions(), markdown: c.source })
    if (!result.ok) throw new Error(`${c.name}: exportHtml 失败：${result.code}: ${result.message}`)
    exportOk += 1
    exportWarnings += result.value.warnings.length
    exportHtmlBytes += Buffer.byteLength(result.value.html, 'utf8')
    exportHtmlUtf16 += result.value.html.length
  }
  let searchHits = 0
  for (const sc of searchCases) {
    for (const q of sc.queries) searchHits += searchTargets(sc.targets, q.query, q.options).hits.length
  }

  // —— 大文档 ——
  const bigDoc = {
    parse: measure(() => {
      const p = parseDocument(big)
      return p.ast.children.length + p.blocks.length
    }, WARMUP, N),
    outline: measure(() => buildOutline(bigAst).length, WARMUP, N),
    headingIds: measure(() => headingIds(bigAst).size, WARMUP, N),
    footnotesFromText: measure(() => buildFootnotesFromText(big).refs.length, WARMUP, N),
    footnotesAst: measure(() => buildFootnotes(bigAst, { text: big }).refs.length, WARMUP, N),
    exportHtml: await measureAsync(async () => {
      const result = await exportHtml({ ...exportOptions(), markdown: big })
      if (!result.ok) throw new Error(result.message)
      return result.value.html.length
    }, WARMUP, N),
    exportHtmlSyncCode: await measureAsync(async () => {
      const result = await exportHtml({ ...exportOptions(), code: FAKE_CODE_SYNC, markdown: big })
      if (!result.ok) throw new Error(result.message)
      return result.value.html.length
    }, WARMUP, N),
  }

  // —— 34 例 oracle 输入 ——
  const casesResults = {
    parse: measure(() => {
      let acc = 0
      for (const c of cases) {
        const p = parseDocument(c.source)
        acc += p.ast.children.length + p.blocks.length
      }
      return acc
    }, WARMUP, N),
    outline: measure(() => asts.reduce((sum, ast) => sum + buildOutline(ast).length, 0), WARMUP, N),
    headingIds: measure(() => asts.reduce((sum, ast) => sum + headingIds(ast).size, 0), WARMUP, N),
    footnotesFromText: measure(
      () => cases.reduce((sum, c) => sum + buildFootnotesFromText(c.source).refs.length, 0),
      WARMUP,
      N,
    ),
    footnotesAst: measure(
      () => asts.reduce((sum, ast, index) => sum + buildFootnotes(ast, { text: cases[index]!.source }).refs.length, 0),
      WARMUP,
      N,
    ),
    searchTargets: measure(() => {
      let acc = 0
      for (const sc of searchCases) {
        for (const q of sc.queries) acc += searchTargets(sc.targets, q.query, q.options).hits.length
      }
      return acc
    }, WARMUP, N),
    exportHtml: await measureAsync(async () => {
      let acc = 0
      for (const c of cases) {
        const result = await exportHtml({ ...exportOptions(), markdown: c.source })
        if (!result.ok) throw new Error(result.message)
        acc += result.value.html.length
      }
      return acc
    }, WARMUP, N),
    exportHtmlSyncCode: await measureAsync(async () => {
      let acc = 0
      for (const c of cases) {
        const result = await exportHtml({ ...exportOptions(), code: FAKE_CODE_SYNC, markdown: c.source })
        if (!result.ok) throw new Error(result.message)
        acc += result.value.html.length
      }
      return acc
    }, WARMUP, N),
  }

  // —— TS-only：collectSearchTargets（Rust 不迁，targets 由 TS 生成；只记 TS 侧读数，不参与对照） ——
  const tsOnly = {
    bigDoc: {
      collectSearchTargets: measure(() => collectSearchTargets(big, bigParsed).length, WARMUP, N),
    },
    cases: {
      collectSearchTargets: measure(
        () => cases.reduce((sum, c, index) => sum + collectSearchTargets(c.source, parsedCases[index]).length, 0),
        WARMUP,
        N,
      ),
    },
  }

  const report = {
    generatedBy: 'tests/perf/ts-baseline.perf.test.ts (vitest, node)',
    n: N,
    warmup: WARMUP,
    bigDoc: {
      path: 'tests/perf/large-doc.md',
      bytes: Buffer.byteLength(big, 'utf8'),
      utf16Len: big.length,
      blocks: bigParsed.blocks.length,
      headings: headingIds(bigAst).size,
      footnoteRefs: buildFootnotesFromText(big).refs.length,
      exportHtmlBytes: bigExportHtmlBytes,
      exportHtmlUtf16: bigExportHtmlUtf16,
      exportWarnings: bigExportWarnings,
    },
    cases: {
      count: cases.length,
      inputBytes: cases.reduce((sum, c) => sum + Buffer.byteLength(c.source, 'utf8'), 0),
      searchQueries: queriesTotal,
      exportOk,
      exportWarnings,
      exportHtmlBytes,
      exportHtmlUtf16,
      searchHits,
    },
    results: { bigDoc, cases: casesResults },
    tsOnly,
  }

  if (FULL) {
    const dir = resolve(ROOT, 'tests/perf/readings')
    mkdirSync(dir, { recursive: true })
    writeFileSync(resolve(dir, 'ts.json'), `${JSON.stringify(report, null, 2)}\n`)
  }

  console.log(
    `[R2-6 TS] ${FULL ? 'baseline' : 'quick'} n=${N} warmup=${WARMUP} bigDoc.exportHtml.medianMs=${bigDoc.exportHtml.medianMs} cases.exportHtml.medianMs=${casesResults.exportHtml.medianMs} cases.parse.medianMs=${casesResults.parse.medianMs} cases.searchTargets.medianMs=${casesResults.searchTargets.medianMs}`,
  )
  console.log(`[R2-6 TS] bigDoc=${JSON.stringify(bigDoc)}`)
  console.log(`[R2-6 TS] cases=${JSON.stringify(casesResults)}`)
  console.log(`[R2-6 TS] tsOnly=${JSON.stringify(tsOnly)}`)
  console.log(`[R2-6 TS] bigExportOk=${bigExportOk} cases.exportOk=${exportOk}/${cases.length} searchHits=${searchHits}`)
}, 180_000)
