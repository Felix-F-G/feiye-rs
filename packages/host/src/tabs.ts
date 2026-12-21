/**
 * 多标签簿记（M0-7）。
 *
 * 这里**只有身份**：哪个文件开过、当前激活哪个、关闭要不要确认。
 * 文本、撤销栈、光标都在 CM6 的 `EditorState` 里（每个标签一个，见
 * `apps/desktop/src/renderer/src/editor/document-sessions.ts`），不进这个模块——
 * 否则切标签就会被 React state 覆盖掉撤销历史。
 *
 * 纯函数 + 不可变状态：同一个 `TabsState` 永远可以被安全地重复使用。
 */
import { toFileKey } from './windows-path'

export interface TabDocument {
  readonly name: string
  /** Electron 下的绝对路径；浏览器/未命名文档没有。 */
  readonly pathHint?: string
}

export interface TabInfo {
  readonly id: string
  readonly name: string
  readonly pathHint?: string
}

export interface TabsState {
  readonly tabs: readonly TabInfo[]
  readonly activeId: string | null
  /** 未命名标签的自增序号，只为生成稳定 id。 */
  readonly nextUntitledId: number
}

export interface OpenResult {
  readonly state: TabsState
  readonly tab: TabInfo
  /** false = 这个文件已经在标签里，只是被激活了。 */
  readonly created: boolean
}

export interface CloseResult {
  readonly state: TabsState
  /** true = 有未保存修改，调用方必须先弹确认，`state` 未改动。 */
  readonly requiresConfirmation: boolean
}

export function createTabsState(): TabsState {
  return { tabs: [], activeId: null, nextUntitledId: 1 }
}

export function tabOf(state: TabsState, id: string): TabInfo | undefined {
  return state.tabs.find((tab) => tab.id === id)
}

/** 同一文件（大小写/分隔符/长路径前缀不同也算）的稳定比较键；未命名文档返回 null。 */
export function tabKeyOf(document: TabDocument): string | null {
  return document.pathHint ? toFileKey(document.pathHint) : null
}

function activeOf(state: TabsState): TabInfo | undefined {
  if (state.activeId === null) return undefined
  return tabOf(state, state.activeId)
}

/**
 * 打开文档：按路径去重（复用已有标签并激活），未命名文档每次新建。
 *
 * 去重认两处（M1-190）：`tab.id` 与 `tab.pathHint`。正常路径下两者同源（`id` 就是
 * 打开时的文件键），但磁盘改名后标签只改 `pathHint`、**保留原 `id`**（迁 id 等于换
 * CM6 session，撤销栈与滚动位全丢）——此时只比 `id` 会认不出同一个文件，从树里再点开
 * 就多出一个标签、两份脏缓冲抢同一个文件。所以按 `pathHint` 归一后再比一次。
 */
export function openDocument(state: TabsState, document: TabDocument): OpenResult {
  const key = tabKeyOf(document)
  const existing =
    key === null
      ? undefined
      : state.tabs.find(
          (tab) =>
            tab.id === key || (tab.pathHint !== undefined && toFileKey(tab.pathHint) === key),
        )

  if (existing) {
    const renamed: TabInfo = { ...existing, name: document.name }
    const tabs = state.tabs.map((tab) => (tab.id === existing.id ? renamed : tab))
    return { state: { ...state, tabs, activeId: existing.id }, tab: renamed, created: false }
  }

  const tab: TabInfo =
    key === null
      ? {
          id: `untitled:${state.nextUntitledId}`,
          name: document.name,
        }
      : { id: key, name: document.name, pathHint: document.pathHint }

  return {
    state: {
      tabs: [...state.tabs, tab],
      activeId: tab.id,
      nextUntitledId: key === null ? state.nextUntitledId + 1 : state.nextUntitledId,
    },
    tab,
    created: true,
  }
}

export function activateTab(state: TabsState, id: string): TabsState {
  if (state.activeId === id) return state
  if (!tabOf(state, id)) return state
  return { ...state, activeId: id }
}

/**
 * 关闭标签。脏标签不直接关，返回 `requiresConfirmation` 让 UI 先问用户；
 * 关掉激活标签后优先落到右邻居，没有右邻居就落到左邻居。
 */
export function closeTab(
  state: TabsState,
  id: string,
  options: { readonly dirty: boolean },
): CloseResult {
  const index = state.tabs.findIndex((tab) => tab.id === id)
  if (index < 0) return { state, requiresConfirmation: false }
  if (options.dirty) return { state, requiresConfirmation: true }

  const tabs = state.tabs.filter((tab) => tab.id !== id)
  let activeId = state.activeId
  if (state.activeId === id) {
    const next = tabs[index] ?? tabs[index - 1] ?? undefined
    activeId = next ? next.id : null
  }
  return { state: { ...state, tabs, activeId }, requiresConfirmation: false }
}

/** 激活标签的路径（预览的相对资源基准）；未命名或没有路径时 null。 */
export function activePathOf(state: TabsState): string | null {
  return activeOf(state)?.pathHint ?? null
}
