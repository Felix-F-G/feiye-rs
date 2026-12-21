/**
 * M1-94：命令栏「恰好一种处置」专钉（票面验收第 6 条）。
 *
 * 钉的隐患不是某个具体行为，而是**漏登记不报错**：M1-94 之前 keep 是手写四颗、
 * 可收序是手写三颗，两个表都不校验——新增按钮时忘了登记，`computeOverflowCollapse`
 * 照样给它计宽、却永不收起，窄窗下就变成「别的按钮都收走了，它赖在栏上」，
 * 而且跑批全绿（纯函数不报错、DOM 断言也看不出来）。
 *
 * 所以这里对**真实单源表**跑合规检查，再用三条反例证明这套检查自己不是空壳
 * （反例必须能红——一个永远返回空数组的检查器同样能骗过第一条）。
 */
import { describe, expect, it } from 'vitest'

import { SHELL_COMMAND_GAP, SHELL_COMMAND_GROUP_GAP } from '../shared/shell'
import {
  COMMAND_GROUPS,
  COMMAND_LAYOUT,
  OVERFLOW_COLLAPSE_ORDER,
  findDispositionViolations,
  findGroupViolations,
  groupStartOf,
  keepOf,
  type CommandLayoutEntry,
} from './command-layout'

describe('命令栏处置单源（真实表）', () => {
  it('每个 id 恰好一种处置：零违纪', () => {
    expect(findDispositionViolations()).toEqual([])
  })

  it('逐 id 显式核一遍（不靠空数组自证）：keep 与「在可收序」恰好其一', () => {
    const collapsible = new Set(OVERFLOW_COLLAPSE_ORDER)
    for (const entry of COMMAND_LAYOUT) {
      const inOrder = collapsible.has(entry.id)
      // 恰好其一：XOR。
      expect(entry.keep !== inOrder, `「${entry.id}」处置不唯一`).toBe(true)
    }
  })

  it('第 8 颗「视图」计入且 keep（可发现性本体：恒在栏上，不进「更多」）', () => {
    // 表长 9：M1-272 在「格式」后加了「查找替换」一颗（第 9 颗）。
    expect(COMMAND_LAYOUT).toHaveLength(9)
    expect(keepOf('view-menu')).toBe(true)
    expect(OVERFLOW_COLLAPSE_ORDER).not.toContain('view-menu')
  })

  it('M1-271「格式」排在保存之后、keep:true（544 档仍可发现，不进「更多」）', () => {
    const ids = COMMAND_LAYOUT.map((entry) => entry.id)
    expect(ids.indexOf('format-menu')).toBe(ids.indexOf('save') + 1)
    expect(keepOf('format-menu')).toBe(true)
    expect(OVERFLOW_COLLAPSE_ORDER).not.toContain('format-menu')
  })

  it('可收序只含「可收」项，且顺序即 M1-51 裁定的先收序（序＝先收谁，不是收不收）', () => {
    const collapsible = COMMAND_LAYOUT.filter((entry) => !entry.keep).map((entry) => entry.id)
    // 集合相同即可：可收序**不要求**跟栏上顺序一致（「查找替换」栏上在格式之后，
    // 却要最先收，这两件事本来就是两套排序）。下面那条断言才是顺序真相。
    expect([...OVERFLOW_COLLAPSE_ORDER].sort()).toEqual([...collapsible].sort())
    // M1-51 定案初值：选择文件夹 → 导出 HTML → 导出 PDF；M1-272 末尾加「查找替换」。
    expect(OVERFLOW_COLLAPSE_ORDER).toEqual([
      'open-folder',
      'export-html',
      'export-pdf',
      'find-replace',
    ])
  })

  it('M1-272「查找替换」排在「格式」之后、keep:false 且在可收序末位（544 先进「更多」）', () => {
    const ids = COMMAND_LAYOUT.map((entry) => entry.id)
    expect(ids.indexOf('find-replace')).toBe(ids.indexOf('format-menu') + 1)
    expect(keepOf('find-replace')).toBe(false)
    // 末位＝最先收：544 档栏上留打开／保存／格式／视图／设置＋更多（稿 §3.1 的形态）。
    expect(OVERFLOW_COLLAPSE_ORDER[OVERFLOW_COLLAPSE_ORDER.length - 1]).toBe('find-replace')
  })
})

describe('findDispositionViolations 的三条反例（检查器不是空壳）', () => {
  it('keep:true 又进了可收序 → keep-and-collapsible', () => {
    const layout: readonly CommandLayoutEntry[] = [
      { id: 'toggle-sidebar', keep: true },
      { id: 'open-folder', keep: false },
    ]
    const violations = findDispositionViolations(layout, ['open-folder', 'toggle-sidebar'])
    expect(violations).toEqual([{ id: 'toggle-sidebar', problem: 'keep-and-collapsible' }])
  })

  it('既不 keep 又不在可收序 → no-disposition（静默永不被收，本票根除的隐患本体）', () => {
    const layout: readonly CommandLayoutEntry[] = [
      { id: 'open-folder', keep: false },
      { id: 'view-menu', keep: false },
    ]
    const violations = findDispositionViolations(layout, ['open-folder'])
    expect(violations).toEqual([{ id: 'view-menu', problem: 'no-disposition' }])
  })

  it('可收序里写了一个不存在的 id → unknown-collapsible-id（删按钮忘删序／拼错 id）', () => {
    const layout: readonly CommandLayoutEntry[] = [{ id: 'save', keep: true }]
    const violations = findDispositionViolations(layout, ['export-pdf'])
    expect(violations).toEqual([{ id: 'export-pdf', problem: 'unknown-collapsible-id' }])
  })

  it('一个问题项只报一次：keep-and-collapsible 不重复计入', () => {
    const violations = findDispositionViolations([{ id: 'save', keep: true }], ['save'])
    expect(violations).toHaveLength(1)
  })
})

