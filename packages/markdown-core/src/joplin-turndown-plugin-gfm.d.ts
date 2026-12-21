/**
 * `@joplin/turndown-plugin-gfm@1.0.71` 无自带类型（机核 2026-11-24：package.json 无
 * types/typings 字段，main＝lib/turndown-plugin-gfm.cjs.js）。按实测导出面做最小
 * 声明（探针 /tmp/m1-184/probe-gfm.mjs：keys＝gfm,highlightedCodeBlock,strikethrough,
 * tables,taskListItems）；插件形状照 turndown 官方插件签名 `(service) => void`。
 */
declare module '@joplin/turndown-plugin-gfm' {
  import type TurndownService from 'turndown'

  type TurndownPlugin = (service: TurndownService) => void

  export const gfm: TurndownPlugin
  export const highlightedCodeBlock: TurndownPlugin
  export const strikethrough: TurndownPlugin
  export const tables: TurndownPlugin
  export const taskListItems: TurndownPlugin
}
