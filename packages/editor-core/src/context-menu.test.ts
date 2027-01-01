// @vitest-environment jsdom
/**
 * M1-1 右键菜单基础档：命中判定 / 菜单模型 / 动作执行器 / contextmenu 接线。
 *
 * jsdom 无布局：`posAtCoords` 不可用，事件壳只做薄转换，判定走
 * `resolveMenuTargetAt`（注入 pos + DOM 命中，纯可测）；集成测试用
 * `vi.spyOn(view, 'posAtCoords')` 钉事件路径。
 */
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { history } from '@codemirror/commands'
import { describe, expect, test, vi, afterEach, type Mock } from 'vitest'
import { setKeymapPlatform } from './keymap'
import { CELL_INLINE_COMMANDS, isCellInlineCommand } from './inline-format'
import { createPreviewExtension } from './preview'
import { enterTableCellEdit, TABLE_CELL_EDITOR_CLASS, tableEditField } from './table-edit'
import {
  buildContextMenu,
  CELL_MODE_DISABLED_COMMANDS,
  contextMenuExtension,
  domMenuHitOf,
  executeMenuItem,
  findMenuItem,
  isCellModeDisabledCommand,
  resolveMenuTarget,
  resolveMenuTargetAt,
  type MenuHit,
  type MenuHost,
  type MenuItemSpec,
  type MenuSubmenuSpec,
  type MenuSpec,
} from './context-menu'
import type { WidgetDescriptor, WidgetRegistry } from './widget-api'

Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = [
  '第一段普通文本。',
  '',
  '看 [链接](https://e.com/a) 与 ![图](img.png)。',
  '',
  '| a | b |',
  '| - | - |',
  '| 1 | 2 |',
  '',
  '结尾。',
].join('\n')

// 「看 [链接](https://e.com/a) 与 ![图](img.png)」所在行的关键偏移。
const LINE3 = DOC.indexOf('看 [链接]')
const LINK_TEXT = LINE3 + '看 '.length
const IMAGE_TEXT = LINE3 + '看 [链接](https://e.com/a) 与 '.length
const PLAIN = 0
const TABLE_CELL = DOC.indexOf('| 1 | 2 |') + 2

function registry(): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'table',
    placement: 'block',
    create: () => ({ dom: document.createElement('div'), destroy: () => {} }),
  }
  return new Map([['table', descriptor]])
}

function makeView(doc: string, extra: readonly Extension[] = []): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [history(), markdown(), createPreviewExtension({ widgets: registry() }), ...extra],
    }),
    parent: document.body,
  })
}

function stubHost(): MenuHost & {
  openExternal: Mock
  popupMenu: Mock
  copyText: Mock
  openPath: Mock
  showItemInFolder: Mock
  copyImageToClipboard: Mock
  copyAsHtml: Mock
} {
  return {
    runtime: 'electron',
    openExternal: vi.fn(async () => {}),
    popupMenu: vi.fn(async () => null),
    copyText: vi.fn(async () => {}),
    openPath: vi.fn(async () => {}),
    showItemInFolder: vi.fn(async () => {}),
    copyImageToClipboard: vi.fn(async () => {}),
    copyAsHtml: vi.fn(async () => {}),
  }
}

function domHit(kind: 'link' | 'image', url: string | null = null) {
  return { kind, url } as const
}

describe('resolveMenuTargetAt：三步命中（注入 pos，纯判定）', () => {
  test('活动块链接语法 → link 档，url 剥掉 title', () => {
    const view = makeView(DOC)
    const hit = resolveMenuTargetAt(view, LINK_TEXT + 2, null)
    expect(hit.tier).toBe('link')
    if (hit.tier === 'link') {
      expect(hit.url).toBe('https://e.com/a')
      expect(hit.from).not.toBeNull()
      expect(DOC.slice(hit.from ?? 0, hit.to ?? 0)).toBe('[链接](https://e.com/a)')
    }
    view.destroy()
  })

  test('活动块图片语法 → image 档', () => {
    const view = makeView(DOC)
    const hit = resolveMenuTargetAt(view, IMAGE_TEXT + 2, null)
    expect(hit.tier).toBe('image')
    if (hit.tier === 'image') expect(hit.url).toBe('img.png')
    view.destroy()
  })

  test('普通文本 → generic 档', () => {
    const view = makeView(DOC)
    expect(resolveMenuTargetAt(view, PLAIN + 1, null).tier).toBe('generic')
    view.destroy()
  })

  test('DOM 链接命中 + 非活动块：块内按 url 找回源码区间', () => {
    const view = makeView(DOC)
    // 光标在文档尾：表格为非活动 widget，链接块同属非活动区。
    view.dispatch({ selection: { anchor: DOC.length } })
    const pos = LINE3 + 3
    const hit = resolveMenuTargetAt(view, pos, domHit('link', 'https://e.com/a'))
    expect(hit.tier).toBe('link')
    if (hit.tier === 'link') {
      expect(hit.url).toBe('https://e.com/a')
      expect(DOC.slice(hit.from ?? 0, hit.to ?? 0)).toBe('[链接](https://e.com/a)')
    }
    view.destroy()
  })

  test('DOM 链接命中但 AST 找不到节点：档成立、区间为 null（removeLink 由此置灰）', () => {
    const view = makeView('无链接的文本')
    const hit = resolveMenuTargetAt(view, 2, domHit('link', 'https://e.com/x'))
    expect(hit.tier).toBe('link')
    if (hit.tier === 'link') expect(hit.from).toBeNull()
    view.destroy()
  })

  test('表格 cell 源码态（pos 定位，无 cell 元素）→ table 档（M1-2）', () => {
    const view = makeView(DOC)
    const hit = resolveMenuTargetAt(view, TABLE_CELL, { kind: 'cell' })
    expect(hit.tier).toBe('table')
    if (hit.tier === 'table') {
      // TABLE_CELL 落在体行 `| 1 | 2 |` 的 cell `1` 里：row 2（0 表头 1 分隔行）、col 0
      expect(hit.row).toBe(2)
      expect(hit.col).toBe(0)
      expect(hit.columns).toBe(2)
      expect(DOC.slice(hit.from, hit.to)).toBe('| a | b |\n| - | - |\n| 1 | 2 |')
    }
    view.destroy()
  })

  test('非表格文本（含管道的普通段落）→ generic 档（无 cell 命中回落通用，M1-1 纪律不变）', () => {
    const view = makeView(DOC)
    expect(resolveMenuTargetAt(view, PLAIN + 1, { kind: 'cell' }).tier).toBe('generic')
    view.destroy()
  })

  test('优先级：cell 里的链接 → link（链接 > 图片 > cell > 通用）', () => {
    const view = makeView(DOC)
    const hit = resolveMenuTargetAt(view, TABLE_CELL, domHit('link', 'https://e.com/a'))
    expect(hit.tier).toBe('link')
    view.destroy()
  })
})

