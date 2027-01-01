/**
 * M1-1 右键菜单基础档：命中判定 / 菜单模型 / 动作执行器 / contextmenu 接线。
 *
 * 分层（票面约定）：
 * - 判定 `resolveMenuTargetAt`：注入 pos + DOM 命中，纯可测；事件壳 `resolveMenuTarget`
 *   只做 event → (pos, dom) 的薄转换。
 * - 模型 `buildContextMenu`：纯函数，产 `MenuSpec`（单源类型，Host 只做 Electron 转换）。
 * - 执行 `executeMenuItem`：R 项复用 `commandByName`（DEFAULT_COMMANDS），N 项薄实现；
 *   需要 hit 上下文的动作（链接/图片档）由接线层闭包传入。
 * - 接线 `contextMenuExtension`：IME guard → runtime guard → preventDefault → 弹菜单；
 *   菜单是一次性模型，全部状态留在渲染层闭包，主进程零状态（Esc/失焦返 null）。
 *
 * 边界：本文件绝不 import @md-studio/export 包（boundaries 判红）；「复制为 HTML」只回调
 * MenuHost.copyAsHtml(from, to)，编排归 apps/desktop 层。
 */
import type { Extension, Text } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { isolateHistory, redo, selectAll, undo } from '@codemirror/commands'
import type { BlockInfo } from '@md-studio/markdown-core'
import { locateTableCell, parseTableSource, performTableSurgery } from '@md-studio/markdown-core'
import type { TableSurgery } from '@md-studio/markdown-core'
import { applyFontFamily, commandByName, commandRegistry, type KeyOverrides } from './commands'
import {
  CELL_INLINE_COMMANDS,
  applyFontFamilyToCell,
  applyInlineFormatToCell,
  isCellInlineCommand,
} from './inline-format'
import { activeCellEditor, activeCellEditorWithSelection, enterTableCellEdit, focusTableCellEditor } from './table-edit'
import { parseDocument, type SyntaxTree } from './scan'

/** 菜单运行时：electron 走原生 Menu.popup；tauri 走渲染层自绘菜单（R7-1，A 方案）；browser 保留浏览器原生菜单。 */
export type MenuRuntime = 'electron' | 'browser' | 'tauri'

/**
 * 右键命中的档位。单档不并档；`from`/`to` 是该链接/图片/表格的源码区间，
 * 源码侧找不到节点时为 `null`（此时「移除链接」置灰）。
 * `removable: false` 表示命中的是裸 URL（无 `[label](dest)` 结构可剥）。
 * 表格档（M1-2）：`row`/`col` 是源码侧行列真值（分隔行是 row 1，cell 真值出自
 * markdown-core 的切分器，不数 lezer/DOM 节点）；`columns` 是表头列宽，
 * 「删除列」在单列表格置灰；`from`/`to` 是表格块源码区间，手术一次 dispatch 的替换范围。
 */
export type MenuHit =
  | {
      tier: 'generic'
      /**
       * #W343：pos 落在围栏代码块内（含两道围栏行与块内空行）时为 true。仅 true 时
       * 展开键、缺省形状不变（#W341 cellEditorSelection 先例）——测试桥对 MenuHit
       * 的单向可赋值钉不破。buildContextMenu 据此收敛菜单。
       */
      fencedCode?: boolean
    }
  | {
      tier: 'link'
      url: string
      from: number | null
      to: number | null
      removable?: boolean
    }
  | {
      tier: 'image'
      url: string
      from: number | null
      to: number | null
      removable?: boolean
    }
  | {
      tier: 'table'
      row: number
      col: number
      columns: number
      from: number
      to: number
      /**
       * #W341-B：格编辑面存在非空选区（判定源＝table-edit 的
       * activeCellEditorWithSelection，模型与执行面同判）。仅在 true 时带上该键，
       * 缺省不带——旧断言对 hit 做 toEqual 精确比对，缺省形状不得变。
       */
      cellEditorSelection?: boolean
      /**
       * m1-308：格编辑面开着（有无选区都算）。仅 true 时带上（旧断言 toEqual
       * 精确比对，缺省形状不变）。据此把菜单切成格内档：12 条行内命令可用，
       * 块级/图片/表格手术等格内容不下的项置灰。
       */
      cellEditorOpen?: boolean
    }

/** DOM 侧命中：事件壳从 `event.target` 提取，供判定层做 AST 之外的兜底。 */
export interface DomMenuHit {
  kind: 'link' | 'image' | 'cell'
  /** cell 恒无 url；图片壳有时拿不到源码 url（Widgets 协作点，票面注明）。 */
  url?: string | null
  /**
   * cell 命中的 `<td>`/`<th>` 元素（M1-2）：widget 态点击落在块 widget 里，
   * pos 坐标只指到表格块开头，行列必须从 DOM 结构（thead/tbody 序 + 行内序）
   * 映射回源码；事件壳从 `domMenuHitOf` 带出。仅 kind 不带元素时判定层按 pos 定位。
   */
  cell?: Element | null
}

/** N 项（builtin）动作名：R 项走 `MenuItemSpec.command`。 */
export type MenuBuiltin =
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'selectAll'
  | 'copyAsMarkdown'
  | 'copyAsHtml'
  | 'openLink'
  | 'copyLinkAddress'
  | 'removeLink'
  | 'openImage'
  | 'copyImagePath'
  | 'copyImage'
  | 'showImageInFolder'
  | 'tableInsertRowAbove'
  | 'tableInsertRowBelow'
  | 'tableInsertColumnLeft'
  | 'tableInsertColumnRight'
  | 'tableDeleteRow'
  | 'tableDeleteColumn'
  | 'tableAlignLeft'
  | 'tableAlignCenter'
  | 'tableAlignRight'
  | 'tableDelete'

export interface MenuItemSpec {
  kind: 'item'
  /** 一次性模型的找回键：popupMenu 返回 id 后在闭包里查回此项。 */
  id: string
  label: string
  /** R 项：DEFAULT_COMMANDS 里的命令名，执行走 `commandByName`。 */
  command?: string
  /** N 项：编辑器内建动作，执行走 `runBuiltin`。 */
  builtin?: MenuBuiltin
  /** Electron accelerator 串（如 `Ctrl+B`），键盘路径对照的模型侧依据。 */
  shortcut?: string
  disabled?: boolean
  /**
   * R7-6 2.1.1：选区字体项——非 undefined 时执行器给选区包/换该字体的行内 span
   * （空串＝清除选区字体 span）。只在正文档「格式 → 字体」子菜单出现。
   */
  fontFamily?: string
  /** R7-6 2.1.1：菜单「自定义…」项——执行时向宿主问一个字族名（`host.promptFontFamily`）。 */
  fontCustom?: boolean
}

export interface MenuSeparatorSpec {
  kind: 'separator'
}

export interface MenuSubmenuSpec {
  kind: 'submenu'
  id: string
  label: string
  /** R7-6 2.1.1：子菜单可再含子菜单（右键「格式 → 字体」；ContextMenu 已支持逐级展开）。 */
  items: (MenuItemSpec | MenuSeparatorSpec | MenuSubmenuSpec)[]
}

