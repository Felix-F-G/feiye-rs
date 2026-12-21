/**
 * M1-273 效率指南内容表的**同源门**：表与 `packages/editor-core/src/commands.ts` 必须咬死。
 *
 * 立这道门的原因（票面 Notes）：1.7.0 的起因就是一张人手抄的速查表有五处键位与命令表不符，
 * 用户照着按按不出来。所以「指南里的键」不许是任何人手写的第二份真值，只能是命令表现取的。
 *
 * 四条断言，任一可红：
 * ① 表的行不得自带 key 字段——键位只许由 `commandByName(name).key` 现取；
 * ② 命令表里带 key 的命令必须全部出现在表里（漏一个即红：指南残缺）；
 * ③ 表里每个 name 都必须是命令表里真实存在的命令（表超前于码即红：指南写空承诺）；
 * ④ 表与命令表的名字集合相等——比②更严的一条，专拦「新命令落地了但忘了进指南」。
 */
import { commandByName, DEFAULT_COMMANDS, setKeymapPlatform } from '@md-studio/editor-core'
import { afterEach, describe, expect, it } from 'vitest'

import {
  GUIDE_NO_KEY,
  GUIDE_NO_MARKDOWN,
  GUIDE_ROWS,
  resolveGuideGroups,
  resolveGuideRows,
} from './efficiency-guide'
import { formatGuideKey } from '../guide/EfficiencyGuide'

const ROW_FIELDS = ['feature', 'markdown', 'name']

describe('M1-273 效率指南同源门', () => {
  it('① 表行不自带键位：key 一律由命令表现取，且与真值逐字相等', () => {
    for (const row of GUIDE_ROWS) {
      // 表里存一份 key 就是第二份真值——命令改键时它不会跟着改。
      expect(Object.keys(row).sort()).toEqual(ROW_FIELDS)
    }
    for (const row of resolveGuideRows()) {
      const truth = commandByName(row.name)?.key
      expect(row.key).toBe(truth ?? GUIDE_NO_KEY)
    }
  })

  it('② 命令表里带 key 的命令一条都不许漏', () => {
    const listed = new Set(GUIDE_ROWS.map((row) => row.name))
    const missing = DEFAULT_COMMANDS.filter(
      (command) => typeof command.key === 'string' && !listed.has(command.name),
    ).map((command) => command.name)
    expect(missing).toEqual([])
  })

  it('③ 表里不许出现命令表没有的名称', () => {
    const unknown = GUIDE_ROWS.filter((row) => commandByName(row.name) === undefined).map(
      (row) => row.name,
    )
    expect(unknown).toEqual([])
  })

  it('④ 表与命令表的名字集合相等（新命令落地必须同笔进指南）', () => {
    const listed = new Set(GUIDE_ROWS.map((row) => row.name))
    const known = new Set(DEFAULT_COMMANDS.map((command) => command.name))
    expect([...listed].sort()).toEqual([...known].sort())
  })
})

/**
 * 第二段（浮层）的两件纯逻辑：分组与键位排版。分组只是视图——不许因此改内容表，
 * 所以这里同时钉「五组走完一遍、命令行一行不多一行不少、键位仍是命令表现取」。
 */
