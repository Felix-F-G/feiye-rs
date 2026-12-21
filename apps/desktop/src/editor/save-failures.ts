/**
 * 保存失败按标签记账（M0-8 修复 C1）。
 *
 * 早先的实现拿 `event.id !== activeId` 直接 return，后台标签的自动保存失败被整个丢掉：
 * 状态栏没提示、没有「重试保存」入口，只剩 tab 上的脏标。这里把失败状态改成
 * 「tabId → 原因」的映射，谁失败都能显示、能重试，与当前激活的是哪个标签无关。
 */
export type SaveFailures = Readonly<Record<string, string>>

export interface SaveFailureEntry {
  readonly id: string
  readonly message: string
}

/** 记一次失败；同一个标签同一原因不产生新对象（避免无谓重渲染）。 */
export function recordSaveFailure(
  failures: SaveFailures,
  id: string,
  message: string,
): SaveFailures {
  if (failures[id] === message) return failures
  return { ...failures, [id]: message }
}

/** 该标签保存成功/被关闭：清掉它的失败。 */
export function clearSaveFailure(failures: SaveFailures, id: string): SaveFailures {
  if (!(id in failures)) return failures
  const next: Record<string, string> = { ...failures }
  delete next[id]
  return next
}

/** 按 id 排序输出，保证 UI 文案与断言稳定（对象键序依赖插入顺序）。 */
export function saveFailureEntries(failures: SaveFailures): readonly SaveFailureEntry[] {
  return Object.keys(failures)
    .sort()
    .map((id) => ({ id, message: failures[id] ?? '' }))
}

/** 状态栏悬停提示：单标签点名带原因，多标签每个都带各自的原因。 */
export function describeSaveFailures(
  failures: SaveFailures,
  nameOf: (id: string) => string | undefined,
): string {
  const entries = saveFailureEntries(failures)
  if (entries.length === 0) return ''
  const names = entries.map((entry) => `「${nameOf(entry.id) ?? entry.id}」`)
  const reasonOf = (entry: SaveFailureEntry): string => entry.message || '未知错误'
  if (entries.length === 1) {
    const first = entries[0]
    return `${names[0]}保存失败：${first ? reasonOf(first) : '未知错误'}`
  }
  const listed = entries.map((entry, index) => `${names[index]}（${reasonOf(entry)}）`)
  return `${entries.length} 个标签保存失败：${listed.join('、')}`
}

/** 重试按钮文案：一个标签点名，多个给数量。 */
export function retrySaveLabel(
  failures: SaveFailures,
  nameOf: (id: string) => string | undefined,
): string {
  const entries = saveFailureEntries(failures)
  if (entries.length === 0) return ''
  if (entries.length === 1) {
    const entry = entries[0]
    return `重试保存「${nameOf(entry?.id ?? '') ?? '未命名'}」`
  }
  return `重试保存（${entries.length} 个标签）`
}
