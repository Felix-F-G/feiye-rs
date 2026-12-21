/**
 * 写作快捷键与输入规则的组合根（M0-12）。
 *
 * 三层，优先级从高到低：
 * 1. `Enter`：任务列表续行优先（lang-markdown 不认 `- [ ]`），其余转交给它；
 * 2. 格式命令 keymap（注册表给出，Q9 可按名覆盖）；
 * 3. 输入规则与列表内 `Tab` 缩进。输入规则两套（M1-85）：autoPair（M0-12，`(` `[`
 *    反引号 `*` `_` 空选区权＋inCode/行首守卫）在前、autoclose（closeBrackets，
 *    `{` `"` `'` 配对＋五键包裹＋成对 Backspace）在后——facet 同优先级**先注册
 *    先执行**（探针实证 2026-11-17），数组序即运行序。
 *
 * `Tab` 的顺序还有一层外部约定：`editingKeymap()`（M0-2，表格换格 / 代码块缩进）
 * 必须挂在 `shortcuts()` **之前**，否则列表缩进会抢走代码块里的 Tab。
 */
import { Prec } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { commandRegistry, continueMarkup, listIndent } from './commands'
import type { KeyOverrides } from './commands'
import { autocloseExtension } from './autoclose'
import { autoPairExtension } from './input-rules'

export interface ShortcutOptions {
  /** 按命令名覆盖键位（Q9 的配置入口）。 */
  readonly overrides?: KeyOverrides
}

export function shortcuts({ overrides }: ShortcutOptions = {}): Extension {
  return [
    Prec.highest(keymap.of([{ key: 'Enter', run: continueMarkup }])),
    commandRegistry(overrides).keymap(),
    // M1-85 装配序：数组序＝注册序＝运行序（facet 同优先级先注册先执行，
    // 探针实证 2026-11-17）。autoPair 对 `(` `[` 反引号 `*` `_` 先表态（配对或
    // inCode 守卫吞下），autoclose 只接 `{` `"` `'` 配对与五键包裹。字符级分工
    // 见 autoclose.ts 头注释（票面 M1-85）。
    autoPairExtension(),
    autocloseExtension(),
    keymap.of([{ key: 'Tab', run: listIndent(1), shift: listIndent(-1) }]),
  ]
}
