/**
 * M1-10 表格下输入侧自动补空行（防粘连）。
 *
 * GFM 语义（remark/lezer 双探针实测一致，M1-2 `ecae186` + M1-10 复探）：表格末行
 * 紧跟的正文行（含 `===` 这类非打断行）会被吸收成单 cell 的 tableRow，用户段落
 * 视觉上被吞进表格。Lead 裁定（2026-11-14）：接受 GFM 现状、不做渲染特判，只在
 * **输入侧**补——光标在表末行下方那一个紧贴行、且该行与表格之间尚无空行时，用户
 * 开始输入正文的首个事务前插一个空行（「首字符输入前插」），同事务落空行 + 正文，
 * 一步撤销回到「表格末行、无空行」原态。
 *
 * 不插的形状（探针口径 + Lead 约束②）：
 * - 行首 `|`：手工续行（`| e | f |` 是给表格加行，不是正文）；
 * - 行首 `>`：引用（下方引用本就独立成块；引用内表格的续行同族豁免）；
 * - `-` / `>` / `#` / 围栏等打断构造：本就不被吸收（树判定自然放行）；
 * - 与表格之间已有空行（非紧贴行）、表格上方打字（上方正文本就不粘连）、
 *   表内打字（M0-12 放行现状）、紧贴行已有正文后的继续编辑（只管「首字符进入」）。
 *
 * IME / 粘贴（Lead 约束④）：合成期（userEvent 含 `.compose`，即 `input.type.compose`
 * 与首帧 `input.type.compose.start`；依据 @codemirror/view 输入处理 `userEvent += ".compose"`）
 * 不插，保持现状——合成中改写
 * 事务有与 IME DOM 同步打架的风险，真机手感进 `tests/manual/` 清单；粘贴与打字同
 * 规则，多行粘贴按第一行判定、插在块前，不触碰表格结构。
 *
 * 事务改写（Lead 约束①）：非命中路径原样返回 `tr`（同一实例穿过，零开销）；
 * 命中路径重建 spec 并**显式带 `userEvent`**（撤销分组的凭据）。组合公式与 CM6
 * `mergeTransaction` 同款：`blank.compose(typed.map(blank))`——先插空行、打字变更
 * 映射到空行之后，规避同位插入的 assoc 歧义。光标显式映射过组合变更（assoc 1，
 * 落在正文之后；CM 对省略 selection 的默认映射会停在插入之前）。
 * 打字事务不携带 effects / isolateHistory（手术 dispatch 不落在表下空行），故不搬运。
 *
 * 性能：前置判定是纯 `doc.lineAt` + 上一行 `|` 提示，零解析；只有候选路径才对
 * **新文档**做一次 lezer 解析（首字符进入表下空行才可能候选，后续打字在廉价前置
 * 即被挡掉）。精确判定用树不用正则：行首 `|` 之外任何被吸收的形状（含 `===`）
 * 一律算正文，与解析器同源，不引入第二份语义。
 */
import { ChangeSet, EditorState, Transaction } from '@codemirror/state'
import type { Extension, TransactionSpec } from '@codemirror/state'
import { parseMarkdownTree } from './scan'

type SyntaxNode = ReturnType<ReturnType<typeof parseMarkdownTree>['resolve']>

export function tableBlankLine(): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged) return tr
    // 只认用户输入面；合成期不插（Lead 裁定④）。撤销/重做无 userEvent，天然放行。
    // 合成期真实值（Chief 打回核实 @codemirror/view dist :4469-4477）：输入处理里
    // `userEvent = "input.type"`，合成中 `userEvent += ".compose"`（首帧再 `+= ".start"`）
    // → `input.type.compose` / `input.type.compose.start`。用 `includes('.compose')`
    // 覆盖全部合成形态；此前的 `=== 'input.compose'` 匹配不到任何真实值，合成期照样
    // 进补空行分支（虚构字符串单测掩盖了它）。
    const userEvent = tr.annotation(Transaction.userEvent)
    if (!userEvent?.startsWith('input') || userEvent.includes('.compose')) return tr

    const oldDoc = tr.startState.doc
    // 廉价前置：找落在「表末行下方紧贴空行」的插入点（多光标只处理首个，边界见下）。
    let insertAt = -1
    let insertFromB = -1
    tr.changes.iterChanges((fromA, _toA, fromB, _toB, inserted) => {
      if (insertAt >= 0 || inserted.length === 0) return
      const line = oldDoc.lineAt(fromA)
      if (line.from === 0 || line.text.trim() !== '') return // 只管「首字符进入」的空行
      if (!oldDoc.line(line.number - 1).text.includes('|')) return // 廉价表格行提示
      insertAt = line.from
      insertFromB = fromB
    })
    if (insertAt < 0) return tr

    // 精确判定（新文档树）：落点行被表格吸收、吸收它的表格紧贴在上一行结束。
    const newDoc = tr.newDoc
    const tree = parseMarkdownTree(newDoc.toString())
    const edited = newDoc.lineAt(insertFromB) // 粘连候选 = 插入文本的首行
    if (edited.text.trimStart().startsWith('|')) return tr // 手工续行
    if (edited.text.trimStart().startsWith('>')) return tr // 引用（含引用内表格续行）
    let table: SyntaxNode | null = null
    for (let n: SyntaxNode | null = tree.resolveInner(edited.from, 1); n; n = n.parent) {
      if (n.name === 'Table') {
        table = n
        break
      }
    }
    if (!table) return tr // 打断构造或本就独立成块，无需辅助
    // 紧贴判定：吸收行与它上一行必须同属一个 Table（吸收后 Table.to 已含落点行，
    // 不能拿 table.to 反推上一行；表格不嵌套，from/to 相同即同一节点）。
    if (edited.number === 1) return tr
    const prev = newDoc.line(edited.number - 1)
    let prevTable: SyntaxNode | null = null
    for (let n: SyntaxNode | null = tree.resolveInner(prev.from, 1); n; n = n.parent) {
      if (n.name === 'Table') {
        prevTable = n
        break
      }
    }
    if (!prevTable || prevTable.from !== table.from || prevTable.to !== table.to) return tr

    const blank = ChangeSet.of({ from: insertAt, insert: '\n' }, oldDoc.length)
    const combined = blank.compose(tr.changes.map(blank.desc))
    // spec.selection 是「改动后」坐标：一律用 startState.selection（恒为旧 doc 坐标）
    // 映射过组合变更，assoc 1 让光标落在补入空行与正文之后——省略不写时 CM 默认映射
    // 会把光标留在插入之前，打字手感就断了（实测 cursor 30≠33）。多光标同法整体映射。
    // 不取 tr.selection（Chief 打回 2026-11-14）：真实键盘输入的事务总带显式 selection
    // 且是改动后（新 doc）坐标，喂给 oldDoc 基的 combined 必越界——e2e 实测
    // `RangeError: Position 39 is out of range for changeset of length 38`，打字事务
    // 整体被拒、字符不进 doc；单测手造事务不带 selection 走了回退分支，绿但没测到。
    const selection = tr.startState.selection.map(combined, 1)
    const spec: TransactionSpec = {
      changes: combined,
      selection,
      userEvent,
      scrollIntoView: tr.scrollIntoView,
    }
    return spec
  })
}
