import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, test } from 'vitest'
import { DEFAULT_COMMANDS, commandByName, commandRegistry } from './commands'
import { FIND_KEYMAP } from './find'
import { currentKeymapPlatform, resolveKey, setKeymapPlatform } from './keymap'

/**
 * m1-295：键位**两列单表**的机读判据（scope §5.2／§5.8 四条断言）。
 *
 * 这里冻结两列的字面量，就是票面那条「win 列与 1.10.1 逐字 diff 为空」——
 * 人眼比对不算数，改一个字符就红。
 */

/**
 * win 列逐字快照。基线＝1.10.1 现网列，**唯一差异**是 m1-294 判据 4 把
 * `format.clear` 从 `Ctrl-Shift-\` 让回 Typora 原键 `Ctrl-\`（侧栏让走 `Ctrl+Shift+L`，
 * 属 `apps/desktop` 写区）。除这一条外，其余 23 条与 1.10.1 逐字相同。
 */
const WIN_COLUMN_1_10_1: Readonly<Record<string, string>> = {
  'format.bold': 'Ctrl-b',
  'format.italic': 'Ctrl-i',
  'format.strike': 'Alt-Shift-5',
  'format.inlineCode': 'Ctrl-Shift-`',
  'format.underline': 'Ctrl-u',
  'format.clear': 'Ctrl-\\',
  'format.selectFormatText': 'Ctrl-e',
  'format.link': 'Ctrl-k',
  'insert.image': 'Ctrl-Shift-i',
  'block.body': 'Ctrl-0',
  'block.heading1': 'Ctrl-1',
  'block.heading2': 'Ctrl-2',
  'block.heading3': 'Ctrl-3',
  'block.heading4': 'Ctrl-4',
  'block.heading5': 'Ctrl-5',
  'block.heading6': 'Ctrl-6',
  'block.codeBlock': 'Ctrl-Shift-k',
  'block.quote': 'Ctrl-Shift-q',
  'block.bulletList': 'Ctrl-Shift-]',
  'block.orderedList': 'Ctrl-Shift-[',
  'block.taskList': 'Ctrl-Shift-x',
  'insert.table': 'Ctrl-t',
  'insert.mathBlock': 'Ctrl-Shift-m',
  'edit.pastePlainText': 'Ctrl-Shift-v',
}

/**
 * mac 列＝Typora 官方 macOS 表逐条照抄（CM6 写法：`Cmd`＝Command、`Alt`＝Option、
 * `Ctrl`＝Control）。`null`＝官方表无据、首版不绑（任务列表）。
 */
const MAC_COLUMN: Readonly<Record<string, string | null>> = {
  'format.bold': 'Cmd-b',
  'format.italic': 'Cmd-i',
  'format.strike': 'Ctrl-Shift-`',
  'format.inlineCode': 'Cmd-Shift-`',
  'format.underline': 'Cmd-u',
  'format.clear': 'Cmd-\\',
  'format.selectFormatText': 'Cmd-e',
  'format.link': 'Cmd-k',
  'insert.image': 'Cmd-Ctrl-i',
  'block.body': 'Cmd-0',
  'block.heading1': 'Cmd-1',
  'block.heading2': 'Cmd-2',
  'block.heading3': 'Cmd-3',
  'block.heading4': 'Cmd-4',
  'block.heading5': 'Cmd-5',
  'block.heading6': 'Cmd-6',
  'block.codeBlock': 'Cmd-Alt-c',
  'block.quote': 'Cmd-Alt-q',
  'block.bulletList': 'Cmd-Alt-u',
  'block.orderedList': 'Cmd-Alt-o',
  'block.taskList': null,
  'insert.table': 'Cmd-Alt-t',
  'insert.mathBlock': 'Cmd-Alt-b',
  'edit.pastePlainText': 'Cmd-Shift-v',
}

afterEach(() => {
  // 平台是模块级单值：用例用完必须复原，别给同文件别的用例留状态。
  setKeymapPlatform(null)
})

describe('两列单表：win 列＝1.10.1 逐字冻结', () => {
  test('每条带键命令的 win 列与 1.10.1 快照逐字相同（改一字符即红）', () => {
    const actual = Object.fromEntries(
      DEFAULT_COMMANDS.filter((command) => typeof command.key === 'string').map((command) => [
        command.name,
        command.key,
      ]),
    )
    expect(actual).toEqual(WIN_COLUMN_1_10_1)
  })

  test('带键命令恰 24 条（`Ctrl-` 前缀 23 条＋删除线 Alt-Shift-5 1 条）', () => {
    const keyed = DEFAULT_COMMANDS.filter((command) => typeof command.key === 'string')
    expect(keyed).toHaveLength(24)
    expect(keyed.filter((command) => command.key!.startsWith('Ctrl-'))).toHaveLength(23)
  })
})