describe('keepOf 是 fail-fast 而不是默认值', () => {
  it('已登记 id 取到表里的值（true/false 两种都原样返回）', () => {
    expect(keepOf('open-file')).toBe(true)
    expect(keepOf('open-folder')).toBe(false)
  })

  it('未登记 id 当场抛错，错误信息带 id（漏登记不许静默落回 false）', () => {
    expect(() => keepOf('never-registered')).toThrow(/never-registered/)
  })

  // M1-192 §4.6：命令栏撤掉侧栏钮，三处必须同一笔删（表／组／命令表），
  // 表没删干净时 keepOf 仍返回 true、栏上那颗却已不在——这里直接钉死「表里也没有」。
  it('侧栏钮已从处置表撤除 → keepOf(\'toggle-sidebar\') 抛错（fail-fast 咬住这一次连带）', () => {
    expect(() => keepOf('toggle-sidebar')).toThrow(/toggle-sidebar/)
    expect(COMMAND_LAYOUT.map((entry) => entry.id)).not.toContain('toggle-sidebar')
  })
})

// ---- M1-170：分组单源（16px 空隙，不画竖线） ----

describe('命令栏分组单源（真实表）', () => {
  it('分组表与处置表对得上：零违纪', () => {
    expect(findGroupViolations()).toEqual([])
  })

  it('逐 id 显式核一遍：8 颗全覆盖、顺序与栏上一致、组内不重不漏', () => {
    const flat = COMMAND_GROUPS.flat()
    expect(flat).toEqual(COMMAND_LAYOUT.map((entry) => entry.id))
    expect(new Set(flat).size).toBe(flat.length)
    // M1-192：组 1 撤掉侧栏钮后 4 → 3 颗（组首自动换成 open-file）。
    // M1-271：组 2 是「格式」单独一颗（编辑面独立成组）；M1-272 查找替换并入编辑组 → 2。
    expect(COMMAND_GROUPS.map((group) => group.length)).toEqual([3, 2, 2, 2])
  })

  it('组间空隙严格大于组内间距（16 > 8，否则「分组」在视觉上不存在）', () => {
    expect(SHELL_COMMAND_GROUP_GAP).toBe(16)
    expect(SHELL_COMMAND_GROUP_GAP).toBeGreaterThan(SHELL_COMMAND_GAP)
  })

  it('真实 9 颗全在场 → 组首＝格式、导出 HTML、视图（栏首那组不留左空隙；查找替换是组内第二颗）', () => {
    const ids = COMMAND_LAYOUT.map((entry) => entry.id)
    expect([...groupStartOf(ids)]).toEqual(['format-menu', 'export-html', 'view-menu'])
  })

  it('导出整组缺席（浏览器腿无条件导出）→ 视图顶上组界，保存与视图之间仍有 16px', () => {
    const ids = ['open-file', 'open-folder', 'save', 'view-menu', 'open-settings']
    expect([...groupStartOf(ids)]).toEqual(['view-menu'])
  })

  it('导出两颗都被收进「更多」→ 传入的在场 id 少了它们，视图仍是组首', () => {
    const ids = ['open-file', 'open-folder', 'save', 'view-menu']
    expect([...groupStartOf(ids)]).toEqual(['view-menu'])
  })

  it('只有第一组在场 → 空集（栏首不许有左空隙）', () => {
    expect([...groupStartOf(['open-file', 'save'])]).toEqual([])
  })
})

describe('findGroupViolations 的四条反例（检查器不是空壳）', () => {
  const layout: readonly CommandLayoutEntry[] = [
    { id: 'save', keep: true },
    { id: 'export-html', keep: false },
    { id: 'view-menu', keep: true },
  ]

  it('组里写了不存在的 id → unknown-group-id', () => {
    // 一颗错 id 会连带报出 missing（export-html 掉了）与 order-mismatch（错 id 顶了位），
    // 这里只挑 unknown 那一条——逐条断言各自的问题面，正是「一个问题一种错因」。
    const violations = findGroupViolations(layout, [['save'], ['export-pdf'], ['view-menu']])
    expect(violations.filter((v) => v.problem === 'unknown-group-id')).toEqual([
      { id: 'export-pdf', problem: 'unknown-group-id' },
    ])
  })

  it('同一颗按钮进两个组 → duplicate-group-member', () => {
    const violations = findGroupViolations(layout, [
      ['save', 'export-html'],
      ['export-html', 'view-menu'],
    ])
    expect(violations.filter((v) => v.problem === 'duplicate-group-member')).toEqual([
      { id: 'export-html', problem: 'duplicate-group-member' },
    ])
  })

  it('layout 里的按钮没进任何组 → missing-group-member（渲染出来会掉在组外）', () => {
    const violations = findGroupViolations(layout, [['save'], ['export-html']])
    expect(violations).toEqual([{ id: 'view-menu', problem: 'missing-group-member' }])
  })

  it('组顺序与栏上顺序不一致 → group-order-mismatch（组界会画错位置）', () => {
    const violations = findGroupViolations(layout, [['save'], ['view-menu', 'export-html']])
    expect(violations).toContainEqual({ id: 'view-menu', problem: 'group-order-mismatch' })
  })
})