export type MenuSpec = MenuItemSpec | MenuSeparatorSpec | MenuSubmenuSpec

/**
 * editor-core 对宿主的最小依赖（本包窄接口）。app 层把它适配到 RendererHost；
 * 四个图片/系统动作在 Host 侧接 RendererHost 新方法前用 `?` 表达「可缺」。
 */
export interface MenuHost {
  runtime: MenuRuntime
  popupMenu(
    items: readonly MenuSpec[],
    position?: { readonly x: number; readonly y: number },
  ): Promise<string | null>
  openExternal(url: string): Promise<void> | void
  copyText(text: string): Promise<void> | void
  openPath?(path: string): Promise<void> | void
  showItemInFolder?(path: string): Promise<void> | void
  copyImageToClipboard?(path: string): Promise<void> | void
  /**
   * 图片源码地址 → 宿主文件系统路径（M1-53，唯一新增 seam）。
   * app 层接 `resolveImageSrc(x, docPath())` 每次现取；未接（浏览器/旧宿主）时
   * 执行器原值透传，不静默造路径。「未保存文档」降级＝解析器对 null 基准返回原值。
   */
  resolveImagePath?(src: string): string
  copyAsHtml?(from: number, to: number): Promise<void> | void
  /**
   * R7-6 2.1.1：右键「格式 → 字体 → 自定义…」的输入通道——宿主弹输入框，返回字族名；
   * 取消/空串返回 null（不落笔）。未接（旧宿主/单测替身）时该菜单项静默不动。
   */
  promptFontFamily?(): Promise<string | null>
}

export interface MenuContext {
  multiBlockSelection: boolean
  runtime: MenuRuntime
  /** 设置页键位 override 穿线；未接前菜单显示默认键位。 */
  keyOverrides?: KeyOverrides
}

// ---------------------------------------------------------------------------
// 判定：AST 优先，DOM 兜底
// ---------------------------------------------------------------------------

interface SyntaxHit {
  name: string
  from: number
  to: number
}

/** pos 处向上爬：Image/Link 最内层优先；只命中 URL（裸链接）时记下来兜底。 */
function syntaxHitAt(tree: SyntaxTree, pos: number): SyntaxHit | null {
  type Node = ReturnType<SyntaxTree['resolveInner']>
  let node: Node | null = tree.resolveInner(pos, -1)
  let url: Node | null = null
  while (node) {
    if (node.name === 'Image' || node.name === 'Link') {
      return { name: node.name, from: node.from, to: node.to }
    }
    if (node.name === 'URL' && !url) url = node
    node = node.parent
  }
  return url ? { name: 'URL', from: url.from, to: url.to } : null
}

/** 从链接/图片节点原文提取目的地；`<dest>` 取尖括号内，否则剥掉 title 段。 */
function urlFromNode(doc: string, hit: SyntaxHit): string | null {
  const text = doc.slice(hit.from, hit.to)
  if (hit.name === 'URL') return text
  const match = /^!?\[([\s\S]*)\]\s*\(([\s\S]*)\)$/.exec(text)
  if (!match) return null
  const dest = match[2].trim()
  const angle = /^<([\s\S]*)>$/.exec(dest)
  if (angle) return angle[1]
  const space = /\s/.exec(dest)
  return space ? dest.slice(0, space.index) : dest
}

/** 覆盖 pos 的块里区间最小者（容器优先叶子）。 */
function smallestBlockAt(blocks: readonly BlockInfo[], pos: number): BlockInfo | null {
  let best: BlockInfo | null = null
  for (const block of blocks) {
    if (pos >= block.from && pos <= block.to) {
      if (!best || block.to - block.from < best.to - best.from) best = block
    }
  }
  return best
}

/**
 * 覆盖 pos 的表格块（区间最小者）；不在任何表格里返回 null。
 * M1-27 导出：mouse-selection.ts（facet 映射面）共用这一份块定位口径，不许再写一份。
 */
export function tableBlockAt(blocks: readonly BlockInfo[], pos: number): BlockInfo | null {
  let best: BlockInfo | null = null
  for (const block of blocks) {
    if (block.kind === 'table' && pos >= block.from && pos <= block.to) {
      if (!best || block.to - block.from < best.to - best.from) best = block
    }
  }
  return best
}

/**
 * 覆盖 pos 的围栏代码块（区间最小者）；不在任何围栏里返回 null。
 * #W343：判定单源＝markdown-core 块模型 attrs.fenced（parse.ts isFenced：```/~~~
 * 加 0-3 空格缩进；缩进代码块 fenced=false，不算围栏，不收敛菜单）。
 */
function fencedCodeBlockAt(blocks: readonly BlockInfo[], pos: number): BlockInfo | null {
  let best: BlockInfo | null = null
  for (const block of blocks) {
    if (block.kind === 'code' && block.attrs.fenced && pos >= block.from && pos <= block.to) {
      if (!best || block.to - block.from < best.to - best.from) best = block
    }
  }
  return best
}

// ---------------------------------------------------------------------------
// 表格 cell 命中（M1-2）
// ---------------------------------------------------------------------------

/**
 * widget 态的 DOM → 源码行列映射。渲染层一行源码 = 一个 `<tr>`：thead 唯一 tr 是
 * 源码 row 0（表头），tbody 第 i 个 tr 是源码 row i+2（row 1 是分隔行，不渲染）。
 * 列取 tr 内 cell 序；ragged 短行被渲染层补空 `<td>`，超出源码 cell 数时夹到末列
 * （列真值出自切分器，不数 DOM——票面陷阱②）。
 * 行列都落进切分器给出的结构才返回档位；对不上（外来源码改掉、结构非法）返回 null
 * 回落 generic，不猜。
 */
function tableHitFromCell(
  doc: string,
  blocks: readonly BlockInfo[],
  at: number,
  cell: Element,
): MenuHit | null {
  const tr = cell.closest('tr')
  const row = tr?.parentElement
  const index = row ? Array.prototype.indexOf.call(row.children, tr) : -1
  let sourceRow = -1
  if (row?.tagName === 'THEAD') sourceRow = 0
  else if (row?.tagName === 'TBODY' && index >= 0) sourceRow = index + 2
  if (sourceRow < 0 || !tr?.closest('table.md-table__grid')) return null
  const block = tableBlockAt(blocks, at)
  if (!block) return null
  const source = doc.slice(block.from, block.to)
  const parsed = parseTableSource(source)
  if (!parsed || sourceRow >= parsed.rows.length) return null
  const cells = Array.from(tr.children).filter(
    (el) => el.tagName === 'TD' || el.tagName === 'TH',
  )
  const col = cells.indexOf(cell)
  const sourceCells = parsed.rows[sourceRow]!.cells
  if (col < 0 || sourceCells.length === 0) return null
  return {
    tier: 'table',
    row: sourceRow,
    col: Math.min(col, sourceCells.length - 1),
    columns: parsed.columns,
    from: block.from,
    to: block.to,
  }
}

/**
 * 表格 cell 命中总入口：widget 态带 cell 元素走 DOM 映射（pos 只指到块 widget
 * 开头，映射不了行列）；源码态（活动表格，无 td/th）按 pos 在块内定位——
 * 行首/管道归左 cell 的口径与 `locateTableCell` 一致。两路都不成立 → null（generic）。
 */
