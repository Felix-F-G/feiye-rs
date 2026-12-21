/**
 * M1-108（Chief 2026-11-20 令）：切标签时「preview 扩展要不要重配」的判定。
 *
 * 背景（M1-103 归因读数）：B 腿 `tabSwitchReconfigure` 161.6ms，占已计 268.9ms 的
 * 六成。根因是**新建 state 的那趟 switchTo 白重建了一次 preview 扩展**——
 * `extensionsOf` 刚用当前 options 装过一个冷实例（连 parse 与 blockCache 一起建好），
 * `switchTo` 返回后又用同一份 options 换一个新实例，前一个直接被丢掉。
 * 缓存命中腿则必须重配：旧 state 带着**建它那一刻**的 options，主题/路径可能已经变了。
 *
 * 判定口径（三条，单测逐条锁）：
 * ① 新建腿 + 签名一致 → 不重配（这趟已经在 `extensionsOf` 里装过同一份 options）；
 * ② 缓存命中腿 → 一律重配（不管签名是否一致，旧 state 的 options 不可信）；
 * ③ 签名不一致（无论哪条腿）→ 重配。
 *
 * 签名只覆盖**触发重建**的入参：`mode` / `docPath`。这与 `MarkdownEditor`
 * 里「预览选项变化」effect 的依赖表同口径（`[props.docPath, props.mode]`）。
 *
 * M1-125（Chief 2026-11-20 令，ADR-0017「机制定形」）：`theme` **移出签名**——
 * 切主题改走 editor-core 的 `setPreviewTheme` StateEffect（不可变替换 field 内 env
 * ＋视口重算），不再重建扩展实例；`PreviewOptions.theme/themeId` 自本票起降级为
 * 「仅初装值」。主题正确性不再依赖重配判定：休眠标签 restore 后无条件补发一次
 * effect（相等即零成本 no-op），M1-108 的「缓存命中腿一律重配」本票不动。
 * 其余入参（`widgets` / `resolveAsset` / `openLink` / `openImage` / `contextMenuHost` /
 * `onRenderError`）不进签名，理由有二：
 * - `widgets` 是模块级单例（`editorWidgetRegistry()`），恒等，无需比较；
 * - 其余是函数型回调，App 侧有内联箭头（每次 render 新引用）。把它们算进签名会让
 *   签名每次 render 都变 ⟹ 跳过条件永不成立 ⟹ 本次修复被抵消，且等于给产品加了
 *   「每次 render 重配一遍扩展」的新行为，比修复前更慢。
 * 既有契约（`MarkdownEditor` 里那条注释）也写明这几个选项「走 propsRef，不参与重建」。
 */

/** `previewExtension()` 里参与**重建**的 options（签名输入）。`theme` 不在此列（M1-125）。 */
export interface PreviewSignatureInput {
  readonly mode?: 'hybrid' | 'source'
  readonly docPath?: string | null
}

/**
 * preview 扩展的重建相关 options 签名。显式列全、不用「新建了所以一定一致」推断。
 * 缺省值必须与 `previewExtension()` 里的 `?? 'hybrid'` / `?? null` 一致。
 */
export function previewOptionsSignature(input: PreviewSignatureInput): string {
  return JSON.stringify([input.mode ?? 'hybrid', input.docPath ?? null])
}

/** 切标签时的重配判定（纯函数；接线在 `MarkdownEditor` 的切标签 effect）。 */
export function shouldReconfigurePreview(input: {
  /** 这趟 switchTo 之前该 key 是否已有 state（＝缓存命中）。 */
  readonly cached: boolean
  /** 该 key 的 state 建好时装的 options 签名；没记录＝未知，按需要重配处理。 */
  readonly installed: string | null
  /** 当前 props 的 options 签名。 */
  readonly current: string
}): boolean {
  if (input.cached) return true
  return input.installed == null || input.installed !== input.current
}
