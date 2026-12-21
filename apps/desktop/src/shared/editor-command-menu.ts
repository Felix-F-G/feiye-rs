/**
 * 编辑器命令的分组表（M1-271 建表，m1-306 从渲染层迁到 `shared/`）。
 *
 * 一份表、两个消费者：
 * ① **渲染层**——命令栏「格式」面板（`FormatMenu.tsx`）与效率指南
 *    （`services/efficiency-guide.ts`）经 `services/command-groups.ts` 再导出取用；
 * ② **主进程**——m1-306 起 mac 原生菜单的「格式／段落／插入」三张菜单由这张表生成。
 *
 * 为什么必须搬到 shared：主进程 import 不了 `@md-studio/editor-core`（唯一入口
 * `index.ts` 会把 CM6 拖进主进程包），而原生菜单要显示中文名。所以命令 id 与展示名
 * 在这里落一份**纯数据**（零运行时依赖），与 editor-core 的一致性由渲染层的平价断言
 * 咬死（id 集合逐个相等、label 逐条相等）——漂移当场红，不靠「记得同步」。
 *
 * 表不许超前于码（M1-273 红线）：这里只写 `DEFAULT_COMMANDS` 里真实存在的 31 条；
 * 表里有码里没有的 name 由 `services/command-groups.test.ts` 第三断言直接红。
 *
 * 渲染顺序＝组顺序、组内箭头顺序（顺序是产品决定，不是集合）。
 */

/**
 * 命令 id → 菜单／面板展示名。
 *
 * 键集合就是编辑器命令全集，`EditorCommandId` 直接由它推出——加命令必须同时给展示名，
 * 少写一个 label 是类型错误，不是运行时的空菜单项。mac 原生菜单按 id 从这里取名。
 */
export const EDITOR_COMMAND_LABELS = {
  'format.bold': '加粗',
  'format.italic': '斜体',
  'format.strike': '删除线',
  'format.inlineCode': '行内代码',
  'format.underline': '下划线',
  'format.highlight': '高亮',
  'format.superscript': '上标',
  'format.subscript': '下标',
  'format.clear': '清除格式',
  'format.selectFormatText': '选中当前格式文本',
  'format.comment': '注释',
  'format.link': '链接',
  'insert.image': '图片',
  'block.body': '正文',
  'block.heading1': '一级标题',
  'block.heading2': '二级标题',
  'block.heading3': '三级标题',
  'block.heading4': '四级标题',
  'block.heading5': '五级标题',
  'block.heading6': '六级标题',
  'block.codeBlock': '代码块',
  'block.quote': '引用',
  'block.bulletList': '无序列表',
  'block.orderedList': '有序列表',
  'block.taskList': '任务列表',
  'insert.table': '表格',
  'insert.thematicBreak': '分割线',
  'format.inlineMath': '行内公式',
  'insert.mathBlock': '公式块',
  'insert.mermaid': 'Mermaid 图表',
  'edit.pastePlainText': '粘贴为纯文本',
} as const

/** 编辑器命令 id（逐字来自 `DEFAULT_COMMANDS` 的 name，不许新造）。 */
export type EditorCommandId = keyof typeof EDITOR_COMMAND_LABELS

/**
 * 编辑器命令全集的运行时表（顺序＝上表书写顺序）。给「31 条一条不少」这类
 * 计数断言用——`Object.keys` 的键序对字符串键是稳定的，不必另抄一份清单。
 */
export const EDITOR_COMMAND_IDS = Object.keys(EDITOR_COMMAND_LABELS) as readonly EditorCommandId[]

/** 表里有没有这条 id（主进程菜单据此判「这条点击要转成渲染层命令」）。 */
export function isEditorCommandId(id: string): id is EditorCommandId {
  return Object.prototype.hasOwnProperty.call(EDITOR_COMMAND_LABELS, id)
}

export interface EditorCommandMenuGroup {
  /** 组的稳定 id：mac 原生菜单按它分流；`edit` 组只有一条，并进「编辑」菜单。 */
  readonly id: 'format' | 'block' | 'insert' | 'edit'
  /** 命令栏「格式」面板的小标题（Designer 稿用短名：格式／段落／插入）。 */
  readonly label: string
  /**
   * 效率指南的小标题。指南先发布、第一组已叫「行内格式」（GUIDE-PLAN 定稿，e2e 在断言），
   * 面板按稿用「格式」——组成员同一份，只是两处展示名不同，不许因此各抄一份命令列表。
   */
  readonly guideLabel: string
  /** 组内命令 id，顺序即渲染顺序。 */
  readonly commands: readonly EditorCommandId[]
}

/**
 * mac 原生菜单的顶层三组：行内格式 11 ＋ 段落 12 ＋ 插入 7。（「编辑」组不进这里——
 * 它那一条 `edit.pastePlainText` 并进「编辑」菜单，不另开一张顶层菜单。）
 */
export const EDITOR_MENU_GROUPS: readonly EditorCommandMenuGroup[] = [
  {
    id: 'format',
    label: '格式',
    guideLabel: '行内格式',
    commands: [
      'format.bold',
      'format.italic',
      'format.strike',
      'format.inlineCode',
      // m1-286：下划线（Ctrl-U）按 Typora 的格式菜单位置排在「行内代码」与「高亮」之间。
      'format.underline',
      'format.highlight',
      // m1-287：上标／下标（零键位）按 Typora 的格式菜单位置排在「高亮」与「清除格式」之间。
      'format.superscript',
      'format.subscript',
      'format.clear',
      // m1-289：选中当前格式文本（Ctrl-E）同属「对当前行内格式整体做一件事」，排在其后。
      'format.selectFormatText',
      // m1-285：注释（零键位）。追加在「格式」组末位；Typora 无默认键，不复用 Ctrl-/。
      'format.comment',
    ],
  },
  {
    id: 'block',
    label: '段落',
    guideLabel: '段落',
    commands: [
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
  },
  {
    id: 'insert',
    label: '插入',
    guideLabel: '插入',
    // link／inlineMath 前缀是 format.，语义属「插入」——这正是本表存在的原因。
    commands: [
      'insert.table',
      'format.link',
      'insert.image',
      'insert.thematicBreak',
      'format.inlineMath',
      'insert.mathBlock',
      'insert.mermaid',
    ],
  },
]

/**
 * 四组有序命令表：行内格式 11 ＋ 段落 12 ＋ 插入 7 ＋ 编辑 1 ＝ 31（现树 `DEFAULT_COMMANDS` 条数）。
 *
 * 「编辑」组只喂效率指南（`FormatMenu.tsx` 的两栏只渲染 格式／插入／段落 三组，剪贴板动作
 * 不进「格式 ▾」面板）；m1-288 的 `edit.pastePlainText` 落在这里，不硬塞格式组。
 */
export const COMMAND_MENU_GROUPS: readonly EditorCommandMenuGroup[] = [
  ...EDITOR_MENU_GROUPS,
  {
    id: 'edit',
    label: '编辑',
    guideLabel: '编辑',
    // m1-288：粘贴为纯文本（Ctrl-Shift-V）。剪贴板动作不属于格式／段落／插入三段。
    commands: ['edit.pastePlainText'],
  },
]
