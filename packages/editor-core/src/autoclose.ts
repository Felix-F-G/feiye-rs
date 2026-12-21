/**
 * 括号/引号自动配对与选中包裹（M1-85）：`@codemirror/autocomplete` 的
 * `closeBrackets` 接入层。
 *
 * ## 分工边界（Chief 2026-11-17 批，票面 M1-85；两套输入规则不许接同一字符）
 *
 * - 本扩展（closeBrackets，brackets = 五标准键 `( [ { " '`）管：
 *   `{` `"` `'` 的空选区配对（closeBrackets 自带词字符前不配对守卫）、
 *   五标准键的**选中包裹**（保 anchor/head 方向偏移）、
 *   **成对 Backspace**（`deleteBracketPair`，按光标两侧字符判定，谁插入的无关）。
 *   `*` `_` 不在配对语义内：`*` 归 autoPair（M0-12），`_` 本票不做包裹。
 * - autoPair（`input-rules.ts`）保留：`(` `[` 反引号 `*` `_` 的**空选区配对权**，
 *   连同它的两条硬约束（inCode / 行首）——closeBrackets 没有 Markdown 语境守卫，
 *   `(` `[` 在代码里必须原样落下，该语义由 autoPair 落地（extension 层吞下输入，
 *   见 `autoPairExtension`），否则会漏到本扩展在代码里配对。
 * - 反引号选中包裹两套都不接（原生替换选中文字）；`_` 选中包裹本票不做。
 *
 * ## 装配序（有讲究，机理经 2026-11-17 探针实证）
 *
 * facet 值次序（@codemirror/state dist:1833 注释＋探针）：先按 precedence 排，
 * 同优先级按**平铺注册序**——先注册先执行/先中，与嵌套深度无关。
 *
 * inputHandler 链（`.some()` 先真先赢）：`shortcuts()` 数组序即运行序，autoPair
 * 在前、本扩展在后。autoPair 对它拥有的字符先表态（配对或守卫吞下），本扩展只接
 * 它 declining 之后的 `{` `"` `'` 配对与五键包裹。运行序有专测钉住（inCode 内
 * 非词字符旁的 `(` 原样落下——closeBrackets 的词字符守卫会遮住多数翻转场景）。
 *
 * Backspace：keymap 同优先级也是先注册先中。产品侧 `defaultKeymap` 挂在
 * MarkdownEditor extensionsOf 前段（早于 preview compartment 内的本扩展），
 * 不抬优先级则 `deleteCharBackward` 抢先、成对删除死掉（绿批实证）。故
 * `closeBracketsKeymap` 包 `Prec.high`：成对删除先表态，未命中（如 `**` 中间）
 * 返回 false 落回 `defaultKeymap` 的单字符删除。
 */
import { closeBrackets, closeBracketsKeymap, deleteBracketPair } from '@codemirror/autocomplete'
import { Prec } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { keymap } from '@codemirror/view'

export { deleteBracketPair }

/**
 * closeBrackets 接入。不传配置：默认 `brackets: ["(", "[", "{", "'", '""]`
 * 恰为五标准键——`(` `[` 的空选区配对由运行序在前的 autoPair 先接走
 * （含 inCode 守卫吞下），本扩展实际经手的是 `{` `"` `'` 配对与五键包裹。
 */
export function autocloseExtension(): Extension {
  return [closeBrackets(), Prec.high(keymap.of(closeBracketsKeymap))]
}