describe('buildContextMenu：菜单模型（纯函数）', () => {
  test('generic：公共区 + 复制为 Markdown/HTML + 格式/段落/插入三个子菜单', () => {
    const view = makeView(DOC)
    const items = buildContextMenu(
      { tier: 'generic' },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const labels = items.map((item) => ('label' in item ? item.label : '---'))
    expect(labels).toContain('撤销')
    expect(labels).toContain('重做')
    expect(labels).toContain('剪切')
    expect(labels).toContain('复制')
    expect(labels).toContain('粘贴')
    expect(labels).toContain('全选')
    expect(labels).toContain('复制为 Markdown')
    expect(labels).toContain('复制为 HTML')
    const submenuLabels = items
      .filter((item): item is Extract<MenuSpec, { kind: 'submenu' }> => item.kind === 'submenu')
      .map((item) => item.label)
    expect(submenuLabels).toEqual(['格式', '段落', '插入'])
    view.destroy()
  })

  test('m1-288：粘贴为纯文本紧贴「粘贴」之下，标签与 accelerator 取命令表现值', () => {
    const view = makeView(DOC)
    const items = buildContextMenu(
      { tier: 'generic' },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const pasteAt = items.findIndex((item) => 'builtin' in item && item.builtin === 'paste')
    const plain = items[pasteAt + 1]
    expect(plain).toEqual({
      kind: 'item',
      id: 'edit.pastePlainText',
      label: '粘贴为纯文本',
      command: 'edit.pastePlainText',
      shortcut: 'Ctrl+Shift+V',
    })
    // 键位只有命令表一份真值：改 overrides 时菜单 accelerator 跟着变。
    const remapped = buildContextMenu(
      { tier: 'generic' },
      { multiBlockSelection: false, runtime: 'electron', keyOverrides: { 'edit.pastePlainText': 'Ctrl-Shift-v' } },
    )
    expect(
      remapped.find((item) => item.kind === 'item' && item.id === 'edit.pastePlainText'),
    ).toMatchObject({ shortcut: 'Ctrl+Shift+V' })
    view.destroy()
  })

  // m1-308 后格内档仍是「四项剪贴板 builtin + 撤销/重做」，且**不得**纳入
  // `edit.pastePlainText`——那条命令的落点是 CM view 选区，进格内档就会打错目标
  // （m1-288 原判据，语义与本条同向且更硬：按 id 点名，不按位置切片）。
  test('m1-288：格编辑面档不含「粘贴为纯文本」（纯文本命令不落 textarea 目标）', () => {
    const view = makeView(DOC)
    const items = buildContextMenu(
      { tier: 'table', row: 2, col: 0, columns: 2, from: 0, to: 1, cellEditorOpen: true },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const clipboardBuiltins = items
      .flatMap((item) => (item.kind === 'item' && item.builtin ? [item.builtin] : []))
      .filter((builtin) => ['cut', 'copy', 'paste', 'selectAll', 'undo', 'redo'].includes(builtin))
    expect(clipboardBuiltins).toEqual(['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'])
    const commands = items.flatMap((item) =>
      item.kind === 'submenu'
        ? item.items.flatMap((entry) =>
            entry.kind === 'item' && entry.command ? [entry.command] : [],
          )
        : [],
    )
    expect(commands).not.toContain('edit.pastePlainText')
    view.destroy()
  })

  test('generic 快照（electron）', () => {
    const view = makeView(DOC)
    expect(
      buildContextMenu(
        { tier: 'generic' },
        { multiBlockSelection: false, runtime: 'electron' },
      ),
    ).toMatchSnapshot()
    view.destroy()
  })

  test('链接档：打开/复制地址/移除链接，段落子菜单不进链接档', () => {
    const view = makeView(DOC)
    const items = buildContextMenu(
      { tier: 'link', url: 'https://e.com/a', from: 5, to: 10 },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const labels = items.map((item) => ('label' in item ? item.label : '---'))
    expect(labels).toContain('打开链接')
    expect(labels).toContain('复制链接地址')
    expect(labels).toContain('移除链接')
    expect(labels).not.toContain('段落')
    view.destroy()
  })

  test('图片档：打开/复制路径/复制图片/在文件夹中显示；浏览器 runtime 复制图片置灰', () => {
    const view = makeView(DOC)
    const hit = { tier: 'image', url: 'img.png', from: 3, to: 14 } as const
    const electron = buildContextMenu(hit, { multiBlockSelection: false, runtime: 'electron' })
    const labels = electron.map((item) => ('label' in item ? item.label : '---'))
    expect(labels).toContain('打开图片')
    expect(labels).toContain('复制图片路径')
    expect(labels).toContain('复制图片')
    expect(labels).toContain('在文件夹中显示')

    const browser = buildContextMenu(hit, { multiBlockSelection: false, runtime: 'browser' })
    const copyImage = browser.find(
      (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
        item.kind === 'item' && item.label === '复制图片',
    )
    expect(copyImage?.disabled).toBe(true)
    view.destroy()
  })

  test('跨块选区：单点动作（移除链接）置灰', () => {
    const view = makeView(DOC)
    const items = buildContextMenu(
      { tier: 'link', url: 'https://e.com/a', from: 5, to: 10 },
      { multiBlockSelection: true, runtime: 'electron' },
    )
    const remove = items.find(
      (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
        item.kind === 'item' && item.label === '移除链接',
    )
    expect(remove?.disabled).toBe(true)
    view.destroy()
  })

  test('表格 cell 回落的菜单 = 通用档菜单（无任何表格项）', () => {
    const view = makeView(DOC)
    const items = buildContextMenu(
      { tier: 'generic' },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const dump = JSON.stringify(items)
    expect(dump).not.toContain('插行')
    expect(dump).not.toContain('插列')
    expect(dump).not.toContain('删行')
    expect(dump).not.toContain('删列')
    view.destroy()
  })

  test('R 项带 command 名与键位（键盘路径对照的模型侧依据）', () => {
    const view = makeView(DOC)
    const items = buildContextMenu(
      { tier: 'generic' },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const submenu = items.find(
      (item): item is Extract<MenuSpec, { kind: 'submenu' }> =>
        item.kind === 'submenu' && item.label === '格式',
    )
    const bold = submenu?.items.find(
      (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
        item.kind === 'item' && item.command === 'format.bold',
    )
    expect(bold?.shortcut).toBe('Ctrl+B')
    expect(bold?.label).toBe('加粗')
    view.destroy()
  })

  test('M1-1 增补 2 条：格式▸删除线（斜体与行内代码之间）、段落▸任务列表（有序之后）；m1-279 起有直达键', () => {
    const view = makeView(DOC)
    const items = buildContextMenu(
      { tier: 'generic' },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const submenuOf = (label: string) =>
      items.find(
        (item): item is Extract<MenuSpec, { kind: 'submenu' }> =>
          item.kind === 'submenu' && item.label === label,
      )
    const formatLabels = (submenuOf('格式')?.items ?? []).map((item) =>
      'label' in item ? item.label : '---',
    )
    // R7-6 2.1.1：格式子菜单末尾追加「字体」子菜单（选区字体；表格档不挂）。
    expect(formatLabels).toEqual(['加粗', '斜体', '删除线', '行内代码', '下划线', '高亮', '上标', '下标', '清除格式', '选中当前格式文本', '注释', '字体'])
    const strike = submenuOf('格式')?.items.find(
      (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
        item.kind === 'item' && item.command === 'format.strike',
    )
    expect(strike?.shortcut).toBe('Alt+Shift+5')
    const paragraphLabels = (submenuOf('段落')?.items ?? []).map((item) =>
      'label' in item ? item.label : '---',
    )
    expect(paragraphLabels).toEqual([
      '正文',
      '一级标题',
      '二级标题',
      '三级标题',
      '四级标题',
      '五级标题',
      '六级标题',
      '---',
      '无序列表',
      '有序列表',
      '任务列表',
      '引用',
      '代码块',
    ])
    const taskList = submenuOf('段落')?.items.find(
      (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
        item.kind === 'item' && item.command === 'block.taskList',
    )
    expect(taskList?.shortcut).toBe('Ctrl+Shift+X')
    view.destroy()
  })

  test('m1-295：accelerator 按平台取列——mac 上 Cmd+B，任务列表无键即不显示（不回落 win 列）', () => {
    setKeymapPlatform('mac')
    try {
      const view = makeView(DOC)
      const items = buildContextMenu(
        { tier: 'generic' },
        { multiBlockSelection: false, runtime: 'electron' },
      )
      const submenuOf = (label: string) =>
        items.find(
          (item): item is Extract<MenuSpec, { kind: 'submenu' }> =>
            item.kind === 'submenu' && item.label === label,
        )
      const bold = submenuOf('格式')?.items.find(
        (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
          item.kind === 'item' && item.command === 'format.bold',
      )
      expect(bold?.shortcut).toBe('Cmd+B')
      const taskList = submenuOf('段落')?.items.find(
        (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
          item.kind === 'item' && item.command === 'block.taskList',
      )
      expect(taskList?.shortcut).toBeUndefined()
      const codeBlock = submenuOf('段落')?.items.find(
        (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
          item.kind === 'item' && item.command === 'block.codeBlock',
      )
      expect(codeBlock?.shortcut).toBe('Cmd+Alt+C')
      view.destroy()
    } finally {
      setKeymapPlatform(null)
    }
  })

  test('m1-275：右键「格式」组含高亮（行内代码之后），全菜单恰出现一次（重复入口＝两份实现）', () => {
    const view = makeView(DOC)
    const items = buildContextMenu(
      { tier: 'generic' },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const countCommand = (specs: readonly MenuSpec[]): number =>
      specs.reduce(
        (total, item) =>
          item.kind === 'submenu'
            ? total + countCommand(item.items)
            : total + (item.kind === 'item' && item.command === 'format.highlight' ? 1 : 0),
        0,
      )
    expect(countCommand(items)).toBe(1)
    const format = items.find(
      (item): item is Extract<MenuSpec, { kind: 'submenu' }> =>
        item.kind === 'submenu' && item.label === '格式',
    )
    const highlights = (format?.items ?? []).filter(
      (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
        item.kind === 'item' && item.command === 'format.highlight',
    )
    expect(highlights).toHaveLength(1)
    expect(highlights[0]?.label).toBe('高亮')
    // m1-289：Ctrl-e 让给「选中当前格式文本」，高亮零键、菜单不再显示键位提示。
    expect(highlights[0]?.shortcut).toBeUndefined()
    const labels = (format?.items ?? []).map((item) => ('label' in item ? item.label : '---'))
    expect(labels.indexOf('高亮')).toBe(labels.indexOf('下划线') + 1)
    view.destroy()
  })

  test('m1-276：右键「格式」组含清除格式（高亮之后），全菜单恰出现一次（重复入口＝两份实现）', () => {
    const view = makeView(DOC)
    const items = buildContextMenu(
      { tier: 'generic' },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const countCommand = (specs: readonly MenuSpec[]): number =>
      specs.reduce(
        (total, item) =>
          item.kind === 'submenu'
            ? total + countCommand(item.items)
            : total + (item.kind === 'item' && item.command === 'format.clear' ? 1 : 0),
        0,
      )
    expect(countCommand(items)).toBe(1)
    const format = items.find(
      (item): item is Extract<MenuSpec, { kind: 'submenu' }> =>
        item.kind === 'submenu' && item.label === '格式',
    )
    const clears = (format?.items ?? []).filter(
      (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
        item.kind === 'item' && item.command === 'format.clear',
    )
    expect(clears).toHaveLength(1)
    expect(clears[0]?.label).toBe('清除格式')
    // accelerator 从命令表现取：m1-294 判据 4 后 win 列是 `Ctrl-\`（`shortcutOf` 把单字符段大写不了反斜杠，原样）。
    expect(clears[0]?.shortcut).toBe('Ctrl+\\')
    const labels = (format?.items ?? []).map((item) => ('label' in item ? item.label : '---'))
    expect(labels.indexOf('清除格式')).toBe(labels.indexOf('下标') + 1)
    view.destroy()
  })

  test('m1-277：右键「段落」组含正文（组内首项，标题 1 之前），全菜单恰出现一次（重复入口＝两份实现）', () => {
    const view = makeView(DOC)
    const items = buildContextMenu(
      { tier: 'generic' },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const countCommand = (specs: readonly MenuSpec[]): number =>
      specs.reduce(
        (total, item) =>
          item.kind === 'submenu'
            ? total + countCommand(item.items)
            : total + (item.kind === 'item' && item.command === 'block.body' ? 1 : 0),
        0,
      )
    expect(countCommand(items)).toBe(1)
    const paragraph = items.find(
      (item): item is Extract<MenuSpec, { kind: 'submenu' }> =>
        item.kind === 'submenu' && item.label === '段落',
    )
    const bodies = (paragraph?.items ?? []).filter(
      (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
        item.kind === 'item' && item.command === 'block.body',
    )
    expect(bodies).toHaveLength(1)
    expect(bodies[0]?.label).toBe('正文')
    expect(bodies[0]?.shortcut).toBe('Ctrl+0')
    const labels = (paragraph?.items ?? []).map((item) => ('label' in item ? item.label : '---'))
    expect(labels.indexOf('正文')).toBe(0)
    expect(labels.indexOf('一级标题')).toBe(1)
    view.destroy()
  })

  test('m1-278：右键「插入」组含图片（链接之后），全菜单恰出现一次（重复入口＝两份实现）', () => {
    const view = makeView(DOC)
    const items = buildContextMenu(
      { tier: 'generic' },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const countCommand = (specs: readonly MenuSpec[]): number =>
      specs.reduce(
        (total, item) =>
          item.kind === 'submenu'
            ? total + countCommand(item.items)
            : total + (item.kind === 'item' && item.command === 'insert.image' ? 1 : 0),
        0,
      )
    expect(countCommand(items)).toBe(1)
    const insert = items.find(
      (item): item is Extract<MenuSpec, { kind: 'submenu' }> =>
        item.kind === 'submenu' && item.label === '插入',
    )
    const images = (insert?.items ?? []).filter(
      (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
        item.kind === 'item' && item.command === 'insert.image',
    )
    expect(images).toHaveLength(1)
    expect(images[0]?.label).toBe('图片')
    expect(images[0]?.shortcut).toBe('Ctrl+Shift+I')
    const labels = (insert?.items ?? []).map((item) => ('label' in item ? item.label : '---'))
    expect(labels.indexOf('图片')).toBe(labels.indexOf('链接') + 1)
    view.destroy()
  })
})

describe('executeMenuItem：动作接线（注入 stub）', () => {
  test('R 项走 commandByName：加粗把选区包成 **x**', async () => {
    const view = makeView('abc')
    view.dispatch({ selection: { anchor: 0, head: 3 } })
    const done = executeMenuItem(
      view,
      { kind: 'item', id: 'format.bold', label: '加粗', command: 'format.bold' },
      stubHost(),
    )
    expect(done).toBe(true)
    expect(view.state.doc.toString()).toBe('**abc**')
    view.destroy()
  })

  test('undo / redo builtin', () => {
    const view = makeView('abc')
    view.dispatch({ changes: { from: 3, insert: 'd' } })
    executeMenuItem(view, { kind: 'item', id: 'undo', label: '撤销', builtin: 'undo' }, stubHost())
    expect(view.state.doc.toString()).toBe('abc')
    executeMenuItem(view, { kind: 'item', id: 'redo', label: '重做', builtin: 'redo' }, stubHost())
    expect(view.state.doc.toString()).toBe('abcd')
    view.destroy()
  })

  test('copyAsMarkdown：复制选区源码切片原文', async () => {
    const view = makeView('**bold** rest')
    view.dispatch({ selection: { anchor: 0, head: 8 } })
    const host = stubHost()
    executeMenuItem(
      view,
      { kind: 'item', id: 'copyAsMarkdown', label: '复制为 Markdown', builtin: 'copyAsMarkdown' },
      host,
    )
    expect(host.copyText).toHaveBeenCalledWith('**bold**')
    view.destroy()
  })

  test('copyAsHtml：只回调 bridge 编排（editor-core 不渲染）', async () => {
    const view = makeView('text')
    view.dispatch({ selection: { anchor: 0, head: 4 } })
    const host = stubHost()
    executeMenuItem(
      view,
      { kind: 'item', id: 'copyAsHtml', label: '复制为 HTML', builtin: 'copyAsHtml' },
      host,
    )
    expect(host.copyAsHtml).toHaveBeenCalledWith(0, 4)
    view.destroy()
  })

  test('openLink / copyLinkAddress：链接档动作进 bridge（上下文来自 hit 闭包）', async () => {
    const view = makeView(DOC)
    const host = stubHost()
    const hit = { tier: 'link', url: 'https://e.com/a', from: LINK_TEXT, to: LINK_TEXT + 10 } as const
    const items = buildContextMenu(hit, { multiBlockSelection: false, runtime: 'electron' })
    const open = items.find(
      (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
        item.kind === 'item' && item.label === '打开链接',
    )!
    const copy = items.find(
      (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
        item.kind === 'item' && item.label === '复制链接地址',
    )!
    executeMenuItem(view, open, host, hit)
    executeMenuItem(view, copy, host, hit)
    expect(host.openExternal).toHaveBeenCalledWith('https://e.com/a')
    expect(host.copyText).toHaveBeenCalledWith('https://e.com/a')
    view.destroy()
  })

  test('removeLink：链接剥成 label 原文', () => {
    const view = makeView(DOC)
    const hit = resolveMenuTargetAt(view, LINK_TEXT + 2, null)
    expect(hit.tier).toBe('link')
    const host = stubHost()
    const remove = buildContextMenu(hit, {
      multiBlockSelection: false,
      runtime: 'electron',
    })
      .find(
        (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
          item.kind === 'item' && item.label === '移除链接',
      )!
    executeMenuItem(view, remove, host, hit)
    expect(view.state.doc.toString()).toContain('看 链接 与 ![图](img.png)。')
    view.destroy()
  })

  test('图片档：四条动作交 host 前过 resolveImagePath 解析成真实绝对路径', async () => {
    const view = makeView(DOC)
    const host = stubHost()
    // M1-53（Chief 令）：原 :429-432 把「只给文件名」写成期望，缺陷固化进断言——
    // 要求写错了，不是实现让步；四条断言按解析后的真实绝对路径订正，不放宽不删。
    host.resolveImagePath = vi.fn((src: string) => `C:\\docs\\${src}`)
    const hit = { tier: 'image', url: 'img.png', from: IMAGE_TEXT, to: IMAGE_TEXT + 12 } as const
    const items = buildContextMenu(hit, { multiBlockSelection: false, runtime: 'electron' })
    const byLabel = (label: string) =>
      items.find(
        (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
          item.kind === 'item' && item.label === label,
      )!
    executeMenuItem(view, byLabel('打开图片'), host, hit)
    executeMenuItem(view, byLabel('复制图片路径'), host, hit)
    executeMenuItem(view, byLabel('复制图片'), host, hit)
    executeMenuItem(view, byLabel('在文件夹中显示'), host, hit)
    expect(host.resolveImagePath).toHaveBeenCalledTimes(4)
    expect(host.openPath).toHaveBeenCalledWith('C:\\docs\\img.png')
    expect(host.copyText).toHaveBeenCalledWith('C:\\docs\\img.png')
    expect(host.copyImageToClipboard).toHaveBeenCalledWith('C:\\docs\\img.png')
    expect(host.showItemInFolder).toHaveBeenCalledWith('C:\\docs\\img.png')
    view.destroy()
  })

  test('图片档降级：宿主未接 resolveImagePath → 源码原文原样透传（浏览器/旧宿主不破坏）', async () => {
    // 降级口径显式（M1-53 验收④）：editor-core 拿不到解析器就交源码原文，不静默造路径；
    // 「未保存文档」的真实解析在 app 适配层——resolveImageSrc(src, docPath=null) 原样返回
    // （menu-host.test.ts 钉过 `resolveImageSrc('img/a.png', null)` 原样），两层口径一致。
    const view = makeView(DOC)
    const host = stubHost()
    const hit = { tier: 'image', url: 'img.png', from: IMAGE_TEXT, to: IMAGE_TEXT + 12 } as const
    const items = buildContextMenu(hit, { multiBlockSelection: false, runtime: 'electron' })
    const byLabel = (label: string) =>
      items.find(
        (item): item is Extract<MenuItemSpec, { kind: 'item' }> =>
          item.kind === 'item' && item.label === label,
      )!
    executeMenuItem(view, byLabel('打开图片'), host, hit)
    executeMenuItem(view, byLabel('复制图片路径'), host, hit)
    expect(host.openPath).toHaveBeenCalledWith('img.png')
    expect(host.copyText).toHaveBeenCalledWith('img.png')
    view.destroy()
  })

  test('disabled 项不执行', () => {
    const view = makeView('abc')
    const host = stubHost()
    const done = executeMenuItem(
      view,
      { kind: 'item', id: 'copyAsMarkdown', label: '复制为 Markdown', builtin: 'copyAsMarkdown', disabled: true },
      host,
    )
    expect(done).toBe(false)
    expect(host.copyText).not.toHaveBeenCalled()
    view.destroy()
  })
})

describe('contextMenuExtension：contextmenu 接线', () => {
  function fireContextMenu(target: HTMLElement): MouseEvent {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'target', { value: target })
    target.dispatchEvent(event)
    return event
  }

  test('electron runtime：preventDefault + popupMenu 收到模型，点 id 后动作落文档', async () => {
    const host = stubHost()
    host.popupMenu.mockResolvedValue('format.bold')
    const view = makeView('abc', [contextMenuExtension({ host })])
    vi.spyOn(view, 'posAtCoords').mockReturnValue(1)
    view.dispatch({ selection: { anchor: 0, head: 3 } })
    const event = fireContextMenu(view.contentDOM)
    expect(event.defaultPrevented).toBe(true)
    expect(host.popupMenu).toHaveBeenCalledTimes(1)
    const items = host.popupMenu.mock.calls[0][0] as readonly MenuItemSpec[]
    expect(Array.isArray(items)).toBe(true)
    await Promise.resolve()
    await Promise.resolve()
    expect(view.state.doc.toString()).toBe('**abc**')
    view.destroy()
  })

  test('view.composing（IME 组合中）：不弹、不 preventDefault', () => {
    const host = stubHost()
    const view = makeView('abc', [contextMenuExtension({ host })])
    Object.defineProperty(view, 'composing', { value: true, configurable: true })
    const event = fireContextMenu(view.contentDOM)
    expect(event.defaultPrevented).toBe(false)
    expect(host.popupMenu).not.toHaveBeenCalled()
    view.destroy()
  })

  test('browser runtime（无原生菜单）：不 preventDefault、不调 popupMenu', () => {
    const host = stubHost()
    host.runtime = 'browser'
    const view = makeView('abc', [contextMenuExtension({ host })])
    const event = fireContextMenu(view.contentDOM)
    expect(event.defaultPrevented).toBe(false)
    expect(host.popupMenu).not.toHaveBeenCalled()
    view.destroy()
  })
})

describe('resolveMenuTarget：事件壳（spy posAtCoords）', () => {
  test('从 event 走完整链：DOM target + 坐标 → link 档', () => {
    const view = makeView(DOC)
    const pos = LINK_TEXT + 2
    vi.spyOn(view, 'posAtCoords').mockReturnValue(pos)
    const target = document.createElement('span')
    target.className = 'cm-md-link'
    target.setAttribute('data-href', 'https://e.com/a')
    view.contentDOM.append(target)
    const event = new MouseEvent('contextmenu', { bubbles: true })
    Object.defineProperty(event, 'target', { value: target })
    const hit = resolveMenuTarget(view, event)
    expect(hit?.tier).toBe('link')
    view.destroy()
  })
})

// ---------------------------------------------------------------------------
// M1-54 渲染态右键（未激活行）：真实链，不 mock posAtCoords
// ---------------------------------------------------------------------------

// 注记（M1-54，要求写错非实现让步）：渲染态行内链接是 mark 装饰出的
// span.cm-md-link[data-href]（decorations.ts:1007/1013/1025/1039），此前
// domMenuHitOf 只认 a[data-href]/a[href]——span 形状漏了，真机第一击落 generic。
// 上面那条旧用例 mock 了 posAtCoords 且手工挂 span，绕开了失败分支：测了源码态，
// 没测渲染态。这里补真实渲染态腿：光标放别行、装饰真出 span、事件走真实
// resolveMenuTarget；posAtCoords 在 jsdom 无布局（文件头约定，Range stub 退化），
// 不 mock 正是产品里 span 命中路径的依赖前提——DOM 命中不依赖坐标。
describe('resolveMenuTarget：渲染态右键（未激活行，M1-54）', () => {
  test('未激活行的 span.cm-md-link 命中 link 档（真实装饰 DOM + 真实事件壳）', () => {
    const view = makeView(DOC)
    view.dispatch({ selection: { anchor: 1 } }) // 光标在第一行，链接行保持渲染态
    const span = view.contentDOM.querySelector<HTMLElement>(
      'span.cm-md-link[data-href="https://e.com/a"]',
    )
    // 前置自证：渲染态真出了 mark span（红因不许是「没选到元素」）
    expect(span).not.toBeNull()
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'target', { value: span })
    const hit = resolveMenuTarget(view, event)
    expect(hit).toMatchObject({ tier: 'link', url: 'https://e.com/a' })
    view.destroy()
  })
})

// ---------------------------------------------------------------------------
// M1-2 表格档：widget 态 DOM 映射 / 菜单模型 / 手术执行 / 光标回落
// ---------------------------------------------------------------------------

/** DOC 里表格块的源码区间与原文。 */
const T_FROM = DOC.indexOf('| a | b |')
const T_TEXT = '| a | b |\n| - | - |\n| 1 | 2 |'
const T_TO = T_FROM + T_TEXT.length

function tableHit(overrides: Partial<Extract<MenuHit, { tier: 'table' }>> = {}): MenuHit {
  return { tier: 'table', row: 2, col: 0, columns: 2, from: T_FROM, to: T_TO, ...overrides }
}

const menuCtx = { multiBlockSelection: false, runtime: 'electron' } as const

/**
 * 渲染层表格 widget 的最小 DOM（renderTable 同构：thead 1 tr + tbody n tr，
 * 每行恒 2 cell——ragged 短行补空 `<td>`）。bodyIndex < 0 取表头 th。
 */
function gridCellAt(bodyRows: number, bodyIndex: number, col: number): HTMLTableCellElement {
  const grid = document.createElement('table')
  grid.className = 'md-table__grid'
  const thead = document.createElement('thead')
  const headRow = document.createElement('tr')
  headRow.append(document.createElement('th'), document.createElement('th'))
  thead.append(headRow)
  const tbody = document.createElement('tbody')
  for (let i = 0; i < bodyRows; i += 1) {
    const tr = document.createElement('tr')
    tr.append(document.createElement('td'), document.createElement('td'))
    tbody.append(tr)
  }
  grid.append(thead, tbody)
  const row = bodyIndex < 0 ? headRow : (tbody.children[bodyIndex] as HTMLTableRowElement)
  return row.children[col] as HTMLTableCellElement
}

describe('resolveMenuTargetAt：widget 态 DOM → 源码行列映射（M1-2）', () => {
  test('thead th → row 0；tbody td → row 2（row 1 是分隔行，不渲染）', () => {
    const view = makeView(DOC)
    const head = resolveMenuTargetAt(view, T_FROM + 2, {
      kind: 'cell',
      url: null,
      cell: gridCellAt(1, -1, 1),
    })
    expect(head).toEqual({ tier: 'table', row: 0, col: 1, columns: 2, from: T_FROM, to: T_TO })
    const body = resolveMenuTargetAt(view, T_FROM + 2, {
      kind: 'cell',
      url: null,
      cell: gridCellAt(1, 0, 1),
    })
    expect(body).toEqual({ tier: 'table', row: 2, col: 1, columns: 2, from: T_FROM, to: T_TO })
    view.destroy()
  })

  test('ragged 短行：DOM 补出的空 td 夹到源码末列（列真值出自切分器）', () => {
    const ragged = '| a | b |\n| - | - |\n| 1 |'
    const view = makeView(ragged)
    const hit = resolveMenuTargetAt(view, ragged.indexOf('| 1 |') + 2, {
      kind: 'cell',
      url: null,
      cell: gridCellAt(1, 0, 1),
    })
    expect(hit.tier).toBe('table')
    if (hit.tier === 'table') {
      expect(hit.row).toBe(2)
      expect(hit.col).toBe(0) // 源码该行只有 1 个 cell，DOM 第 2 列是补的
    }
    view.destroy()
  })

  test('外来 td（html widget 的表格，不在 md-table__grid 里）→ generic，不映射', () => {
    const foreign = document.createElement('td')
    const table = document.createElement('table')
    const tr = document.createElement('tr')
    tr.append(foreign)
    table.append(tr)
    expect(domMenuHitOf(foreign)).toBeNull()
    // 防线二：判定层再查一次 grid 归属，不给 pos 兜底的机会（widget pos 只指块头）。
    const view = makeView(DOC)
    expect(resolveMenuTargetAt(view, TABLE_CELL, { kind: 'cell', url: null, cell: foreign }).tier).toBe('generic')
    view.destroy()
  })
})

describe('buildContextMenu：表格档模型（M1-2 + R7-1 格式子菜单）', () => {
  test('表格档：格式子菜单（11 条）在表格手术九项之前', () => {
    const items = buildContextMenu(tableHit(), menuCtx)
    const submenu = items.find((item): item is MenuSubmenuSpec => item.kind === 'submenu')
    expect(submenu?.id).toBe('format')
    expect(
      submenu?.items
        .filter((item): item is MenuItemSpec => item.kind === 'item')
        .map((item) => item.id),
    ).toEqual([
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
    ])
    const ids = items
      .filter((item): item is MenuItemSpec => item.kind === 'item')
      .map((item) => item.id)
    expect(ids).toEqual([
      'tableInsertRowAbove',
      'tableInsertRowBelow',
      'tableInsertColumnLeft',
      'tableInsertColumnRight',
      'tableDeleteRow',
      'tableDeleteColumn',
      'tableAlignLeft',
      'tableAlignCenter',
      'tableAlignRight',
      'tableDelete',
    ])
    expect(JSON.stringify(items)).not.toContain('复制为')
  })

  test('置灰：表头/分隔行删行灰；单列表格删列灰；其余全可点', () => {
    expect(findMenuItem(buildContextMenu(tableHit({ row: 0 }), menuCtx), 'tableDeleteRow')?.disabled).toBe(true)
    expect(findMenuItem(buildContextMenu(tableHit({ row: 1 }), menuCtx), 'tableDeleteRow')?.disabled).toBe(true)
    expect(findMenuItem(buildContextMenu(tableHit({ row: 2 }), menuCtx), 'tableDeleteRow')?.disabled).toBe(false)
    expect(findMenuItem(buildContextMenu(tableHit({ columns: 1 }), menuCtx), 'tableDeleteColumn')?.disabled).toBe(true)
    expect(findMenuItem(buildContextMenu(tableHit({ columns: 3 }), menuCtx), 'tableDeleteColumn')?.disabled).toBe(false)
  })

  test('表格档快照（electron）', () => {
    expect(buildContextMenu(tableHit(), menuCtx)).toMatchSnapshot()
  })
})

describe('executeMenuItem：表格手术（M1-2）', () => {
  const run = (view: EditorView, builtin: MenuItemSpec['builtin'], hit: MenuHit): boolean =>
    executeMenuItem(view, { kind: 'item', id: builtin ?? '', label: '', builtin }, stubHost(), hit)

  /** 整篇期望 = DOC 换掉表格段（其余段落/结尾必须原样）。 */
  const withTable = (table: string): string => DOC.replace(T_TEXT, table)

  test('上插行：源码正确 + 光标落到新 cell 内容起点（一次 dispatch）', () => {
    const view = makeView(DOC)
    expect(run(view, 'tableInsertRowAbove', tableHit())).toBe(true)
    const out = '| a | b |\n| - | - |\n|  |  |\n| 1 | 2 |'
    expect(view.state.doc.toString()).toBe(withTable(out))
    expect(view.state.selection.main.head).toBe(withTable(out).indexOf('|  |  |') + 2)
    view.destroy()
  })

  test('右插列：旧列分隔标记原文保留、新列插 `---`，光标落新列', () => {
    const view = makeView(DOC)
    expect(run(view, 'tableInsertColumnRight', tableHit({ col: 1 }))).toBe(true)
    // 「其它行列内容不变」：原分隔 cell 是 `-` 就保留 `-`，只有新列写 `---`
    const out = '| a | b |  |\n| - | - | --- |\n| 1 | 2 |  |'
    expect(view.state.doc.toString()).toBe(withTable(out))
    expect(view.state.selection.main.head).toBe(withTable(out).indexOf('| 1 | 2 |  |') + 10)
    view.destroy()
  })

  test('居中对齐：最小改写命中列分隔标记，表内光标随文本平移', () => {
    const view = makeView(DOC)
    view.dispatch({ selection: { anchor: TABLE_CELL } })
    expect(run(view, 'tableAlignCenter', tableHit({ col: 0 }))).toBe(true)
    expect(view.state.doc.toString()).toBe(withTable('| a | b |\n| :-: | - |\n| 1 | 2 |'))
    // 「光标不动」= 不落到 focus 点：对齐最小替换只动 `-`→`:-:`（+2），
    // 表内光标经 CM 事务映射随文本平移 2，不拽到 cell 起点
    expect(view.state.selection.main.head).toBe(TABLE_CELL + 2)
    view.destroy()
  })

  test('居中对齐：表外光标字面不动；幂等对齐不产生 dispatch', () => {
    const view = makeView(DOC)
    view.dispatch({ selection: { anchor: 0 } })
    expect(run(view, 'tableAlignCenter', tableHit({ col: 0 }))).toBe(true)
    expect(view.state.doc.toString()).toBe(withTable('| a | b |\n| :-: | - |\n| 1 | 2 |'))
    expect(view.state.selection.main.head).toBe(0)
    // 再对齐一次（已是 :-:，幂等）：手术层返回原文，执行层不得 dispatch
    expect(run(view, 'tableAlignCenter', tableHit({ col: 0 }))).toBe(true)
    expect(view.state.doc.toString()).toBe(withTable('| a | b |\n| :-: | - |\n| 1 | 2 |'))
    expect(view.state.selection.main.head).toBe(0)
    view.destroy()
  })

  test('删行：整行移除，光标夹到剩余范围', () => {
    const view = makeView(DOC)
    expect(run(view, 'tableDeleteRow', tableHit({ row: 2 }))).toBe(true)
    const out = '| a | b |\n| - | - |'
    expect(view.state.doc.toString()).toBe(withTable(out))
    expect(view.state.selection.main.head).toBe(T_FROM + out.length)
    view.destroy()
  })

  test('删列：列移除 + 规范重排，光标落同行下一列（末列取前一列）', () => {
    const view = makeView(DOC)
    expect(run(view, 'tableDeleteColumn', tableHit({ col: 0 }))).toBe(true)
    // 「内容不变」：剩余分隔 cell 的 `-` 原样保留
    const out = '| b |\n| - |\n| 2 |'
    expect(view.state.doc.toString()).toBe(withTable(out))
    expect(view.state.selection.main.head).toBe(withTable(out).indexOf('| 2 |') + 2)
    view.destroy()
  })

  test('删表格：删表行并吞表后空行（Lead 2026-11-14 裁定），光标落原表起点', () => {
    const view = makeView(DOC)
    expect(run(view, 'tableDelete', tableHit())).toBe(true)
    // 表后空行连同表末行终止符一起吞：两段正文间恰好留一行空行
    expect(view.state.doc.toString()).toBe(DOC.replace(`${T_TEXT}\n\n`, ''))
    expect(view.state.selection.main.head).toBe(T_FROM)
    view.destroy()
  })

  test('手术层拒绝（删表头行）→ false 且文档不动', () => {
    const view = makeView(DOC)
    expect(run(view, 'tableDeleteRow', tableHit({ row: 0 }))).toBe(false)
    expect(view.state.doc.toString()).toBe(DOC)
    view.destroy()
  })

  test('连续插行：上一刀光标落点即下一刀命中点，不需要重新定位', () => {
    const view = makeView(DOC)
    expect(run(view, 'tableInsertRowAbove', tableHit())).toBe(true)
    expect(view.state.doc.toString()).toBe(withTable('| a | b |\n| - | - |\n|  |  |\n| 1 | 2 |'))
    // 光标已被第一刀放进新空行（row 2）；以它重算命中（源码态 pos 定位同口径）再插一刀
    const again = resolveMenuTargetAt(view, view.state.selection.main.head, null)
    expect(again.tier).toBe('table')
    if (again.tier === 'table') {
      expect(again.row).toBe(2)
      expect(again.col).toBe(0)
    }
    expect(run(view, 'tableInsertRowAbove', again)).toBe(true)
    expect(view.state.doc.toString()).toBe(withTable('| a | b |\n| - | - |\n|  |  |\n|  |  |\n| 1 | 2 |'))
    view.destroy()
  })

  test('撤销一步回滚一刀手术（isolateHistory 隔离，不与相邻编辑并栈）', () => {
    const view = makeView(DOC)
    run(view, 'tableInsertRowAbove', tableHit())
    const cursorHit = resolveMenuTargetAt(view, view.state.selection.main.head, null)
    expect(cursorHit.tier).toBe('table')
    run(view, 'tableInsertRowAbove', cursorHit)
    expect(view.state.doc.toString()).toBe(withTable('| a | b |\n| - | - |\n|  |  |\n|  |  |\n| 1 | 2 |'))
    executeMenuItem(view, { kind: 'item', id: 'undo', label: '撤销', builtin: 'undo' }, stubHost())
    expect(view.state.doc.toString()).toBe(withTable('| a | b |\n| - | - |\n|  |  |\n| 1 | 2 |'))
    executeMenuItem(view, { kind: 'item', id: 'undo', label: '撤销', builtin: 'undo' }, stubHost())
    expect(view.state.doc.toString()).toBe(DOC)
    view.destroy()
  })
})

describe('删表格吞空行（Lead 2026-11-14 裁定：优先吞表后空行，文末吞表前空行，正文紧贴不吞）', () => {
  const run = (view: EditorView, hit: MenuHit): boolean =>
    executeMenuItem(view, { kind: 'item', id: 'tableDelete', label: '', builtin: 'tableDelete' }, stubHost(), hit)
  const hitAt = (doc: string): MenuHit => ({
    tier: 'table',
    row: 2,
    col: 0,
    columns: 2,
    from: doc.indexOf('| a | b |'),
    to: doc.indexOf('| 1 | 2 |') + '| 1 | 2 |'.length,
  })

  test('a 表后空行：连表末行终止符一起吞，两段间恰留一行空行', () => {
    const doc = `前一段。\n\n${T_TEXT}\n\n后一段。`
    const view = makeView(doc)
    expect(run(view, hitAt(doc))).toBe(true)
    expect(view.state.doc.toString()).toBe('前一段。\n\n后一段。')
    expect(view.state.selection.main.head).toBe(doc.indexOf('| a | b |'))
    view.destroy()
  })

  test('b 表后紧跟正文：不吞（绝不把两段粘住），表行连同各自终止符移除', () => {
    const doc = `前一段。\n\n${T_TEXT}\n正文行。`
    const view = makeView(doc)
    expect(run(view, hitAt(doc))).toBe(true)
    expect(view.state.doc.toString()).toBe('前一段。\n\n正文行。')
    view.destroy()
  })

  test('c 文末（末行无终止符）：吞表前空行，文末不悬空行', () => {
    const doc = `前一段。\n\n${T_TEXT}`
    const view = makeView(doc)
    expect(run(view, hitAt(doc))).toBe(true)
    expect(view.state.doc.toString()).toBe('前一段。\n')
    expect(view.state.selection.main.head).toBe('前一段。\n'.length)
    view.destroy()
  })

  test('c 文末（末行带终止符）：同样吞表前空行', () => {
    const doc = `前一段。\n\n${T_TEXT}\n`
    const view = makeView(doc)
    expect(run(view, hitAt(doc))).toBe(true)
    expect(view.state.doc.toString()).toBe('前一段。\n')
    view.destroy()
  })

  test('c 文末 CRLF 源文件：CM6 载入即归一化，吞表前空行后文末不悬空行', () => {
    // CM6 在 EditorState.create 就把 \r\n 归一化为 \n，编辑器内部只见 \n；
    // CRLF 保留是文件层（加载/保存）职责。hit 坐标必须按归一化后的 doc 计算。
    const raw = `前一段。\r\n\r\n${T_TEXT.replaceAll('\n', '\r\n')}`
    const view = makeView(raw)
    expect(run(view, hitAt(view.state.doc.toString()))).toBe(true)
    expect(view.state.doc.toString()).toBe('前一段。\n')
    view.destroy()
  })

  test('表在文首：后空行吞之、后跟正文原样、独表删空', () => {
    const view = makeView(`${T_TEXT}\n\n后一段。`)
    expect(run(view, hitAt(`${T_TEXT}\n\n后一段。`))).toBe(true)
    expect(view.state.doc.toString()).toBe('后一段。')
    view.destroy()

    const doc2 = `${T_TEXT}\n正文行。`
    const view2 = makeView(doc2)
    expect(run(view2, hitAt(doc2))).toBe(true)
    expect(view2.state.doc.toString()).toBe('正文行。')
    view2.destroy()

    const view3 = makeView(T_TEXT)
    expect(run(view3, hitAt(T_TEXT))).toBe(true)
    expect(view3.state.doc.toString()).toBe('')
    view3.destroy()
  })

  test('文末但前一行非空行（紧贴标题）：无可吞，只删表', () => {
    const doc = `# 标题\n${T_TEXT}`
    const view = makeView(doc)
    expect(run(view, hitAt(doc))).toBe(true)
    expect(view.state.doc.toString()).toBe('# 标题\n')
    view.destroy()
  })
})

// ---------------------------------------------------------------------------
// #W341-B：格内选中文字 → 右键文字档四项；无选中 → 表格九项原样
// ---------------------------------------------------------------------------

describe('#W341-B 菜单模型：格编辑面选区优先', () => {
  const NINE_IDS = [
    'tableInsertRowAbove',
    'tableInsertRowBelow',
    'tableInsertColumnLeft',
    'tableInsertColumnRight',
    '---',
    'tableDeleteRow',
    'tableDeleteColumn',
    '---',
    'tableAlignLeft',
    'tableAlignCenter',
    'tableAlignRight',
    '---',
    'tableDelete',
  ]
  const idsOf = (items: readonly MenuSpec[]): string[] =>
    items.map((s) => (s.kind === 'separator' ? '---' : s.id))

  // m1-308：格编辑面开着时菜单从「文字档四项」扩成「格内档」——剪贴板四项仍在
  // （执行面照旧路由 textarea），前面补撤销/重做，后面补格式/段落/插入三组，
  // 其中只对齐行内 12 条，其余置灰。此断言是收紧（不是放宽）：四项仍逐位在档。
  test('cellEditorSelection:true → 格内档（剪贴板四项仍在，前后按格内档展开）', () => {
    const items = buildContextMenu(tableHit({ cellEditorSelection: true }), menuCtx)
    expect(idsOf(items)).toEqual([
      'undo',
      'redo',
      '---',
      'cut',
      'copy',
      'paste',
      'selectAll',
      '---',
      'format',
      'paragraph',
      'insert',
      '---',
      'tableInsertRowAbove',
      'tableInsertRowBelow',
      'tableInsertColumnLeft',
      'tableInsertColumnRight',
      '---',
      'tableDeleteRow',
      'tableDeleteColumn',
      '---',
      'tableAlignLeft',
      'tableAlignCenter',
      'tableAlignRight',
      '---',
      'tableDelete',
    ])
  })

  test('m1-308 格内档：格式组＝10 条行内命令全可用，段落/插入的对齐外项逐条置灰', () => {
    const items = buildContextMenu(tableHit({ cellEditorOpen: true }), menuCtx)
    const format = items.find((s) => s.kind === 'submenu' && s.id === 'format')
    const paragraph = items.find((s) => s.kind === 'submenu' && s.id === 'paragraph')
    const insert = items.find((s) => s.kind === 'submenu' && s.id === 'insert')
    expect(format?.kind).toBe('submenu')
    expect(paragraph?.kind).toBe('submenu')
    expect(insert?.kind).toBe('submenu')
    const formatIds = (format as Extract<MenuSpec, { kind: 'submenu' }>).items
      .filter((entry): entry is Extract<MenuSpec, { kind: 'item' }> => entry.kind === 'item')
    expect(formatIds.map((entry) => entry.id)).toEqual([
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
    ])
    expect(formatIds.every((entry) => entry.disabled !== true)).toBe(true)
    const paragraphItems = (paragraph as Extract<MenuSpec, { kind: 'submenu' }>).items.filter(
      (entry): entry is Extract<MenuSpec, { kind: 'item' }> => entry.kind === 'item',
    )
    expect(paragraphItems).toHaveLength(12)
    expect(paragraphItems.every((entry) => entry.disabled === true)).toBe(true)
    const insertItems = (insert as Extract<MenuSpec, { kind: 'submenu' }>).items.filter(
      (entry): entry is Extract<MenuSpec, { kind: 'item' }> => entry.kind === 'item',
    )
    const insertIds = insertItems.map((entry) => entry.id)
    expect(insertIds.slice(0, 2)).toEqual(['format.link', 'format.inlineMath'])
    expect(insertItems.slice(0, 2).every((entry) => entry.disabled !== true)).toBe(true)
    expect(insertItems.slice(2).every((entry) => entry.disabled === true)).toBe(true)
    expect(insertIds.slice(2)).toEqual([
      'insert.image',
      'insert.table',
      'insert.thematicBreak',
      'insert.mathBlock',
      'insert.mermaid',
      'block.codeBlock',
      'block.quote',
    ])
  })

  test('cellEditorSelection 缺省（无选中）→ 格式子菜单 + 表格九项（R7-1）', () => {
    expect(idsOf(buildContextMenu(tableHit(), menuCtx))).toEqual(['format', '---', ...NINE_IDS])
  })
})

/**
 * #W764／#W766：格内态「哪些命令不可用」的唯一来源。
 *
 * 渲染层命令栏「格式」面板也吃这份——右键灰、面板亮这种前后不一致，根因就是两份
 * 名单各自漂移。右键档只能覆盖「它有项」的命令：`format.comment` 在右键格式子菜单里
 * 没有项（那份子菜单由 `CELL_INLINE_COMMANDS` 过滤而来），只能在集合里单独记一格。
 * 表格手术九项是 builtin（行列／对齐，格内合法），不计入命令集合。
 */
describe('#W764／#W766：格内不可用命令的唯一来源', () => {
  /** 格内编辑态右键档的分区读数：置灰项与可用项各一组。 */
  function cellMenuCommandSets(): { disabled: Set<string>; enabled: Set<string> } {
    const items = buildContextMenu(tableHit({ cellEditorOpen: true }), menuCtx)
    const disabled = new Set<string>()
    const enabled = new Set<string>()
    for (const spec of items) {
      if (spec.kind !== 'submenu') continue
      for (const entry of spec.items) {
        if (entry.kind !== 'item' || !entry.command) continue
        if (entry.disabled === true) disabled.add(entry.command)
        else enabled.add(entry.command)
      }
    }
    return { disabled, enabled }
  }

  test('右键档实际置灰项 ⊆ 唯一来源（逐条点名，数量 17）', () => {
    const { disabled, enabled } = cellMenuCommandSets()
    // 子集：右键档灰的每一条都必须在集合里（集合多出的那条不属于右键档，下条单独钉）。
    for (const name of disabled) {
      expect(CELL_MODE_DISABLED_COMMANDS.has(name)).toBe(true)
    }
    expect(disabled.size).toBe(17)
    // 集合里没有一条在右键档是可用项，置灰口径不能两边打架。
    expect([...enabled].filter((name) => CELL_MODE_DISABLED_COMMANDS.has(name))).toEqual([])
    // 内容逐条钉住（不是只看数量：换错一条同样红）。
    expect([...disabled].sort()).toEqual(
      [
        'block.body',
        'block.bulletList',
        'block.codeBlock',
        'block.heading1',
        'block.heading2',
        'block.heading3',
        'block.heading4',
        'block.heading5',
        'block.heading6',
        'block.orderedList',
        'block.quote',
        'block.taskList',
        'insert.image',
        'insert.mathBlock',
        'insert.mermaid',
        'insert.table',
        'insert.thematicBreak',
      ].sort(),
    )
  })

  test('唯一来源 − 右键档置灰项 === {format.comment}（严格相等）', () => {
    const { disabled } = cellMenuCommandSets()
    const onlyInCommandBar = [...CELL_MODE_DISABLED_COMMANDS].filter((name) => !disabled.has(name))
    expect(onlyInCommandBar.sort()).toEqual(['format.comment'])
    // 合并后 18 条：17 条右键可灰 + 1 条只在命令栏出现。
    expect(CELL_MODE_DISABLED_COMMANDS.size).toBe(18)
  })

  test('判定函数与集合同源：行内可用、块级/插入/注释置灰', () => {
    expect(isCellModeDisabledCommand('format.bold')).toBe(false)
    expect(isCellModeDisabledCommand('format.inlineMath')).toBe(false)
    expect(isCellModeDisabledCommand('block.heading1')).toBe(true)
    expect(isCellModeDisabledCommand('insert.table')).toBe(true)
    expect(CELL_MODE_DISABLED_COMMANDS.has('block.quote')).toBe(true)
    // #W766：注释在格内不可用，且与行内可用集合互斥（两者不许同时为真）。
    expect(isCellModeDisabledCommand('format.comment')).toBe(true)
    expect(isCellInlineCommand('format.comment')).toBe(false)
    // 集合只读：渲染层拿不到改写入口（运行时冻结也无妨，这里钉类型面用法）。
    expect(CELL_MODE_DISABLED_COMMANDS.size).toBe(18)
  })

  test('命令栏「格式」组 11 项里格内可用恰好 10 条（余下一条是注释）', () => {
    // 来源：apps/desktop/src/shared/editor-command-menu.ts 的 format 组共 11 项
    // = 本模块 CELL_INLINE_COMMANDS 去掉「插入」两项（link／inlineMath）+ format.comment。
    const inlineNames = (CELL_INLINE_COMMANDS as readonly string[]).filter(
      (name) => name !== 'format.link' && name !== 'format.inlineMath',
    )
    expect(inlineNames.length).toBe(10)
    expect(inlineNames).not.toContain('format.comment')
    // 右键格式子菜单正好是这 10 条：与命令栏可用项同源，不另立名单。
    const items = buildContextMenu(tableHit({ cellEditorOpen: true }), menuCtx)
    const formatMenu = items.find((spec) => spec.kind === 'submenu' && spec.id === 'format')
    if (!formatMenu || formatMenu.kind !== 'submenu') throw new Error('格内右键格式子菜单缺失')
    const menuNames = formatMenu.items
      .filter((entry): entry is MenuItemSpec => entry.kind === 'item' && Boolean(entry.command))
      .map((entry) => entry.command as string)
    expect(menuNames).toEqual([...inlineNames])
    expect(menuNames.length).toBe(10)
    // 11 = 10 条行内可用 + 1 条注释（注释不在行内集合里，两条断言互为镜像）。
    expect(new Set([...menuNames, 'format.comment']).size).toBe(11)
    expect(inlineNames).not.toContain('format.comment')
  })
})

describe('#W341-B 执行面：四项在格编辑面打开时路由到 textarea', () => {
  /** 真渲染层同构表格（thead th + tbody td），供格编辑面物化。 */
  function cellRegistry(): WidgetRegistry {
    const descriptor: WidgetDescriptor = {
      kind: 'table',
      placement: 'block',
      create: () => {
        const table = document.createElement('table')
        table.className = 'md-table__grid'
        const thead = document.createElement('thead')
        const headerRow = document.createElement('tr')
        for (const text of ['甲一', '乙二']) {
          const th = document.createElement('th')
          th.textContent = text
          headerRow.appendChild(th)
        }
        thead.appendChild(headerRow)
        table.appendChild(thead)
        const tbody = document.createElement('tbody')
        const bodyRow = document.createElement('tr')
        for (const text of ['丙三', '丁四']) {
          const td = document.createElement('td')
          td.textContent = text
          bodyRow.appendChild(td)
        }
        tbody.appendChild(bodyRow)
        table.appendChild(tbody)
        return { dom: table, destroy: () => {}, ignoreEvent: () => false }
      },
    }
    return new Map([['table', descriptor]])
  }

  function makeCellView(): EditorView {
    return new EditorView({
      state: EditorState.create({
        doc: DOC,
        extensions: [
          history(),
          markdown(),
          tableEditField,
          createPreviewExtension({ widgets: cellRegistry() }),
        ],
      }),
      parent: document.body,
    })
  }

  /** 开格编辑面并造非空选区（真实 field + decoration 路径，不手贴 DOM）。 */
  function openEditorWithSelection(view: EditorView): HTMLTextAreaElement {
    enterTableCellEdit(view, { from: T_FROM, to: T_TO, row: 1, col: 0 })
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
    expect(editor, '格编辑面已物化').not.toBeNull()
    const ta = editor as HTMLTextAreaElement
    ta.focus()
    ta.setSelectionRange(0, 2)
    return ta
  }

  /** jsdom 无 execCommand：桩掉记调用，收尾还原。 */
  function stubExecCommand(): Mock & { restore: () => void } {
    const exec = vi.fn(() => true)
    const doc = document as unknown as { execCommand?: unknown }
    const prev = doc.execCommand
    doc.execCommand = exec
    return Object.assign(exec, {
      restore: (): void => {
        doc.execCommand = prev
      },
    })
  }

  type ExecStub = ReturnType<typeof stubExecCommand>

  /**
   * jsdom 对「contenteditable 容器抢焦点」不挪 activeElement（textarea 已聚焦时
   * contentDOM.focus() 静默无效），焦点去向断不出——改 spy 记录 focus 落点：
   * 现码（缺陷）会点 view.contentDOM，修后只许落编辑面。
   */
  function spyFocus(): { calls: Element[]; restore: () => void } {
    const calls: Element[] = []
    const spy = vi
      .spyOn(HTMLElement.prototype, 'focus')
      .mockImplementation(function (this: HTMLElement) {
        calls.push(this)
      })
    return {
      calls,
      restore: (): void => {
        spy.mockRestore()
      },
    }
  }

  type FocusSpy = ReturnType<typeof spyFocus>

  const runBuiltin = (view: EditorView, builtin: MenuItemSpec['builtin']): boolean =>
    executeMenuItem(view, { kind: 'item', id: builtin ?? '', label: '', builtin }, stubHost(), tableHit())

  afterEach(() => {
    document.body.innerHTML = ''
  })

  test('cut：格内非空选区 → execCommand 打在 textarea 上，contentDOM 不被重新聚焦', () => {
    const view = makeCellView()
    openEditorWithSelection(view)
    const exec: ExecStub = stubExecCommand()
    const focus: FocusSpy = spyFocus()
    try {
      expect(runBuiltin(view, 'cut')).toBe(true)
    } finally {
      focus.restore()
      exec.restore()
    }
    expect(exec).toHaveBeenCalledTimes(1)
    expect(exec).toHaveBeenCalledWith('cut')
    expect(focus.calls.includes(view.contentDOM), 'contentDOM 不得被重新聚焦').toBe(false)
    view.destroy()
  })

  test('copy：同路由 textarea，doc 不动', () => {
    const view = makeCellView()
    openEditorWithSelection(view)
    const docBefore = view.state.doc.toString()
    const exec: ExecStub = stubExecCommand()
    const focus: FocusSpy = spyFocus()
    try {
      expect(runBuiltin(view, 'copy')).toBe(true)
    } finally {
      focus.restore()
      exec.restore()
    }
    expect(exec).toHaveBeenCalledWith('copy')
    expect(focus.calls.includes(view.contentDOM), 'contentDOM 不得被重新聚焦').toBe(false)
    expect(view.state.doc.toString()).toBe(docBefore)
    view.destroy()
  })

  test('paste：同路由 textarea', () => {
    const view = makeCellView()
    openEditorWithSelection(view)
    const exec: ExecStub = stubExecCommand()
    const focus: FocusSpy = spyFocus()
    try {
      expect(runBuiltin(view, 'paste')).toBe(true)
    } finally {
      focus.restore()
      exec.restore()
    }
    expect(exec).toHaveBeenCalledWith('paste')
    expect(focus.calls.includes(view.contentDOM), 'contentDOM 不得被重新聚焦').toBe(false)
    view.destroy()
  })

  test('selectAll：格内全选 = textarea.select()，doc 选区不动', () => {
    const view = makeCellView()
    const ta = openEditorWithSelection(view)
    const selBefore = { ...view.state.selection.main }
    expect(runBuiltin(view, 'selectAll')).toBe(true)
    expect(document.activeElement).toBe(ta)
    expect(ta.selectionStart).toBe(0)
    expect(ta.selectionEnd).toBe(ta.value.length)
    expect(view.state.selection.main.from).toBe(selBefore.from)
    expect(view.state.selection.main.to).toBe(selBefore.to)
    view.destroy()
  })

  test('doc 路径回归：无格编辑面时 cut 照旧打在 contentDOM（两态不变）', () => {
    const view = makeCellView()
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
    const exec: ExecStub = stubExecCommand()
    try {
      expect(runBuiltin(view, 'cut')).toBe(true)
    } finally {
      exec.restore()
    }
    expect(exec).toHaveBeenCalledTimes(1)
    expect(exec).toHaveBeenCalledWith('cut')
    expect(document.activeElement).toBe(view.contentDOM)
    view.destroy()
  })
})

/**
 * #W342（Lead 票面）：插入子菜单由「链接」一项扩成八项（m1-278 起九项：图片紧邻链接）。
 * 顺序＝表格／代码块／引用／链接／图片／分割线 ‖ 行内公式／公式块／Mermaid（票面建议序），
 * 块级与行内/图表两段之间隔一条线。超链接沿用 format.link 现有文案「链接」
 * （票面列举处叫「超链接」，文案变更属 ued 裁定面，搬家不改文案）。
 */
describe('#W342：插入子菜单九项', () => {
  const genericItems = () =>
    buildContextMenu({ tier: 'generic' }, { multiBlockSelection: false, runtime: 'electron' })

  const submenuOf = (label: string) =>
    genericItems().find(
      (item): item is Extract<MenuSpec, { kind: 'submenu' }> =>
        item.kind === 'submenu' && item.label === label,
    )

  test('插入子菜单：九项顺序与分隔线位置（票面建议序）', () => {
    const insert = submenuOf('插入')
    expect(insert).toBeDefined()
    const ids = insert!.items.map((item) => (item.kind === 'item' ? item.id : '---'))
    expect(ids).toEqual([
      'insert.table',
      'block.codeBlock',
      'block.quote',
      'format.link',
      'insert.image',
      'insert.thematicBreak',
      '---',
      'format.inlineMath',
      'insert.mathBlock',
      'insert.mermaid',
    ])
  })

  test('插入子菜单：九项展示文案', () => {
    const insert = submenuOf('插入')
    expect(insert).toBeDefined()
    const labels = insert!.items.map((item) => (item.kind === 'item' ? item.label : '---'))
    expect(labels).toEqual([
      '表格',
      '代码块',
      '引用',
      '链接',
      '图片',
      '分割线',
      '---',
      '行内公式',
      '公式块',
      'Mermaid 图表',
    ])
  })

  test('段落子菜单保留代码块/引用：转换语义与插入语义两条入口并存，键位 override 单源不漂移', () => {
    const paragraph = submenuOf('段落')
    expect(paragraph).toBeDefined()
    const ids = paragraph!.items.map((item) => (item.kind === 'item' ? item.id : '---'))
    expect(ids).toContain('block.codeBlock')
    expect(ids).toContain('block.quote')
  })
})

/**
 * #W343：围栏代码块（``` 内，含 ~~~）里右键，此前弹正文档菜单
 * （格式／段落／插入三子菜单都在）——加粗、标题、插表格都进不了代码块，违反
 * 「选中什么就操作什么」。收敛档＝撤销/重做＋剪贴板四项（剪切/复制/粘贴/全选），
 * 「复制为 Markdown/HTML」一并收掉（围栏内即源码纯文本，无转换语义）。
 * 判定单源＝markdown-core 块模型 attrs.fenced（parse.ts isFenced：```/~~~ 加
 * 0-3 空格缩进；缩进代码块 fenced=false 不收敛）。
 */
describe('#W343：围栏代码块内右键菜单收敛', () => {
  const CODE_DOC = [
    '前言。',
    '',
    '```ts',
    'const a = 1',
    '', // 围栏内空行
    'const b = 2',
    '```',
    '',
    '尾段。',
  ].join('\n')

  const FENCE_OPEN = CODE_DOC.indexOf('```ts') // 开围栏行
  const CODE_A = CODE_DOC.indexOf('const a = 1') // 围栏内容行
  const CODE_BLANK = CODE_A + 'const a = 1'.length + 1 // 围栏内空行行首
  const FENCE_CLOSE = CODE_DOC.indexOf('```', FENCE_OPEN + 1) // 闭围栏行
  const TAIL = CODE_DOC.indexOf('尾段') // 围栏后段落

  const hitAt = (view: EditorView, pos: number): MenuHit => resolveMenuTargetAt(view, pos, null)

  const labelsOf = (items: readonly MenuSpec[]): (string | '---')[] =>
    items.map((item) => (item.kind === 'item' ? item.label : '---'))

  test('判定：内容行 → generic＋fencedCode（收敛档）', () => {
    const view = makeView(CODE_DOC)
    expect(hitAt(view, CODE_A + 2)).toEqual({ tier: 'generic', fencedCode: true })
    view.destroy()
  })

  test('判定：开/闭围栏行都算块内（块区间含两道围栏，to 含闭围栏末字符）', () => {
    const view = makeView(CODE_DOC)
    expect(hitAt(view, FENCE_OPEN + 1)).toEqual({ tier: 'generic', fencedCode: true })
    expect(hitAt(view, FENCE_CLOSE + 2)).toEqual({ tier: 'generic', fencedCode: true })
    view.destroy()
  })

  test('判定：围栏内空行也算块内', () => {
    const view = makeView(CODE_DOC)
    expect(hitAt(view, CODE_BLANK)).toEqual({ tier: 'generic', fencedCode: true })
    view.destroy()
  })

  test('判定：围栏后段落 → 纯 generic（缺省形状不带键，出块不收敛）', () => {
    const view = makeView(CODE_DOC)
    expect(hitAt(view, TAIL + 1)).toEqual({ tier: 'generic' })
    view.destroy()
  })

  test('判定：围栏内链接样文本不翻案（收敛判定优先于链接/图片三步）', () => {
    const doc = '```\n看 [链接](https://e.com/a)\n```'
    const view = makeView(doc)
    expect(hitAt(view, doc.indexOf('链接') + 1)).toEqual({ tier: 'generic', fencedCode: true })
    view.destroy()
  })

  test('判定：~~~ 波浪围栏同收敛（isFenced 单源）', () => {
    const doc = '~~~\ncode\n~~~'
    const view = makeView(doc)
    expect(hitAt(view, doc.indexOf('code') + 1)).toEqual({ tier: 'generic', fencedCode: true })
    view.destroy()
  })

  test('判定：缩进代码块不收敛（fenced=false，维持全菜单）', () => {
    const doc = '段落。\n\n    缩进代码'
    const view = makeView(doc)
    expect(hitAt(view, doc.indexOf('缩进代码') + 1)).toEqual({ tier: 'generic' })
    view.destroy()
  })

  test('判定：列表项里的嵌套围栏 → 收敛（最小块胜出）', () => {
    const doc = '- 项\n\n  ```js\n  x\n  ```\n'
    const view = makeView(doc)
    expect(hitAt(view, doc.indexOf('\n  x') + 3)).toEqual({ tier: 'generic', fencedCode: true })
    view.destroy()
  })

  test('判定：引用里的围栏 → 收敛', () => {
    const doc = '> ```\n> x\n> ```'
    const view = makeView(doc)
    expect(hitAt(view, doc.indexOf('> x') + 3)).toEqual({ tier: 'generic', fencedCode: true })
    view.destroy()
  })

  test('模型：收敛档恰为撤销/重做＋剪贴板四项；无三子菜单、无复制为 Markdown/HTML', () => {
    const items = buildContextMenu(
      { tier: 'generic', fencedCode: true },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    expect(labelsOf(items)).toEqual(['撤销', '重做', '---', '剪切', '复制', '粘贴', '全选'])
    const ids = items.map((item) => (item.kind === 'item' ? item.id : '---'))
    expect(ids).toEqual(['undo', 'redo', '---', 'cut', 'copy', 'paste', 'selectAll'])
    expect(findMenuItem(items, 'copyAsMarkdown')).toBeNull()
    expect(findMenuItem(items, 'copyAsHtml')).toBeNull()
    expect(findMenuItem(items, 'format.bold')).toBeNull()
    expect(findMenuItem(items, 'block.heading1')).toBeNull()
    expect(findMenuItem(items, 'insert.table')).toBeNull()
  })

  test('执行：收敛档全选真跑（doc 级 builtin，选区覆盖全文档）', () => {
    const view = makeView(CODE_DOC)
    view.dispatch({ selection: { anchor: CODE_A + 2 } })
    const executed = executeMenuItem(
      view,
      { kind: 'item', id: 'selectAll', label: '全选', builtin: 'selectAll' },
      stubHost(),
      { tier: 'generic', fencedCode: true },
    )
    expect(executed).toBe(true)
    expect(view.state.selection.main.from).toBe(0)
    expect(view.state.selection.main.to).toBe(CODE_DOC.length)
    view.destroy()
  })

  test('接线：右键围栏内（真事件链）→ popupMenu 收到收敛档', () => {
    const host = stubHost()
    const view = makeView(CODE_DOC, [contextMenuExtension({ host })])
    vi.spyOn(view, 'posAtCoords').mockReturnValue(CODE_A + 2)
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'target', { value: view.contentDOM })
    view.contentDOM.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(host.popupMenu).toHaveBeenCalledTimes(1)
    const items = host.popupMenu.mock.calls[0][0] as readonly MenuSpec[]
    expect(labelsOf(items)).toEqual(['撤销', '重做', '---', '剪切', '复制', '粘贴', '全选'])
    view.destroy()
  })
})

describe('R7-6 2.1.1：正文档「格式 → 字体」子菜单（选区字体）', () => {
  const FONT_DOC = '第一段普通文本'

  test('generic 档「格式」末尾挂「字体」子菜单；表格档不挂；字体项带 fontFamily / fontCustom', () => {
    const view = makeView(FONT_DOC)
    const items = buildContextMenu(
      { tier: 'generic' },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const format = items.find(
      (item): item is Extract<MenuSpec, { kind: 'submenu' }> =>
        item.kind === 'submenu' && item.label === '格式',
    )
    expect(format).toBeTruthy()
    const font = format!.items.find(
      (item): item is Extract<MenuSpec, { kind: 'submenu' }> =>
        item.kind === 'submenu' && item.label === '字体',
    )
    expect(font).toBeTruthy()
    const fontItems = font!.items.filter(
      (item): item is Extract<MenuItemSpec, { kind: 'item' }> => item.kind === 'item',
    )
    expect(fontItems.length).toBeGreaterThanOrEqual(8)
    expect(fontItems[0]).toMatchObject({ id: 'format.font.default', fontFamily: '', label: '默认（清除选中字体）' })
    expect(fontItems.some((item) => item.fontFamily === 'Microsoft YaHei' && item.label === '微软雅黑')).toBe(true)
    expect(fontItems.some((item) => item.fontFamily === 'PingFang SC' && item.label === '苹方')).toBe(true)
    expect(fontItems[fontItems.length - 1]).toMatchObject({ id: 'format.font.custom', label: '自定义…', fontCustom: true })

    // R7-6 2.1.2：表格档（未进格内编辑）与格内档同样挂「字体」——执行时进命中格编辑面再包字体。
    const tableItems = buildContextMenu(
      { tier: 'table', row: 0, col: 0, columns: 2, from: 0, to: 0 },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const tableFormat = tableItems.find(
      (item): item is Extract<MenuSpec, { kind: 'submenu' }> =>
        item.kind === 'submenu' && item.label === '格式',
    )
    expect(tableFormat).toBeTruthy()
    expect(
      tableFormat!.items.some((item) => item.kind === 'submenu' && item.label === '字体'),
    ).toBe(true)
    // 格内编辑档的格式子菜单同样挂「字体」。
    const cellItems = buildContextMenu(
      { tier: 'table', row: 0, col: 0, columns: 2, from: 0, to: 0, cellEditorOpen: true },
      { multiBlockSelection: false, runtime: 'electron' },
    )
    const cellFormat = cellItems.find(
      (item): item is Extract<MenuSpec, { kind: 'submenu' }> =>
        item.kind === 'submenu' && item.label === '格式',
    )
    expect(cellFormat).toBeTruthy()
    expect(
      cellFormat!.items.some((item) => item.kind === 'submenu' && item.label === '字体'),
    ).toBe(true)
    view.destroy()
  })

  test('executeMenuItem：fontFamily 项给选区包字体 span；换字体＝替换；默认＝清除', () => {
    const view = makeView(FONT_DOC)
    const host = stubHost()
    view.dispatch({ selection: { anchor: 0, head: 3 } })
    const picked = {
      kind: 'item' as const,
      id: 'format.font.yahei',
      label: '微软雅黑',
      fontFamily: 'Microsoft YaHei',
    }
    expect(executeMenuItem(view, picked, host)).toBe(true)
    expect(view.state.doc.toString()).toBe(
      `<span style="font-family: 'Microsoft YaHei'">第一段</span>普通文本`,
    )
    // 换字体：替换而不是叠两层。
    expect(
      executeMenuItem(view, { kind: 'item', id: 'format.font.simsun', label: '宋体', fontFamily: 'SimSun' }, host),
    ).toBe(true)
    expect(view.state.doc.toString()).toBe(`<span style="font-family: 'SimSun'">第一段</span>普通文本`)
    // 默认：清除选区字体 span（选区已映射到新 doc 的「第一段」上）。
    expect(
      executeMenuItem(
        view,
        { kind: 'item', id: 'format.font.default', label: '默认（清除选中字体）', fontFamily: '' },
        host,
      ),
    ).toBe(true)
    expect(view.state.doc.toString()).toBe('第一段普通文本')
    // 收尾：无关菜单项不受影响。
    expect(executeMenuItem(view, { kind: 'item', id: 'nope', label: 'nope' }, host)).toBe(false)
    view.destroy()
  })

  test('「自定义…」：host.promptFontFamily 返回字族名 → 包 span；取消 null → 不动', async () => {
    const promptFontFamily = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce('思源宋体')
      .mockResolvedValueOnce(null)
    const host = { ...stubHost(), promptFontFamily }
    const view = makeView(FONT_DOC, [contextMenuExtension({ host })])
    // 弹出一次右键 → 点「格式 → 字体 → 自定义…」路径：直接调 executeMenuItem 不覆盖 custom（
    // custom 在 contextMenuExtension 的 then 分支里走 promptFontFamily）。用真事件链验。
    vi.spyOn(view, 'posAtCoords').mockReturnValue(1)
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 })
    Object.defineProperty(event, 'target', { value: view.contentDOM })
    view.dispatch({ selection: { anchor: 0, head: 3 } })
    ;(host.popupMenu as unknown as ReturnType<typeof vi.fn>).mockResolvedValue('format.font.custom')
    view.contentDOM.dispatchEvent(event)
    await vi.waitFor(() => {
      expect(promptFontFamily).toHaveBeenCalledTimes(1)
    })
    await vi.waitFor(() => {
      expect(view.state.doc.toString()).toBe(`<span style="font-family: '思源宋体'">第一段</span>普通文本`)
    })
    // 第二次取消 → 不改字符（doc 保持原样）。
    const before = view.state.doc.toString()
    view.dispatch({ selection: { anchor: 0, head: 3 } })
    ;(host.popupMenu as unknown as ReturnType<typeof vi.fn>).mockResolvedValue('format.font.custom')
    view.contentDOM.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 }),
    )
    await vi.waitFor(() => {
      expect(promptFontFamily).toHaveBeenCalledTimes(2)
    })
    expect(view.state.doc.toString()).toBe(before)
    view.destroy()
  })
})
