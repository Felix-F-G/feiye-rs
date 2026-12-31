import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AUTOSAVE_INTERVAL_MS,
  DEFAULT_EDITOR_FONT_SIZE,
  DEFAULT_SETTINGS,
  DEFAULT_SHELL_STYLE,
  MAX_AUTOSAVE_INTERVAL_MS,
  MAX_EDITOR_FONT_SIZE,
  MAX_SIDEBAR_WIDTH,
  MIN_AUTOSAVE_INTERVAL_MS,
  MIN_EDITOR_FONT_SIZE,
  MIN_SIDEBAR_WIDTH,
  SETTINGS_VERSION,
  SIDEBAR_DEFAULT_WIDTHS,
  SIDEBAR_DEFAULT_WIDTHS_MAC,
  clampAutosaveInterval,
  clampEditorFontSize,
  clampSidebarWidth,
  createSettingsStore,
  defaultSettingsFor,
  normalizeStyle,
  normalizeThemeMode,
  parseSettings,
  parseSettingsReport,
  serializeSettings,
  sidebarDefaultWidthFor,
} from './settings'

/** 内存后端：`read` 返回上一次 `write` 的原文，等价于「重启后读回来」。 */
function memoryBackend(initial: string | null = null) {
  let raw = initial
  return {
    read: (): string | null => raw,
    write: (value: string): void => {
      raw = value
    },
    peek: (): string | null => raw,
  }
}

/**
 * 当前版本（v3）的完整落盘形状：各组都在、无坏字段。
 * 测「缺某个键」「某个键类型坏」时拿它当底，坏哪项改哪项。
 */
const CURRENT_FULL = {
  version: 3,
  sidebar: { width: 300, collapsed: false },
  theme: 'system',
  autosave: { enabled: true, intervalMs: 2000 },
  editor: { fontSize: 16 },
} as const

describe('clampSidebarWidth', () => {
  it('把越界值夹进 [MIN, MAX]', () => {
    expect(clampSidebarWidth(10)).toBe(MIN_SIDEBAR_WIDTH)
    expect(clampSidebarWidth(10_000)).toBe(MAX_SIDEBAR_WIDTH)
    expect(clampSidebarWidth(300)).toBe(300)
  })

  it('非有限值退回默认宽度（NaN/Infinity 不许写进设置）', () => {
    expect(clampSidebarWidth(Number.NaN)).toBe(DEFAULT_SETTINGS.sidebar.width)
    expect(clampSidebarWidth(Number.POSITIVE_INFINITY)).toBe(DEFAULT_SETTINGS.sidebar.width)
  })

  it('取整：拖拽会给出小数，设置里只存整数 px', () => {
    expect(clampSidebarWidth(300.7)).toBe(301)
  })
})

describe('parseSettings', () => {
  it('空/坏 JSON/非对象一律退回默认值，不抛', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('{')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('[]')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('"nope"')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('42')).toEqual(DEFAULT_SETTINGS)
  })

  it('版本不认识就用默认值（留给以后迁移，不猜旧格式）', () => {
    expect(parseSettings(JSON.stringify({ version: 99, sidebar: { width: 400 } }))).toEqual(
      DEFAULT_SETTINGS,
    )
  })

  it('字段缺失/类型不对逐项兜底，不整份丢弃', () => {
    const parsed = parseSettings(JSON.stringify({ version: 1, sidebar: { width: '400' } }))
    expect(parsed.sidebar.width).toBe(DEFAULT_SETTINGS.sidebar.width)
    expect(parsed.sidebar.collapsed).toBe(DEFAULT_SETTINGS.sidebar.collapsed)
  })

  it('宽度越界读回来时夹一次（手改配置文件也不许把布局撑坏）', () => {
    expect(parseSettings(JSON.stringify({ version: 1, sidebar: { width: 9999 } })).sidebar.width).toBe(
      MAX_SIDEBAR_WIDTH,
    )
  })

  it('serialize → parse 往返相等', () => {
    const settings = {
      version: 3 as const,
      // M1-250 起多一个外观键：结构变化，期望值随之补齐（不是放宽断言）
      style: 'settings' as const,
      sidebar: { width: 333, collapsed: true },
      theme: 'dark' as const,
      autosave: { enabled: false, intervalMs: 3000 },
      // M1-86/M1-87 起 editor 多了 focusMode/typewriterMode：结构变化，期望值随之补齐（不是放宽断言）
      editor: {
        fontSize: 18,
        focusMode: true,
        typewriterMode: false,
        activeLineHighlight: false,
        fontFamily: '',
        codeFontFamily: '',
      },
      // M1-157 起多一份最近打开列表：结构变化，期望值随之补齐（不是放宽断言）
      recentFiles: ['C:\\a\\x.md', 'C:\\b\\y.md'],
      // R7-6 2.1.0 起多一份护眼模式开关：结构变化，期望值随之补齐（不是放宽断言）
      eyeCare: false,
      // M1-258 起多一份「上次目录」：结构变化，期望值随之补齐（不是放宽断言）
      lastOpenDirs: { file: 'C:\\a\\docs', workspace: 'C:\\a\\work' },
    }
    expect(parseSettings(serializeSettings(settings))).toEqual(settings)
  })

  it('v1 设置（只有侧栏）迁移成当前版本（v3），侧栏保留、新增项取默认值', () => {
    const migrated = parseSettings(JSON.stringify({ version: 1, sidebar: { width: 412, collapsed: true } }))
    expect(migrated.version).toBe(SETTINGS_VERSION)
    expect(migrated.sidebar).toEqual({ width: 412, collapsed: true })
    expect(migrated.style).toBe(DEFAULT_SHELL_STYLE)
    expect(migrated.theme).toBe(DEFAULT_SETTINGS.theme)
    expect(migrated.autosave).toEqual(DEFAULT_SETTINGS.autosave)
    expect(migrated.editor).toEqual(DEFAULT_SETTINGS.editor)
  })

  it('主题只认 light/dark/system，其余退回 system', () => {
    expect(parseSettings(JSON.stringify({ version: 3, theme: 'dark' })).theme).toBe('dark')
    expect(parseSettings(JSON.stringify({ version: 3, theme: 'solarized' })).theme).toBe('system')
    expect(parseSettings(JSON.stringify({ version: 3, theme: 7 })).theme).toBe('system')
  })

  it('自动保存间隔夹进 [500, 60000]，非有限值退回 2000', () => {
    expect(parseSettings(JSON.stringify({ version: 3, autosave: { intervalMs: 1 } })).autosave.intervalMs).toBe(
      MIN_AUTOSAVE_INTERVAL_MS,
    )
    expect(
      parseSettings(JSON.stringify({ version: 3, autosave: { intervalMs: 10 ** 9 } })).autosave.intervalMs,
    ).toBe(MAX_AUTOSAVE_INTERVAL_MS)
    expect(
      parseSettings(JSON.stringify({ version: 3, autosave: { intervalMs: 'fast' } })).autosave.intervalMs,
    ).toBe(DEFAULT_AUTOSAVE_INTERVAL_MS)
  })

  it('字号夹进 [12, 24]；enabled 只认布尔', () => {
    expect(parseSettings(JSON.stringify({ version: 3, editor: { fontSize: 2 } })).editor.fontSize).toBe(
      MIN_EDITOR_FONT_SIZE,
    )
    expect(parseSettings(JSON.stringify({ version: 3, editor: { fontSize: 80 } })).editor.fontSize).toBe(
      MAX_EDITOR_FONT_SIZE,
    )
    expect(
      parseSettings(JSON.stringify({ version: 3, autosave: { enabled: 'yes' } })).autosave.enabled,
    ).toBe(DEFAULT_SETTINGS.autosave.enabled)
  })
})