describe('M1-273 第二段：分组与键位排版', () => {
  it('五组顺序固定（行内格式 → 段落 → 插入 → 编辑 → 查找替换），命令行不重不漏', () => {
    const groups = resolveGuideGroups()
    expect(groups.map((group) => group.label)).toEqual([
      '行内格式',
      '段落',
      '插入',
      '编辑',
      '查找替换',
    ])
    const commandRows = groups.flatMap((group) => group.rows).slice(0, GUIDE_ROWS.length)
    // 组内顺序由 `command-groups.ts` 定，表本身不再按组排序——比对按功能名对账（集合相等）。
    expect(commandRows.map((row) => row.feature).sort()).toEqual(
      GUIDE_ROWS.map((row) => row.feature).sort(),
    )
    // 键位与写法仍是现取的：分组之后也不许冒出表里没有的第二份真值。
    const truthByFeature = new Map(resolveGuideRows().map((row) => [row.feature, row]))
    for (const row of commandRows) {
      const truth = truthByFeature.get(row.feature)
      expect(truth).toBeDefined()
      expect(row.key).toBe(truth?.key)
      expect(row.markdown).toBe(truth?.markdown)
    }
  })

  it('链接与行内公式落在「插入」组（不按 format. 前缀错放进行内格式）', () => {
    const groups = resolveGuideGroups()
    const featuresOf = (label: string): readonly string[] =>
      groups.find((group) => group.label === label)?.rows.map((row) => row.feature) ?? []
    expect(featuresOf('插入')).toContain('链接')
    expect(featuresOf('插入')).toContain('行内公式')
    expect(featuresOf('行内格式')).not.toContain('链接')
    expect(featuresOf('行内格式')).not.toContain('行内公式')
  })

  it('末组是面板动作：两条、键位照 App 键路真值，Markdown 列写占位符', () => {
    const panelGroup = resolveGuideGroups().at(-1)
    expect(panelGroup?.label).toBe('查找替换')
    expect(panelGroup?.rows).toEqual([
      { feature: '查找', markdown: GUIDE_NO_MARKDOWN, key: 'Ctrl-f' },
      { feature: '替换', markdown: GUIDE_NO_MARKDOWN, key: 'Ctrl-h' },
    ])
  })

  it('键位排版：修饰键原样、末段单字符转大写，占位符不动', () => {
    expect(formatGuideKey('Ctrl-f')).toBe('Ctrl＋F')
    expect(formatGuideKey('Ctrl-Shift-k')).toBe('Ctrl＋Shift＋K')
    expect(formatGuideKey('Ctrl-Shift-`')).toBe('Ctrl＋Shift＋`')
    expect(formatGuideKey(GUIDE_NO_KEY)).toBe(GUIDE_NO_KEY)
  })
})

/**
 * m1-296：指南的「快捷键」列必须跟着平台列走——mac 上继续显示 `Ctrl-b` 就是教用户按
 * 一个按不出来的键（1.7.0 那张错表的老病）。这里只钉两件事：命令行的键来自 mac 列、
 * 查找替换两行来自面板行的 mac 列；取完立刻把 seam 还原，不给别的用例留状态。
 */
describe('m1-296：效率指南按平台列取键位', () => {
  afterEach(() => {
    setKeymapPlatform(null)
  })

  it('mac 列：命令行键位等于命令表的 macKey，没绑键的仍是占位符', () => {
    setKeymapPlatform('mac')
    const macRows = resolveGuideRows()
    for (const row of macRows) {
      const truth = commandByName(row.name)?.macKey
      expect(row.key).toBe(typeof truth === 'string' && truth.length > 0 ? truth : GUIDE_NO_KEY)
    }
    // 抽样：几条 mac 官方表与 win 列**结构不同**的键（不是 Mod- 换 Ctrl 那种）。
    const byName = new Map(macRows.map((row) => [row.name, row.key]))
    expect(byName.get('format.bold')).toBe('Cmd-b')
    expect(byName.get('format.clear')).toBe('Cmd-\\')
    expect(byName.get('block.taskList')).toBe(GUIDE_NO_KEY)
  })

  it('mac 列：查找替换两行取面板行的 macKey（Cmd-f／Cmd-h）', () => {
    setKeymapPlatform('mac')
    const panelGroup = resolveGuideGroups().at(-1)
    expect(panelGroup?.label).toBe('查找替换')
    expect(panelGroup?.rows).toEqual([
      { feature: '查找', markdown: GUIDE_NO_MARKDOWN, key: 'Cmd-f' },
      { feature: '替换', markdown: GUIDE_NO_MARKDOWN, key: 'Cmd-h' },
    ])
  })

  it('win 列不受影响：命令行与面板行仍是 1.10.1 现网逐字', () => {
    setKeymapPlatform('win')
    const winRows = resolveGuideRows()
    for (const row of winRows) {
      expect(row.key).toBe(commandByName(row.name)?.key ?? GUIDE_NO_KEY)
    }
    expect(
      resolveGuideGroups()
        .at(-1)
        ?.rows.map((row) => row.key),
    ).toEqual(['Ctrl-f', 'Ctrl-h'])
  })
})
