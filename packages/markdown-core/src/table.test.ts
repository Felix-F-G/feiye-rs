import { describe, expect, it } from 'vitest'
import {
  isTableDelimiterRow,
  locateTableCell,
  parseTableSource,
  performTableSurgery,
  splitTableRow,
} from './table'

/**
 * M1-2 表格手术模块：cell 切分器 + 分隔行判定 + 表格源码结构 + 定位 + 手术。
 * 边界用例编号与票面 `docs/tickets/m1-2-context-menu-table.md`「cell 切分器边界用例」逐条对应。
 */

describe('splitTableRow（cell 切分器，票面 10 条边界用例）', () => {
  it('用例1 `\\|` 转义：不切，2 cell，span 含 \\| 原文', () => {
    const cells = splitTableRow('| a \\| b | c |')
    expect(cells).toHaveLength(2)
    expect(cells[0].text).toBe('a \\| b')
    expect(cells[0].from).toBe(2)
    expect(cells[0].to).toBe(8)
    expect(cells[1].text).toBe('c')
  })

  it('用例2 `\\\\|`：切，3 cell（反斜杠按奇偶扫描）', () => {
    const cells = splitTableRow('| a | b \\\\| c |')
    expect(cells.map((c) => c.text)).toEqual(['a', 'b \\\\', 'c'])
  })

  it('用例3 code span 内裸竖线：照切，3 cell（GFM 字面：切分先于 inline 解析）', () => {
    const cells = splitTableRow('| `a|b` | c |')
    expect(cells.map((c) => c.text)).toEqual(['`a', 'b`', 'c'])
  })

  it('用例4 code span 内转义 `a\\|b`：1 cell（转义优先）', () => {
    const cells = splitTableRow('| `a\\|b` |')
    expect(cells).toHaveLength(1)
    expect(cells[0].text).toBe('`a\\|b`')
  })

  it('用例5 无边缘管道 `x | y | z`：合法，3 cell', () => {
    expect(splitTableRow('x | y | z').map((c) => c.text)).toEqual(['x', 'y', 'z'])
  })

  it('用例6 尾空 cell `| a | |`：2 cell，空 cell 保留', () => {
    const cells = splitTableRow('| a | |')
    expect(cells).toHaveLength(2)
    expect(cells[0].text).toBe('a')
    expect(cells[1].text).toBe('')
  })

  it('用例7 `||`：1 个空 cell（不是 2，反直觉，钉死）', () => {
    const cells = splitTableRow('||')
    expect(cells).toHaveLength(1)
    expect(cells[0].text).toBe('')
  })

  it('用例8 行尾孤立反斜杠 `| a\\ |`：1 cell；口径=反斜杠字面保留、外缘空白修剪出 span', () => {
    // 口径（Core 定，红测钉死）：`\ ` 不是转义对（CommonMark 反斜杠只转义 ASCII 标点，
    // 空格不算），反斜杠保留为字面量；cell span 取修剪后的非空白区间，尾空格不在 span 内。
    const cells = splitTableRow('| a\\ |')
    expect(cells).toHaveLength(1)
    expect(cells[0].text).toBe('a\\')
    expect(cells[0].from).toBe(2)
    expect(cells[0].to).toBe(4)
  })

  it('空行：0 cell', () => {
    expect(splitTableRow('')).toEqual([])
  })
})

describe('isTableDelimiterRow（用例9 分隔行判定）', () => {
  it('cell 只许 :?-+:? + 空格', () => {
    expect(isTableDelimiterRow('| --- |')).toBe(true)
    expect(isTableDelimiterRow('| :--- | :---: |')).toBe(true)
    expect(isTableDelimiterRow('| :-: |')).toBe(true)
    expect(isTableDelimiterRow('| - | - |')).toBe(true)
  })
  it('`--x--` 不是分隔行', () => {
    expect(isTableDelimiterRow('| --x-- |')).toBe(false)
  })
  it('普通内容行不是分隔行；空行不是', () => {
    expect(isTableDelimiterRow('| a |')).toBe(false)
    expect(isTableDelimiterRow('')).toBe(false)
  })
})

