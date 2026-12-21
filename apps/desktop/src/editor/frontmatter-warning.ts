/**
 * front matter YAML 错误 → 状态栏提示（M0-19）。
 *
 * `markdown-core` 的 `parseFrontMatter` 永不抛错：坏 YAML 仍然整段按 front matter 隐藏，
 * 校验结论只落在 `error` 里（已带 1 基**文件**行号，开头 `---` 是第 1 行）。这里只做
 * 一件事——把那条结论变成「状态栏该不该显示、显示什么」，纯函数、不碰 DOM，
 * Node 单测能覆盖。
 *
 * 三条口径：
 * 1. 不命中块界 → `null`，状态栏什么都不显示：`---` 不在第 0 偏移时它只是 hr，
 *    不是坏 YAML，报错会把正常文档点成红的。
 * 2. 非法 YAML 不等于文档坏了：全文照常渲染、照常编辑、照常保存，只多一行提示。
 * 3. 行号从 `error` 文本里取，取不到就退成不带行号的文案——`error` 的措辞属
 *    markdown-core，这里不复制一套拼装逻辑，也不假装知道行号。
 */
import { parseFrontMatter } from '@md-studio/markdown-core'

export interface FrontMatterWarning {
  /** 状态栏短标签：一行内能放下，点名行号。 */
  readonly label: string
  /** `title` 里的完整原因（含 YAML 库原话）。 */
  readonly detail: string
}

/** 库给不出原因时也不在状态栏留空（那次不该发生，但不写空串）。 */
const FALLBACK_DETAIL = 'front matter YAML 非法'

/** `第 3 行` —— 与 markdown-core 的 `error` 措辞约定一致；取不到就不带行号。 */
const LINE_RE = /第\s*(\d+)\s*行/

export function frontMatterWarning(text: string): FrontMatterWarning | null {
  const block = parseFrontMatter(text)
  if (!block || block.valid) return null

  const detail = block.error?.trim() || FALLBACK_DETAIL
  const line = LINE_RE.exec(detail)?.[1]
  return {
    label: line ? `front matter YAML 第 ${line} 行有误` : 'front matter YAML 有误',
    detail,
  }
}
