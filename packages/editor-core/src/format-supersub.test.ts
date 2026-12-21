/**
 * m1-287 用户面（命令侧）：`format.superscript`／`format.subscript`。
 *
 * 判据（票 `docs/tickets/m1-287-superscript-subscript-syntax.md`）：
 * - S1 有选区：把选中内容包进 `^…^`／`~…~`，选区仍盖住原文；
 * - S2 空选区：插一对定界符、光标居中；
 * - S3 已在包裹内再按一次脱壳（toggle，与 `**`／`==` 同型）；
 * - 零键位：Typora 没给这两条默认键，只走命令栏／菜单入口（锋哥铁律：一个功能一个键，
 *   没有默认键就不许自造备用键）。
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

describe('m1-287 命令表：命名与零键位', () => {
  test('两条命令都在命令表里，label 用中文短名', () => {
    expect(commandByName('format.superscript')?.label).toBe('上标')
    expect(commandByName('format.subscript')?.label).toBe('下标')
  })

  test('零键位：Typora 无默认键，不设备用键（key 必须 undefined）', () => {
    expect(commandByName('format.superscript')?.key).toBeUndefined()
    expect(commandByName('format.subscript')?.key).toBeUndefined()
  })

  test('带键命令条数不因本票变化（m1-287 时为 23；m1-288 的 Ctrl-Shift-v 使现表 24）', () => {
    const keyed = DEFAULT_COMMANDS.filter((command) => typeof command.key === 'string')
    expect(keyed).toHaveLength(24)
  })
})

describe('m1-287 命令语义：包裹／插入／脱壳（S1／S2／S3）', () => {
  test('S1 上标：选中 `b` → `a^b^c`，选区仍盖住 `b`，光标不跳', () => {
    const out = run('format.superscript', 'abc', 1, 2)
    expect(out.handled).toBe(true)
    expect(out.doc).toBe('a^b^c')
    expect([out.selection.from, out.selection.to]).toEqual([2, 3])
  })

  test('S2 上标：空选区插一对 `^`、光标居中', () => {
    const out = run('format.superscript', 'ab', 1)
    expect(out.doc).toBe('a^^b')
    expect(out.selection.empty).toBe(true)
    expect(out.selection.from).toBe(2)
  })

  test('S3 上标 toggle：选区在 `^b^` 内再按一次 → 脱壳回 `abc`', () => {
    const out = run('format.superscript', 'a^b^c', 2, 3)
    expect(out.doc).toBe('abc')
    expect([out.selection.from, out.selection.to]).toEqual([1, 2])
  })

  test('S1 下标：选中 `b` → `a~b~c`；S3 再脱壳回原文', () => {
    const wrapped = run('format.subscript', 'abc', 1, 2)
    expect(wrapped.doc).toBe('a~b~c')
    expect([wrapped.selection.from, wrapped.selection.to]).toEqual([2, 3])
    const unwrapped = run('format.subscript', 'a~b~c', 2, 3)
    expect(unwrapped.doc).toBe('abc')
  })

  test('下标空选区：插一对 `~`、光标居中', () => {
    const out = run('format.subscript', 'ab', 1)
    expect(out.doc).toBe('a~~b')
    expect(out.selection.from).toBe(2)
  })

  test('S3 边界：`~~a~~` 里点下标 → 不动笔，删除线保留（`~~` 外层仍在）', () => {
    // 删除线是用户写的，点下标不许静默毁掉它。`~~a~~` 两侧的 `~` 属于 GFM 的 `~~` run，
    // 不是本命令落的定界符：脱壳会变 `~a~`（曾如此），在 run 上再插一枚会成 `~~~a~~~`——
    // 实测行首 `~~~a~~~` 解析成代码围栏 `FencedCode[0,7]`，行中则塌成单层删除线、下标不出。
    // 两条都坏，故 wrapMarkup 的 run 守卫直接返 false，文档一字不动。
    const out = run('format.subscript', '~~a~~', 2, 3)
    expect(out.handled).toBe(false)
    expect(out.doc).toBe('~~a~~')
    expect([out.selection.from, out.selection.to]).toEqual([2, 3])
  })

  test('S3 边界（行中）：`x ~~a~~ y` 同样不动笔', () => {
    const out = run('format.subscript', 'x ~~a~~ y', 4, 5)
    expect(out.handled).toBe(false)
    expect(out.doc).toBe('x ~~a~~ y')
  })

  test('S3 边界（上标同型）：`a^^b^^c` 里不动笔', () => {
    const out = run('format.superscript', 'a^^b^^c', 3, 4)
    expect(out.handled).toBe(false)
    expect(out.doc).toBe('a^^b^^c')
  })

  test('run 守卫不误伤真脱壳：`a~b~c`／`a^b^c` 仍脱壳（见上）；`~` 后接普通字符也不拦', () => {
    const out = run('format.subscript', 'x~b~y', 2, 3)
    expect(out.handled).toBe(true)
    expect(out.doc).toBe('xby')
  })

  test('只读文档不落改动（与 `**` 族同型：返 false 让键位链下落）', () => {
    const command = commandByName('format.superscript')
    // wrapMarkup 的门是 `view.state.readOnly`：用不可编辑 state 复现。
    const readOnly = EditorState.create({
      doc: 'abc',
      selection: { anchor: 1, head: 2 },
      extensions: [EditorState.readOnly.of(true)],
    })
    const readOnlyView = {
      get state() {
        return readOnly
      },
      dispatch() {
        throw new Error('只读文档不该 dispatch')
      },
    } as unknown as EditorView
    expect(command!.run(readOnlyView)).toBe(false)
    expect(readOnly.doc.toString()).toBe('abc')
  })
})

/**
 * m1-304 腿 b 的反向钉死：`~~a~~` 里点下标**必须**一字不动。
 *
 * ⚠️ 这是 m1-287 的**有意守卫**，不是缺陷、不是待修项、不在任何票的待修清单里。
 * 2026-12-09 腿 b 的裁定是「允许删除线内嵌下标」（`~~H~2~O~~` 的 `~2~` 成 `Subscript`），
 * 有人可能据此以为 `~~a~~` 里也能安全点下标——**不能**：那两枚 `~` 是用户写的 GFM `~~` run，
 * 不是本命令落的定界符。在 run 上再插一枚会拼出 `~~~a~~~`：
 * - 行首 → 变成围栏代码块 `FencedCode[0,7]`（`~~~x~~~` 实测），整行被当代码；
 * - 行中 → 塌成单层删除线，下标不出（`x ~~~a~~~ y` 实测，见票面 Notes 的已知限制）。
 * 两条都坏，故 `wrapMarkup` 的 `guardRuns` 直接返 false：文档一字不动、选区不动，键位链继续下落。
 * **拆掉这条守卫前先想清楚上面两种坏形态怎么避免**，否则就是重犯 m1-287 已钉死的问题。
 *
 * 已知不覆盖（另一族缺陷，不在本票、这里也不钉）：选区**盖住 `~` 字符本身**时守卫不触发——
 * `~~划掉~~` 选 [0,1) 按下标得 `~~~~划掉~~`，行首整行变围栏代码块（`FencedCode[0,8]`）。
 * 那是命令侧对定界符字符的处理问题，与本腿无关，已单独报 Chief 立票。
 */
