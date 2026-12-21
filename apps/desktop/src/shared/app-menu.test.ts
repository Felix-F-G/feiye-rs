import { describe, expect, it } from 'vitest'

import {
  appMenuLedger,
  createAppMenuModel,
  RECENT_FILES_LIMIT,
  recentLabel,
  type AppMenuCommandEntry,
  type AppMenuEntry,
  type AppMenuGroup,
  type AppMenuSubmenuEntry,
} from './app-menu'
import {
  COMMAND_MENU_GROUPS,
  EDITOR_COMMAND_LABELS,
  EDITOR_MENU_GROUPS,
  isEditorCommandId,
} from './editor-command-menu'

/**
 * M1-157 单入口应用菜单：**共享模型**的回归锁。
 *
 * 这里钉的是票面验收①「菜单项↔快捷键↔现有功能三列对账表，一项不缺」的机读面：
 * 原生菜单与顶栏下拉都由同一份模型派生，所以模型一旦漏项／改键／改序，这里先红。
 */

const state = { focusMode: false, typewriterMode: false, recentFiles: [] as readonly string[] }

function group(model: readonly AppMenuGroup[], id: AppMenuGroup['id']): AppMenuGroup {
  const found = model.find((entry) => entry.id === id)
  if (!found) throw new Error(`缺菜单组 ${id}`)
  return found
}

function labels(entries: readonly AppMenuEntry[]): string[] {
  return entries.map((entry) => {
    if (entry.kind === 'separator') return '—'
    if (entry.kind === 'submenu') return `${entry.label}▸`
    return entry.label
  })
}

function commands(model: readonly AppMenuGroup[]): AppMenuCommandEntry[] {
  return model.flatMap((entry) =>
    entry.entries.flatMap<AppMenuCommandEntry>((item) => {
      if (item.kind === 'command') return [item]
      if (item.kind === 'submenu') {
        return item.children.filter(
          (child): child is AppMenuCommandEntry => child.kind === 'command',
        )
      }
      return []
    }),
  )
}

describe('菜单模型：四组与顺序（Chief #25108 口径六条）', () => {
  it('顶层四组依次是 文件／编辑／视图／帮助', () => {
    const model = createAppMenuModel(state)
    expect(model.map((entry) => entry.label)).toEqual(['文件', '编辑', '视图', '帮助'])
  })

  it('文件组顺序：打开…/保存/另存为…/导出 HTML…/导出 PDF…/—/最近打开▸/设置…/—/退出', () => {
    const model = createAppMenuModel(state)
    expect(labels(group(model, 'file').entries)).toEqual([
      '打开…',
      '保存',
      '另存为…',
      '导出 HTML…',
      '导出 PDF…',
      '—',
      '最近打开▸',
      '设置…',
      '—',
      '退出',
    ])
  })

  it('编辑组顺序：撤销/重做/—/剪切/复制/粘贴/全选/—/搜索工作区…', () => {
    const model = createAppMenuModel(state)
    expect(labels(group(model, 'edit').entries)).toEqual([
      '撤销',
      '重做',
      '—',
      '剪切',
      '复制',
      '粘贴',
      '全选',
      '—',
      '搜索工作区…',
    ])
  })

  it('视图组顺序照口径六条：源码模式/专注/打字机/—/三档缩放/—/重新加载/开发者工具', () => {
    const model = createAppMenuModel(state)
    expect(labels(group(model, 'view').entries)).toEqual([
      '源码模式',
      '专注模式',
      '打字机模式',
      '—',
      '实际大小',
      '放大',
      '缩小',
      '—',
      '重新加载',
      '开发者工具',
      '—',
      '切换全屏',
    ])
  })

  it('帮助组只有「关于 扉页」', () => {
    const model = createAppMenuModel(state)
    expect(labels(group(model, 'help').entries)).toEqual(['关于 扉页'])
  })
})

