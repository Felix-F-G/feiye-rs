/**
 * M1-271 命令分组表的**同源门**：表与 `packages/editor-core/src/commands.ts` 咬死。
 *
 * 这张表同时供给命令栏「格式」面板与效率指南，所以它错了会错两处。三条断言：
 * ① 并集逐字等于 `DEFAULT_COMMANDS` 全部 name（不重不漏——漏一条面板少一项、指南少一行；
 *    多一条＝表超前于码，点下去是空承诺）；
 * ② 每组组内顺序就是渲染顺序（期望数组写死：顺序是产品决定，不是集合）；
 * ③ 组表里不许有码里没有的名字（比①更直接地拦「先写表后落码」）。
 */
import { commandByName, DEFAULT_COMMANDS } from '@md-studio/editor-core'
import { describe, expect, it } from 'vitest'

import { COMMAND_MENU_GROUPS, EDITOR_COMMAND_LABELS } from './command-groups'

const ALL_NAMES = COMMAND_MENU_GROUPS.flatMap((group) => group.commands)

describe('M1-271 命令分组表同源门', () => {
  it('① 组表并集不重不漏，等于 DEFAULT_COMMANDS 全部 name', () => {
    const known = DEFAULT_COMMANDS.map((command) => command.name)
    expect([...new Set(ALL_NAMES)].sort()).toEqual([...known].sort())
    expect(ALL_NAMES.length).toBe(new Set(ALL_NAMES).size)
  })

  it('② 组与组内顺序就是渲染顺序（行内格式 → 段落 → 插入 → 编辑）', () => {
    expect(COMMAND_MENU_GROUPS.map((group) => group.label)).toEqual(['格式', '段落', '插入', '编辑'])
    expect(COMMAND_MENU_GROUPS.map((group) => group.commands)).toEqual([
      [
        'format.bold',
        'format.italic',
        'format.strike',
        'format.inlineCode',
        'format.underline',
        'format.highlight',
        'format.superscript',
        'format.subscript',
        'format.clear',
        'format.selectFormatText',
        'format.comment',
      ],
      [
        'block.body',
        'block.heading1',
        'block.heading2',
        'block.heading3',
        'block.heading4',
        'block.heading5',
        'block.heading6',
        'block.bulletList',
        'block.orderedList',
        'block.taskList',
        'block.quote',
        'block.codeBlock',
      ],
      [
        'insert.table',
        'format.link',
        'insert.image',
        'insert.thematicBreak',
        'format.inlineMath',
        'insert.mathBlock',
        'insert.mermaid',
      ],
      ['edit.pastePlainText'],
    ])
  })

  it('③ 组表里不许出现命令表没有的名字', () => {
    const known = new Set(DEFAULT_COMMANDS.map((command) => command.name))
    expect(ALL_NAMES.filter((name) => !known.has(name))).toEqual([])
  })

  it('format.link／format.inlineMath 在「插入」组（前缀切的历史错，钉住）', () => {
    const insert = COMMAND_MENU_GROUPS.find((group) => group.label === '插入')
    const format = COMMAND_MENU_GROUPS.find((group) => group.label === '格式')
    expect(insert?.commands).toContain('format.link')
    expect(insert?.commands).toContain('format.inlineMath')
    expect(format?.commands).not.toContain('format.link')
    expect(format?.commands).not.toContain('format.inlineMath')
  })

  it('m1-275：高亮进「格式」组（m1-286 起下划线插在行内代码与高亮之间），全表恰出现一次（重复入口＝两份实现）', () => {
    const format = COMMAND_MENU_GROUPS.find((group) => group.label === '格式')
    expect(format?.commands.indexOf('format.highlight')).toBe(
      (format?.commands.indexOf('format.underline') ?? -1) + 1,
    )
    expect(ALL_NAMES.filter((name) => name === 'format.highlight')).toHaveLength(1)
  })

  it('m1-286：下划线进「格式」组（行内代码之后、高亮之前），全表恰出现一次（重复入口＝两份实现）', () => {
    const format = COMMAND_MENU_GROUPS.find((group) => group.label === '格式')
    expect(format?.commands.indexOf('format.underline')).toBe(
      (format?.commands.indexOf('format.inlineCode') ?? -1) + 1,
    )
    expect(ALL_NAMES.filter((name) => name === 'format.underline')).toHaveLength(1)
  })

  it('m1-276：清除格式进「格式」组（m1-287 起隔在上标／下标之后），全表恰出现一次（重复入口＝两份实现）', () => {
    const format = COMMAND_MENU_GROUPS.find((group) => group.label === '格式')
    expect(format?.commands.indexOf('format.clear')).toBe(
      (format?.commands.indexOf('format.subscript') ?? -1) + 1,
    )
    expect(ALL_NAMES.filter((name) => name === 'format.clear')).toHaveLength(1)
  })

  it('m1-289：选中当前格式文本进「格式」组（清除格式之后），全表恰出现一次（重复入口＝两份实现）', () => {
    const format = COMMAND_MENU_GROUPS.find((group) => group.label === '格式')
    expect(format?.commands.indexOf('format.selectFormatText')).toBe(
      (format?.commands.indexOf('format.clear') ?? -1) + 1,
    )
    expect(ALL_NAMES.filter((name) => name === 'format.selectFormatText')).toHaveLength(1)
  })

  it('m1-285：注释进「格式」组末位（选中当前格式文本之后），全表恰出现一次', () => {
    const format = COMMAND_MENU_GROUPS.find((group) => group.label === '格式')
    expect(format?.commands.indexOf('format.comment')).toBe(
      (format?.commands.indexOf('format.selectFormatText') ?? -1) + 1,
    )
    expect(ALL_NAMES.filter((name) => name === 'format.comment')).toHaveLength(1)
  })

  it('m1-277：正文进「段落」组（组内首项，标题 1 之前），全表恰出现一次（重复入口＝两份实现）', () => {
    const paragraph = COMMAND_MENU_GROUPS.find((group) => group.label === '段落')
    expect(paragraph?.commands.indexOf('block.body')).toBe(0)
    expect(paragraph?.commands.indexOf('block.heading1')).toBe(1)
    expect(ALL_NAMES.filter((name) => name === 'block.body')).toHaveLength(1)
  })

  it('m1-288：粘贴为纯文本进「编辑」组（独立组，不进格式组），全表恰出现一次', () => {
    const edit = COMMAND_MENU_GROUPS.find((group) => group.label === '编辑')
    expect(edit?.commands).toEqual(['edit.pastePlainText'])
    expect(ALL_NAMES.filter((name) => name === 'edit.pastePlainText')).toHaveLength(1)
    const format = COMMAND_MENU_GROUPS.find((group) => group.label === '格式')
    expect(format?.commands).not.toContain('edit.pastePlainText')
  })

  it('m1-278：图片进「插入」组（链接之后），全表恰出现一次（重复入口＝两份实现）', () => {
    const insert = COMMAND_MENU_GROUPS.find((group) => group.label === '插入')
    expect(insert?.commands.indexOf('insert.image')).toBe(
      (insert?.commands.indexOf('format.link') ?? -1) + 1,
    )
    expect(ALL_NAMES.filter((name) => name === 'insert.image')).toHaveLength(1)
  })
})