describe('m1-294 判据 4：清除格式 win 列＝Ctrl-\\（侧栏让走 Ctrl+Shift+L）', () => {
  test('`format.clear` 两列：win＝`Ctrl-\\`、mac＝`Cmd-\\`（mac 列不动）', () => {
    const command = commandByName('format.clear')
    expect(command?.key).toBe('Ctrl-\\')
    expect(command?.macKey).toBe('Cmd-\\')
  })

  test('win 列全文再无 `Ctrl-Shift-\\`（旧口径零残留）', () => {
    const keys = DEFAULT_COMMANDS.map((command) => command.key).filter(
      (key): key is string => typeof key === 'string',
    )
    expect(keys).not.toContain('Ctrl-Shift-\\')
    // 该键在 win 列只属于 `format.clear`，不与其他命令共键。
    expect(keys.filter((key) => key === 'Ctrl-\\')).toHaveLength(1)
  })

  test('注册表按平台取列：win 解析成 Ctrl-\\、mac 解析成 Cmd-\\', () => {
    setKeymapPlatform('win')
    expect(commandRegistry().keyFor('format.clear')).toBe('Ctrl-\\')
    setKeymapPlatform('mac')
    expect(commandRegistry().keyFor('format.clear')).toBe('Cmd-\\')
  })
})

describe('两列单表：mac 列＝官方表逐条照抄', () => {
  test('每条 win 带键命令都有 mac 列；唯一例外是任务列表（显式 null，官方表无据）', () => {
    for (const [name, winKey] of Object.entries(WIN_COLUMN_1_10_1)) {
      const command = commandByName(name)
      expect(command, name).toBeDefined()
      expect(command!.key, name).toBe(winKey)
      const mac = command!.macKey
      expect(mac === undefined, `${name} 的 mac 列必须显式登记（null＝官方表无据）`).toBe(false)
      if (name === 'block.taskList') expect(mac, name).toBeNull()
      else expect(typeof mac, name).toBe('string')
    }
  })

  test('mac 列逐条与官方macOS 表一致', () => {
    const actual = Object.fromEntries(
      DEFAULT_COMMANDS.filter((command) => command.macKey !== undefined).map((command) => [
        command.name,
        command.macKey,
      ]),
    )
    expect(actual).toEqual(MAC_COLUMN)
  })

  test('mac 列无重复键（任务列表不绑，不参与去重）', () => {
    const keys = DEFAULT_COMMANDS.map((command) => command.macKey).filter(
      (key): key is string => typeof key === 'string',
    )
    expect(keys).toHaveLength(23)
    expect(new Set(keys).size).toBe(keys.length)
    // 面板两粒并进同一个池子也不许撞：否则 mac 上一个组合两条命令。
    const pool = [
      ...keys,
      resolveKey(FIND_KEYMAP.find, 'mac'),
      resolveKey(FIND_KEYMAP.replace, 'mac'),
    ]
    expect(new Set(pool).size).toBe(pool.length)
  })

  test('无键命令两列都空（零键位就是零键位，不许 mac 侧偷偷补键）', () => {
    for (const name of ['insert.thematicBreak', 'format.inlineMath', 'insert.mermaid']) {
      const command = commandByName(name)
      expect(command?.key, name).toBeUndefined()
      expect(command?.macKey, name).toBeUndefined()
    }
    expect(commandByName('format.highlight')?.macKey).toBeUndefined()
    expect(commandByName('format.superscript')?.macKey).toBeUndefined()
    expect(commandByName('format.subscript')?.macKey).toBeUndefined()
    expect(commandByName('format.comment')?.macKey).toBeUndefined()
  })
})