describe('菜单模型：快捷键一条不改（Chief #25108 口径①）', () => {
  it('我们自己挂的 accelerator 恰好是 Ctrl+O/S/Shift+S/Shift+E/Shift+P 五条，逐条对得上', () => {
    const explicit = commands(createAppMenuModel(state)).filter(
      (entry) => entry.acceleratorSource === 'explicit',
    )
    expect(explicit.map((entry) => entry.id)).toEqual([
      'file.open',
      'file.save',
      'file.save-as',
      'file.export-html',
      'file.export-pdf',
    ])
    expect(explicit.map((entry) => entry.accelerator)).toEqual([
      'CmdOrCtrl+O',
      'CmdOrCtrl+S',
      'CmdOrCtrl+Shift+S',
      'CmdOrCtrl+Shift+E',
      'CmdOrCtrl+Shift+P',
    ])
  })

  it('role 类命令不许自造 accelerator 字符串（键位归 Electron role 默认）', () => {
    const roleItems = commands(createAppMenuModel(state)).filter(
      (entry) => entry.role !== undefined,
    )
    expect(roleItems.length).toBeGreaterThan(0)
    for (const entry of roleItems) {
      expect(entry.accelerator, `${entry.id} 不许自造键位`).toBeUndefined()
      expect(entry.acceleratorSource).toBe('role-default')
    }
  })

  it('渲染层自管的键位（搜索工作区／专注／打字机／实际大小／设置／关于／清空）不挂 accelerator', () => {
    const rendererOwned = commands(createAppMenuModel(state)).filter(
      (entry) => entry.acceleratorSource === 'renderer',
    )
    for (const entry of rendererOwned) {
      expect(entry.accelerator, `${entry.id} 键位归渲染层`).toBeUndefined()
    }
    expect(rendererOwned.map((entry) => entry.id).sort()).toEqual(
      [
        'edit.search-workspace',
        'file.settings',
        'help.about',
        'recent.clear',
        'view.zoom-reset',
      ].sort(),
    )
  })

  it('m1-282：实际大小让出 Ctrl+0——不再申明 role，键位归正文，菜单项照旧在', () => {
    const entry = commands(createAppMenuModel(state)).find((item) => item.id === 'view.zoom-reset')
    expect(entry?.label).toBe('实际大小')
    expect(entry?.role).toBeUndefined()
    expect(entry?.acceleratorSource).toBe('renderer')
    expect(entry?.accelerator).toBeUndefined()
  })
})

describe('源码模式菜单项（M1-236）', () => {
  function sourceItem(model: readonly AppMenuGroup[]): AppMenuEntry {
    const found = group(model, 'view').entries.find(
      (entry) => entry.kind === 'checkbox' && entry.id === 'view.source-mode',
    )
    if (!found) throw new Error('视图组缺源码模式勾选项')
    return found
  }

  it('是视图组的勾选项：id／文案钉死，默认不勾（重启回 hybrid）', () => {
    const entry = sourceItem(createAppMenuModel(state))
    expect(entry.kind).toBe('checkbox')
    expect(entry.kind === 'checkbox' ? entry.label : undefined).toBe('源码模式')
    expect(entry.kind === 'checkbox' ? entry.checked : undefined).toBe(false)
  })

  it('键位归渲染层自管（Ctrl+/ 在 App 的 keydown 面），模型不给它挂 accelerator', () => {
    const entry = sourceItem(createAppMenuModel(state))
    expect(entry.kind === 'checkbox' ? entry.acceleratorSource : undefined).toBe('renderer')
    expect('accelerator' in entry ? entry.accelerator : undefined).toBeUndefined()
  })

  it('勾选态只读 state.sourceMode：传 true 就勾上（同一份状态派生，不许自己记）', () => {
    const entry = sourceItem(createAppMenuModel({ ...state, sourceMode: true }))
    expect(entry.kind === 'checkbox' ? entry.checked : undefined).toBe(true)
  })

  it('源码模式与两个视图开关互不影响', () => {
    const model = createAppMenuModel({ ...state, sourceMode: true })
    const others = group(model, 'view').entries.filter(
      (entry) => entry.kind === 'checkbox' && entry.id !== 'view.source-mode',
    )
    expect(others.length).toBeGreaterThan(0)
    for (const entry of others) {
      expect(entry.kind === 'checkbox' ? entry.checked : undefined).toBe(false)
    }
  })
})

