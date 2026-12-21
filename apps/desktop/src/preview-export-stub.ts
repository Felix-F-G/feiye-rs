/**
 * 预览包专用的 `@md-studio/export` 替身（M1-41，Chief 修法裁定 A，2026-11-15）。
 *
 * `build:preview` 把 `@md-studio/export` alias 到本文件（`vite.preview.config.mts`，
 * **仅 build 命令生效**；dev server / e2e 是 serve，不 alias，走真包）。
 * 机理：viteSingleFile 会把动态 import 的 chunk 一并内联进单文件，真包一进来
 * shiki 符号就撞 `assertNoShiki` 门禁（M1-41 诊断节：断链点是 M1-1 给右键菜单
 * 加的第二条活路径）。换成替换身后，预览包里所有导出调用都走到这里，
 * 抛出写死的诚实失败话术，由 copy-as-html / export-html 的 catch 兜成状态栏
 * 消息——不崩、不静默。
 *
 * 话术原文是 Chief 附加要求 1 钉死的，改动必须连
 * `preview-export-stub.test.ts` 的逐字断言一起改。
 *
 * 注意：本文件在源码图里没有任何静态 importer，只在预览构建经 alias 进产物
 * ——别当死代码清掉，也别把真包的实现挪进来（那等于把 shiki 带回产物）。
 */

/** 预览包导出能力缺失的固定话术（要能自己解释：为什么不行、用户该用什么）。 */
export const PREVIEW_EXPORT_UNAVAILABLE_MESSAGE =
  '预览包不含导出能力（单文件体积门槛），请用便携版'

/** 对齐真包 renderDocument（M1-1 右键「复制为 HTML」的渲染入口）。 */
export async function renderDocument(): Promise<never> {
  throw new Error(PREVIEW_EXPORT_UNAVAILABLE_MESSAGE)
}

/** 对齐真包 exportHtml（M0-28 渲染层导出入口；预览产物该入口本就是 null，兜底防改线）。 */
export async function exportHtml(): Promise<never> {
  throw new Error(PREVIEW_EXPORT_UNAVAILABLE_MESSAGE)
}
