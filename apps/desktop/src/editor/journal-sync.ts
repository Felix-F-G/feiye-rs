/**
 * 崩溃恢复的投影（M0-8）：把「当前内存里的标签状态」压成 journal 条目。
 *
 * 只记**真脏**的文档（`text !== savedText`）：已保存的标签进 journal 只会在下次启动
 * 弹一个假的「恢复」提示。名字/路径一并记，恢复时标签标题不用再猜。
 */
import type { JournalEntry } from '@md-studio/host'

export interface JournalDocView {
  readonly id: string
  readonly name: string
  readonly pathHint?: string
  /** 编辑器里的当前全文（LF）。 */
  readonly text: string
  /** 上次成功落盘的文本；没有路径/从未保存过就是空串。 */
  readonly savedText: string
}

export function projectJournal(
  docs: readonly JournalDocView[],
  now: number,
): readonly JournalEntry[] {
  return docs
    .filter((doc) => doc.text !== doc.savedText)
    .map((doc) =>
      doc.pathHint
        ? {
            id: doc.id,
            name: doc.name,
            pathHint: doc.pathHint,
            text: doc.text,
            savedText: doc.savedText,
            updatedAt: now,
          }
        : {
            id: doc.id,
            name: doc.name,
            text: doc.text,
            savedText: doc.savedText,
            updatedAt: now,
          },
    )
}

/** 名单：按出现顺序去重，同名计数（多草稿都叫未命名.md 时至少给得出「×2」）；太长退回空串，由调用方给数量口径。 */
function summarizeNames(entries: readonly JournalEntry[]): string {
  const counts = new Map<string, number>()
  for (const entry of entries) {
    const name = entry.name.length > 0 ? entry.name : '未命名.md'
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  const parts = [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name))
  const joined = parts.join('、')
  return parts.length > 4 || joined.length > 40 ? '' : joined
}

/** 短句（状态栏用）：只点名，不展开后果——后果由恢复横幅的全文说。 */
export function recoveryHeadline(entries: readonly JournalEntry[]): string {
  if (entries.length === 0) return ''
  const names = summarizeNames(entries)
  if (names === '') return `上次退出有 ${entries.length} 篇文档没保存`
  return entries.length === 1
    ? `上次退出时「${names}」没保存就退出了`
    : `上次退出有 ${entries.length} 篇文档没保存：${names}`
}

/**
 * 恢复横幅开头句（M1-24 收尾，Chief 2026-11-15 定稿原句照录、票尾 a91e860 记死落点）：
 * 「上次退出时有 N 篇文档没保存修改 —— 内容已自动留底，点『恢复』即可找回」。
 * 三变体：N 篇＝原句；单篇具名贴同款；名单超长退数量即原句本身。
 * 「没保存就退出了／没保存」统一为「没保存修改」；不写「不会丢」——journal 写失败
 * 是已登记边界，兜不住的承诺不写（Chief 原话）。
 * 状态栏短句仍走 recoveryHeadline（只点名不展开后果），不跟扩。
 */
function bannerHeadline(entries: readonly JournalEntry[]): string {
  if (entries.length === 0) return ''
  const tail = ' —— 内容已自动留底，点『恢复』即可找回'
  const names = summarizeNames(entries)
  if (entries.length === 1 && names !== '') {
    return `上次退出时「${names}」没保存修改${tail}`
  }
  return `上次退出时有 ${entries.length} 篇文档没保存修改${tail}`
}

/**
 * 恢复提示全文（横幅用，M1-24 文案收口）：开头句按 Chief 定稿原句（见 bannerHeadline），
 * 后果半句说死两个按钮，不留模糊。
 * 「恢复」按退出时的样子打开（journal 记的是退出那一刻的全文，删空后退出的文档会打开成空文档）；
 * 「丢弃」只清退出前未保存的修改，磁盘上已保存的版本不受影响（重新打开即原文）。
 */
export function describeRecovery(entries: readonly JournalEntry[]): string {
  const head = bannerHeadline(entries)
  if (head === '') return ''
  return `${head}。恢复会按退出时的样子打开这些文档；丢弃则未保存的修改不再找回（磁盘上已保存的版本不受影响）。`
}
