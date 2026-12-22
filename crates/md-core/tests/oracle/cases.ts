/**
 * oracle 差分用例清单（R2-1 前置，Rust Core 写区）。
 *
 * - 夹具：`tests/fixtures/basic.md` + `tests/fixtures/markdown/*.md`（QA 写区，只读消费，不改写）；
 * - 合成编码/边界用例：内联在本文（CRLF/BOM/混合换行/空文档等），不落 `tests/fixtures`，
 *   避免跨写区；输入原文进 `snapshots/inputs/<case>.json`，Rust 测试直接读快照输入。
 */
import { readFileSync } from 'node:fs'

export interface OracleCase {
  /** 用例 id（= 快照文件名，不含 .json） */
  readonly id: string
  /** 夹具相对路径（工作区根）；合成用例为 null */
  readonly source: string | null
  /** 原文（夹具读文件；合成内联） */
  readonly input: string
}

const FIXTURES = [
  'tests/fixtures/basic.md',
  'tests/fixtures/markdown/all-syntax.md',
  'tests/fixtures/markdown/all-syntax.min.md',
  'tests/fixtures/markdown/block-markers.md',
  'tests/fixtures/markdown/core-basic.md',
  'tests/fixtures/markdown/find-replace.md',
  'tests/fixtures/markdown/footnotes.md',
  'tests/fixtures/markdown/html-blocks.md',
  'tests/fixtures/markdown/indented-code-find.md',
  'tests/fixtures/markdown/math-widget.md',
  'tests/fixtures/markdown/mermaid-widget.md',
  // R2-5 追加边界夹具（Rust 侧新增；来源/用途见 tests/fixtures/README.md §1.1）
  'tests/fixtures/markdown/edge-empty.md',
  'tests/fixtures/markdown/edge-mixed-eol.md',
  'tests/fixtures/markdown/edge-cjk-emoji.md',
  'tests/fixtures/markdown/edge-deep-nesting.md',
  'tests/fixtures/markdown/edge-bad-frontmatter.md',
  'tests/fixtures/markdown/edge-unclosed-fence.md',
  'tests/fixtures/markdown/edge-html-blocks.md',
  'tests/fixtures/markdown/edge-table-footnotes-links.md',
  'tests/fixtures/markdown/edge-crlf.md',
] as const

const SYNTHETIC: ReadonlyArray<{ id: string; input: string }> = [
  { id: 'synthetic-empty', input: '' },
  { id: 'synthetic-whitespace', input: '   \n\t\n\n' },
  { id: 'synthetic-no-trailing-newline', input: '# H1\n\npara' },
  { id: 'synthetic-crlf', input: '# H1\r\n\r\npara one\r\npara two\r\n' },
  { id: 'synthetic-mixed-eol', input: '# H1\r\n\npara\rline\n' },
  { id: 'synthetic-bom', input: '\uFEFF# H1\n\npara\n' },
  {
    id: 'synthetic-bom-frontmatter-crlf',
    input: '\uFEFF---\r\ntitle: x\r\n---\r\n\r\n# H1\r\n',
  },
  { id: 'synthetic-frontmatter-only', input: '---\ntitle: x\n---\n' },
  { id: 'synthetic-frontmatter-bad-yaml', input: '---\ntitle: [unclosed\n---\nbody\n' },
  { id: 'synthetic-unclosed-fence', input: '```md\n# not heading\n' },
  { id: 'synthetic-setext-vs-hr', input: 'Title\n---\n\n---\n' },
  {
    id: 'synthetic-unicode',
    input: '# 标题 😀\n\n中文 **加粗** `代码` [链接](https://example.com/路径) ![图](a.png =320)\n',
  },
  { id: 'synthetic-entities', input: 'a &amp; b &#x1F600; [x](<a b>)\n' },
  { id: 'synthetic-nested', input: '> quote\n>\n> - item\n>   - nested\n\n1. one\n2. two\n' },
]

export const CASES: readonly OracleCase[] = [
  ...FIXTURES.map((source) => ({
    id: `fixture-${source.replace(/^tests\/fixtures\//, '').replace(/\.md$/, '').replace(/\//g, '-')}`,
    source,
    input: readFileSync(source, 'utf8'),
  })),
  ...SYNTHETIC.map((c) => ({ id: c.id, source: null, input: c.input })),
]
