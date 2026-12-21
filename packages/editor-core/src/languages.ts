/**
 * 代码块语言集（M0-25 编辑期）。
 *
 * 为什么不用 `@codemirror/language-data`：那份 `languages` 会把几十种语言一起打进
 * 预览包（单文件内联，动态 `import()` 的 chunk 也会被塞进同一份 HTML），8 MiB 预算
 * 扛不住。这里只声明票面 v1 的固定集，每种一个 `import()`，按需加载。
 *
 * 三层职责分开，方便纯函数单测：
 * - `normalizeInfoLang`：把 info string 收敛成语言键（`{.JS}`、`js title=x` 都算 `js`）；
 * - `findLanguage`：键 → 语言描述（别名表）；不认识返回 `null`，由调用方降级纯文本；
 * - `loadLanguage`：真正 `import()`，**错误一律吞成 `null`**（降级契约）并记忆化，
 *   所以同一语言只加载一次、失败不会反复拉网络/抛未捕获 rejection。
 */
import { LanguageSupport, StreamLanguage } from '@codemirror/language'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { diff } from '@codemirror/legacy-modes/mode/diff'

export interface CodeLanguage {
  /** 稳定键，也是高亮缓存的 key；与 info string 的写法无关。 */
  readonly id: string
  /** 胶囊文案。 */
  readonly label: string
  /** info string 的可能写法（都小写）。 */
  readonly aliases: readonly string[]
  /** 动态加载；返回 `LanguageSupport`（`StreamLanguage` 包一层）。 */
  readonly load: () => Promise<LanguageSupport>
}

/** 未知语言 / 空 info string 的胶囊文案（票面验收第 3、5 条）。 */
export const TEXT_LANGUAGE_LABEL = '纯文本'

const stream = (language: Parameters<typeof StreamLanguage.define>[0]): LanguageSupport =>
  new LanguageSupport(StreamLanguage.define(language))

export const CODE_LANGUAGES: readonly CodeLanguage[] = [
  {
    id: 'javascript',
    label: 'JavaScript',
    aliases: ['js', 'javascript', 'mjs', 'cjs'],
    load: async () => (await import('@codemirror/lang-javascript')).javascript(),
  },
  {
    id: 'typescript',
    label: 'TypeScript',
    aliases: ['ts', 'typescript', 'mts', 'cts'],
    load: async () => (await import('@codemirror/lang-javascript')).javascript({ typescript: true }),
  },
  {
    id: 'jsx',
    label: 'JSX',
    aliases: ['jsx'],
    load: async () => (await import('@codemirror/lang-javascript')).javascript({ jsx: true }),
  },
  {
    id: 'tsx',
    label: 'TSX',
    aliases: ['tsx'],
    load: async () =>
      (await import('@codemirror/lang-javascript')).javascript({ jsx: true, typescript: true }),
  },
  {
    id: 'json',
    label: 'JSON',
    aliases: ['json', 'jsonc', 'json5'],
    load: async () => (await import('@codemirror/lang-json')).json(),
  },
  {
    id: 'html',
    label: 'HTML',
    aliases: ['html', 'htm'],
    load: async () => (await import('@codemirror/lang-html')).html(),
  },
  {
    id: 'css',
    label: 'CSS',
    aliases: ['css', 'scss', 'less'],
    load: async () => (await import('@codemirror/lang-css')).css(),
  },
  {
    id: 'markdown',
    label: 'Markdown',
    aliases: ['md', 'markdown', 'mdown', 'mkd'],
    load: async () => (await import('@codemirror/lang-markdown')).markdown(),
  },
  {
    id: 'python',
    label: 'Python',
    aliases: ['py', 'python', 'python3'],
    load: async () => (await import('@codemirror/lang-python')).python(),
  },
  {
    id: 'java',
    label: 'Java',
    aliases: ['java'],
    load: async () => (await import('@codemirror/lang-java')).java(),
  },
  {
    id: 'c',
    label: 'C',
    aliases: ['c', 'h'],
    load: async () => (await import('@codemirror/lang-cpp')).cpp(),
  },
  {
    id: 'cpp',
    label: 'C++',
    aliases: ['cpp', 'c++', 'cxx', 'hpp', 'cc'],
    load: async () => (await import('@codemirror/lang-cpp')).cpp(),
  },
  {
    id: 'rust',
    label: 'Rust',
    aliases: ['rs', 'rust'],
    load: async () => (await import('@codemirror/lang-rust')).rust(),
  },
  {
    id: 'go',
    label: 'Go',
    aliases: ['go', 'golang'],
    load: async () => (await import('@codemirror/lang-go')).go(),
  },
  {
    id: 'shell',
    label: 'Shell',
    aliases: ['sh', 'shell', 'bash', 'zsh', 'console', 'shellscript'],
    load: async () => stream(shell),
  },
  {
    id: 'sql',
    label: 'SQL',
    aliases: ['sql', 'mysql', 'postgres', 'sqlite'],
    load: async () => (await import('@codemirror/lang-sql')).sql(),
  },
  {
    id: 'yaml',
    label: 'YAML',
    aliases: ['yaml', 'yml'],
    load: async () => (await import('@codemirror/lang-yaml')).yaml(),
  },
  {
    id: 'diff',
    label: 'Diff',
    aliases: ['diff', 'patch'],
    load: async () => stream(diff),
  },
]

const byAlias: ReadonlyMap<string, CodeLanguage> = new Map(
  CODE_LANGUAGES.flatMap((language) => language.aliases.map((alias) => [alias, language] as const)),
)

/**
 * info string → 语言键。取第一个词、去 `{}`/前导 `.`、小写；
 * 空串与纯标点（如 `{.}`）返回 `''`。
 */
export function normalizeInfoLang(info: string | undefined | null): string {
  const first = (info ?? '').trim().split(/\s+/)[0] ?? ''
  const bare = first.replace(/^\{/, '').replace(/\}$/, '').replace(/^\./, '')
  return /^[\w+#.-]+$/.test(bare) ? bare.toLowerCase() : ''
}

/** 语言键 → 描述；未知返回 `null`（调用方降级纯文本，不改 info string）。 */
export function findLanguage(lang: string): CodeLanguage | null {
  return byAlias.get(lang.toLowerCase()) ?? null
}

/** 胶囊文案：认不出就是「纯文本」。 */
export function languageLabel(lang: string): string {
  return findLanguage(lang)?.label ?? TEXT_LANGUAGE_LABEL
}

/** 已解析语言（含失败结果的 `null`），避免重复 import / 重复打网络。 */
const loaded = new Map<string, Promise<LanguageSupport | null>>()

/**
 * 按需加载语言支持。失败（离线、包缺失、parser 初始化抛错）一律返回 `null`，
 * 调用方按纯文本降级；错误对象自己留着，不往上游抛。
 */
export function loadLanguage(language: CodeLanguage): Promise<LanguageSupport | null> {
  const cached = loaded.get(language.id)
  if (cached) return cached
  const pending = language.load().catch(() => null)
  loaded.set(language.id, pending)
  return pending
}

/** 测试用：清空加载缓存（生产路径不需要）。 */
export function clearLanguageCache(): void {
  loaded.clear()
}
