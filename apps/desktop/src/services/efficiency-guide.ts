/**
 * 效率指南（M1-273）的**内容表唯一来源**——浮层只渲染这张表，不许另抄一份。
 *
 * 为什么键位不写在这张表里：键位真值唯一真相是 `packages/editor-core/src/commands.ts`
 * 的 `DEFAULT_COMMANDS`。表里若手抄一份 key，命令改键、表没跟着改，指南就会教人按一个
 * 按不出来的键（1.7.0 立票的直接起因就是一张人手抄的速查表有五处错）。所以表只存
 * 功能名与 Markdown 语法，快捷键列一律由 `commandByName(name).key` 现取：结构上不可能漂移。
 *
 * 同源门（三条断言，见 `efficiency-guide.test.ts`）另外钉住两件表自己的事：带键命令
 * 一条都不许漏（漏了指南残缺）、表里不许出现码里没有的 command name（表超前于码就该红）。
 */
import { FIND_KEYMAP, resolveKey } from '@md-studio/editor-core'

import { commandKeyLabel } from './command-keys'
import { COMMAND_MENU_GROUPS } from './command-groups'

/** 无默认键位的行在「快捷键」列的占位符（与命令表 `key` 缺省同义）。 */
export const GUIDE_NO_KEY = '—'

/** 「Markdown」列在没有对应写法的行上的占位符（面板动作不是语法，别硬编一个）。 */
export const GUIDE_NO_MARKDOWN = '—'

export interface GuideRow {
  /** 与 `commands.ts` 的 command name 同名，键位由它现取。 */
  readonly name: string
  /** 「功能」列。 */
  readonly feature: string
  /** 「Markdown」列：手打时该输入的写法。 */
  readonly markdown: string
}

/** 已解析出快捷键的行（浮层直接渲染这个）。 */
export interface ResolvedGuideRow extends GuideRow {
  readonly key: string
}

/**
 * 初值 21 行（14 条带键＋7 条无键），照 M1-273 票面立票时的命令表逐条录；随各票增行
 * 至今 31 行（24 条带键＋7 条无键）。
 * m1-275～m1-278 落新命令、m1-279 补六组键时，由各票在落码同一笔里在此增行／改值——
 * 本表不预写未来命令（预写即第三断言自红）。
 */
export const GUIDE_ROWS: readonly GuideRow[] = [
  { name: 'format.bold', feature: '加粗', markdown: '**文字**' },
  { name: 'format.italic', feature: '斜体', markdown: '*文字*' },
  { name: 'format.strike', feature: '删除线', markdown: '~~文字~~' },
  { name: 'format.inlineCode', feature: '行内代码', markdown: '`代码`' },
  // m1-286：下划线写行内 HTML（Markdown 无下划线语法，与 Typora 同款）。
  { name: 'format.underline', feature: '下划线', markdown: '<u>文字</u>' },
  { name: 'format.highlight', feature: '高亮', markdown: '==文字==' },
  // m1-287：上标／下标（零键位，Typora 无默认键，只走菜单）。
  { name: 'format.superscript', feature: '上标', markdown: '^文字^' },
  { name: 'format.subscript', feature: '下标', markdown: '~文字~' },
  { name: 'format.clear', feature: '清除格式', markdown: '—' },
  // m1-289：选中当前格式文本是选区动作，手打没有对应写法。
  { name: 'format.selectFormatText', feature: '选中当前格式文本', markdown: '—' },
  // m1-285：注释（零键位，Typora 无默认键）；手写写法就是 HTML 注释本身。
  { name: 'format.comment', feature: '注释', markdown: '<!-- 文字 -->' },
  { name: 'format.inlineMath', feature: '行内公式', markdown: '$公式$' },
  { name: 'format.link', feature: '链接', markdown: '[文字](地址)' },
  { name: 'insert.image', feature: '图片', markdown: '![]()' },
  { name: 'block.body', feature: '正文', markdown: '—' },
  { name: 'block.heading1', feature: '一级标题', markdown: '# 标题' },
  { name: 'block.heading2', feature: '二级标题', markdown: '## 标题' },
  { name: 'block.heading3', feature: '三级标题', markdown: '### 标题' },
  { name: 'block.heading4', feature: '四级标题', markdown: '#### 标题' },
  { name: 'block.heading5', feature: '五级标题', markdown: '##### 标题' },
  { name: 'block.heading6', feature: '六级标题', markdown: '###### 标题' },
  { name: 'block.codeBlock', feature: '代码块', markdown: '```' },
  { name: 'block.quote', feature: '引用', markdown: '> 文字' },
  { name: 'block.bulletList', feature: '无序列表', markdown: '- 文字' },
  { name: 'block.orderedList', feature: '有序列表', markdown: '1. 文字' },
  { name: 'block.taskList', feature: '任务列表', markdown: '- [ ] 待办' },
  { name: 'insert.table', feature: '表格', markdown: '| 列 | 列 |' },
  { name: 'insert.thematicBreak', feature: '分割线', markdown: '---' },
  { name: 'insert.mathBlock', feature: '公式块', markdown: '$$ 公式 $$' },
  { name: 'insert.mermaid', feature: 'Mermaid 图表', markdown: '```mermaid' },
  // m1-288：粘贴为纯文本是剪贴板动作，手打没有对应写法。
  { name: 'edit.pastePlainText', feature: '粘贴为纯文本', markdown: GUIDE_NO_MARKDOWN },
]

