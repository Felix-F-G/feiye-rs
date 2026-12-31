import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, MAX_EDITOR_FONT_SIZE, parseSettings, serializeSettings } from './settings'
import { createSettingsFileStore } from './settings-file'
import { createJournalFileStore } from './journal-file'
import { emptyJournal, parseJournal } from './journal'

/** 每个用例一个真临时目录：票面要求「在 Node 下用临时目录单测」，不 mock fs。 */
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'md-studio-host-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('createSettingsFileStore', () => {
  it('首次启动：文件不存在 → 默认值，problem=empty，不抛也不建空文件', () => {
    const warn = vi.fn()
    const store = createSettingsFileStore(join(dir, 'settings.json'), { warn })
    expect(store.get()).toEqual(DEFAULT_SETTINGS)
    expect(store.problem).toBe('empty')
    expect(warn).not.toHaveBeenCalled()
    expect(readdirSync(dir)).toEqual([])
  })

  // m1-299：平台值必须穿过整条文件链——main 传 `process.platform`，mac 新装即 240；
  // 缺省（不传）仍是 win 的 300，既有断言与 Windows 行为一个数不动。
  it('平台进文件链：darwin 新装 240、缺省 win 300、盘上宽度优先', () => {
    const mac = createSettingsFileStore(join(dir, 'mac.json'), { platform: 'darwin' })
    expect(mac.get().sidebar.width).toBe(240)
    expect(createSettingsFileStore(join(dir, 'win.json'), {}).get().sidebar.width).toBe(300)

    const file = join(dir, 'settings.json')
    writeFileSync(file, JSON.stringify({ version: 3, sidebar: { width: 411 } }), 'utf8')
    const fixed = createSettingsFileStore(file, { platform: 'darwin' })
    expect(fixed.get().sidebar.width).toBe(411)
    // 写回也带平台口径：坏宽度被夹到 mac 默认档，而不是 win 的 300
    expect(fixed.update({ sidebar: { width: Number.NaN } }).sidebar.width).toBe(240)
    expect(JSON.parse(readFileSync(file, 'utf8')).sidebar.width).toBe(240)
  })

  it('update 写盘后由新 store 读回（重启恢复），且不留临时文件', () => {
    const file = join(dir, 'settings.json')
    createSettingsFileStore(file, {}).update({ theme: 'dark', editor: { fontSize: 18 } })

    const reopened = createSettingsFileStore(file, {})
    expect(reopened.get().theme).toBe('dark')
    expect(reopened.get().editor.fontSize).toBe(18)
    expect(reopened.problem).toBe('ok')
    // 原子写的临时文件必须已经 rename 掉
    expect(readdirSync(dir)).toEqual(['settings.json'])
    expect(readFileSync(file, 'utf8')).toBe(
      serializeSettings({
        version: 3,
        style: DEFAULT_SETTINGS.style,
        sidebar: DEFAULT_SETTINGS.sidebar,
        theme: 'dark',
        autosave: DEFAULT_SETTINGS.autosave,
        editor: { ...DEFAULT_SETTINGS.editor, fontSize: 18 },
        recentFiles: [],
        eyeCare: false,
        lastOpenDirs: DEFAULT_SETTINGS.lastOpenDirs,
      }),
    )
  })

  it('父目录不存在时自动建出来（userData 首次写）', () => {
    const file = join(dir, 'nested', 'deeper', 'settings.json')
    createSettingsFileStore(file, {}).update({ theme: 'light' })
    expect(parseSettings(readFileSync(file, 'utf8')).theme).toBe('light')
  })

  it('坏 JSON：退回默认值、problem=corrupt、告警一次、并把坏文件留档不覆盖', () => {
    const file = join(dir, 'settings.json')
    writeFileSync(file, '{ this is not json', 'utf8')
    const warn = vi.fn()
    const store = createSettingsFileStore(file, { warn })

    expect(store.get()).toEqual(DEFAULT_SETTINGS)
    expect(store.problem).toBe('corrupt')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('设置')
    // 坏文件原样留着：用户/支持同学还能捞回手改的内容
    expect(readFileSync(file, 'utf8')).toBe('{ this is not json')
  })

  it('版本不认识也退回默认值并告警', () => {
    const file = join(dir, 'settings.json')
    writeFileSync(file, JSON.stringify({ version: 99, theme: 'dark' }), 'utf8')
    const warn = vi.fn()
    const store = createSettingsFileStore(file, { warn })
    expect(store.get().theme).toBe(DEFAULT_SETTINGS.theme)
    expect(store.problem).toBe('unsupported-version')
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('v1 文件被就地升级成当前版本 v3（侧栏保留，新增项取默认值）', () => {
    const file = join(dir, 'settings.json')
    writeFileSync(file, JSON.stringify({ version: 1, sidebar: { width: 400, collapsed: true } }), 'utf8')
    const store = createSettingsFileStore(file, {})

    expect(store.get().sidebar).toEqual({ width: 400, collapsed: true })
    expect(store.get().theme).toBe(DEFAULT_SETTINGS.theme)
    expect(store.problem).toBe('migrated')
    // 迁移结果立刻落盘，避免每次启动都重迁
    expect(JSON.parse(readFileSync(file, 'utf8')).version).toBe(3)
  })

  it('v3 文件缺 style 键：problem=ok 且读入不回写（不然「迁移字节照抄」那条 e2e 会红）', () => {
    const file = join(dir, 'settings.json')
    const raw = JSON.stringify({
      version: 3,
      sidebar: { width: 260, collapsed: false },
      theme: 'system',
      autosave: { enabled: true, intervalMs: 2000 },
      editor: { fontSize: 16 },
    })
    writeFileSync(file, raw, 'utf8')

    const store = createSettingsFileStore(file, {})
    expect(store.problem).toBe('ok')
    expect(store.get().style).toBe('outlook')
    expect(store.get().sidebar.width).toBe(260)
    // 读入与首启不写盘：用户没动设置之前，文件不许被悄悄「补上 style」
    expect(readFileSync(file, 'utf8')).toBe(raw)
  })

  it('读不了的路径（把它做成目录）不抛，退回默认值', () => {
    const file = join(dir, 'settings.json')
    mkdirSync(file)
    expect(() => createSettingsFileStore(file, {})).not.toThrow()
    expect(createSettingsFileStore(file, {}).get()).toEqual(DEFAULT_SETTINGS)
  })

  it('写盘失败不抛、内存值照常生效（只读盘/配额满）', () => {
    const file = join(dir, 'settings.json')
    const store = createSettingsFileStore(file, {})
    // 把目标变成目录：rename 到它必然失败
    mkdirSync(file, { recursive: true })
    expect(() => store.update({ editor: { fontSize: MAX_EDITOR_FONT_SIZE } })).not.toThrow()
    expect(store.get().editor.fontSize).toBe(MAX_EDITOR_FONT_SIZE)
  })
})