describe('parseTableSource', () => {
  const T2 = '| a | b |\n| --- | :---: |\n| 1 | 2 |'

  it('行结构 / 分隔行索引 / 列数=表头 cell 数', () => {
    const t = parseTableSource(T2)
    expect(t).not.toBeNull()
    expect(t!.delimiterIndex).toBe(1)
    expect(t!.columns).toBe(2)
    expect(t!.rows).toHaveLength(3)
    expect(t!.rows[0].from).toBe(0)
    expect(t!.rows[2].from).toBe(26)
    expect(t!.rows[2].cells.map((c) => c.text)).toEqual(['1', '2'])
  })

  it('用例10 ragged 行：照切不补齐，列数仍取表头宽度（补齐归手术层）', () => {
    const t = parseTableSource('| a | b |\n| --- | --- |\n| 1 |')
    expect(t!.columns).toBe(2)
    expect(t!.rows[2].cells).toHaveLength(1)
  })

  it('无分隔行 → null（不是表格）', () => {
    expect(parseTableSource('| a | b |')).toBeNull()
    expect(parseTableSource('not a table')).toBeNull()
  })
})

describe('locateTableCell', () => {
  const T2 = '| a | b |\n| --- | :---: |\n| 1 | 2 |'

  it('正文 offset → 行列；row 0 = 表头、row 1 = 分隔行', () => {
    expect(locateTableCell(T2, 6)).toEqual({ row: 0, col: 1 })
    expect(locateTableCell(T2, 2)).toEqual({ row: 0, col: 0 })
    expect(locateTableCell(T2, 11)).toEqual({ row: 1, col: 0 })
    expect(locateTableCell(T2, 26)).toEqual({ row: 2, col: 0 })
    expect(locateTableCell(T2, 28)).toEqual({ row: 2, col: 0 })
    expect(locateTableCell(T2, 32)).toEqual({ row: 2, col: 1 })
    expect(locateTableCell(T2, 25)).toEqual({ row: 1, col: 1 }) // 行尾（\n 前）归本行末列
  })
  it('管道字符归属左侧 cell；行首越界夹到第一列', () => {
    expect(locateTableCell(T2, 4)).toEqual({ row: 0, col: 0 })
    expect(locateTableCell(T2, 30)).toEqual({ row: 2, col: 0 })
    expect(locateTableCell(T2, 0)).toEqual({ row: 0, col: 0 })
  })
  it('越界 / 空文本 → null', () => {
    expect(locateTableCell(T2, -1)).toBeNull()
    expect(locateTableCell(T2, 999)).toBeNull()
    expect(locateTableCell('', 0)).toBeNull()
  })
})

describe('performTableSurgery — insertRow', () => {
  const T2 = '| a | b |\n| --- | :---: |\n| 1 | 2 |'

  it('体行上插：新空行插在该行前，focus=新行命中列 cell 起点', () => {
    const out = performTableSurgery({ text: T2, row: 2, col: 0 }, { kind: 'insertRow', where: 'above' })
    expect(out!.text).toBe('| a | b |\n| --- | :---: |\n|  |  |\n| 1 | 2 |')
    // 新行起点 26（9+1+15+1），cell0 内容起点 = 行起点+2（`| ` 之后）
    expect(out!.focus).toBe(28)
  })

  it('体行下插（末行）：追加到表尾，focus 落新行', () => {
    const out = performTableSurgery({ text: T2, row: 2, col: 0 }, { kind: 'insertRow', where: 'below' })
    expect(out!.text).toBe('| a | b |\n| --- | :---: |\n| 1 | 2 |\n|  |  |')
    expect(out!.focus).toBe(38)
  })

  it('表头/分隔行的上插、下插一律夹到体部顶部（GFM 表头必须首行且紧邻分隔行，不许插破）', () => {
    const expected = '| a | b |\n| --- | :---: |\n|  |  |\n| 1 | 2 |'
    expect(performTableSurgery({ text: T2, row: 0, col: 1 }, { kind: 'insertRow', where: 'above' })!.text).toBe(expected)
    expect(performTableSurgery({ text: T2, row: 1, col: 0 }, { kind: 'insertRow', where: 'above' })!.text).toBe(expected)
    expect(performTableSurgery({ text: T2, row: 0, col: 0 }, { kind: 'insertRow', where: 'below' })!.text).toBe(expected)
    expect(performTableSurgery({ text: T2, row: 1, col: 1 }, { kind: 'insertRow', where: 'below' })!.text).toBe(expected)
  })

  it('连续插行：上一刀 focus 即下一刀命中点，不需要重新定位', () => {
    const first = performTableSurgery({ text: T2, row: 2, col: 0 }, { kind: 'insertRow', where: 'below' })!
    // 用户右键落在新 cell（focus），再插一次：hit = 新行
    const second = performTableSurgery({ text: first.text, row: 3, col: 0 }, { kind: 'insertRow', where: 'below' })!
    expect(second.text).toBe('| a | b |\n| --- | :---: |\n| 1 | 2 |\n|  |  |\n|  |  |')
    expect(second.focus).toBe(46)
  })

  it('CRLF 表格：新行沿用 \r\n，offset 口径不变（\\r 计 1）', () => {
    const crlf = '| a | b |\r\n| --- | :---: |\r\n| 1 | 2 |'
    const out = performTableSurgery({ text: crlf, row: 2, col: 0 }, { kind: 'insertRow', where: 'above' })
    expect(out!.text).toBe('| a | b |\r\n| --- | :---: |\r\n|  |  |\r\n| 1 | 2 |')
    // 行起点 28（9+2+15+2），cell0 内容起点 = 行起点+2
    expect(out!.focus).toBe(30)
  })
})