function tableHitAt(
  doc: string,
  blocks: readonly BlockInfo[],
  at: number,
  cell: Element | null | undefined,
): MenuHit | null {
  if (cell) return tableHitFromCell(doc, blocks, at, cell)
  const block = tableBlockAt(blocks, at)
  if (!block) return null
  const source = doc.slice(block.from, block.to)
  const hit = locateTableCell(source, at - block.from)
  if (!hit) return null
  const parsed = parseTableSource(source)
  if (!parsed) return null
  return { tier: 'table', row: hit.row, col: hit.col, columns: parsed.columns, from: block.from, to: block.to }
}

interface FoundNode {
  name: string
  from: number
  to: number
  url: string | null
}

/** 非活动块：DOM 报了链接/图片，但 AST 判定没接住——在 pos 所在块内按 url 找回源码区间。 */
function findNodeInBlock(
  tree: SyntaxTree,
  doc: string,
  block: BlockInfo,
  kind: 'link' | 'image',
  url: string | null,
): FoundNode | null {
  let first: FoundNode | null = null
  let matched: FoundNode | null = null
  tree.iterate({
    from: block.from,
    to: block.to,
    enter: (node) => {
      if (matched) return false
      const isWanted =
        kind === 'image' ? node.name === 'Image' : node.name === 'Link' || node.name === 'URL'
      if (!isWanted) return
      const nodeUrl = urlFromNode(doc, { name: node.name, from: node.from, to: node.to })
      const found = { name: node.name, from: node.from, to: node.to, url: nodeUrl }
      if (!first) first = found
      if (url != null && nodeUrl === url) matched = found
    },
  })
  return matched ?? first
}

/**
 * 三步命中（优先级 链接 > 图片 > 表格 cell > 通用）：
 * ① AST：pos 处的 Image/Link/URL 祖先；② DOM 兜底：非活动块在块内按 url 找回；
 * ③ 表格 cell（M1-2）：widget 态 DOM 映射、源码态 pos 定位，两路都拿不到回落
 * generic（M1-1 纪律不变：无 cell 命中不出表格档）。
 */
export function resolveMenuTargetAt(view: EditorView, pos: number, dom: DomMenuHit | null): MenuHit {
  const doc = view.state.doc.toString()
  const { tree, blocks } = parseDocument(doc)
  const at = Math.max(0, Math.min(pos, doc.length))
  // #W343：围栏代码块内一律收敛菜单——围栏内容两种解析器（Lezer/remark）都不产出
  // 行内结构，格式/段落/插入进不了代码块。置于三步命中之前是防御性收口：围栏内
  // 即使出现链接样文本也不翻案。
  if (fencedCodeBlockAt(blocks, at)) return { tier: 'generic', fencedCode: true }
  const hit = syntaxHitAt(tree, at)
  if (hit) {
    const url = urlFromNode(doc, hit) ?? dom?.url ?? ''
    if (hit.name === 'Image') return { tier: 'image', url, from: hit.from, to: hit.to }
    return { tier: 'link', url, from: hit.from, to: hit.to, removable: hit.name === 'Link' }
  }
  if (dom && dom.kind !== 'cell') {
    const block = smallestBlockAt(blocks, at)
    const found = block ? findNodeInBlock(tree, doc, block, dom.kind, dom.url ?? null) : null
    if (found) {
      return {
        tier: dom.kind,
        url: found.url ?? dom.url ?? '',
        from: found.from,
        to: found.to,
        removable: found.name !== 'URL',
      }
    }
    return { tier: dom.kind, url: dom.url ?? '', from: null, to: null }
  }
  const cellHit = tableHitAt(doc, blocks, at, dom?.kind === 'cell' ? dom.cell : null)
  if (cellHit) {
    // #W341-B：格编辑面有非空选区 → 带标记（仅 true 时展开键，缺省形状不变）。
    // 先 narrowing 到表格档再展开：union 整体展开会给非表格档带上不存在的键。
    if (cellHit.tier !== 'table') return cellHit
    const open = activeCellEditor(view)
    if (!open) return cellHit
    return {
      ...cellHit,
      cellEditorOpen: true,
      ...(open.selectionStart !== open.selectionEnd ? { cellEditorSelection: true } : {}),
    }
  }
  return { tier: 'generic' }
}

/**
 * DOM 命中优先序：图片元素 → 图片壳 → 链接锚（data-href 是源码 url 口径）→ 表格 cell。
 * 链接锚两形状：widgets 渲染的 `a.md-link`（inline.ts:45）与渲染态 mark 装饰的
 * `span.cm-md-link[data-href]`（decorations.ts:1007/1013/1025/1039，data-href＋title
 * 双写，M1-54 补认——此前只认 `a`，未激活行第一击右键落 generic）。title 是
 * data-href 缺失时的兜底（装饰两处同值）。cell 只认本产品渲染层
 * （`table.md-table__grid`）：html widget 的外来 `<td>`（消毒器放行 table 标签）
 * 不是 markdown 表格源码，不进 cell 档、照旧回落 generic。
 */
export function domMenuHitOf(el: Element | null): DomMenuHit | null {
  if (!el) return null
  const img = el.closest('img.md-image')
  if (img) return { kind: 'image', url: img.getAttribute('src') }
  const shell = el.closest('.md-image--unresolved, a.md-image-src')
  if (shell) return { kind: 'image', url: shell.getAttribute('data-src') ?? shell.getAttribute('href') }
  const anchor = el.closest('a[data-href], a[href]')
  if (anchor) {
    return { kind: 'link', url: anchor.getAttribute('data-href') ?? anchor.getAttribute('href') }
  }
  const mark = el.closest('.cm-md-link[data-href], .cm-md-link[title]')
  if (mark) {
    return { kind: 'link', url: mark.getAttribute('data-href') ?? mark.getAttribute('title') }
  }
  const cell = el.closest('td, th')
  if (cell && cell.closest('table.md-table__grid')) {
    return { kind: 'cell', url: null, cell }
  }
  return null
}

/** 事件壳：event → (DOM 命中, pos)，判定走 `resolveMenuTargetAt`。 */
export function resolveMenuTarget(view: EditorView, event: MouseEvent): MenuHit {
  const dom = domMenuHitOf(event.target instanceof Element ? event.target : null)
  const coords = view.posAtCoords({ x: event.clientX, y: event.clientY })
  const pos = coords ?? view.state.selection.main.head
  return resolveMenuTargetAt(view, pos, dom)
}

// ---------------------------------------------------------------------------
// 模型：buildContextMenu（纯函数）
// ---------------------------------------------------------------------------

/** `'Ctrl-b'` → `'Ctrl+B'`（Electron accelerator 口径；单字符段大写，其余原样）。 */
function shortcutOf(key: string): string {
  return key
    .split('-')
    .map((part) => (part.length === 1 ? part.toUpperCase() : part))
    .join('+')
}