describe('m1-304 腿 b 反向钉死：删除线 run 上的下标命令不动笔（m1-287 有意守卫）', () => {
  test.each([
    ['~~a~~', 2, 3],
    ['x ~~a~~ y', 4, 5],
    ['~~划掉~~', 2, 4],
    ['~~H~2~O~~', 6, 7],
  ])('`%s` 选 [%i,%i) 按下标 → handled=false、doc 一字不动', (doc, from, to) => {
    const out = run('format.subscript', doc, from, to)
    expect(out.handled).toBe(false)
    expect(out.doc).toBe(doc)
    expect([out.selection.from, out.selection.to]).toEqual([from, to])
  })

  test('守卫不误伤：①删除线之外的普通选区照常包下标；②真下标仍能 toggle 脱壳', () => {
    const outside = run('format.subscript', '~~a~~ b', 6, 7)
    expect(outside.handled).toBe(true)
    expect(outside.doc).toBe('~~a~~ ~b~')

    // 腿 b 之后 `~~H~2~O~~` 的内层是真下标节点：选中 `2` 再按一次照常脱壳成 `~~H2O~~`，
    // 守卫只挡「选区外侧就是 GFM run」，不挡「选区外侧是本命令落的单枚定界符」。
    const toggleOff = run('format.subscript', '~~H~2~O~~', 4, 5)
    expect(toggleOff.handled).toBe(true)
    expect(toggleOff.doc).toBe('~~H2O~~')
  })
})