/**
 * m1-306：展示名平价门（主进程原生菜单 ↔ editor-core）。
 *
 * 分组表搬到 `shared/` 后，主进程按 `EDITOR_COMMAND_LABELS` 那 31 条中文名生成 mac 原生
 * 菜单，而命令栏／右键／格式面板的展示名一律来自 editor-core 的 `commandByName(name).label`。
 * 主进程 import 不了 editor-core（会把 CM6 拖进主进程包），所以这张表是**复制的一份**——
 * 这道门就是它的刹车：任一处改名而另一处没跟，当场红。没有这道门，漂移只会在真机上
 * 表现成「菜单叫甲、面板叫乙」，没人查得出来。
 */
describe('m1-306 展示名平价门（主进程菜单 ↔ editor-core）', () => {
  it('31 条命令的 label 与 commandByName(name).label 逐条相等', () => {
    const mismatched = ALL_NAMES.filter(
      (name) => commandByName(name)?.label !== EDITOR_COMMAND_LABELS[name],
    )
    expect(mismatched).toEqual([])
  })

  it('label 表的键集合与分组表并集相等（不许多也不许少）', () => {
    expect(Object.keys(EDITOR_COMMAND_LABELS).sort()).toEqual([...new Set(ALL_NAMES)].sort())
  })
})