function commandItem(name: string, overrides: KeyOverrides): MenuItemSpec | null {
  const command = commandByName(name)
  if (!command) return null
  // m1-295：accelerator 按**当前平台**取列（`keyFor` 已含两列解析）。mac 上任务列表
  // 的 mac 列是 null（官方表无据）⇒ 不显示 accelerator，绝不回落 win 列的 `Ctrl+Shift+x`。
  const key = commandRegistry(overrides).keyFor(name)
  return {
    kind: 'item',
    id: name,
    label: command.label,
    command: name,
    // 无默认键的命令不显示 accelerator（键盘路径 = 菜单内方向键+Enter）。
    shortcut: key == null ? undefined : shortcutOf(key),
  }
}

function builtinItem(id: MenuBuiltin, label: string, shortcut?: string): MenuItemSpec {
  return { kind: 'item', id, label, builtin: id, shortcut }
}

/**
 * 文字档剪贴板组。m1-288：「粘贴为纯文本」紧贴「粘贴」——标签与 accelerator 都从命令表
 * 现取（`commandItem`），键位只有 `DEFAULT_COMMANDS` 一份真值。
 */
function clipboardItems(overrides: KeyOverrides): MenuSpec[] {
  const pastePlain = commandItem('edit.pastePlainText', overrides)
  return [
    builtinItem('cut', '剪切', 'Ctrl+X'),
    builtinItem('copy', '复制', 'Ctrl+C'),
    builtinItem('paste', '粘贴', 'Ctrl+V'),
    ...(pastePlain ? [pastePlain] : []),
    builtinItem('selectAll', '全选', 'Ctrl+A'),
    { kind: 'separator' },
    builtinItem('copyAsMarkdown', '复制为 Markdown'),
    builtinItem('copyAsHtml', '复制为 HTML'),
  ]
}

/** R7-6 2.1.1：选区字体的预设表（Windows/macOS 字体栈里各取常用中文/西文；「自定义…」另走输入框）。 */
const FONT_FAMILY_PRESETS: readonly { readonly id: string; readonly label: string; readonly family: string }[] = [
  { id: 'yahei', label: '微软雅黑', family: 'Microsoft YaHei' },
  { id: 'simsun', label: '宋体', family: 'SimSun' },
  { id: 'simhei', label: '黑体', family: 'SimHei' },
  { id: 'kaiti', label: '楷体', family: 'KaiTi' },
  { id: 'dengxian', label: '等线', family: 'DengXian' },
  { id: 'pingfang', label: '苹方', family: 'PingFang SC' },
  { id: 'songti', label: '宋体-简', family: 'Songti SC' },
  { id: 'heiti', label: '黑体-简', family: 'Heiti SC' },
]

function fontMenu(): MenuSubmenuSpec {
  return {
    kind: 'submenu',
    id: 'format.font',
    label: '字体',
    items: [
      { kind: 'item', id: 'format.font.default', label: '默认（清除选中字体）', fontFamily: '' },
      ...FONT_FAMILY_PRESETS.map((preset) => ({
        kind: 'item' as const,
        id: `format.font.${preset.id}`,
        label: preset.label,
        fontFamily: preset.family,
      })),
      { kind: 'item', id: 'format.font.custom', label: '自定义…', fontCustom: true },
    ],
  }
}

function formatMenu(overrides: KeyOverrides, allowFont = true): MenuSubmenuSpec {
  // R7-1 修（2.0.3 F-1）：右键「格式」子菜单对齐命令栏格式面板 11 条（旧 TS 只有 6 条：
  // 缺下划线/上标/下标/选中当前格式文本/注释）——「功能要对齐 TS 版本，包括格式菜单中的所有功能」。
  // R7-6 2.1.1：正文档再挂「字体」子菜单（选区字体；表格档不挂——渲染态表格是 widget，
  // 选区落不到源码格文本，格内字体由格编辑面自己处理）。
  const items: (MenuItemSpec | MenuSeparatorSpec | MenuSubmenuSpec)[] = [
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
  ].flatMap((name) => {
    const item = commandItem(name, overrides)
    return item ? [item] : []
  })
  if (allowFont) items.push(fontMenu())
  return { kind: 'submenu', id: 'format', label: '格式', items }
}

function paragraphMenu(overrides: KeyOverrides): MenuSubmenuSpec {
  const names = [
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
  ]
  const items = names.flatMap((name) => {
    const item = commandItem(name, overrides)
    return item ? [item] : []
  })
  // 标题六连之后隔一条线再排块级项（正文在队首占一位，六连是第 1–6 个命令）。
  return { kind: 'submenu', id: 'paragraph', label: '段落', items: [...items.slice(0, 7), { kind: 'separator' }, ...items.slice(7)] }
}

function insertMenu(overrides: KeyOverrides): MenuSubmenuSpec {
  // #W342（Lead 票面）：插入子菜单九项（m1-278 起图片紧邻链接）。顺序＝表格/代码块/
  // 引用/链接/图片/分割线 ‖ 行内公式/公式块/Mermaid（票面建议序），块级与行内/图表
  // 两段之间隔一条线。超链接沿用 format.link 现有文案「链接」；代码块/引用与「段落」
  // 子菜单共享同一命令名（转换语义 vs 插入语义两条入口并存，键位 override 单源不漂移）。
  const names = [
    'insert.table',
    'block.codeBlock',
    'block.quote',
    'format.link',
    'insert.image',
    'insert.thematicBreak',
    'format.inlineMath',
    'insert.mathBlock',
    'insert.mermaid',
  ]
  const items = names.flatMap((name) => {
    const item = commandItem(name, overrides)
    return item ? [item] : []
  })
  return {
    kind: 'submenu',
    id: 'insert',
    label: '插入',
    items: [...items.slice(0, 6), { kind: 'separator' }, ...items.slice(6)],
  }
}

/**
 * 表格档九项（M1-2，票面范围逐项对应）：上/下插行、左/右插列、删行/删列、
 * 左/中/右对齐、删表格。文案 ued.md 未覆盖——已报 Lead 附建议分组，快照锁现状，
 * 裁定后随快照一起改。置灰规则：表头/分隔行删行、单列表格删列（手术层本就拒绝，
 * 模型侧先灰，免得点了没反应）。
 */
function tableMenu(hit: Extract<MenuHit, { tier: 'table' }>): MenuSpec[] {
  return [
    builtinItem('tableInsertRowAbove', '在上面插入行'),
    builtinItem('tableInsertRowBelow', '在下面插入行'),
    builtinItem('tableInsertColumnLeft', '在左侧插入列'),
    builtinItem('tableInsertColumnRight', '在右侧插入列'),
    { kind: 'separator' },
    { ...builtinItem('tableDeleteRow', '删除行'), disabled: hit.row < 2 },
    { ...builtinItem('tableDeleteColumn', '删除列'), disabled: hit.columns <= 1 },
    { kind: 'separator' },
    builtinItem('tableAlignLeft', '左对齐'),
    builtinItem('tableAlignCenter', '居中对齐'),
    builtinItem('tableAlignRight', '右对齐'),
    { kind: 'separator' },
    builtinItem('tableDelete', '删除表格'),
  ]
}

