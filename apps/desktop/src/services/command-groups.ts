/**
 * 命令分组表（M1-271 起）：`格式／段落／插入／编辑` 四组的单源——**表本体已迁到
 * `src/shared/editor-command-menu.ts`**（m1-306：主进程要按同一张表生成 mac 原生菜单，
 * 而主进程吃不到渲染层源码，也不许 import editor-core 把 CM6 拖进主进程包）。
 *
 * 这里只做再导出，所以渲染层的 import 路径与既有单测一行不改：
 * `FormatMenu.tsx`／`efficiency-guide.ts`／`command-groups.test.ts` 都仍从这里取。
 *
 * 与 `services/command-layout.ts` 的 `COMMAND_GROUPS` 不是一回事：那张表是命令栏
 * **按钮**的视觉分组（打开／保存……），本表是**命令**的面板分组，别混。
 */

export {
  COMMAND_MENU_GROUPS,
  EDITOR_COMMAND_LABELS,
  EDITOR_MENU_GROUPS,
  isEditorCommandId,
  type EditorCommandId,
  type EditorCommandMenuGroup,
} from '../shared/editor-command-menu'

/** 旧名保留：渲染层原先从本文件取的就是这个类型名。 */
export type { EditorCommandMenuGroup as CommandMenuGroup } from '../shared/editor-command-menu'
