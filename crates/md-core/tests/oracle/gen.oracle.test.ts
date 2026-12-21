/**
 * md-core oracle 快照生成器（R2-1 前置，Rust Core 写区）。
 *
 * 旧 TS 基线（R1-9 临时 TS 基线，1.12.2 @ ff6d0453 行为）作 oracle；输出**规范 JSON**
 * 快照到 `crates/md-core/tests/oracle/snapshots/`。Rust 测试只读快照对比，不在测试期调 Node。
 *
 * 运行（工作区根）：
 *   pnpm exec vitest run -c crates/md-core/tests/oracle/vitest.oracle.config.ts
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { it } from 'vitest'
import {
  buildFootnotes,
  buildFootnotesFromText,
  buildLinkReferences,
  buildOutline,
  collectLinkDefinitions,
  collectSearchTargets,
  headingIds,
  normalizeLinkLabel,
  parseDocument,
  searchTargets,
  unescapeMarkdownText,
  type FindOptions,
  type FootnoteWarning,
} from '@md-studio/markdown-core'
import { CASES } from './cases'

const SNAP = resolve('crates/md-core/tests/oracle/snapshots')
const SCHEMA_VERSION = 1

/** 规范 JSON：对象键按 Unicode code point 升序、2 空格缩进、末尾换行；undefined 字段丢弃。 */
function canonical(value: unknown): string {
  return `${JSON.stringify(sortValue(value), null, 2)}\n`
}

function compareCodePoints(a: string, b: string): number {
  const ca = Array.from(a)
  const cb = Array.from(b)
  for (let i = 0; i < Math.min(ca.length, cb.length); i += 1) {
    const x = ca[i]!.codePointAt(0)!
    const y = cb[i]!.codePointAt(0)!
    if (x !== y) return x - y
  }
  return ca.length - cb.length
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue)
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(source).sort(compareCodePoints)) {
      const child = source[key]
      if (child !== undefined) out[key] = sortValue(child)
    }
    return out
  }
  return value
}

function writeSnap(relPath: string, value: unknown): void {
  const path = resolve(SNAP, relPath)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, canonical(value))
}

function sha256(input: string): string {
  return createHash('sha256').update(Buffer.from(input, 'utf8')).digest('hex')
}

/** 把 TS Map/含 undefined 的对象转成纯 JSON 值（与 JSON.stringify 口径一致）。 */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function indexJson(index: ReturnType<typeof buildFootnotes>): unknown {
  return plain({
    order: index.order,
    defs: Object.fromEntries(index.defs),
    refs: index.refs,
    warnings: index.warnings,
  })
}

const QUERIES: ReadonlyArray<{ query: string; options: FindOptions }> = [
  { query: '标题', options: {} },
  { query: 'THE', options: {} },
  { query: 'The', options: { caseSensitive: true } },
  { query: 'a', options: { word: true } },
  { query: '\\d+', options: { regex: true } },
  { query: '(', options: { regex: true } },
  { query: '', options: {} },
]

const NORMALIZE_VECTORS: ReadonlyArray<string> = [
  '  Foo \t  Bar  ',
  'foo bar',
  'fOO bAR',
  'e\u0301',
  '\u00e9',
  '   ',
  '中文 标签',
  'constructor',
  'a\nb\rc',
  'A\u030A',
]

const UNESCAPE_VECTORS: ReadonlyArray<string> = [
  'a\\*b',
  '\\[x\\]',
  'a\\\\b',
  '&amp;',
  '&#x1F600;',
  '&nope;',
  '\\a',
  'plain',
]

it('生成 md-core oracle 快照（inputs + parse/outline/links/footnotes/search + primitives）', () => {
  // 每次重生成前清掉本生成器负责的目录，避免陈旧快照残留。
  mkdirSync(resolve(SNAP, 'inputs'), { recursive: true })
  const written: string[] = []

  for (const c of CASES) {
    const digest = sha256(c.input)
    writeSnap(`inputs/${c.id}.json`, {
      schemaVersion: SCHEMA_VERSION,
      case: c.id,
      source: c.source,
      inputSha256: digest,
      input: c.input,
    })

    const doc = parseDocument(c.input)
    writeSnap(`parse/${c.id}.json`, {
      schemaVersion: SCHEMA_VERSION,
      kind: 'parse',
      case: c.id,
      inputSha256: digest,
      expected: plain({
        ast: doc.ast,
        blocks: doc.blocks,
        version: doc.version,
        frontMatter: doc.frontMatter,
      }),
    })

    writeSnap(`outline/${c.id}.json`, {
      schemaVersion: SCHEMA_VERSION,
      kind: 'outline',
      case: c.id,
      inputSha256: digest,
      expected: plain({
        outline: buildOutline(doc.ast),
        headingIds: [...headingIds(doc.ast).entries()],
      }),
    })

    const references = [...buildLinkReferences(doc.ast).entries()]
    writeSnap(`links/${c.id}.json`, {
      schemaVersion: SCHEMA_VERSION,
      kind: 'links',
      case: c.id,
      inputSha256: digest,
      expected: plain({
        definitions: collectLinkDefinitions(doc.ast),
        references: Object.fromEntries(references),
      }),
    })

    const astWarnings: FootnoteWarning[] = []
    const textWarnings: FootnoteWarning[] = []
    const astIndex = buildFootnotes(doc.ast, {
      text: c.input,
      onWarning: (w) => astWarnings.push(w),
    })
    const textIndex = buildFootnotesFromText(c.input, {
      onWarning: (w) => textWarnings.push(w),
    })
    writeSnap(`footnotes/${c.id}.json`, {
      schemaVersion: SCHEMA_VERSION,
      kind: 'footnotes',
      case: c.id,
      inputSha256: digest,
      expected: plain({
        ast: {
          order: astIndex.order,
          defs: Object.fromEntries(astIndex.defs),
          refs: astIndex.refs,
          warnings: astWarnings,
        },
        text: {
          order: textIndex.order,
          defs: Object.fromEntries(textIndex.defs),
          refs: textIndex.refs,
          warnings: textWarnings,
        },
      }),
    })

    const targets = collectSearchTargets(c.input, doc)
    writeSnap(`search/${c.id}.json`, {
      schemaVersion: SCHEMA_VERSION,
      kind: 'search',
      case: c.id,
      inputSha256: digest,
      expected: plain({
        targets,
        queries: QUERIES.map((q) => ({
          query: q.query,
          options: q.options,
          result: searchTargets(targets, q.query, q.options),
        })),
      }),
    })
    written.push(c.id)
  }

  writeSnap('primitives/vectors.json', {
    schemaVersion: SCHEMA_VERSION,
    kind: 'primitives',
    case: 'vectors',
    expected: plain({
      normalizeLinkLabel: NORMALIZE_VECTORS.map((input) => [input, normalizeLinkLabel(input)]),
      unescapeMarkdownText: UNESCAPE_VECTORS.map((input) => [input, unescapeMarkdownText(input)]),
    }),
  })

  console.log(`oracle md-core: ${written.length} cases -> ${SNAP}`)
}, 120_000)
