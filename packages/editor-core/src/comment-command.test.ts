/**
 * m1-285 注释（`<!-- … -->`）命令侧：插入两态、toggle 取消、不误伤、与 `format.clear` 互不干扰。
 *
 * 判据（票 `docs/tickets/m1-285-comment-command.md`）：
 * - C1 有选区 → `<!--选区-->`；
 * - C2 无选区 → `<!-- ` ＋光标＋ ` -->`；
 * - C3 光标／选区已在一条完整注释里 → 再按一次脱壳；
 * - 零键位（Typora 无默认键，锋哥铁律：空键不加备用键，也不复用 CM 的 Ctrl-/）；
 * - 跨行注释整段包／整段脱，不按行硬拆；
 * - 落单的 `<!--`（不是注释节点）按原样再包一层，绝不吃掉后面的 `-->`。
 *
 * 装置沿用 format-supersub.test.ts：裸 `EditorState` ＋ fake view，命令自己不碰 DOM；
 * 命令里的语法树走 `blockTree` 的回落分支（`parseMarkdownTree`），与装饰器同一份解析器。
 */
import { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { DEFAULT_COMMANDS, commandByName } from './commands'

interface Harness {
  readonly doc: string
  readonly selection: { readonly from: number; readonly to: number; readonly empty: boolean }
}

function run(name: string, doc: string, anchor: number, head = anchor): Harness & { handled: boolean } {
  const command = commandByName(name)
  expect(command, `未知命令 ${name}`).toBeDefined()
  let state = EditorState.create({ doc, selection: { anchor, head } })
  const view = {
    get state() {
      return state
    },
    dispatch(spec: Parameters<EditorState['update']>[0]) {
      state = state.update(spec).state
    },
  } as unknown as EditorView
  const handled = command!.run(view)
  return {
    handled,
    get doc() {
      return state.doc.toString()
    },
    get selection() {
      return state.selection.main
    },
  }
}

const comment = (doc: string, anchor: number, head = anchor): Harness & { handled: boolean } =>
  run('format.comment', doc, anchor, head)

describe('m1-285 命令表：命名与零键位', () => {
  test('在册：id 与 label 逐字，全表恰一条', () => {
    expect(commandByName('format.comment')?.label).toBe('注释')
    expect(DEFAULT_COMMANDS.filter((command) => command.name === 'format.comment')).toHaveLength(1)
  })

  test('零键位：Typora 无默认键，不设备用键、不复用 Ctrl-/', () => {
    expect(commandByName('format.comment')?.key).toBeUndefined()
    // 全表没有别的命令占用 Ctrl-/（那是 CM 的代码注释语义）。
    expect(DEFAULT_COMMANDS.filter((command) => command.key === 'Ctrl-/')).toHaveLength(0)
  })
})

describe('C1 有选区：`<!--选区-->`', () => {
  test('行内选区包进注释，选区仍盖住原文', () => {
    const out = comment('前文文字后文', 2, 4)
    expect(out.handled).toBe(true)
    expect(out.doc).toBe('前文<!--文字-->后文')
    expect([out.selection.from, out.selection.to]).toEqual([6, 8])
  })

  test('再按一次脱壳，正文复原（toggle 往返一致）', () => {
    const wrapped = comment('前文文字后文', 2, 4)
    const back = comment(wrapped.doc, wrapped.selection.from, wrapped.selection.to)
    expect(back.doc).toBe('前文文字后文')
    expect([back.selection.from, back.selection.to]).toEqual([2, 4])
  })

  test('选区盖住整条已有注释 → 脱壳，文字被选中', () => {
    const out = comment('前文<!--文字-->后文', 2, 11)
    expect(out.doc).toBe('前文文字后文')
    expect([out.selection.from, out.selection.to]).toEqual([2, 4])
  })
})

describe('C2 无选区：`<!-- ` ＋光标＋ ` -->`', () => {
  test('插空注释，光标落在两个空格之间', () => {
    const out = comment('甲', 1)
    expect(out.handled).toBe(true)
    expect(out.doc).toBe('甲<!--  -->')
    expect(out.selection.from).toBe(6)
    expect(out.selection.empty).toBe(true)
  })

  test('空注释里再按一次 → 整段消失（空白一并带走）', () => {
    const inserted = comment('甲', 1)
    const back = comment(inserted.doc, inserted.selection.from)
    expect(back.doc).toBe('甲')
    expect(back.selection.from).toBe(1)
  })

  test('注释里打的字再按一次 → 文字回正文', () => {
    const typed = '甲<!-- 说明 -->'
    const back = comment(typed, 6)
    expect(back.doc).toBe('甲说明')
  })
})

describe('C3 整行注释（CommentBlock）与手写留白', () => {
  test('整行 `<!-- 文字 -->` 光标在里再按一次 → 只剩「文字」', () => {
    const out = comment('甲\n<!-- 文字 -->\n乙\n', 7)
    expect(out.doc).toBe('甲\n文字\n乙\n')
    expect(out.selection.from).toBe(2)
  })

  test('整行选区（选中「文字」）同样脱壳', () => {
    const out = comment('甲\n<!-- 文字 -->\n乙\n', 7, 9)
    expect(out.doc).toBe('甲\n文字\n乙\n')
    expect([out.selection.from, out.selection.to]).toEqual([2, 4])
  })

  test('列表项里的注释也认（容器内 → CommentBlock）', () => {
    const out = comment('- 项\n  <!-- 说明 -->\n', 8)
    expect(out.doc).toBe('- 项\n  说明\n')
  })
})

describe('跨行：整段包／整段脱，不按行硬拆', () => {
  test('跨行选区包成一条跨行注释，往返一致', () => {
    const doc = '甲\n文字一\n文字二\n乙'
    const from = doc.indexOf('文字一')
    const to = doc.indexOf('文字二') + '文字二'.length
    const wrapped = comment(doc, from, to)
    expect(wrapped.doc).toBe('甲\n<!--文字一\n文字二-->\n乙')
    const back = comment(wrapped.doc, wrapped.selection.from, wrapped.selection.to)
    expect(back.doc).toBe(doc)
  })
})

describe('不误伤：落单的 `<!--` 不是注释节点', () => {
  test('行内代码里的 `<!--` 不配对，选中后面的字包注释、不吃掉后面的 `-->`', () => {
    const doc = '甲 `<!--` 乙 -->丙'
    const start = doc.indexOf('丙')
    const out = comment(doc, start, start + 1)
    expect(out.doc).toBe('甲 `<!--` 乙 --><!--丙-->')
  })

  test('未闭合的注释块（`<!--` 开头无 `-->`）不被当成可脱壳的注释', () => {
    const doc = '<!-- 甲\n乙\n'
    const start = doc.indexOf('乙')
    const out = comment(doc, start, start + 1)
    // 语法树里这是 HTMLBlock（不是注释）：按原样再包一层，开头那段一字不动。
    expect(out.doc).toBe('<!-- 甲\n<!--乙-->\n')
    expect(out.doc.startsWith('<!-- 甲\n')).toBe(true)
  })
})

describe('与 format.clear 互不干扰', () => {
  test('注释在加粗旁边：清格式只去 `**`，注释一字不改', () => {
    const cleared = run('format.clear', '**甲** <!--乙-->', 2)
    expect(cleared.doc).toBe('甲 <!--乙-->')
  })

  test('光标在注释里按「清除格式」：注释不动（clear 的格式表里没有注释）', () => {
    const cleared = run('format.clear', '<!--甲-->', 3)
    expect(cleared.handled).toBe(false)
    expect(cleared.doc).toBe('<!--甲-->')
    // 随后按「注释」仍能脱壳：两条命令互不污染。
    expect(comment(cleared.doc, 3).doc).toBe('甲')
  })

  test('注释不影响加粗的 toggle（先注释再清格式，顺序无关）', () => {
    const wrapped = comment('**甲** 乙', 6, 7)
    expect(wrapped.doc).toBe('**甲** <!--乙-->')
    const cleared = run('format.clear', wrapped.doc, 2)
    expect(cleared.doc).toBe('甲 <!--乙-->')
  })
})

describe('只读与边界', () => {
  test('只读文档：run 返回 false、零改动', () => {
    const state = EditorState.create({
      doc: '甲',
      selection: { anchor: 1 },
      extensions: EditorState.readOnly.of(true),
    })
    const view = {
      get state() {
        return state
      },
      dispatch() {
        throw new Error('只读不该 dispatch')
      },
    } as unknown as EditorView
    expect(commandByName('format.comment')!.run(view)).toBe(false)
  })

  test('光标站在注释右边界（非内部）→ 视为给后面的字包注释，不脱邻居的壳', () => {
    const out = comment('<!--甲-->', 8)
    expect(out.doc).toBe('<!--甲--><!--  -->')
  })
})