/**
 * m1-308：格内编辑面的菜单档。Chief 令（2026-12-09 北京 16:00 追问答复）：格内只对齐
 * 「行内一层」12 条命令；块级与格内容不下的项**置灰**（是置灰，不是点了没反应）。
 *
 * 判定与执行同源：可用项的名字一律从 `CELL_INLINE_COMMANDS` 取（与键位分发同一张清单），
 * 置灰项在这里只点名、不另写一份语义。剪贴板四项执行面已路由 textarea（#W341-B）。
 *
 * 「插入」组：格内容不下的项（图片撑破格宽、其余是块级）。
 */
const CELL_DISABLED_INSERT_COMMANDS = [
  'insert.image',
  'insert.table',
  'insert.thematicBreak',
  'insert.mathBlock',
  'insert.mermaid',
  'block.codeBlock',
  'block.quote',
] as const

/** 段落组 12 条块级命令（GFM 单元格只能装行内内容）。 */
const CELL_DISABLED_BLOCK_COMMANDS = [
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
] as const

/**
 * #W766：格内态下不可用、但**右键档里没有对应项**的命令（所以无项可灰）。
 *
 * `format.comment`（注释）只在渲染层命令栏「格式」组末位出现（该组 11 项之一）；格内右键
 * 「格式」子菜单由 `CELL_INLINE_COMMANDS` 过滤而来，本来就没有它，故右键侧无灰可置。
 * 但命令栏面板会把它列出来——若不并进唯一来源，它在格内态就是「亮着、点了被守卫吃掉」，
 * 正是「点了没反应」。放进这里，面板按同一份集合置灰。
 */
const CELL_MODE_DISABLED_ONLY_IN_COMMAND_BAR = ['format.comment'] as const

/**
 * #W764／#W766：格内编辑态下「哪些命令不可用」的唯一来源。
 *
 * 右键档（`cellParagraphMenu`／`cellInsertMenu` 逐条置灰）与渲染层命令栏「格式」面板
 * 共用本集合——面板直接 `CELL_MODE_DISABLED_COMMANDS.has(name)` 或
 * `isCellModeDisabledCommand(name)` 决定 disabled，**不许另抄一份名单**（两份必然漂移，
 * 漂移就是「右键灰、面板亮」这种前后不一致）。
 *
 * 三个来源互不重叠：段落 12 条块级、插入 7 条（与上组合并去重后 17 条）、命令栏独有 1 条
 * （`format.comment`），合并后 18 条。右键档实际置灰 = 前两组 = 本集合 − {format.comment}。
 *
 * 边界：只收命令（`command` 字段那类）。表格手术九项是 builtin（行列／对齐），格内合法，
 * 不在本集合；行内可用项一律以 `CELL_INLINE_COMMANDS` 为准，与本集合互斥。
 */
export const CELL_MODE_DISABLED_COMMANDS: ReadonlySet<string> = new Set<string>([
  ...CELL_DISABLED_BLOCK_COMMANDS,
  ...CELL_DISABLED_INSERT_COMMANDS,
  ...CELL_MODE_DISABLED_ONLY_IN_COMMAND_BAR,
])

/** #W764：判定函数形态（渲染层面板直接用，免去 `has` 的记忆负担）。 */
export function isCellModeDisabledCommand(name: string): boolean {
  return CELL_MODE_DISABLED_COMMANDS.has(name)
}

function cellFormatMenu(overrides: KeyOverrides): MenuSubmenuSpec {
  const names = CELL_INLINE_COMMANDS.filter(
    (name) => name !== 'format.link' && name !== 'format.inlineMath',
  )
  const items: (MenuItemSpec | MenuSeparatorSpec | MenuSubmenuSpec)[] = names.flatMap((name) => {
    const item = commandItem(name, overrides)
    return item ? [item] : []
  })
  // R7-6 2.1.1：格内档同样挂「字体」子菜单（选中文字 → 格式 → 字体 → 预设/自定义…），
  // 执行面走 textarea（`applyFontFamilyToCell`），与正文同口径。
  items.push(fontMenu())
  return { kind: 'submenu', id: 'format', label: '格式', items }
}

function cellParagraphMenu(overrides: KeyOverrides): MenuSubmenuSpec {
  return {
    kind: 'submenu',
    id: 'paragraph',
    label: '段落',
    items: CELL_DISABLED_BLOCK_COMMANDS.flatMap((name) => {
      const item = commandItem(name, overrides)
      return item ? [{ ...item, disabled: true }] : []
    }),
  }
}

function cellInsertMenu(overrides: KeyOverrides): MenuSubmenuSpec {
  const enabled = ['format.link', 'format.inlineMath'] as const
  const items: (MenuItemSpec | MenuSeparatorSpec)[] = enabled.flatMap((name) => {
    const item = commandItem(name, overrides)
    return item ? [item] : []
  })
  items.push({ kind: 'separator' })
  for (const name of CELL_DISABLED_INSERT_COMMANDS) {
    const item = commandItem(name, overrides)
    if (item) items.push({ ...item, disabled: true })
  }
  return { kind: 'submenu', id: 'insert', label: '插入', items }
}

/**
 * 格内档：撤销/重做 + 剪贴板四项 + 格式（行内 12 条可用）＋段落/插入（不对齐项置灰）
 * + 表格手术九项（行列与对齐是合法格内动作，Chief 的置灰清单里没有它们，照旧可用）。
 */
function cellMenu(hit: Extract<MenuHit, { tier: 'table' }>, overrides: KeyOverrides): MenuSpec[] {
  return [
    builtinItem('undo', '撤销', 'Ctrl+Z'),
    builtinItem('redo', '重做', 'Ctrl+Y'),
    { kind: 'separator' },
    ...textMenuItems(),
    { kind: 'separator' },
    cellFormatMenu(overrides),
    cellParagraphMenu(overrides),
    cellInsertMenu(overrides),
    { kind: 'separator' },
    ...tableMenu(hit),
  ]
}

/**
 * 文字档四项：剪切/复制/粘贴/全选。#W341-B 格编辑面与 #W343 围栏代码块收敛档共用；
 * 格编辑态的执行面由 clipboardThroughBrowser 按 activeCellEditor 分流到 textarea。
 */
function textMenuItems(): MenuSpec[] {
  // 只取四项 builtin：格编辑面的执行面是 textarea、围栏档是收敛档，「粘贴为纯文本」
  // 命令的落点是 CM view 选区，放进这两档会对错目标（故按 id 点名，不按位置切片）。
  return [
    builtinItem('cut', '剪切', 'Ctrl+X'),
    builtinItem('copy', '复制', 'Ctrl+C'),
    builtinItem('paste', '粘贴', 'Ctrl+V'),
    builtinItem('selectAll', '全选', 'Ctrl+A'),
  ]
}

/**
 * #W343：围栏代码块内收敛档。格式/段落/插入对围栏内文本无意义（加粗、标题、插表格
 * 都进不了代码块），按「选中什么就操作什么」只留撤销/重做＋剪贴板四项；复制为
 * Markdown/HTML 一并收掉（围栏内即源码纯文本，无转换语义）。顺序照 generic 档
 * 顶部（撤销/重做在前）；各项全是 doc 级 builtin，执行面零改动。
 */
