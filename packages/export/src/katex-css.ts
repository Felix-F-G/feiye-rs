/**
 * KaTeX 缺省样式表的构建期内联（M0-44）。
 *
 * 生产调用形态不传 `styleSheets.katex`（渲染层无 fs，没人能给调用点读 CSS 原文），缺省表
 * 只能在包内构建期解决：`?raw` 取 katex.min.css 原文、20 个 `?inline` 取 woff2 的 base64
 * data URI，把 `url(fonts/…)` 全部替换掉——产物零文件引用，自包含。
 *
 * 通道事实（spike 实证，票尾有记）：
 * - vitest 下 `*.css?raw` / `?inline` 走 CSS 处理链得**空串**：本模块在 vitest 下空转，
 *   `defaultKatexSheet()` 返回空串（0/0 替换不触发守门）；正确性钉在构建产物
 *   （`scripts/check-export-css.mjs`，M0-42 先例）。
 * - vitest 下 `*.woff2?inline` 给真实 base64：`fontDataUris` / `replaceFontUrls` 可单测。
 */
import katexCssText from 'katex/dist/katex.min.css?raw'
import katexAmsRegular from 'katex/dist/fonts/KaTeX_AMS-Regular.woff2?inline'
import katexCaligraphicBold from 'katex/dist/fonts/KaTeX_Caligraphic-Bold.woff2?inline'
import katexCaligraphicRegular from 'katex/dist/fonts/KaTeX_Caligraphic-Regular.woff2?inline'
import katexFrakturBold from 'katex/dist/fonts/KaTeX_Fraktur-Bold.woff2?inline'
import katexFrakturRegular from 'katex/dist/fonts/KaTeX_Fraktur-Regular.woff2?inline'
import katexMainBold from 'katex/dist/fonts/KaTeX_Main-Bold.woff2?inline'
import katexMainBoldItalic from 'katex/dist/fonts/KaTeX_Main-BoldItalic.woff2?inline'
import katexMainItalic from 'katex/dist/fonts/KaTeX_Main-Italic.woff2?inline'
import katexMainRegular from 'katex/dist/fonts/KaTeX_Main-Regular.woff2?inline'
import katexMathBoldItalic from 'katex/dist/fonts/KaTeX_Math-BoldItalic.woff2?inline'
import katexMathItalic from 'katex/dist/fonts/KaTeX_Math-Italic.woff2?inline'
import katexSansSerifBold from 'katex/dist/fonts/KaTeX_SansSerif-Bold.woff2?inline'
import katexSansSerifItalic from 'katex/dist/fonts/KaTeX_SansSerif-Italic.woff2?inline'
import katexSansSerifRegular from 'katex/dist/fonts/KaTeX_SansSerif-Regular.woff2?inline'
import katexScriptRegular from 'katex/dist/fonts/KaTeX_Script-Regular.woff2?inline'
import katexSize1 from 'katex/dist/fonts/KaTeX_Size1-Regular.woff2?inline'
import katexSize2 from 'katex/dist/fonts/KaTeX_Size2-Regular.woff2?inline'
import katexSize3 from 'katex/dist/fonts/KaTeX_Size3-Regular.woff2?inline'
import katexSize4 from 'katex/dist/fonts/KaTeX_Size4-Regular.woff2?inline'
import katexTypewriterRegular from 'katex/dist/fonts/KaTeX_Typewriter-Regular.woff2?inline'
import { pruneLegacyFontFormats } from './assets'