describe('createJournalFileStore', () => {
  const entry = {
    id: 'untitled:1',
    name: '未命名.md',
    text: '# 崩溃前没保存的内容',
    savedText: '',
    updatedAt: 1_700_000_000_000,
  }

  it('空文件 → 空 journal', () => {
    const journal = createJournalFileStore(join(dir, 'journal.json'))
    expect(journal.read()).toEqual(emptyJournal())
  })

  it('写入再读回（崩溃后重启拿得到未保存内容），不含临时文件', () => {
    const file = join(dir, 'journal.json')
    createJournalFileStore(file).write({ version: 1, entries: [entry] })
    expect(createJournalFileStore(file).read().entries).toEqual([entry])
    expect(readdirSync(dir)).toEqual(['journal.json'])
  })

  it('坏 JSON 当作空 journal（journal 坏了不该拦住启动）', () => {
    const file = join(dir, 'journal.json')
    writeFileSync(file, 'not json', 'utf8')
    expect(createJournalFileStore(file).read()).toEqual(emptyJournal())
  })

  it('clear 之后文件里只剩空 journal', () => {
    const file = join(dir, 'journal.json')
    const journal = createJournalFileStore(file)
    journal.write({ version: 1, entries: [entry] })
    journal.clear()
    expect(journal.read()).toEqual(emptyJournal())
    expect(parseJournal(readFileSync(file, 'utf8'))).toEqual(emptyJournal())
  })

  // 调用方解构（`const { clear } = store`）时 `this` 丢失；main 进程里 clear 是
  // 通过 IPC 单独取出来的，必须能脱离对象调用。
  it('解构出的 write / clear 也能用（不依赖 this）', () => {
    const file = join(dir, 'journal.json')
    const { write, clear, read } = createJournalFileStore(file)
    write({ version: 1, entries: [entry] })
    expect(read().entries).toEqual([entry])
    clear()
    expect(read()).toEqual(emptyJournal())
    expect(parseJournal(readFileSync(file, 'utf8'))).toEqual(emptyJournal())
  })
})