describe('parseSettingsReport', () => {
  it('区分「没有文件」「坏 JSON」「版本不认识」「v1 需迁移」「完好」五种情况', () => {
    expect(parseSettingsReport(null).problem).toBe('empty')
    expect(parseSettingsReport('{').problem).toBe('corrupt')
    expect(parseSettingsReport(JSON.stringify({ version: 9 })).problem).toBe('unsupported-version')
    expect(parseSettingsReport(JSON.stringify({ version: 1, sidebar: {} })).problem).toBe('migrated')
    // v2 要报 migrated 得是「形状完好、只是版号旧」：缺组的文件是 partial（坏数据优先）
    const legacyV2 = { ...CURRENT_FULL, version: 2 }
    expect(parseSettingsReport(JSON.stringify(legacyV2)).problem).toBe('migrated')
    expect(parseSettingsReport(serializeSettings(DEFAULT_SETTINGS)).problem).toBe('ok')
  })

  it('坏文件也吐默认值：调用方拿得到可用的设置，同时知道要告警', () => {
    const report = parseSettingsReport('{')
    expect(report.settings).toEqual(DEFAULT_SETTINGS)
    expect(report.problem).toBe('corrupt')
  })

  it('合法 JSON 但字段被手改坏 = partial，不是 corrupt', () => {
    expect(parseSettingsReport(JSON.stringify({ version: 2, editor: { fontSize: 'huge' } })).problem).toBe(
      'partial',
    )
  })
})

describe('版本迁移（M1-231：v2→v3 只迁正文默认字号）', () => {
  it('v2 的 fontSize 15 读成 16，problem=migrated；迁移只动这一个数，其余字段逐项原样', () => {
    const report = parseSettingsReport(
      JSON.stringify({
        version: 2,
        sidebar: { width: 412, collapsed: true },
        theme: 'dark',
        autosave: { enabled: false, intervalMs: 3000 },
        editor: { fontSize: 15, focusMode: true, typewriterMode: false },
        recentFiles: ['C:\\a\\x.md'],
      }),
    )
    expect(report.problem).toBe('migrated')
    expect(report.settings.version).toBe(SETTINGS_VERSION)
    expect(report.settings.editor.fontSize).toBe(DEFAULT_EDITOR_FONT_SIZE)
    expect(report.settings.sidebar).toEqual({ width: 412, collapsed: true })
    expect(report.settings.theme).toBe('dark')
    expect(report.settings.autosave).toEqual({ enabled: false, intervalMs: 3000 })
    // M1-261 起 editor 多一个 activeLineHighlight：结构变化，期望值补「缺键＝默认开」
    // R7-6 2.1.0 起 editor 多 fontFamily/codeFontFamily（缺键默认空串）
    expect(report.settings.editor).toEqual({
      fontSize: 16,
      focusMode: true,
      typewriterMode: false,
      activeLineHighlight: true,
      fontFamily: '',
      codeFontFamily: '',
    })
    expect(report.settings.recentFiles).toEqual(['C:\\a\\x.md'])
  })

  it('v2 里非 15 的字号原样保留（只改读那个从没对正文生效过的默认值）', () => {
    const report = parseSettingsReport(
      JSON.stringify({ ...CURRENT_FULL, version: 2, editor: { fontSize: 20 } }),
    )
    expect(report.problem).toBe('migrated')
    expect(report.settings.editor.fontSize).toBe(20)
  })

  it('v3 的 15 是合法选择：不迁移、不回写成 16，problem=ok', () => {
    const report = parseSettingsReport(
      JSON.stringify({ ...CURRENT_FULL, editor: { fontSize: 15 } }),
    )
    expect(report.problem).toBe('ok')
    expect(report.settings.editor.fontSize).toBe(15)
  })

  it('v1 仍走原 v1 分支：侧栏保留，新增项（含字号）取当前默认值', () => {
    const report = parseSettingsReport(
      JSON.stringify({ version: 1, sidebar: { width: 400, collapsed: true } }),
    )
    expect(report.problem).toBe('migrated')
    expect(report.settings.version).toBe(SETTINGS_VERSION)
    expect(report.settings.sidebar).toEqual({ width: 400, collapsed: true })
    expect(report.settings.editor).toEqual(DEFAULT_SETTINGS.editor)
    expect(report.settings.editor.fontSize).toBe(DEFAULT_EDITOR_FONT_SIZE)
  })

  it('迁移后的对象序列化出来就是 v3（再落盘不会退回旧版号）', () => {
    const report = parseSettingsReport(JSON.stringify({ ...CURRENT_FULL, version: 2 }))
    expect(JSON.parse(serializeSettings(report.settings)).version).toBe(SETTINGS_VERSION)
  })
})