describe('两列单表：`Mod-` 字面量清零（scope §5.1 铁律）', () => {
  test('键位数据里没有 `Mod-`（CM6 的 Mod 只换 Ctrl↔Cmd，换不了结构）', () => {
    for (const command of DEFAULT_COMMANDS) {
      expect(command.key ?? '', command.name).not.toContain('Mod-')
      expect(command.macKey ?? '', command.name).not.toContain('Mod-')
    }
    expect(resolveKey(FIND_KEYMAP.find, 'win')).not.toContain('Mod-')
    expect(resolveKey(FIND_KEYMAP.find, 'mac')).not.toContain('Mod-')
    expect(resolveKey(FIND_KEYMAP.replace, 'win')).not.toContain('Mod-')
    expect(resolveKey(FIND_KEYMAP.replace, 'mac')).not.toContain('Mod-')
  })

  test('源码里再无 Mod- 前缀的 key 绑定字面量（两条面板键已并入同一单源）', () => {
    for (const file of ['./commands.ts', './find.ts']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8')
      expect(source.includes("key: 'Mod-"), file).toBe(false)
    }
  })
})

describe('两列单表：按平台取一列', () => {
  test('win 列：键位与解析后的键集和 1.10.1 一致', () => {
    setKeymapPlatform('win')
    expect(currentKeymapPlatform()).toBe('win')
    const registry = commandRegistry()
    expect(registry.keyFor('format.bold')).toBe('Ctrl-b')
    expect(registry.keyFor('block.taskList')).toBe('Ctrl-Shift-x')
    expect(registry.keys()).toHaveLength(24)
    expect(registry.keys().every((key) => !key.startsWith('Cmd-'))).toBe(true)
    expect(registry.keymap()).toBeTruthy()
  })

  test('mac 列：same 命令换官方 mac 键；任务列表不绑＝无键', () => {
    setKeymapPlatform('mac')
    expect(currentKeymapPlatform()).toBe('mac')
    const registry = commandRegistry()
    expect(registry.keyFor('format.bold')).toBe('Cmd-b')
    expect(registry.keyFor('block.codeBlock')).toBe('Cmd-Alt-c')
    expect(registry.keyFor('insert.image')).toBe('Cmd-Ctrl-i')
    expect(registry.keyFor('format.clear')).toBe('Cmd-\\')
    expect(registry.keyFor('block.taskList')).toBeUndefined()
    expect(registry.keyFor('insert.thematicBreak')).toBeUndefined()
    expect(registry.keys()).toHaveLength(23)
    expect(registry.keys()).toContain('Cmd-Shift-v')
    expect(registry.keys()).not.toContain('Ctrl-Shift-v')
    // 物理键兜底按解析后的键位串派生：mac 上也必须能建起来，不抛。
    expect(() => registry.keymap()).not.toThrow()
  })

  test('覆盖只改当前平台那一列，另一列不漂移', () => {
    setKeymapPlatform('mac')
    const macRegistry = commandRegistry({ 'format.bold': 'Cmd-Shift-b' })
    expect(macRegistry.keyFor('format.bold')).toBe('Cmd-Shift-b')
    setKeymapPlatform('win')
    expect(commandRegistry().keyFor('format.bold')).toBe('Ctrl-b')
    // win 上的覆盖仍落在 win 列，mac 列不动。
    const winRegistry = commandRegistry({ 'format.bold': 'Ctrl-Alt-b' })
    expect(winRegistry.keyFor('format.bold')).toBe('Ctrl-Alt-b')
    setKeymapPlatform('mac')
    expect(commandRegistry().keyFor('format.bold')).toBe('Cmd-b')
  })
})

describe('两列单表：面板查找/替换键并入同一单源', () => {
  test('win 列＝原 Mod-f／Mod-h 的 Windows 实值（Ctrl-f／Ctrl-h）', () => {
    expect(resolveKey(FIND_KEYMAP.find, 'win')).toBe('Ctrl-f')
    expect(resolveKey(FIND_KEYMAP.replace, 'win')).toBe('Ctrl-h')
  })

  test('mac 列照官方表：Cmd-f／Cmd-h（Replace 占 Cmd+H，隐藏应用那一半归 m1-296）', () => {
    expect(resolveKey(FIND_KEYMAP.find, 'mac')).toBe('Cmd-f')
    expect(resolveKey(FIND_KEYMAP.replace, 'mac')).toBe('Cmd-h')
  })

  test('两粒键不与命令表撞', () => {
    for (const platform of ['win', 'mac'] as const) {
      const commandKeys = DEFAULT_COMMANDS.map((command) =>
        resolveKey({ win: command.key, mac: command.macKey }, platform),
      ).filter((key): key is string => typeof key === 'string')
      expect(commandKeys, platform).not.toContain(resolveKey(FIND_KEYMAP.find, platform))
      expect(commandKeys, platform).not.toContain(resolveKey(FIND_KEYMAP.replace, platform))
    }
  })
})