describe('performTableSurgery — insertColumn', () => {
  const T2 = '| a | b |\n| --- | :---: |\n| 1 | 2 |'

  it('左插列（hit col1）：每行在命中列前插空 cell，分隔行插 `---` cell', () => {
    const out = performTableSurgery({ text: T2, row: 2, col: 1 }, { kind: 'insertColumn', where: 'left' })
    expect(out!.text).toBe('| a |  | b |\n| --- | --- | :---: |\n| 1 |  | 2 |')
    // 新文本里命中行（row2）起点 35（12+1+21+1），新 cell（col1，空）内容起点 = 35+2+4
    expect(out!.focus).toBe(41)
  })

  it('右插列（hit col0）= 命中列后插，同一插入点', () => {
    const out = performTableSurgery({ text: T2, row: 0, col: 0 }, { kind: 'insertColumn', where: 'right' })
    expect(out!.text).toBe('| a |  | b |\n| --- | --- | :---: |\n| 1 |  | 2 |')
    expect(out!.focus).toBe(6)
  })

  it('末列右插：行尾带管道的行走管道前插入，新 cell 收尾', () => {
    const out = performTableSurgery({ text: T2, row: 2, col: 1 }, { kind: 'insertColumn', where: 'right' })
    // 规范重排：新 cell 收尾（列尾空 cell），分隔行新列插 `---`
    expect(out!.text).toBe('| a | b |  |\n| --- | :---: | --- |\n| 1 | 2 |  |')
    expect(out!.focus).toBe(45)
  })

  it('ragged 短行：插入点越出该行 cell 数时按行尾追加补齐', () => {
    const ragged = '| a | b |\n| --- | --- |\n| 1 |'
    const out = performTableSurgery({ text: ragged, row: 2, col: 1 }, { kind: 'insertColumn', where: 'right' })
    expect(out!.text).toBe('| a | b |  |\n| --- | --- | --- |\n| 1 |  |')
  })

  it('无边缘管道的行：col0 左插在行首补「cell|」', () => {
    const bare = 'x | y\n- | -\n1 | 2'
    const out = performTableSurgery({ text: bare, row: 0, col: 0 }, { kind: 'insertColumn', where: 'left' })
    // 规范重排：无边缘管道的行补齐边缘管道（含行尾 `|`）；分隔行新列插 `---`（保持分隔行合法）
    expect(out!.text).toBe('|  | x | y |\n| --- | - | - |\n|  | 1 | 2 |')
  })
})

describe('performTableSurgery — deleteRow', () => {
  const T2 = '| a | b |\n| --- | :---: |\n| 1 | 2 |'

  it('删体行：整行移除，focus=原行起始夹到剩余范围（此处=表尾）', () => {
    const out = performTableSurgery({ text: T2, row: 2, col: 0 }, { kind: 'deleteRow' })
    expect(out!.text).toBe('| a | b |\n| --- | :---: |')
    expect(out!.focus).toBe(25)
  })

  it('删唯一体行后表头+分隔行保留（GFM 允许零体行）', () => {
    expect(performTableSurgery({ text: T2, row: 2, col: 1 }, { kind: 'deleteRow' })!.text).toBe(
      '| a | b |\n| --- | :---: |',
    )
  })

  it('删表头/分隔行 → 拒绝（null，菜单置灰兜底）', () => {
    expect(performTableSurgery({ text: T2, row: 0, col: 0 }, { kind: 'deleteRow' })).toBeNull()
    expect(performTableSurgery({ text: T2, row: 1, col: 0 }, { kind: 'deleteRow' })).toBeNull()
  })
})