describe('clamp/normalize 小工具', () => {
  it('clampAutosaveInterval / clampEditorFontSize 取整并夹范围', () => {
    expect(clampAutosaveInterval(1500.6)).toBe(1501)
    expect(clampAutosaveInterval(Number.NaN)).toBe(DEFAULT_AUTOSAVE_INTERVAL_MS)
    expect(clampEditorFontSize(15.4)).toBe(15)
    expect(clampEditorFontSize(Number.POSITIVE_INFINITY)).toBe(DEFAULT_EDITOR_FONT_SIZE)
  })

  it('normalizeThemeMode 只放行三个值', () => {
    expect(normalizeThemeMode('light')).toBe('light')
    expect(normalizeThemeMode('dark')).toBe('dark')
    expect(normalizeThemeMode('system')).toBe('system')
    expect(normalizeThemeMode('Dark')).toBe('system')
    expect(normalizeThemeMode(undefined)).toBe('system')
  })
})

describe('createSettingsStore', () => {
  it('启动时从后端读回上次的宽度（重启恢复）', () => {
    const backend = memoryBackend(JSON.stringify({ version: 1, sidebar: { width: 412 } }))
    expect(createSettingsStore(backend).get().sidebar.width).toBe(412)
  })

  it('update 合并 patch、落盘并通知订阅者', () => {
    const backend = memoryBackend()
    const store = createSettingsStore(backend)
    const listener = vi.fn()
    store.subscribe(listener)

    const next = store.update({ sidebar: { width: 380 } })

    expect(next.sidebar.width).toBe(380)
    expect(next.sidebar.collapsed).toBe(DEFAULT_SETTINGS.sidebar.collapsed)
    expect(store.get().sidebar.width).toBe(380)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(backend.peek()).toContain('380')
    // 另一个 store 读同一后端 = 重启
    expect(createSettingsStore(backend).get().sidebar.width).toBe(380)
  })

  it('update 不写盘时也通知（值没变也广播，订阅者自己决定怎么处理）', () => {
    const store = createSettingsStore(memoryBackend())
    const listener = vi.fn()
    store.subscribe(listener)
    store.update({ sidebar: { width: DEFAULT_SETTINGS.sidebar.width } })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('后端 write 抛错（隐私模式/配额满）不许把调用方炸掉', () => {
    const store = createSettingsStore({
      read: () => null,
      write: () => {
        throw new Error('QuotaExceededError')
      },
    })
    expect(() => store.update({ sidebar: { width: 300 } })).not.toThrow()
    expect(store.get().sidebar.width).toBe(300)
  })

  it('update 能改主题/自动保存/字号，未给的段保持原值', () => {
    const store = createSettingsStore(memoryBackend())
    store.update({ theme: 'dark' })
    store.update({ autosave: { enabled: false } })
    const next = store.update({ editor: { fontSize: 20 } })
    expect(next.theme).toBe('dark')
    expect(next.autosave).toEqual({ enabled: false, intervalMs: DEFAULT_AUTOSAVE_INTERVAL_MS })
    expect(next.editor.fontSize).toBe(20)
  })

  it('update 时越界值也夹一次（UI 传什么进来都不许把设置写坏）', () => {
    const store = createSettingsStore(memoryBackend())
    expect(store.update({ editor: { fontSize: 999 } }).editor.fontSize).toBe(MAX_EDITOR_FONT_SIZE)
    expect(store.update({ autosave: { intervalMs: 5 } }).autosave.intervalMs).toBe(
      MIN_AUTOSAVE_INTERVAL_MS,
    )
  })

  it('applyExternal 收下别的窗口推来的设置：内存与订阅者更新，但不回写后端', () => {
    const backend = memoryBackend()
    const store = createSettingsStore(backend)
    const listener = vi.fn()
    store.subscribe(listener)
    const before = backend.peek()

    const applied = store.applyExternal(
      serializeSettings({
        version: 3,
        style: 'outlook',
        sidebar: { width: 320, collapsed: true },
        theme: 'dark',
        autosave: { enabled: false, intervalMs: 1000 },
        editor: { ...DEFAULT_SETTINGS.editor, fontSize: 17 },
        recentFiles: [],
        eyeCare: false,
        lastOpenDirs: DEFAULT_SETTINGS.lastOpenDirs,
      }),
    )

    expect(applied.theme).toBe('dark')
    expect(store.get().editor.fontSize).toBe(17)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(backend.peek()).toBe(before)
  })

  it('applyExternal 收到坏数据时保持原值、不通知（不拿垃圾覆盖好设置）', () => {
    const store = createSettingsStore(memoryBackend())
    store.update({ theme: 'dark' })
    const listener = vi.fn()
    store.subscribe(listener)
    expect(store.applyExternal('{').theme).toBe('dark')
    expect(listener).not.toHaveBeenCalled()
  })

  it('退订后不再收到通知', () => {
    const store = createSettingsStore(memoryBackend())
    const listener = vi.fn()
    const off = store.subscribe(listener)
    off()
    store.update({ sidebar: { collapsed: true } })
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('专注模式（M1-86，Host 接线面的设置键）', () => {
  it('默认关闭，且默认值里带这个键（首帧读不到文件也有确定值）', () => {
    expect(DEFAULT_SETTINGS.editor.focusMode).toBe(false)
    expect(createSettingsStore(memoryBackend()).get().editor.focusMode).toBe(false)
  })

  it('读回 true/false；缺失键＝false；类型不对兜底成 false，不整份丢弃', () => {
    expect(parseSettings(JSON.stringify({ version: 3, editor: { focusMode: true } })).editor.focusMode).toBe(
      true,
    )
    expect(parseSettings(JSON.stringify({ version: 3, editor: { focusMode: false } })).editor.focusMode).toBe(
      false,
    )
    expect(parseSettings(JSON.stringify({ version: 3, editor: { fontSize: 16 } })).editor.focusMode).toBe(false)
    expect(parseSettings(JSON.stringify({ version: 3, editor: { focusMode: 'on' } })).editor.focusMode).toBe(
      false,
    )
  })

  it('没有这个键不算坏数据：v2 文件报 migrated、v3 文件报 ok，缺键即默认 false（都不报 partial）', () => {
    const legacy = parseSettingsReport(
      // 完整的旧 v2 文件（各组都在）＝0.8.x 落盘的真实形状，只是没有 focusMode 键
      JSON.stringify({
        version: 2,
        sidebar: { width: 300, collapsed: false },
        theme: 'system',
        autosave: { enabled: true, intervalMs: 2000 },
        editor: { fontSize: 15 },
      }),
    )
    // 只是版号旧（M1-231 的字号迁移），不是手改坏：不许报 partial
    expect(legacy.problem).toBe('migrated')
    expect(legacy.settings.editor.focusMode).toBe(false)

    const current = parseSettingsReport(
      JSON.stringify({
        ...CURRENT_FULL,
        editor: { fontSize: 16 },
      }),
    )
    expect(current.problem).toBe('ok')
    expect(current.settings.editor.focusMode).toBe(false)
  })

  it('update 打开后落盘、重读仍是打开的（重启保留）', () => {
    const backend = memoryBackend()
    const store = createSettingsStore(backend)
    expect(store.get().editor.focusMode).toBe(false)
    store.update({ editor: { focusMode: true } })
    expect(store.get().editor.focusMode).toBe(true)
    expect(createSettingsStore(backend).get().editor.focusMode).toBe(true)
  })

  it('改字号不会把专注模式开关带回去（patch 按字段合并，不是整组覆盖）', () => {
    const backend = memoryBackend()
    const store = createSettingsStore(backend)
    store.update({ editor: { focusMode: true } })
    store.update({ editor: { fontSize: 18 } })
    expect(store.get().editor.focusMode).toBe(true)
    expect(store.get().editor.fontSize).toBe(18)
  })
})

describe('光标行淡底色（M1-261，Host 接线面的设置键）', () => {
  it('默认开启，且默认值里带这个键（首帧读不到文件也有确定值）；两套外观同值', () => {
    expect(DEFAULT_SETTINGS.editor.activeLineHighlight).toBe(true)
    expect(defaultSettingsFor('outlook').editor.activeLineHighlight).toBe(true)
    expect(defaultSettingsFor('settings').editor.activeLineHighlight).toBe(true)
    expect(createSettingsStore(memoryBackend()).get().editor.activeLineHighlight).toBe(true)
  })

  it('读回 true/false；缺失键＝true（旧文件不带这个键）；类型不对兜底成 true，不整份丢弃', () => {
    expect(
      parseSettings(JSON.stringify({ version: 3, editor: { activeLineHighlight: false } })).editor
        .activeLineHighlight,
    ).toBe(false)
    expect(
      parseSettings(JSON.stringify({ version: 3, editor: { activeLineHighlight: true } })).editor
        .activeLineHighlight,
    ).toBe(true)
    // 1.4 及更早落盘的文件没有这个键：缺键＝默认开，不是坏数据
    expect(parseSettings(JSON.stringify({ version: 3, editor: { fontSize: 16 } })).editor.activeLineHighlight).toBe(
      true,
    )
    expect(
      parseSettings(JSON.stringify({ version: 3, editor: { activeLineHighlight: 'on' } })).editor
        .activeLineHighlight,
    ).toBe(true)
  })

  it('没有这个键报 ok（缺键即默认开）；键在但类型不对报 partial', () => {
    const legacy = parseSettingsReport(
      JSON.stringify({
        ...CURRENT_FULL,
        editor: { fontSize: 16 },
      }),
    )
    expect(legacy.problem).toBe('ok')
    expect(legacy.settings.editor.activeLineHighlight).toBe(true)

    const bad = parseSettingsReport(
      JSON.stringify({
        ...CURRENT_FULL,
        editor: { fontSize: 16, activeLineHighlight: 'on' },
      }),
    )
    expect(bad.problem).toBe('partial')
    expect(bad.settings.editor.activeLineHighlight).toBe(true)
  })

  it('关掉后落盘、重读仍是关的（重启保留）；改字号不会把它带回来', () => {
    const backend = memoryBackend()
    const store = createSettingsStore(backend)
    expect(store.get().editor.activeLineHighlight).toBe(true)
    store.update({ editor: { activeLineHighlight: false } })
    expect(store.get().editor.activeLineHighlight).toBe(false)
    expect(createSettingsStore(backend).get().editor.activeLineHighlight).toBe(false)
    store.update({ editor: { fontSize: 18 } })
    expect(store.get().editor.activeLineHighlight).toBe(false)
    expect(store.get().editor.fontSize).toBe(18)
  })
})

describe('打字机模式（M1-87，Host 接线面的设置键）', () => {
  it('默认关闭，且默认值里带这个键（首帧读不到文件也有确定值）', () => {
    expect(DEFAULT_SETTINGS.editor.typewriterMode).toBe(false)
    expect(createSettingsStore(memoryBackend()).get().editor.typewriterMode).toBe(false)
  })

  it('读回 true/false；缺失键＝false；类型不对兜底成 false，不整份丢弃', () => {
    expect(
      parseSettings(JSON.stringify({ version: 3, editor: { typewriterMode: true } })).editor.typewriterMode,
    ).toBe(true)
    expect(
      parseSettings(JSON.stringify({ version: 3, editor: { typewriterMode: false } })).editor.typewriterMode,
    ).toBe(false)
    expect(parseSettings(JSON.stringify({ version: 3, editor: { fontSize: 16 } })).editor.typewriterMode).toBe(
      false,
    )
    expect(
      parseSettings(JSON.stringify({ version: 3, editor: { typewriterMode: 'on' } })).editor.typewriterMode,
    ).toBe(false)
  })

  it('没有这个键不算坏数据：v2 文件报 migrated、v3 文件报 ok，缺键即默认 false', () => {
    const legacy = parseSettingsReport(
      // 0.8.x/0.9.0 早段落盘的真实形状：各组都在，只是没有 typewriterMode 键
      JSON.stringify({
        version: 2,
        sidebar: { width: 300, collapsed: false },
        theme: 'system',
        autosave: { enabled: true, intervalMs: 2000 },
        editor: { fontSize: 15, focusMode: true },
      }),
    )
    expect(legacy.problem).toBe('migrated')
    expect(legacy.settings.editor.typewriterMode).toBe(false)
    // 旁证：同组里已有的开关不受影响
    expect(legacy.settings.editor.focusMode).toBe(true)

    const current = parseSettingsReport(
      JSON.stringify({ ...CURRENT_FULL, editor: { fontSize: 16, focusMode: true } }),
    )
    expect(current.problem).toBe('ok')
    expect(current.settings.editor.typewriterMode).toBe(false)
  })

  it('类型不对要被识别成 partial（真坏数据不许静默吞掉）', () => {
    const report = parseSettingsReport(
      // v2 文件同样照报 partial：迁移只改字号默认值，不吞「字段被手改坏」这条可操作信息
      JSON.stringify({
        version: 2,
        sidebar: { width: 300, collapsed: false },
        theme: 'system',
        autosave: { enabled: true, intervalMs: 2000 },
        editor: { fontSize: 15, typewriterMode: 'yes' },
      }),
    )
    expect(report.problem).toBe('partial')
    expect(report.settings.editor.typewriterMode).toBe(false)
  })

  it('update 打开后落盘、重读仍是打开的（重启保留）', () => {
    const backend = memoryBackend()
    const store = createSettingsStore(backend)
    expect(store.get().editor.typewriterMode).toBe(false)
    store.update({ editor: { typewriterMode: true } })
    expect(store.get().editor.typewriterMode).toBe(true)
    expect(createSettingsStore(backend).get().editor.typewriterMode).toBe(true)
  })

  it('打字机模式与专注模式互不覆盖（patch 按字段合并，两个开关各走各的）', () => {
    const backend = memoryBackend()
    const store = createSettingsStore(backend)
    store.update({ editor: { focusMode: true } })
    store.update({ editor: { typewriterMode: true } })
    store.update({ editor: { focusMode: false } })
    expect(store.get().editor.typewriterMode).toBe(true)
    expect(store.get().editor.focusMode).toBe(false)
    store.update({ editor: { fontSize: 18 } })
    expect(store.get().editor.typewriterMode).toBe(true)
    expect(store.get().editor.fontSize).toBe(18)
  })
})

describe('最近打开（M1-157，Host 接线面的设置键）', () => {
  it('默认空列表，且默认值里带这个键（首帧读不到文件也有确定值）', () => {
    expect(DEFAULT_SETTINGS.recentFiles).toEqual([])
    expect(createSettingsStore(memoryBackend()).get().recentFiles).toEqual([])
  })

  it('读回列表、顺序原样；缺这个键不算坏数据（problem 仍是 ok：缺键即默认空列表）', () => {
    const report = parseSettingsReport(
      JSON.stringify({ ...CURRENT_FULL, recentFiles: ['C:\\a\\x.md', 'C:\\b\\y.md'] }),
    )
    expect(report.problem).toBe('ok')
    expect(report.settings.recentFiles).toEqual(['C:\\a\\x.md', 'C:\\b\\y.md'])

    expect(parseSettingsReport(JSON.stringify(CURRENT_FULL)).problem).toBe('ok')
    expect(parseSettings(JSON.stringify(CURRENT_FULL)).recentFiles).toEqual([])
  })

  it('读回来顺带归一：去重（大小写不敏感）、丢弃非字符串、截上限', () => {
    const report = parseSettingsReport(
      JSON.stringify({
        ...CURRENT_FULL,
        recentFiles: ['C:\\A\\x.md', 'c:/a/X.md', 7, '', 'C:\\b.md'],
      }),
    )
    expect(report.settings.recentFiles).toEqual(['C:\\A\\x.md', 'C:\\b.md'])
  })

  it('类型不对要被识别成 partial（真坏数据不许静默吞掉），且退回空列表', () => {
    for (const bad of ['C:\\a.md', { 0: 'C:\\a.md' }, [1, 2], null]) {
      const report = parseSettingsReport(JSON.stringify({ ...CURRENT_FULL, recentFiles: bad }))
      expect(report.problem).toBe('partial')
      expect(report.settings.recentFiles).toEqual([])
    }
  })

  it('update 整份替换并落盘、重读仍在（重启保留）', () => {
    const backend = memoryBackend()
    const store = createSettingsStore(backend)
    store.update({ recentFiles: ['C:\\a.md', 'C:\\b.md'] })
    expect(store.get().recentFiles).toEqual(['C:\\a.md', 'C:\\b.md'])
    expect(createSettingsStore(backend).get().recentFiles).toEqual(['C:\\a.md', 'C:\\b.md'])
  })

  it('改最近打开不动其他设置组（patch 按字段合并）', () => {
    const backend = memoryBackend()
    const store = createSettingsStore(backend)
    store.update({ editor: { focusMode: true }, theme: 'dark' })
    store.update({ recentFiles: ['C:\\a.md'] })
    expect(store.get().editor.focusMode).toBe(true)
    expect(store.get().theme).toBe('dark')
    expect(store.get().recentFiles).toEqual(['C:\\a.md'])
  })

  it('patch 的列表也过归一：写进来的脏值进不了存储', () => {
    const store = createSettingsStore(memoryBackend())
    store.update({ recentFiles: ['C:\\a\\x.md', 'c:/a/X.md', ''] })
    expect(store.get().recentFiles).toEqual(['C:\\a\\x.md'])
  })
})

describe('上次打开的目录（M1-258，Host 接线面的设置键）', () => {
  it('默认空记录，且默认值里带这个键（首帧读不到文件也有确定值）', () => {
    expect(DEFAULT_SETTINGS.lastOpenDirs).toEqual({})
    expect(createSettingsStore(memoryBackend()).get().lastOpenDirs).toEqual({})
  })

  it('读回两栏；缺这个键不算坏数据（problem 仍是 ok：缺键即「无记录」）', () => {
    const report = parseSettingsReport(
      JSON.stringify({
        ...CURRENT_FULL,
        lastOpenDirs: { file: 'C:\\a\\docs', workspace: 'C:\\a\\work' },
      }),
    )
    expect(report.problem).toBe('ok')
    expect(report.settings.lastOpenDirs).toEqual({ file: 'C:\\a\\docs', workspace: 'C:\\a\\work' })

    expect(parseSettingsReport(JSON.stringify(CURRENT_FULL)).problem).toBe('ok')
    expect(parseSettings(JSON.stringify(CURRENT_FULL)).lastOpenDirs).toEqual({})
  })

  it('归一：空白串与非字符串丢掉，只留合法栏；只有一栏也照收', () => {
    expect(
      parseSettings(
        JSON.stringify({ ...CURRENT_FULL, lastOpenDirs: { file: 'C:\\a\\docs', workspace: '   ' } }),
      ).lastOpenDirs,
    ).toEqual({ file: 'C:\\a\\docs' })
    expect(
      parseSettings(
        JSON.stringify({ ...CURRENT_FULL, lastOpenDirs: { file: 7, workspace: 'C:\\w' } }),
      ).lastOpenDirs,
    ).toEqual({ workspace: 'C:\\w' })
  })

  it('结构不对（不是对象／栏里类型不对）要识别成 partial，退回空记录', () => {
    for (const bad of ['C:\\docs', ['C:\\docs'], 7, null]) {
      const report = parseSettingsReport(JSON.stringify({ ...CURRENT_FULL, lastOpenDirs: bad }))
      expect(report.problem).toBe('partial')
      expect(report.settings.lastOpenDirs).toEqual({})
    }
    const report = parseSettingsReport(JSON.stringify({ ...CURRENT_FULL, lastOpenDirs: { file: 7 } }))
    expect(report.problem).toBe('partial')
    expect(report.settings.lastOpenDirs).toEqual({})
  })

  it('update 落盘后重读仍在（重启保留）', () => {
    const backend = memoryBackend()
    const store = createSettingsStore(backend)
    store.update({ lastOpenDirs: { file: 'C:\\a\\docs' } })
    expect(store.get().lastOpenDirs).toEqual({ file: 'C:\\a\\docs' })
    expect(createSettingsStore(backend).get().lastOpenDirs).toEqual({ file: 'C:\\a\\docs' })
  })

  it('patch 按栏合并：改一栏不动另一栏', () => {
    const store = createSettingsStore(memoryBackend())
    store.update({ lastOpenDirs: { file: 'C:\\a\\docs', workspace: 'C:\\a\\work' } })
    store.update({ lastOpenDirs: { file: 'D:\\b\\docs' } })
    expect(store.get().lastOpenDirs).toEqual({ file: 'D:\\b\\docs', workspace: 'C:\\a\\work' })
  })

  it('patch 的脏值也过归一：空白串＝清掉该栏（退回系统默认）', () => {
    const store = createSettingsStore(memoryBackend())
    store.update({ lastOpenDirs: { file: 'C:\\a\\docs' } })
    store.update({ lastOpenDirs: { file: '  ' } })
    expect(store.get().lastOpenDirs).toEqual({})
  })

  it('与既有键共存：写目录不冲掉最近打开，写最近打开不冲掉目录', () => {
    const backend = memoryBackend()
    const store = createSettingsStore(backend)
    store.update({ recentFiles: ['C:\\a\\x.md'] })
    store.update({ lastOpenDirs: { workspace: 'C:\\a\\work' } })
    expect(store.get().recentFiles).toEqual(['C:\\a\\x.md'])
    store.update({ recentFiles: ['C:\\b\\y.md'] })
    expect(store.get().lastOpenDirs).toEqual({ workspace: 'C:\\a\\work' })
    expect(createSettingsStore(backend).get().lastOpenDirs).toEqual({ workspace: 'C:\\a\\work' })
  })

  it('不升版本号：新键落盘后 version 仍是 3', () => {
    const backend = memoryBackend()
    const store = createSettingsStore(backend)
    store.update({ lastOpenDirs: { file: 'C:\\a\\docs' } })
    expect(JSON.parse(backend.peek() ?? '{}').version).toBe(SETTINGS_VERSION)
  })
})

describe('外观（形状轴，M1-250）', () => {
  it('出厂默认＝outlook 实例（常量保留）；工厂按皮取默认宽 280／300', () => {
    expect(DEFAULT_SETTINGS.style).toBe(DEFAULT_SHELL_STYLE)
    expect(DEFAULT_SETTINGS.style).toBe('outlook')
    expect(DEFAULT_SETTINGS.sidebar.width).toBe(SIDEBAR_DEFAULT_WIDTHS.outlook)
    expect(DEFAULT_SETTINGS.sidebar.width).toBe(300)
    expect(defaultSettingsFor('outlook')).toEqual(DEFAULT_SETTINGS)
    expect(defaultSettingsFor('settings')).toEqual({
      ...DEFAULT_SETTINGS,
      style: 'settings',
      sidebar: { width: 280, collapsed: false },
    })
    // 历史上那个 260 只是兼容导出，不再有任何取值路径
    expect(DEFAULT_SETTINGS.sidebar.width).not.toBe(260)
  })

  it('缺 width 时按皮取默认宽：settings 280、outlook 300、缺 style 当 outlook', () => {
    const settingsStyle = parseSettings(
      JSON.stringify({ version: 3, style: 'settings', sidebar: { collapsed: false } }),
    )
    expect(settingsStyle.style).toBe('settings')
    expect(settingsStyle.sidebar.width).toBe(280)
    expect(settingsStyle.sidebar.collapsed).toBe(false)

    const outlookStyle = parseSettings(
      JSON.stringify({ version: 3, style: 'outlook', sidebar: { collapsed: false } }),
    )
    expect(outlookStyle.style).toBe('outlook')
    expect(outlookStyle.sidebar.width).toBe(300)

    const noStyle = parseSettings(JSON.stringify({ version: 3, sidebar: { collapsed: false } }))
    expect(noStyle.style).toBe(DEFAULT_SHELL_STYLE)
    expect(noStyle.sidebar.width).toBe(300)
  })

  it('坏宽度按当皮默认收口：NaN／Infinity 不写进设置（缺省皮＝outlook）', () => {
    expect(clampSidebarWidth(Number.NaN, 'settings')).toBe(280)
    expect(clampSidebarWidth(Number.POSITIVE_INFINITY, 'outlook')).toBe(300)
    expect(clampSidebarWidth(Number.NaN)).toBe(300)
    // 越界仍按 [200, 560] 夹，皮只决定「默认值」这一档
    expect(clampSidebarWidth(10, 'settings')).toBe(MIN_SIDEBAR_WIDTH)
    expect(clampSidebarWidth(10_000, 'settings')).toBe(MAX_SIDEBAR_WIDTH)
  })

  it('现有宽度不被切皮改写：411 切 settings 仍 411、除 style 外逐键相等、切回仍 411', () => {
    const backend = memoryBackend(
      JSON.stringify({
        version: 3,
        style: 'outlook',
        sidebar: { width: 411, collapsed: true },
        theme: 'dark',
      }),
    )
    const store = createSettingsStore(backend)
    expect(store.get().sidebar.width).toBe(411)
    const before = store.get()

    const patched = store.update({ style: 'settings' })
    expect(patched.style).toBe('settings')
    expect(patched.sidebar.width).toBe(411) // 没被新皮默认 280 顶掉
    expect({ ...patched, style: before.style }).toEqual(before) // 除 style 外逐键相等
    // 写盘只多了 style 这一个键，宽度原值仍在盘上
    expect(JSON.parse(String(backend.peek())).sidebar.width).toBe(411)

    expect(store.update({ style: 'outlook' }).sidebar.width).toBe(411)
  })

  it('存量 260 的侧栏切皮仍是 260（老宽度原样保留，不按新皮默认值重置）', () => {
    const backend = memoryBackend(
      JSON.stringify({ version: 3, sidebar: { width: 260, collapsed: false } }),
    )
    const store = createSettingsStore(backend)
    expect(store.get().style).toBe('outlook')
    expect(store.get().sidebar.width).toBe(260)
    expect(store.update({ style: 'settings' }).sidebar.width).toBe(260)
    expect(store.update({ style: 'outlook' }).sidebar.width).toBe(260)
  })

  it('坏外观值退 outlook 并报 partial（不抛、不整份丢弃）', () => {
    const report = parseSettingsReport(JSON.stringify({ ...CURRENT_FULL, style: 'fancy' }))
    expect(report.problem).toBe('partial')
    expect(report.settings.style).toBe('outlook')
    // 坏外观只兜底这一项，其余字段照常继承
    expect(report.settings.sidebar.width).toBe(300)
    expect(normalizeStyle('fancy')).toBe('outlook')
    expect(normalizeStyle(undefined)).toBe('outlook')
    expect(normalizeStyle(7)).toBe('outlook')
  })

  it('老文件缺 style 键不算坏数据：v3 报 ok、v2 报 migrated，缺键即默认 outlook', () => {
    const current = parseSettingsReport(JSON.stringify(CURRENT_FULL))
    expect(current.problem).toBe('ok')
    expect(current.settings.style).toBe('outlook')
    expect(current.settings.sidebar.width).toBe(300)

    const legacy = parseSettingsReport(JSON.stringify({ ...CURRENT_FULL, version: 2 }))
    expect(legacy.problem).toBe('migrated')
    expect(legacy.settings.style).toBe('outlook')
  })
})

/**
 * m1-299 平台轴：mac 新装侧栏默认 240（spec 1.11.0 §2.2 ⑥ ⑤ 项）。
 *
 * 平台值的缺省必须是 `win32`：容器是 Linux，任何「按本机 `process.platform` 猜」
 * 都会把 Windows 判据跑成 mac，既有 300／280 断言会整串红。
 */
describe('平台轴（m1-299）', () => {
  it('mac 默认宽 240：两套皮同值，win 侧 300／280 一个数不动', () => {
    expect(SIDEBAR_DEFAULT_WIDTHS_MAC).toEqual({ settings: 240, outlook: 240, mac: 240 })
    expect(sidebarDefaultWidthFor('outlook', 'darwin')).toBe(240)
    expect(sidebarDefaultWidthFor('settings', 'darwin')).toBe(240)
    expect(sidebarDefaultWidthFor('outlook', 'win32')).toBe(300)
    expect(sidebarDefaultWidthFor('settings', 'win32')).toBe(280)
    // 缺省＝win：不传平台与 Linux（容器本机）都按 win 读
    expect(sidebarDefaultWidthFor('outlook')).toBe(300)
    expect(sidebarDefaultWidthFor('outlook', 'linux')).toBe(300)

    expect(defaultSettingsFor('outlook', 'darwin').sidebar).toEqual({ width: 240, collapsed: false })
    expect(defaultSettingsFor('settings', 'darwin').sidebar.width).toBe(240)
    // 除侧栏宽外整份设置与 win 一致（平台轴只动这一个数）
    const win = defaultSettingsFor('outlook')
    const mac = defaultSettingsFor('outlook', 'darwin')
    expect({ ...mac, sidebar: { ...mac.sidebar, width: win.sidebar.width } }).toEqual(win)
  })

  it('坏宽度按 mac 默认收口：NaN／Infinity 落 240；越界仍按 [200, 560] 夹', () => {
    expect(clampSidebarWidth(Number.NaN, 'outlook', 'darwin')).toBe(240)
    expect(clampSidebarWidth(Number.POSITIVE_INFINITY, 'settings', 'darwin')).toBe(240)
    expect(clampSidebarWidth(Number.NaN, 'outlook')).toBe(300)
    expect(clampSidebarWidth(10, 'outlook', 'darwin')).toBe(MIN_SIDEBAR_WIDTH)
    expect(clampSidebarWidth(10_000, 'outlook', 'darwin')).toBe(MAX_SIDEBAR_WIDTH)
    expect(clampSidebarWidth(411, 'outlook', 'darwin')).toBe(411)
  })

  it('mac 解析链落 240：空／坏／不认版本／v1／v2／v3 缺 width 全走平台默认', () => {
    for (const raw of [null, undefined, '', 'not json', '[]', JSON.stringify({ version: 99 })]) {
      expect(parseSettingsReport(raw, 'darwin').settings.sidebar.width).toBe(240)
    }
    expect(parseSettings(JSON.stringify({ version: 1 }), 'darwin').sidebar.width).toBe(240)
    expect(parseSettings(JSON.stringify({ version: 2, style: 'settings' }), 'darwin').sidebar.width).toBe(
      240,
    )
    expect(
      parseSettings(JSON.stringify({ version: 3, style: 'outlook', sidebar: { collapsed: false } }), 'darwin')
        .sidebar.width,
    ).toBe(240)
    // 盘上有宽度就照盘上走：平台只决定「缺省/坏值」那一档
    expect(parseSettings(JSON.stringify({ version: 3, sidebar: { width: 411 } }), 'darwin').sidebar.width).toBe(
      411,
    )
    expect(parseSettings(JSON.stringify({ version: 3, sidebar: { width: 411 } })).sidebar.width).toBe(411)
  })

  it('store 与 applyExternal 也穿平台：mac 新装 240、坏广播不覆盖、patch 不动现有宽', () => {
    const backend = memoryBackend(JSON.stringify({ version: 3, style: 'outlook' }))
    const store = createSettingsStore(backend, { platform: 'darwin' })
    expect(store.get().sidebar.width).toBe(240)
    // 内存里已有值：写宽度才改，切皮沿用当前宽
    expect(store.update({ sidebar: { width: 480 } }).sidebar.width).toBe(480)
    expect(store.update({ style: 'settings' }).sidebar.width).toBe(480)
    // 坏广播被忽略，当前值不被 240 顶掉
    expect(store.applyExternal('not json').sidebar.width).toBe(480)
    expect(JSON.parse(String(backend.peek())).sidebar.width).toBe(480)

    const winStore = createSettingsStore(memoryBackend(null))
    expect(winStore.get().sidebar.width).toBe(300)
    expect(createSettingsStore(memoryBackend(null), { platform: 'win32' }).get().sidebar.width).toBe(300)
    // 非有限宽度 patch 在 mac store 上回落 240（合并链自己也穿平台）
    expect(createSettingsStore(memoryBackend(null), { platform: 'darwin' }).update({ sidebar: { width: Number.NaN } }).sidebar.width).toBe(240)
  })
})
