/**
 * 渲染层自管快捷键的「键帽文案」（m1-296；win 列随 m1-294／1.12.0 改键）。
 *
 * 为什么要有这一处：侧栏（`Ctrl+Shift+L`／mac `Cmd+Shift+L`）与主题直切
 * （`Ctrl+Shift+T`／mac `Cmd+Option+L`）是**外壳命令**，键位在 App 的 keydown 里，
 * 不在 editor-core 的两列键位表里；而它们的文案散在状态栏、`aria-label`、`title`
 * 好几处。散写的结果是 mac 上还在教用户按 Ctrl——比不写更糟。
 *
 * 平台读数只有一个来源：键位 seam（`main.tsx` 首帧前按 preload 平台设好），
 * **不读 navigator.platform**。win 列自 m1-294 起照 Typora Windows 官方表。
 */
import { currentKeymapPlatform } from '@md-studio/editor-core'

function isMac(): boolean {
  return currentKeymapPlatform() === 'mac'
}

/** 收起／叫回侧栏的键帽（Typora 官方表：win `Ctrl+Shift+L`、mac `Cmd+Shift+L`）。 */
export function sidebarKeyHint(): string {
  return isMac() ? 'Cmd+Shift+L' : 'Ctrl+Shift+L'
}

/** 亮的/暗的主题直切的键帽（Typora 无此功能，两列都是自家自选键）。 */
export function themeKeyHint(): string {
  return isMac() ? 'Cmd+Option+L' : 'Ctrl+Shift+T'
}

/** 大纲侧栏标题行收起钮的无障碍名字（`aria-label` 与 `title` 同源）。 */
export function collapseSidebarLabel(): string {
  return `隐藏侧栏（${sidebarKeyHint()}）`
}

/** 侧栏收起后「叫回条」的无障碍名字。 */
export function showSidebarLabel(): string {
  return `显示侧栏（${sidebarKeyHint()}）`
}