function fencedCodeMenu(): MenuSpec[] {
  return [
    builtinItem('undo', '撤销', 'Ctrl+Z'),
    builtinItem('redo', '重做', 'Ctrl+Y'),
    { kind: 'separator' },
    ...textMenuItems(),
  ]
}

/**
 * 菜单模型。文案/分组/顺序 ued.md 未覆盖——已报 Lead 附建议分组，快照锁现状，
 * 裁定后随快照一起改。
 */
export function buildContextMenu(hit: MenuHit, ctx: MenuContext): MenuSpec[] {
  const overrides = ctx.keyOverrides ?? {}
  if (hit.tier === 'link') {
    return [
      builtinItem('openLink', '打开链接'),
      builtinItem('copyLinkAddress', '复制链接地址'),
      {
        ...builtinItem('removeLink', '移除链接'),
        disabled: ctx.multiBlockSelection || hit.from == null || hit.removable === false,
      },
      { kind: 'separator' },
      ...clipboardItems(overrides),
    ]
  }
  if (hit.tier === 'image') {
    const noUrl = hit.url.length === 0
    return [
      { ...builtinItem('openImage', '打开图片'), disabled: noUrl },
      { ...builtinItem('copyImagePath', '复制图片路径'), disabled: noUrl },
      {
        ...builtinItem('copyImage', '复制图片'),
        // 复制图片到剪贴板走 Electron 主进程；Tauri 的 host_menu_copy_image 仍 Err（R7-1 未接），
        // 浏览器无此通道 → 非 electron 先置灰（不假装成功）。
        disabled: noUrl || ctx.runtime !== 'electron',
      },
      { ...builtinItem('showImageInFolder', '在文件夹中显示'), disabled: noUrl },
      { kind: 'separator' },
      ...clipboardItems(overrides),
    ]
  }
  if (hit.tier === 'table') {
    // m1-308：格编辑面开着（有无选区都算）→ 格内档：12 条行内命令可用，块级与
    // 格内容不下的项置灰。执行面按 textarea 分流，绝不打到正文选区。
    if (hit.cellEditorOpen || hit.cellEditorSelection) return cellMenu(hit, overrides)
    // R7-1 修（2.0.3 F-1）：表格档（未进格内编辑态）原先只有表格手术 9 项；锋哥 2.0.2 真机
    // 右键表格内文字要用「格式→加粗/上标/下标/高亮」——表格档前挂通用「格式」子菜单（11 条，
    // 与正文右键同一模型），手术 9 项保留在后；格内编辑态仍走 cellMenu（12 条行内命令）。
    // R7-6 2.1.1：表格档也挂「字体」（右键进命中格编辑面再包字体）；格内档 cellFormatMenu 同挂。
    return [formatMenu(overrides, true), { kind: 'separator' }, ...tableMenu(hit)]
  }
  // #W343：围栏代码块内 → 收敛档，不走三子菜单全量（判定见 resolveMenuTargetAt）。
  if (hit.tier === 'generic' && hit.fencedCode) return fencedCodeMenu()
  return [
    builtinItem('undo', '撤销', 'Ctrl+Z'),
    builtinItem('redo', '重做', 'Ctrl+Y'),
    { kind: 'separator' },
    ...clipboardItems(overrides),
    { kind: 'separator' },
    formatMenu(overrides, true),
    paragraphMenu(overrides),
    insertMenu(overrides),
  ]
}

