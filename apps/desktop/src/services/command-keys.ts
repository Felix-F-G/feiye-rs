/**
 * 命令键位的**当前平台取值**（m1-296）。
 *
 * `EditorCommand` 自 m1-295 起是两列：`key`＝win 列（Windows 现网逐字）、
 * `macKey`＝mac 列（Typora 官方 macOS 表）。取哪一列只该由 seam
 * （`resolveKey` 的缺省平台）决定——面板、效率指南若直接读 `command.key`，
 * mac 上会一直显示 Ctrl 串，用户照着按按不出来（1.7.0 那张错表的老病）。
 *
 * 这里**不是**第二份键位表：值仍从 `commandByName()` 现取，本模块只做「按平台挑一列」。
 */
import { commandByName, resolveKey } from '@md-studio/editor-core'

/** 一条命令在当前平台的键位；无此命令或该平台不绑键时 `undefined`。 */
export function commandKeyLabel(name: string): string | undefined {
  const command = commandByName(name)
  if (!command) return undefined
  return resolveKey({ win: command.key, mac: command.macKey })
}
