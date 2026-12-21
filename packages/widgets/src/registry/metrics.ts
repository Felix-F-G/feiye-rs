/**
 * 占位高度换算（ADR-0001「适配与生命周期」第 5 条）。
 *
 * 只认主题变量：`--md-line-height`（无单位）、`--md-font-size`、`--md-block-gap`（px）。
 * **禁止写死像素高度**：变量读不到（jsdom、主题未加载）时才落到 `THEME_FALLBACK`，
 * 且模拟真实主题的默认值，避免测试与真机两套数字。
 */
import { hashKey } from '../render/mermaid'
export interface ThemeMetrics {
  /** 无单位倍数，乘 `fontSize` 得行高。 */
  readonly lineHeight: number
  /** px。 */
  readonly fontSize: number
  /** px，块级 widget 上下间距。 */
  readonly blockGap: number
}

/**
 * 主题未加载时的兜底：必须与 `themes/src/tokens.ts` 的 light 套同值
 * （`--md-line-height` / `--md-font-size` / `--md-block-gap`）。
 * widgets 不能运行时 import themes（包边界：themes 是叶包，widgets 只吃 CSS），
 * 所以由 `themes/src/tokens.test.ts` 读本文件的这行数字钉住，漂了就红。
 */
export const THEME_FALLBACK: ThemeMetrics = { lineHeight: 1.8, fontSize: 16, blockGap: 16 }

function readNumber(styles: CSSStyleDeclaration, name: string, fallback: number): number {
  const raw = styles.getPropertyValue(name).trim()
  if (raw.length === 0) return fallback
  const value = Number.parseFloat(raw)
  return Number.isFinite(value) && value > 0 ? value : fallback
}

/** 从某个元素上读主题尺寸变量（继承自 `:root`）。 */
export function readThemeMetrics(host: Element | null = null): ThemeMetrics {
  const element = host ?? globalThis.document?.documentElement
  if (element == null) return THEME_FALLBACK
  const styles = globalThis.getComputedStyle(element)
  return {
    lineHeight: readNumber(styles, '--md-line-height', THEME_FALLBACK.lineHeight),
    fontSize: readNumber(styles, '--md-font-size', THEME_FALLBACK.fontSize),
    blockGap: readNumber(styles, '--md-block-gap', THEME_FALLBACK.blockGap),
  }
}

/** 源码行数：CRLF / CR / LF 都算一次换行（Windows 是目标平台）。 */
export function countLines(source: string): number {
  if (source.length === 0) return 1
  return source.split(/\r\n|\r|\n/).length
}

/** 首帧高度估计：行数 × 行高 × 字号（+ 块间距）。内联 widget 不占额外高度，调用方传 0 行。 */
export function estimateHeight(lines: number, metrics: ThemeMetrics, block: boolean): number {
  const text = lines * metrics.lineHeight * metrics.fontSize
  return block ? text + metrics.blockGap : text
}

/**
 * M1-147：mermaid 实测高度键——**只按源码哈希派生，不含主题**（与 SVG 的含主题
 * cacheKey 相反）。切主题时 SVG 必 miss、骨架必重现，但同一张图的真实像素高跨主题
 * 基本不变，骨架直接拿上一次实测高，漂移从「无界」收成「首次首画一次」。
 * 入参与 `mermaidCacheKey` 的 code 同源（`node.value`，不含围栏），保证两侧同哈希。
 */
export function mermaidHeightKey(code: string): string {
  return `mermaid-height:${hashKey(code)}`
}

/** 实测高优先：解析不出正有限数（0 / NaN / 缺失）就退回行数估算（宁缺勿假）。 */
export function cachedSkeletonHeight(cached: string | undefined, estimated: number): number {
  if (cached == null) return estimated
  const measured = Number.parseFloat(cached)
  return Number.isFinite(measured) && measured > 0 ? measured : estimated
}

/**
 * 表格每行附加高的兜底（M1-148）：与 `themes/src/tokens.ts` light/dark 套同值
 * （`--md-space-1: 4px`、`--md-table-border-width: 1px`），漂了由 themes 的钉测试拦。
 */
const TABLE_ROW_EXTRA_FALLBACK = { space1: 4, border: 1 }

/**
 * 表格每行附加高（M1-148）：单元格上下 padding（`--md-space-1`）×2 + collapse 模型下
 * 每行摊一条水平边框（`--md-table-border-width`）。旧估高公式只算行数×行高，对真实
 * 单元格几何系统性低估；长单元格换行量不可知，是已知残差（M1-148 票面，不设门）。
 * 变量读不到（jsdom、主题未加载）落 `TABLE_ROW_EXTRA_FALLBACK`，口径同 THEME_FALLBACK。
 */
export function tableRowExtraHeight(host: Element | null = null): number {
  let { space1, border } = TABLE_ROW_EXTRA_FALLBACK
  const element = host ?? globalThis.document?.documentElement
  if (element != null) {
    const styles = globalThis.getComputedStyle(element)
    const rawSpace = Number.parseFloat(styles.getPropertyValue('--md-space-1'))
    if (Number.isFinite(rawSpace) && rawSpace > 0) space1 = rawSpace
    const rawBorder = Number.parseFloat(styles.getPropertyValue('--md-table-border-width'))
    if (Number.isFinite(rawBorder) && rawBorder >= 0) border = rawBorder
  }
  return space1 * 2 + border
}