/**
 * 面板动作行（查 M1-273 第二段）：`Ctrl-F`／`Ctrl-H` 不是 `commands.ts` 里的命令——
 * 它们是 App 层键路（编辑器焦点域在 findExtension 的 keymap，面板输入框自成一支），
 * 所以 `commandByName()` 查不到，键位只能写在这里。**这两行不受同源门四条断言约束**，
 * 也因此单独成表：混进 `GUIDE_ROWS` 会让断言③④（表里不许有码里没有的名字）直接红。
 *
 * m1-296：这两行也要分两列——值直接取 `@md-studio/editor-core` 公开入口的
 * `FIND_KEYMAP`（find／replace 各一枚，`{ win, mac }`），不在这里抄字面量；改 find.ts
 * 键位时指南自动跟。原「受控重复」已随 m1-296 受控遗留消掉（Core `07c93669` 导出）。
 */
export interface GuidePanelRow {
  /** 「功能」列。 */
  readonly feature: string
  /** 「Markdown」列（面板动作没有对应语法，写占位符）。 */
  readonly markdown: string
  /** win 列键位（取自 `FIND_KEYMAP` 的 win 列）。 */
  readonly key: string
  /** mac 列键位（取自 `FIND_KEYMAP` 的 mac 列）。 */
  readonly macKey?: string
}

export const GUIDE_PANEL_ROWS: readonly GuidePanelRow[] = [
  {
    feature: '查找',
    markdown: GUIDE_NO_MARKDOWN,
    key: FIND_KEYMAP.find.win,
    macKey: FIND_KEYMAP.find.mac,
  },
  {
    feature: '替换',
    markdown: GUIDE_NO_MARKDOWN,
    key: FIND_KEYMAP.replace.win,
    macKey: FIND_KEYMAP.replace.mac,
  },
]

/** 面板行按当前平台取列（与命令行同一套 seam，不另写 if）。 */
function resolvePanelRow(row: GuidePanelRow): GuideDisplayRow {
  return {
    feature: row.feature,
    markdown: row.markdown,
    key: resolveKey({ win: row.key, mac: row.macKey }) ?? GUIDE_NO_KEY,
  }
}

/** 浮层渲染用的行：三个字段就能画出一行，命令行的 `name` 只是解析用的中间物。 */
export interface GuideDisplayRow {
  readonly feature: string
  readonly markdown: string
  readonly key: string
}

/** 一组（`<tbody>`）：小标题 ＋ 该组行。 */
export interface GuideGroup {
  readonly label: string
  readonly rows: readonly GuideDisplayRow[]
}

/**
 * 分组口径照 `design-lab/efficiency-guide-1.7/GUIDE-PLAN.md` §2：行内格式 → 段落 → 插入 →
 * （m1-288 起「编辑」）→ 查找替换。前几组的成员**不在这里按前缀猜**——单源是
 * `services/command-groups.ts` 的 `COMMAND_MENU_GROUPS`（`format.link`／`format.inlineMath`
 * 前缀是 format. 但属于「插入」段，前缀切会错组且不报红）；「编辑」组只有 m1-288 的
 * 粘贴为纯文本，不是「格式」面板的一段。末组是面板动作行（`GUIDE_PANEL_ROWS`）。
 * 内容表仍只有 name／feature／markdown，分组不反写进表。
 */
export function resolveGuideGroups(
  rows: readonly GuideRow[] = GUIDE_ROWS,
  panelRows: readonly GuidePanelRow[] = GUIDE_PANEL_ROWS,
): readonly GuideGroup[] {
  const byName = new Map(resolveGuideRows(rows).map((row) => [row.name, row]))
  const groups: GuideGroup[] = COMMAND_MENU_GROUPS.map((group) => ({
    label: group.guideLabel,
    rows: group.commands.map((name) => {
      const row = byName.get(name)
      if (!row) throw new Error(`效率指南分组引用了内容表里没有的命令：${name}`)
      return { feature: row.feature, markdown: row.markdown, key: row.key }
    }),
  }))
  groups.push({ label: '查找替换', rows: panelRows.map(resolvePanelRow) })
  return groups
}

/**
 * 把表解析成可渲染行：快捷键按**当前平台**现取真值（m1-296：win 列／mac 列，取列走
 * seam），无键位写占位符。
 */
export function resolveGuideRows(
  rows: readonly GuideRow[] = GUIDE_ROWS,
): readonly ResolvedGuideRow[] {
  return rows.map((row) => ({ ...row, key: commandKeyLabel(row.name) ?? GUIDE_NO_KEY }))
}
