/**
 * 两列键位表的平台 seam（m1-295，scope §5.2）。
 *
 * 键位是**一张两列单表**：win 列＝Windows 1.10.1 现网逐字，mac 列＝Typora 官方 macOS
 * 表（`https://support.typora.io/Shortcut-Keys/`，Updated · October 31, 2026）逐条照抄。
 * 两套绑定写在同一行、由这里按平台取一列——不是一条 `Mod-` 串（CM6 的 `Mod-` 只换
 * Ctrl↔Cmd，不改组合结构，官方表约三分之一的组合结构与 Windows 不同，§5.1）。
 *
 * 本模块不引 Electron、不读 Node API：浏览器腿（e2e 同源 Vite）与单测都能跑。
 */

/** 键位列：Windows 或 macOS（Linux 不做，落 win 列）。 */
export type KeymapPlatform = 'win' | 'mac'

/**
 * 一行的两列键位（CM6 键位串）。
 *
 * - `win`：`Ctrl-`／`Alt-`／`Shift-` 体系，Windows 现网逐字。
 * - `mac`：`Cmd-`＝Meta（Command）、`Alt-`＝Option、`Ctrl-`＝Control；`null`＝官方表
 *   无据、首版不绑（任务列表，scope §5.9-B），不是「忘了填」。
 */
export interface KeyColumns {
  readonly win?: string
  readonly mac?: string | null
}

/**
 * 运行环境探测：渲染层／浏览器腿读 `navigator`（Electron 与 Chromium 同值）。
 * Node 腿（单测、主进程探针）没有 mac 痕迹 ⇒ 落 win 列，Windows 是主目标。
 */
function detectKeymapPlatform(): KeymapPlatform {
  const nav = (
    globalThis as {
      navigator?: { platform?: string; userAgent?: string; userAgentData?: { platform?: string } }
    }
  ).navigator
  const hint = `${nav?.platform ?? ''} ${nav?.userAgentData?.platform ?? ''} ${nav?.userAgent ?? ''}`
  return /mac/i.test(hint) ? 'mac' : 'win'
}

let platform: KeymapPlatform | null = null

/** 当前生效的列；首次调用按环境探测，之后固定（装配期取一次，不散落到命令里）。 */
export function currentKeymapPlatform(): KeymapPlatform {
  platform ??= detectKeymapPlatform()
  return platform
}

/**
 * 显式指定列：Host 装配（m1-296）可用；传 `null` 回到环境探测。
 * 单测用完恢复 `null`，不要给别的用例留状态。
 */
export function setKeymapPlatform(next: KeymapPlatform | null): void {
  platform = next
}

/** 取一列（两列都有值的行：一定拿得到串）。 */
export function resolveKey(
  columns: { readonly win: string; readonly mac: string },
  target?: KeymapPlatform,
): string
/** 取一列；`undefined`＝该平台不绑键（mac 列 `null` 或缺省、win 列缺省）。 */
export function resolveKey(columns: KeyColumns, target?: KeymapPlatform): string | undefined
export function resolveKey(
  columns: KeyColumns,
  target: KeymapPlatform = currentKeymapPlatform(),
): string | undefined {
  const key = target === 'mac' ? columns.mac : columns.win
  return typeof key === 'string' && key.length > 0 ? key : undefined
}

// ---------------------------------------------------------------------------
// 键位串解析与事件匹配（#W511／m1-308）
//
// 两处消费者：①`commands.ts` 用 `PHYSICAL_CODES` 建 `event.code` 兜底键表；
// ②表格格内编辑面（`table-edit.ts`）在 `textarea` 上按同一张命令表的键位字符串
// 自己匹配 `keydown`——格内有焦点时 CM6 的 keymap 整条不跑（`view.hasFocus` 假），
// 键位真值必须仍从这张表取，不允许格内另写一套键。
// ---------------------------------------------------------------------------

/**
 * 物理键 → `event.code`（#W511）。只有「需要 Shift 才出数字/符号」的那批键用得上：
 * 这些键的键位串写的是**无修饰字符**（`Alt-Shift-5` 的 `5`），真机按出来是 `%`/`~`/`|`，
 * CM6 靠 `base[keyCode]` 回落才找得到同名绑定；一旦键名认不出（输入法帧 `key='Process'`、
 * `keyCode=229`；或英文输入法下键名/键码对不上）整条回落就断，键位不可达。
 * `event.code` 是物理键，两头都不受影响，是这类键唯一可靠的锚点。
 */
export const PHYSICAL_CODES: Readonly<Record<string, string>> = {
  '`': 'Backquote',
  '-': 'Minus',
  '=': 'Equal',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
  ';': 'Semicolon',
  "'": 'Quote',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  // '0' 条目随 m1-282 移除：正文键回 Ctrl-0，无 Shift 不入兜底，勿再加回。
  '1': 'Digit1',
  '2': 'Digit2',
  '3': 'Digit3',
  '4': 'Digit4',
  '5': 'Digit5',
  '6': 'Digit6',
  '7': 'Digit7',
  '8': 'Digit8',
  '9': 'Digit9',
}

export interface ParsedKey {
  readonly ctrl: boolean
  readonly shift: boolean
  readonly alt: boolean
  readonly meta: boolean
  readonly base: string
}

/** 拆 CM6 键位串（`Alt-Shift-5`）；不认识的形式返回 null，绝不猜。 */
export function parseKeyName(key: string): ParsedKey | null {
  const parts = key.split('-')
  const base = parts.pop() ?? ''
  if (base.length !== 1 || parts.length === 0) return null
  let ctrl = false
  let shift = false
  let alt = false
  let meta = false
  for (const part of parts) {
    if (part === 'Ctrl' || part === 'Mod') ctrl = true
    else if (part === 'Shift') shift = true
    else if (part === 'Alt') alt = true
    else if (part === 'Meta' || part === 'Cmd') meta = true
    else return null
  }
  return { ctrl, shift, alt, meta, base }
}

/** 键位串的字符面是否由「同名 event.key」（不分大小写）或物理键 code 对得上。 */
function baseMatches(parsed: ParsedKey, event: KeyboardEvent): boolean {
  if (event.key.length === 1 && event.key.toLowerCase() === parsed.base.toLowerCase()) return true
  const code = PHYSICAL_CODES[parsed.base]
  return code !== undefined && event.code === code
}

/**
 * `keydown` 是否命中一条键位串（m1-308 格内编辑面用；修饰位必须**全等**，
 * 多按一个修饰键就不算命中，绝不吞别的键）。
 *
 * 字符面两条路：`event.key` 同名（不分大小写）为主；`event.code` 兜底 Shift＋符号键
 * （`Alt-Shift-5` 真机 `event.key` 是 `%`，与 #W511 的兜底同因）。
 */
export function keyEventMatches(binding: string, event: KeyboardEvent): boolean {
  const parsed = parseKeyName(binding)
  if (!parsed) return false
  if (event.ctrlKey !== parsed.ctrl) return false
  if (event.shiftKey !== parsed.shift) return false
  if (event.altKey !== parsed.alt) return false
  if (event.metaKey !== parsed.meta) return false
  return baseMatches(parsed, event)
}
