/**
 * 「文档」扩展名的**唯一真相**（M1-84 常量切法，Chief 2026-11-17 批定）。
 *
 * 为什么要有这个文件：同一个字面量 `\.(?:md|markdown|mdown|mdx|txt)$/i` 曾在五处
 * 各写一份（argv 取路径、打开对话框 filters、导出剥扩展名、浏览器腿 accept、drop 分流），
 * 今天是五份，明天就会是六份，改一处忘四处＝用户可见行为静默漂移。此后一律从这里取。
 *
 * 两份集合**故意不同**，不是笔误：
 * - `DOCUMENT_OPEN`（含 `txt`）：argv 双击、打开对话框、导出、浏览器腿都认 txt——
 *   用户双击 .txt 应该能打开它，这条既有能力不许砸掉。
 * - `DOCUMENT_DROP_OPEN`（不含 `txt`）：只给编辑器内 drop 分流用。拖 txt 进编辑器
 *   = 复制进 assets 并插链接（M1-84 主体），所以 drop 面不能把 txt 当「打开文档」。
 *
 * 差集恰好 `['txt']` 由单测钉住；任何一处再写字面量都会被 grep 打回。
 *
 * 本文件零依赖（主进程 / preload / 渲染层共用），只导出常量与纯派生值。
 */

/** 打开／保存／导出／argv 认的文档扩展名（不含点，小写）。顺序即对话框与 accept 的展示顺序。 */
export const DOCUMENT_OPEN_EXTENSIONS = ['md', 'markdown', 'mdown', 'mdx', 'txt'] as const

/** 拖进编辑器按「打开该文档」处理的 md 家族（不含 `txt`，见文件头）。 */
export const DOCUMENT_DROP_OPEN_EXTENSIONS = ['md', 'markdown', 'mdown', 'mdx'] as const

/**
 * 由扩展名表构造「以点号结尾判定」的正则：`\.(?:md|markdown|…)$`，大小写不敏感。
 * 一律走这里构造，别再手写正则字面量。
 */
function documentExtensionPattern(extensions: readonly string[]): RegExp {
  return new RegExp(`\\.(?:${extensions.join('|')})$`, 'i')
}

/** `笔记.MD` → true。打开／导出／argv 面用这份。 */
export const DOCUMENT_OPEN = documentExtensionPattern(DOCUMENT_OPEN_EXTENSIONS)

/** 编辑器内 drop 分流用：`a.txt` → false（txt 走附件落盘，不走打开）。 */
export const DOCUMENT_DROP_OPEN = documentExtensionPattern(DOCUMENT_DROP_OPEN_EXTENSIONS)

const withDot = (extensions: readonly string[]): string[] => extensions.map((ext) => `.${ext}`)

/** `<input accept>` 用的字符串：扩展名 + 两种 MIME（浏览器腿）。 */
export const DOCUMENT_OPEN_ACCEPT = `${withDot(DOCUMENT_OPEN_EXTENSIONS).join(',')},text/markdown,text/plain`

/** Electron 打开对话框的扩展名数组（`filters[].extensions`，不带点）。 */
export const DOCUMENT_OPEN_FILTER_EXTENSIONS: readonly string[] = [...DOCUMENT_OPEN_EXTENSIONS]

/** 文件选择器（`showOpenFilePicker` / `showSaveFilePicker`）的 `types`：按 MIME 分组。 */
export const DOCUMENT_OPEN_PICKER_TYPES: readonly {
  readonly description: string
  readonly accept: Readonly<Record<string, readonly string[]>>
}[] = [
  {
    description: 'Markdown',
    accept: {
      'text/markdown': withDot(DOCUMENT_DROP_OPEN_EXTENSIONS),
      'text/plain': ['.txt'],
    },
  },
]