describe('菜单模型：id 唯一、对账表不漏项', () => {
  it('所有命令 id 唯一（对账表与 IPC 都按 id 对齐）', () => {
    const ids = commands(createAppMenuModel(state)).map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('对账表摊平后含全部组、全部命令与最近打开子项，且顺序与模型一致', () => {
    const model = createAppMenuModel({ ...state, recentFiles: ['C:\\docs\\a.md'] })
    const rows = appMenuLedger(model)
    const ids = rows.map((row) => row.id)
    for (const entry of commands(model)) expect(ids).toContain(entry.id)
    expect(ids).toContain('recent.open')
    expect(new Set(rows.map((row) => row.group))).toEqual(new Set(['文件', '编辑', '视图', '帮助']))
  })

  it('对账表里显式快捷键的行带得出键位字符串，role 行写明来源（不冒充自挂）', () => {
    const rows = appMenuLedger(createAppMenuModel(state))
    const save = rows.find((row) => row.id === 'file.save')
    expect(save?.accelerator).toBe('CmdOrCtrl+S')
    expect(save?.acceleratorSource).toBe('explicit')
    const undo = rows.find((row) => row.id === 'edit.undo')
    expect(undo?.accelerator).toBe('')
    expect(undo?.acceleratorSource).toBe('role-default')
  })
})

describe('最近打开子菜单（票面硬性限制②，Chief #25126）', () => {
  function recent(model: readonly AppMenuGroup[]): AppMenuSubmenuEntry {
    const found = group(model, 'file').entries.find(
      (entry): entry is AppMenuSubmenuEntry => entry.kind === 'submenu',
    )
    if (!found) throw new Error('缺最近打开子菜单')
    return found
  }

  it('空列表：子菜单置灰但仍渲染，「清空最近打开」也置灰（不可用与不存在要能分开看）', () => {
    const item = recent(createAppMenuModel(state))
    expect(item.id).toBe('file.recent')
    expect(item.enabled).toBe(false)
    const clear = item.children.at(-1)
    expect(clear?.kind).toBe('command')
    expect(clear?.kind === 'command' ? clear.enabled : undefined).toBe(false)
    expect(clear?.kind === 'command' ? clear.label : undefined).toBe('清空最近打开')
  })

  it('有条目：子菜单启用，条目按传入顺序（倒序由 host 纯函数负责），带完整路径与文件名标签', () => {
    const paths = ['C:\\a\\first.md', 'D:\\b\\second.md']
    const item = recent(createAppMenuModel({ ...state, recentFiles: paths }))
    expect(item.enabled).toBe(true)
    const items = item.children.filter((child) => child.kind === 'recent')
    expect(items.map((child) => (child.kind === 'recent' ? child.path : ''))).toEqual(paths)
    expect(items.map((child) => (child.kind === 'recent' ? child.label : ''))).toEqual([
      'first.md',
      'second.md',
    ])
  })

  it('上限常量为 10（口径写死，实现不许自选）', () => {
    expect(RECENT_FILES_LIMIT).toBe(10)
  })

  it('标签只取文件名，反斜杠与正斜杠都认，尾斜杠不吃掉文件名', () => {
    expect(recentLabel('C:\\用户\\文档\\笔记.md')).toBe('笔记.md')
    expect(recentLabel('/home/u/notes.md')).toBe('notes.md')
    expect(recentLabel('C:\\dir\\')).toBe('dir')
  })
})

describe('全屏切换菜单项（M1-240）', () => {
  function viewEntries(model = createAppMenuModel(state)): readonly AppMenuEntry[] {
    return group(model, 'view').entries
  }

  function fullscreenItem(model = createAppMenuModel(state)): AppMenuEntry {
    const found = viewEntries(model).find(
      (entry) => entry.kind === 'checkbox' && entry.id === 'view.toggle-fullscreen',
    )
    if (!found) throw new Error('视图组缺「切换全屏」项')
    return found
  }

  it('挂视图段末位：开发者工具之后（Chief 2026-11-29 群令定序）', () => {
    expect(labels(viewEntries())).toEqual([
      '源码模式',
      '专注模式',
      '打字机模式',
      '—',
      '实际大小',
      '放大',
      '缩小',
      '—',
      '重新加载',
      '开发者工具',
      '—',
      '切换全屏',
    ])
    expect(viewEntries().at(-1)?.kind).toBe('checkbox')
  })

  it('是勾选项：id／文案钉死，勾选态只读 state.fullscreen', () => {
    const entry = fullscreenItem()
    expect(entry.kind === 'checkbox' ? entry.label : undefined).toBe('切换全屏')
    expect(entry.kind === 'checkbox' ? entry.checked : undefined).toBe(false)
    const checked = fullscreenItem(createAppMenuModel({ ...state, fullscreen: true }))
    expect(checked.kind === 'checkbox' ? checked.checked : undefined).toBe(true)
  })

  it('模型声明 F11：accelerator 逐字给主进程，来源 explicit（不是 role 默认、不是渲染层自管）', () => {
    const entry = fullscreenItem()
    if (entry.kind !== 'checkbox') throw new Error('视图组末端不是勾选项')
    expect(entry.acceleratorSource).toBe('explicit')
    expect(entry.accelerator).toBe('F11')
  })

  it('m1-296 mac 列：同一个勾选项的 accelerator 是 Cmd+Option+F（win 仍是 F11）', () => {
    const macEntry = fullscreenItem(createAppMenuModel({ ...state, keymapPlatform: 'mac' }))
    if (macEntry.kind !== 'checkbox') throw new Error('视图组末端不是勾选项')
    expect(macEntry.accelerator).toBe('Cmd+Option+F')
    // win 列不受影响：不传或显式传 'win' 都是 F11。
    const winEntry = fullscreenItem(createAppMenuModel({ ...state, keymapPlatform: 'win' }))
    expect(winEntry.kind === 'checkbox' ? winEntry.accelerator : undefined).toBe('F11')
    const defaultEntry = fullscreenItem()
    expect(defaultEntry.kind === 'checkbox' ? defaultEntry.accelerator : undefined).toBe('F11')
  })

  it('对账表里这一行带得出 F11（三列对账表不许空着键位）', () => {
    const row = appMenuLedger(createAppMenuModel(state)).find(
      (item) => item.id === 'view.toggle-fullscreen',
    )
    expect(row?.accelerator).toBe('F11')
    expect(row?.label).toBe('切换全屏')
  })

  it('全屏勾选与三个视图开关互不影响', () => {
    const model = createAppMenuModel({ ...state, fullscreen: true })
    const others = viewEntries(model).filter(
      (entry) => entry.kind === 'checkbox' && entry.id !== 'view.toggle-fullscreen',
    )
    expect(others.length).toBeGreaterThan(0)
    for (const entry of others) {
      expect(entry.kind === 'checkbox' ? entry.checked : undefined).toBe(false)
    }
  })
})

/**
 * m1-306：mac 菜单补齐。
 *
 * mac 上命令栏整排要摘掉（笔二），所以模型这一层先把入口补齐：三张编辑器菜单、
 * 视图组的两条开关、编辑组的查找替换与粘贴为纯文本、设置挪进应用菜单。
 * 机读面钉三件事：①31 条编辑器命令一条不少、id 与 shared 分组表并集相等；
 * ②win 侧逐项不变（反向腿）；③新增项一律不挂 accelerator（键位归渲染层）。
 */
describe('m1-306：mac 模型补齐（win 逐项不变）', () => {
  const macModel = createAppMenuModel({ ...state, keymapPlatform: 'mac' })
  const winModel = createAppMenuModel({ ...state, keymapPlatform: 'win' })

  it('顶层多出「格式／段落／插入」三组，夹在编辑与视图之间（win 仍是四组）', () => {
    expect(macModel.map((entry) => entry.label)).toEqual([
      '文件',
      '编辑',
      '格式',
      '段落',
      '插入',
      '视图',
      '帮助',
    ])
    expect(winModel.map((entry) => entry.label)).toEqual(['文件', '编辑', '视图', '帮助'])
  })

  it('31 条编辑器命令一条不少：模型里的 id 集合与 shared 分组表并集相等', () => {
    const modelEditorIds = commands(macModel)
      .map((entry) => entry.id)
      .filter((id) => isEditorCommandId(id))
    const tableIds = COMMAND_MENU_GROUPS.flatMap((entry) => entry.commands)
    expect(tableIds).toHaveLength(31)
    expect(new Set(modelEditorIds)).toEqual(new Set(tableIds))
    // 三张顶层菜单各给自己那一组，编辑组那条并进「编辑」菜单（不另开顶层组）
    for (const editorGroup of EDITOR_MENU_GROUPS) {
      expect(labels(group(macModel, editorGroup.id).entries)).toEqual(
        editorGroup.commands.map((id) => EDITOR_COMMAND_LABELS[id]),
      )
    }
  })

  it('编辑组：粘贴为纯文本跟在粘贴后，查找替换…排在搜索工作区之前', () => {
    expect(labels(group(macModel, 'edit').entries)).toEqual([
      '撤销',
      '重做',
      '—',
      '剪切',
      '复制',
      '粘贴',
      '粘贴为纯文本',
      '—',
      '全选',
      '—',
      '查找替换…',
      '搜索工作区…',
    ])
    // win 编辑组逐项不变
    expect(labels(group(winModel, 'edit').entries)).toEqual([
      '撤销',
      '重做',
      '—',
      '剪切',
      '复制',
      '粘贴',
      '全选',
      '—',
      '搜索工作区…',
    ])
  })

  it('视图组：mac 前置「侧栏」「切换亮暗主题」两条开关，win 一条不加', () => {
    const macView = labels(group(macModel, 'view').entries)
    expect(macView.slice(0, 3)).toEqual(['侧栏', '切换亮暗主题', '—'])
    const winView = labels(group(winModel, 'view').entries)
    expect(winView).not.toContain('侧栏')
    expect(winView).not.toContain('切换亮暗主题')
    // 两条开关的 id 是新的（不是编辑器命令），点击由主进程推意图回渲染层
    expect(
      commands([group(macModel, 'view')])
        .map((entry) => entry.id)
        .slice(0, 2),
    ).toEqual(['view.toggle-sidebar', 'view.toggle-theme'])
  })

  it('文件组：mac 摘掉「设置…」（挪进应用菜单），win 仍在', () => {
    expect(labels(group(macModel, 'file').entries)).toEqual([
      '打开…',
      '保存',
      '另存为…',
      '导出 HTML…',
      '导出 PDF…',
      '—',
      '最近打开▸',
      '—',
      '退出',
    ])
    expect(labels(group(winModel, 'file').entries)).toContain('设置…')
  })

  it('对账表：mac 上 31 条编辑器命令与三条新开关都在，且一条 accelerator 都不挂', () => {
    const ledger = appMenuLedger(macModel)
    const editorRows = ledger.filter((row) => isEditorCommandId(row.id))
    expect(editorRows).toHaveLength(31)
    const switchRows = ledger.filter(
      (row) =>
        row.id === 'view.toggle-sidebar' ||
        row.id === 'view.toggle-theme' ||
        row.id === 'edit.find-replace',
    )
    // 对账表按组序摊平：编辑组（查找替换）在视图组（两条开关）之前
    expect(switchRows.map((row) => row.label)).toEqual(['查找替换…', '侧栏', '切换亮暗主题'])
    // 键位归渲染层键位表：这些行在三个加速度列里都是空串（不冒充自挂、也不冒充 role 默认）
    for (const row of [...editorRows, ...switchRows]) {
      expect(row.accelerator).toBe('')
    }
  })
})