/** 在一次性模型里按 id 找回菜单项（子菜单递归）。 */
export function findMenuItem(items: readonly MenuSpec[], id: string): MenuItemSpec | null {
  for (const spec of items) {
    if (spec.kind === 'item' && spec.id === id) return spec
    if (spec.kind === 'submenu') {
      const found = findMenuItem(spec.items, id)
      if (found) return found
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// 执行
// ---------------------------------------------------------------------------

/** 剥链接/图片语法壳：`[label](dest)` / `![alt](dest)` → label / alt。 */
function removeLinkAt(view: EditorView, from: number, to: number): boolean {
  const text = view.state.doc.sliceString(from, to)
  const match = /^!?\[([\s\S]*)\]\([^)]*\)$/.exec(text)
  if (!match) return false
  const label = match[1]
  view.dispatch({
    changes: { from, to, insert: label },
    selection: { anchor: from + label.length },
    userEvent: 'delete',
  })
  return true
}

function clipboardThroughBrowser(
  view: EditorView,
  kind: 'cut' | 'copy' | 'paste',
  cell?: HTMLTextAreaElement,
): boolean {
  // #W341-B：格编辑面路径聚焦 textarea 本体（preventScroll：右键动作不得拽页面），
  // execCommand 的剪切/复制/粘贴作用于焦点元素的活动选区。
  if (cell) cell.focus({ preventScroll: true })
  else view.contentDOM.focus()
  return document.execCommand(kind)
}

/** pos 处（含 pos）起的行终止符长度：`\r\n` 记 2，`\n` 或孤立 `\r` 记 1，无记 0。 */
function breakLenAt(doc: Text, pos: number): number {
  if (doc.sliceString(pos, pos + 2) === '\r\n') return 2
  const ch = doc.sliceString(pos, pos + 1)
  return ch === '\n' || ch === '\r' ? 1 : 0
}

/** 恰在 pos 前收尾的行终止符长度（pos 为行首时才有值；pos 前不是换行记 0）。 */
function breakLenBefore(doc: Text, pos: number): number {
  if (pos === 0) return 0
  if (doc.sliceString(pos - 1, pos) === '\n') return pos >= 2 && doc.sliceString(pos - 2, pos - 1) === '\r' ? 2 : 1
  if (doc.sliceString(pos - 1, pos) === '\r') return doc.sliceString(pos, pos + 1) === '\n' ? 0 : 1
  return 0
}

/** 表格前紧邻一行是空行（整行空白）时返回该行起点，否则 null。只往回扫空白与终止符，不越过上一行的实际内容。 */
function blankLineBefore(doc: Text, pos: number): number | null {
  const brk = breakLenBefore(doc, pos)
  if (brk === 0) return null // pos 不在行首（表首行带缩进等）→ 前面是同行内容
  let at = pos - brk // 上一行内容区终点
  while (at > 0) {
    const ch = doc.sliceString(at - 1, at)
    if (ch === '\n' || ch === '\r') break // 又一道终止符 → 上一行确为空行
    if (!/\s/.test(ch)) return null // 上一行有实际内容
    at--
  }
  return at
}

/**
 * 删表的 doc 级移除区间（Lead 2026-11-14 裁定，QA 探针 ⑦）：
 * 删掉表格自身的行（含各行终止符），再吞掉紧邻的一行空行——优先表后空行；
 * 表格在文档末尾（后面没有真实行）则吞表前空行；表后紧跟正文行则不吞，
 * 绝不把两个段落粘在一起。裁定是文档级上下文（表前后空行只有编辑器看得见），
 * 故落本侧绝对坐标；markdown-core 的 swallowLeadingTerminator 保持块内语义。
 * 全程小窗口 sliceString 扫描：不整篇取串，也不依赖 lineAt 在 \r\n 断行内部的归属。
 * 「不吞」分支的产品链可达性（2026-11-14 remark/lezer 双探针实测一致）：
 * 纯正文行紧随会被 GFM 吸收进表格块（hit.to 含粘连行），该形状下不可达；
 * 可打断构造（ATX 标题、围栏代码）紧随时表格止于末行、后随行成独立块，
 * 本分支可达且正是裁定要的「不吞、两段不粘连」。作为纯逻辑防御保留，
 * 禁止按死代码清理（headerFooter 同款先例，Lead 2026-11-14）。
 */
function deleteTableDocRange(doc: Text, hitFrom: number, hitTo: number): { from: number; to: number } {
  const lastBrk = breakLenAt(doc, hitTo) // 表末行自己的终止符（hitTo 不含它）
  const afterTable = hitTo + lastBrk
  if (afterTable >= doc.length) {
    // 表在文档末尾：吞表前空行（若有）
    return { from: blankLineBefore(doc, hitFrom) ?? hitFrom, to: doc.length }
  }
  // 表后第一行：从 afterTable 扫描，看是空行还是正文行
  let at = afterTable
  let nextBreak = -1
  while (at < doc.length) {
    const ch = doc.sliceString(at, at + 1)
    if (ch === '\n' || ch === '\r') {
      nextBreak = at // 表后行整行空白 → 空行，终止符在 nextBreak
      break
    }
    if (!/\s/.test(ch)) break // 表后紧跟正文行
    at++
  }
  if (nextBreak < 0 && at >= doc.length) {
    // 表后到文末全是空白：按空行吞到文末
    return { from: hitFrom, to: doc.length }
  }
  if (nextBreak < 0) return { from: hitFrom, to: afterTable } // 不吞：表行连同末行终止符移除
  // 吞表后空行：空行连同它的终止符一起删
  return { from: hitFrom, to: Math.min(nextBreak + breakLenAt(doc, nextBreak), doc.length) }
}

/**
 * 表格手术执行（M1-2）：一次 dispatch 同时落「源码替换 + 光标回落」（票面验收——
 * 不许拆两笔）；`isolateHistory` 隔离撤销分组，连续插行/插列每刀一步撤销、
 * 且绝不与相邻的打字/删除并栈。手术层拒绝（删表头行、单列删列……）返回 false，
 * 置灰兜底在前，这里是不变式的最后一道闸。
 */
function runTableSurgery(view: EditorView, hit: MenuHit | undefined, op: TableSurgery): boolean {
  if (!hit || hit.tier !== 'table') return false
  const text = view.state.doc.sliceString(hit.from, hit.to)
  const out = performTableSurgery({ text, row: hit.row, col: hit.col }, op)
  if (!out) return false
  if (op.kind === 'deleteTable') {
    // Lead 2026-11-14 裁定（QA 探针 ⑦）：删表吞紧邻空行——优先表后、文末吞前、正文紧贴不吞。
    // 裁定是 doc 级上下文，落调用侧绝对坐标（markdown-core 只见块内切片）。
    const range = deleteTableDocRange(view.state.doc, hit.from, hit.to)
    view.dispatch({
      changes: { from: range.from, to: range.to, insert: '' },
      // 光标落被删区间起点：out.focus 相对块内切片（恒 0），吞前空行时 hit.from 在新文档里可能越界
      selection: { anchor: range.from },
      annotations: isolateHistory.of('full'),
      userEvent: 'delete',
    })
    return true
  }
  if (out.replace) {
    // 对齐改写走最小 dispatch（markdown-core TableSurgeryResult.replace 契约，insert 已显式给出）：
    // 只动分隔行一个 cell，表格内其它选区经 CM 事务映射原地跟随文本——
    // 「对齐不动光标」指不落到 focus 点，而非字面钉死偏移；幂等已在手术层拦截。
    view.dispatch({
      changes: {
        from: hit.from + out.replace.from,
        to: hit.from + out.replace.to,
        insert: out.replace.insert,
      },
      annotations: isolateHistory.of('full'),
      userEvent: 'input',
    })
    return true
  }
  if (out.text === text) return true // 无 replace 且文本未变：无操作（对齐幂等兜底）
  view.dispatch({
    changes: { from: hit.from, to: hit.to, insert: out.text },
    ...(out.focus == null ? {} : { selection: { anchor: hit.from + out.focus } }),
    annotations: isolateHistory.of('full'),
    userEvent: op.kind === 'insertRow' || op.kind === 'insertColumn' ? 'input' : 'delete',
  })
  return true
}

/** M1-53：图片动作交 host 前过宿主解析器；未接 resolver 原值透传（浏览器/旧宿主不破坏）。 */
function imagePathOf(host: MenuHost, src: string): string {
  return host.resolveImagePath ? host.resolveImagePath(src) : src
}

function runBuiltin(view: EditorView, builtin: MenuBuiltin, host: MenuHost, hit: MenuHit | undefined): boolean {
  switch (builtin) {
    case 'undo':
      return undo(view)
    case 'redo':
      return redo(view)
    case 'cut':
    case 'copy':
    case 'paste':
      // #W341-B：格编辑面有非空选区 → execCommand 打在 textarea（作用对象是格文本
      // 而非 doc）；否则照旧 contentDOM。
      return clipboardThroughBrowser(view, builtin, activeCellEditorWithSelection(view) ?? undefined)
    case 'selectAll': {
      const cell = activeCellEditorWithSelection(view)
      if (cell) {
        cell.focus({ preventScroll: true })
        cell.select()
        return true
      }
      return selectAll(view)
    }
    case 'copyAsMarkdown': {
      const range = view.state.selection.main
      if (range.empty) return false
      void host.copyText(view.state.doc.sliceString(range.from, range.to))
      return true
    }
    case 'copyAsHtml': {
      const range = view.state.selection.main
      if (range.empty || !host.copyAsHtml) return false
      void host.copyAsHtml(range.from, range.to)
      return true
    }
    case 'openLink':
      if (hit?.tier !== 'link' || hit.url.length === 0) return false
      void host.openExternal(hit.url)
      return true
    case 'copyLinkAddress':
      if (hit?.tier !== 'link' || hit.url.length === 0) return false
      void host.copyText(hit.url)
      return true
    case 'removeLink':
      if (!hit || hit.tier === 'generic' || hit.from == null || hit.to == null) return false
      return removeLinkAt(view, hit.from, hit.to)
    case 'openImage':
      if (hit?.tier !== 'image' || hit.url.length === 0 || !host.openPath) return false
      void host.openPath(imagePathOf(host, hit.url))
      return true
    case 'copyImagePath':
      if (hit?.tier !== 'image' || hit.url.length === 0) return false
      void host.copyText(imagePathOf(host, hit.url))
      return true
    case 'copyImage':
      if (hit?.tier !== 'image' || hit.url.length === 0 || !host.copyImageToClipboard) return false
      void host.copyImageToClipboard(imagePathOf(host, hit.url))
      return true
    case 'showImageInFolder':
      if (hit?.tier !== 'image' || hit.url.length === 0 || !host.showItemInFolder) return false
      void host.showItemInFolder(imagePathOf(host, hit.url))
      return true
    case 'tableInsertRowAbove':
      return runTableSurgery(view, hit, { kind: 'insertRow', where: 'above' })
    case 'tableInsertRowBelow':
      return runTableSurgery(view, hit, { kind: 'insertRow', where: 'below' })
    case 'tableInsertColumnLeft':
      return runTableSurgery(view, hit, { kind: 'insertColumn', where: 'left' })
    case 'tableInsertColumnRight':
      return runTableSurgery(view, hit, { kind: 'insertColumn', where: 'right' })
    case 'tableDeleteRow':
      return runTableSurgery(view, hit, { kind: 'deleteRow' })
    case 'tableDeleteColumn':
      return runTableSurgery(view, hit, { kind: 'deleteColumn' })
    case 'tableAlignLeft':
      return runTableSurgery(view, hit, { kind: 'align', align: 'left' })
    case 'tableAlignCenter':
      return runTableSurgery(view, hit, { kind: 'align', align: 'center' })
    case 'tableAlignRight':
      return runTableSurgery(view, hit, { kind: 'align', align: 'right' })
    case 'tableDelete':
      return runTableSurgery(view, hit, { kind: 'deleteTable' })
  }
}

/**
 * R7-6 2.1.1：表格档的字体落点——
 * - 格内编辑面活着：只改 textarea 选区（用户选中的字）；
 * - 渲染态表格（未进编辑）：进入命中格编辑面（整格选中）再包字体（表格档右键也有「字体」）。
 * 返回是否真的改了（无编辑面/无格 → false，不落笔）。
 */
function applyFontToTable(view: EditorView, family: string, hit: Extract<MenuHit, { tier: 'table' }>): boolean {
  let cell = activeCellEditor(view)
  if (cell === null) {
    // hit.row 是源码行（含分隔行），enterTableCellEdit 的 row 是渲染 tr 序（表头 0、体部从 1）。
    const renderedRow = hit.row === 0 ? 0 : hit.row - 1
    enterTableCellEdit(view, { from: hit.from, to: hit.to, row: renderedRow, col: hit.col })
    focusTableCellEditor(view)
    cell = activeCellEditor(view)
  }
  return cell ? applyFontFamilyToCell(cell, family) : false
}

/**
 * 执行一个菜单项。`hit` 是接线层闭包里的命中上下文——链接/图片档动作（打开、
 * 复制地址、剥壳……）从它取 url 与源码区间；R 项/N 项剪贴板不需要它。
 */
export function executeMenuItem(view: EditorView, item: MenuItemSpec, host: MenuHost, hit?: MenuHit): boolean {
  if (item.disabled) return false
  // R7-6 2.1.1：字体项——表格档走格内编辑面（选中格内文字/整格），其余走正文选区（不走命令表）。
  if (item.fontFamily !== undefined) {
    if (hit?.tier === 'table') return applyFontToTable(view, item.fontFamily, hit)
    const changed = applyFontFamily(view, item.fontFamily)
    if (changed) view.focus()
    return changed
  }
  if (item.command) {
    // R7-1 修（2.0.5 H-3）：只有右键命中表格档（格内档/表格档）时才把行内格式命令路由到
    // 格编辑面 textarea；命中正文（generic/link/image）时即使格编辑面还开着也走正文命令，
    // 否则「正文选中 → 右键 → 上标」会打到残留的格编辑面（显示 markdown 源码/改错格）。
    const inTableTier = hit?.tier === 'table'
    const cell = isCellInlineCommand(item.command) && inTableTier ? activeCellEditor(view) : null
    if (cell) return applyInlineFormatToCell(cell, item.command)
    // R7-1 修（2.0.4 G-2 + 2.0.5 H-2）：表格档（未进格内编辑）的格式命令——渲染态表格是
    // widget，CM6 doc 选区不在格文本上，直接跑命令会落空（Ctrl+B 在格内编辑面所以好用）。
    // 这里自动进入该格编辑态并作用到格内文字（与格内档同一执行面）；只对 table 档。
    // 注意 row 语义：`hit.row` 是源码行（含分隔行），`enterTableCellEdit` 的 row 是渲染
    // tr 序（表头 0、体部从 1 起、跳过分隔行）→ 源码行 0→0、其余 −1；不换算会打到下一行
    // 单元格（H-2「选中文字的下一行单元格文字」的根因）。
    if (inTableTier && isCellInlineCommand(item.command)) {
      const renderedRow = hit.row === 0 ? 0 : hit.row - 1
      enterTableCellEdit(view, { from: hit.from, to: hit.to, row: renderedRow, col: hit.col })
      focusTableCellEditor(view)
      const editor = activeCellEditor(view)
      if (editor) return applyInlineFormatToCell(editor, item.command)
    }
    return commandByName(item.command)?.run(view) ?? false
  }
  if (item.builtin) return runBuiltin(view, item.builtin, host, hit)
  return false
}

// ---------------------------------------------------------------------------
// 接线
// ---------------------------------------------------------------------------

/** 选区是否跨多个块（A7：跨块时复制/剪切取源码，单点动作置灰）。 */
export function isMultiBlockSelection(view: EditorView): boolean {
  const range = view.state.selection.main
  if (range.empty) return false
  const { blocks } = parseDocument(view.state.doc.toString())
  let count = 0
  for (const block of blocks) {
    if (block.from < range.to && block.to > range.from) {
      count += 1
      if (count > 1) return true
    }
  }
  return false
}

/**
 * contextmenu 接线：IME 组合中直接放行（不 preventDefault）；browser runtime 保留
 * 浏览器原生菜单；electron/tauri 阻止默认、建一次性模型、弹菜单（electron 原生 /
 * tauri 渲染层自绘），点击 id 后在闭包里执行（Esc/失焦返 null 则什么都不做）。
 */
export function contextMenuExtension({ host }: { host: MenuHost }): Extension {
  return EditorView.domEventHandlers({
    contextmenu(event, view) {
      if (view.composing) return false
      if (host.runtime === 'browser') return false
      const hit = resolveMenuTarget(view, event)
      event.preventDefault()
      const items = buildContextMenu(hit, {
        multiBlockSelection: isMultiBlockSelection(view),
        runtime: host.runtime,
      })
      void host.popupMenu(items, { x: event.clientX, y: event.clientY }).then((id) => {
        if (id == null) return
        const item = findMenuItem(items, id)
        if (!item) return
        // R7-6 2.1.1：「格式 → 字体 → 自定义…」——向宿主问字族名（输入框），回来再落笔。
        if (item.fontCustom === true) {
          const ask = host.promptFontFamily
          if (!ask) return
          void ask().then((family) => {
            if (family === null || family.trim() === '') return
            if (hit.tier === 'table') {
              applyFontToTable(view, family, hit)
              return
            }
            applyFontFamily(view, family)
            if (activeCellEditor(view) === null) view.focus()
          })
          return
        }
        executeMenuItem(view, item, host, hit)
        // R7-1 修（2.0.1 C-5）：自绘菜单点击后焦点在菜单按钮上，执行完把焦点交回编辑器
        // （格内编辑面开着时不抢 textarea 的焦点），否则 Ctrl+Z 不落到 CM6 的 undo。
        if (activeCellEditor(view) === null) view.focus()
      })
      return true
    },
  })
}