/** 只匹配相对 `fonts/` 引用；katex.min.css 的 url() 一律这个形态。 */
const KATEX_FONT_URL = /url\(\s*(['"]?)(fonts\/[^'")]+?)\1\s*\)/g

/** 残留探测：替换后 css 里任何 `url(fonts/…` 都算替换不全（不限 woff2）。 */
const LEFTOVER_FONT_URL = /url\(\s*['"]?fonts\//

/** 键 = css 里的 src 原文（`fonts/<文件名>`），值 = `?inline` 给出的 base64 data URI。 */
export const fontDataUris: ReadonlyMap<string, string> = new Map([
  ['fonts/KaTeX_AMS-Regular.woff2', katexAmsRegular],
  ['fonts/KaTeX_Caligraphic-Bold.woff2', katexCaligraphicBold],
  ['fonts/KaTeX_Caligraphic-Regular.woff2', katexCaligraphicRegular],
  ['fonts/KaTeX_Fraktur-Bold.woff2', katexFrakturBold],
  ['fonts/KaTeX_Fraktur-Regular.woff2', katexFrakturRegular],
  ['fonts/KaTeX_Main-Bold.woff2', katexMainBold],
  ['fonts/KaTeX_Main-BoldItalic.woff2', katexMainBoldItalic],
  ['fonts/KaTeX_Main-Italic.woff2', katexMainItalic],
  ['fonts/KaTeX_Main-Regular.woff2', katexMainRegular],
  ['fonts/KaTeX_Math-BoldItalic.woff2', katexMathBoldItalic],
  ['fonts/KaTeX_Math-Italic.woff2', katexMathItalic],
  ['fonts/KaTeX_SansSerif-Bold.woff2', katexSansSerifBold],
  ['fonts/KaTeX_SansSerif-Italic.woff2', katexSansSerifItalic],
  ['fonts/KaTeX_SansSerif-Regular.woff2', katexSansSerifRegular],
  ['fonts/KaTeX_Script-Regular.woff2', katexScriptRegular],
  ['fonts/KaTeX_Size1-Regular.woff2', katexSize1],
  ['fonts/KaTeX_Size2-Regular.woff2', katexSize2],
  ['fonts/KaTeX_Size3-Regular.woff2', katexSize3],
  ['fonts/KaTeX_Size4-Regular.woff2', katexSize4],
  ['fonts/KaTeX_Typewriter-Regular.woff2', katexTypewriterRegular],
])

/**
 * 把 css 里 `url(fonts/…)` 换成 data URI。
 *
 * 守门（Chief 约束，防 katex 升级静默出坏产物）：**非空 css 替换后仍探测到 `fonts/` 残留
 * 就抛**，点名没有 data URI 的字体——构建期红，不许静默降级成引用相对路径的产物。
 * 空 css（vitest 下 `?raw` 空串的空转路径）原样返回不抛。
 */
export function replaceFontUrls(css: string, uris: ReadonlyMap<string, string>): string {
  if (css.trim().length === 0) return css
  const replaced = css.replace(KATEX_FONT_URL, (whole, _quote: string, src: string) => {
    const dataUri = uris.get(src.trim())
    return dataUri === undefined ? whole : `url("${dataUri}")`
  })
  if (LEFTOVER_FONT_URL.test(replaced)) {
    const missing = [...css.matchAll(KATEX_FONT_URL)]
      .map((match) => match[2]?.trim())
      .filter((src) => src !== undefined && !uris.has(src))
    throw new Error(
      `KaTeX 字体替换不全（katex 版本换过字体集？），缺 data URI：${[...new Set(missing)].join(', ')}`,
    )
  }
  return replaced
}

/**
 * 缺省 KaTeX 样式表：裁掉 woff/ttf 兜底 → 字体全换 data URI。
 *
 * 模块加载即算一遍：build 下 katex 字体集一变立刻红（`?raw` 是真身，替换不全就抛）；
 * vitest 下 `?raw` 为空串，这里恒为空串（通道事实，测试只钉这个锚）。
 */
const defaultSheet = replaceFontUrls(pruneLegacyFontFormats(katexCssText), fontDataUris)

/** 供 `buildCss` 在「缺省 math 渲染器 + 文档确有公式 + 未显式注入」时烤入产物（M0-44 接线）。 */
export function defaultKatexSheet(): string {
  return defaultSheet
}
