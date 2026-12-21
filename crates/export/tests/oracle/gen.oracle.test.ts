/**
 * export oracle 快照生成器（R2-1 前置，Rust Core 写区）。
 *
 * oracle = 旧 TS 基线 `@md-studio/export` 的 `exportHtml`，用**固定 profile** 注入确定性
 * 渲染器（不加载 Shiki/KaTeX/Mermaid 真实实现，见 `docs/oracle-diff.md` §5）：
 * - `theme = light`（`tokensFor('light')`）、`docPath = 'C:\\docs\\oracle.md'`、`lang = 'zh-CN'`；
 * - `math` / `diagram` / `code` 注入 fake（输出可预测）；`assetLoader` / `sanitize` 不注入
 *   （走默认：图片占位 + 告警、HTML 块丢弃 + 告警）。
 * 输出快照：`crates/export/tests/oracle/snapshots/export/<case>.json`（含完整 `html` / `warnings` / `title`）。
 *
 * 运行（工作区根，与 md-core 生成器同一条命令）：
 *   pnpm exec vitest run -c crates/md-core/tests/oracle/vitest.oracle.config.ts
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { it } from 'vitest'
import { exportHtml } from '@md-studio/export'
import { tokensFor } from '@md-studio/themes'
import { CASES } from '../../../md-core/tests/oracle/cases'

const SNAP = resolve('crates/export/tests/oracle/snapshots/export')
const SCHEMA_VERSION = 1

/** oracle profile：改这里必须重生成快照并写进 docs/oracle-diff.md §5。 */
export const ORACLE_PROFILE = {
  theme: 'light',
  docPath: 'C:\\docs\\oracle.md',
  lang: 'zh-CN',
  math: 'fake-span',
  diagram: 'fake-svg',
  code: 'fake-empty-fallback',
  assetLoader: 'none',
  sanitize: 'none',
} as const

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

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

const FAKE_MATH = {
  renderToString: (tex: string, options: { displayMode: boolean }): string =>
    `<span class="oracle-math${options.displayMode ? ' oracle-math--display' : ''}">${escapeHtml(tex)}</span>`,
}

const FAKE_DIAGRAM = {
  render: async (code: string, key: string): Promise<string> =>
    `<svg data-oracle-key="${escapeHtml(key)}">${escapeHtml(code)}</svg>`,
}

const FAKE_CODE = {
  highlight: (): string => '',
}

it('生成 export oracle 快照（exportHtml 固定 profile）', async () => {
  mkdirSync(SNAP, { recursive: true })
  const theme = { id: 'light', mode: 'light' as const, tokens: tokensFor('light') }
  for (const c of CASES) {
    const result = await exportHtml({
      markdown: c.input,
      theme,
      docPath: ORACLE_PROFILE.docPath,
      lang: ORACLE_PROFILE.lang,
      math: FAKE_MATH,
      diagram: FAKE_DIAGRAM,
      code: FAKE_CODE,
    })
    writeSnap(`${c.id}.json`, {
      schemaVersion: SCHEMA_VERSION,
      kind: 'export',
      case: c.id,
      inputSha256: sha256(c.input),
      profile: ORACLE_PROFILE,
      expected: JSON.parse(JSON.stringify(result)),
    })
  }
  console.log(`oracle export: ${CASES.length} cases -> ${SNAP}`)
}, 120_000)