describe('performTableSurgery — deleteColumn', () => {
  const T2 = '| a | b |\n| --- | :---: |\n| 1 | 2 |'

  it('删首列：移除「管道前缀+cell 段」，后续管道顶作行首管道', () => {
    const out = performTableSurgery({ text: T2, row: 2, col: 0 }, { kind: 'deleteColumn' })
    expect(out!.text).toBe('| b |\n| :---: |\n| 2 |')
    // 删列落点：同行下一列（此处只剩 1 列取第 0 列）；行起点 16 + cell 起点 2
    expect(out!.focus).toBe(18)
  })

  it('删末列：cell 段到行尾移除，前管道保留为行尾管道；末列取前一列落点', () => {
    const out = performTableSurgery({ text: T2, row: 2, col: 1 }, { kind: 'deleteColumn' })
    expect(out!.text).toBe('| a |\n| --- |\n| 1 |')
    expect(out!.focus).toBe(16)
  })

  it('ragged 短行没有该列时原样保留', () => {
    const ragged = '| a | b |\n| --- | --- |\n| 1 |'
    const out = performTableSurgery({ text: ragged, row: 0, col: 1 }, { kind: 'deleteColumn' })
    expect(out!.text).toBe('| a |\n| --- |\n| 1 |')
  })

  it('仅 1 列 → 拒绝（null）', () => {
    expect(performTableSurgery({ text: '| a |\n| - |', row: 0, col: 0 }, { kind: 'deleteColumn' })).toBeNull()
  })
})

describe('performTableSurgery — align（写回 delimiter row）', () => {
  const T2 = '| a | b |\n| --- | :---: |\n| 1 | 2 |'

  it('左对齐：`---` → `:---`，破折号数保留，只动分隔行', () => {
    const out = performTableSurgery({ text: T2, row: 2, col: 0 }, { kind: 'align', align: 'left' })
    expect(out!.text).toBe('| a | b |\n| :--- | :---: |\n| 1 | 2 |')
    expect(out!.focus).toBeUndefined()
    // 最小替换：区间 = 分隔行命中 cell 的绝对 span（row1 从 10 起，cell0 '---' 在 [12,15)）
    expect(out!.replace).toEqual({ from: 12, to: 15, insert: ':---' })
  })

  it('居中/右对齐：`:---` → `:---:`、`---` → `---:`', () => {
    const left = '| a | b |\n| :--- | :---: |\n| 1 | 2 |'
    expect(
      performTableSurgery({ text: left, row: 0, col: 0 }, { kind: 'align', align: 'center' })!.text,
    ).toBe('| a | b |\n| :---: | :---: |\n| 1 | 2 |')
    expect(performTableSurgery({ text: T2, row: 2, col: 1 }, { kind: 'align', align: 'right' })!.text).toBe(
      '| a | b |\n| --- | ---: |\n| 1 | 2 |',
    )
  })

  it('已是目标对齐 → 原文返回、无 focus（幂等）', () => {
    const out = performTableSurgery({ text: T2, row: 0, col: 1 }, { kind: 'align', align: 'center' })
    expect(out!.text).toBe(T2)
    expect(out!.focus).toBeUndefined()
    expect(out!.replace).toBeUndefined()
  })

  it('非幂等 align 的 replace 区间：区间外文本逐字不动（宿主最小 dispatch 依据）', () => {
    const src = '| a | b |\n| - | - |\n| 1 | 2 |'
    const out = performTableSurgery({ text: src, row: 1, col: 1 }, { kind: 'align', align: 'center' })!
    expect(out.replace).toEqual({ from: 16, to: 17, insert: ':-:' }) // 第二列分隔 cell '-' 的绝对 span
    // 区间外逐字不动：前缀、后缀都与原文一致（'-'(1) → ':-:'(3)，后缀从 +3 起）
    expect(out.text.slice(0, out.replace!.from)).toBe(src.slice(0, out.replace!.from))
    expect(out.text.slice(out.replace!.from + 3)).toBe(src.slice(17))
    expect(out.text).toBe('| a | b |\n| - | :-: |\n| 1 | 2 |')
  })
})

describe('performTableSurgery — deleteTable', () => {
  it('整表移除，focus=0（editor 层落表起点）', () => {
    const out = performTableSurgery(
      { text: '| a | b |\n| --- | --- |\n| 1 | 2 |', row: 1, col: 0 },
      { kind: 'deleteTable' },
    )
    expect(out!.text).toBe('')
    expect(out!.focus).toBe(0)
  })
})
