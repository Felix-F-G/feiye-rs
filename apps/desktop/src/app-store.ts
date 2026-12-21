/**
 * 应用层文档状态机（M0-8 起，M1-7 扩）：标签簿记 + 每标签的文本镜像/保存基线/
 * 磁盘 mtime/过期标记。文本真值在 CM6 的 `EditorState`，这里只是 React 侧镜像。
 *
 * M1-7 从 App.tsx 抽出：reducer 是纯函数，单独成模块才能在 Node 单测里钉住
 * 仲裁语义（stale 标记/重载/保留/保存清位/重开重读），不必为纯逻辑拉起 React。
 */
import type { CapturedLineEndings, OpenFile } from '@md-studio/host'
import {
  activateTab,
  captureLineEndings,
  closeTab,
  createTabsState,
  openDocument,
  tabOf,
  type TabsState,
} from '@md-studio/host'

import { platformDefaultEol } from '@renderer/services/line-endings'

/** 新文档初始内容为空（M0-49，Lead 口径：对标 Typora 新建即空白，首行不顶产品名）。 */
export const INITIAL_TEXT = ''

/**
 * 磁盘与编辑器失去一致（M1-7）：
 * - `disk-changed`：磁盘上的文件被外部改过（监听发现或保存比对拦下），待仲裁；
 * - `disk-missing`：文件已不在磁盘上（删除/移动），原地写回必然失败。
 */
export type DiskStale = 'disk-changed' | 'disk-missing'

/** 每个标签的文本镜像与保存基线；真值在 CM6 的 `EditorState` 里。 */
export interface DocumentState {
  /** 归一成 LF 的文本（CM6 内部表示），脏标记也按它比。 */
  readonly text: string
  readonly savedText: string
  /** 打开时记下的原文件换行；保存时按行贴回去（CRLF/混合换行原样保留）。 */
  readonly eol: CapturedLineEndings | null
  readonly handle?: unknown
  /**
   * 打开/最近一次写盘时的磁盘 mtime 基线（M1-7）：保存时下传给 main 比对。
   * 缺省 = 没有基线（浏览器模式/知情覆盖），保存跳过比对直接写。
   */
  readonly mtimeMs?: number
  /**
   * 非空 = 磁盘变了/没了待仲裁（M1-7）：仲裁横幅挂出，该文档的自动保存挂起
   * （验收4/5，Chief 2026-11-14 裁定进验收），仲裁完成才恢复。
   */
  readonly stale?: DiskStale
  /**
   * 用户在仲裁里选了「保留当前」（验收4）：stale 解除、autosave 恢复、基线丢弃，
   * 但下次保存前必须再确认一次（知情覆盖）；成功保存后清位。
   */
  readonly overwriteConfirm?: boolean
}

export interface EditorStore {
  readonly tabs: TabsState
  readonly docs: Readonly<Record<string, DocumentState>>
}

export type EditorAction =
  | {
      readonly type: 'open'
      readonly doc: OpenFile
      /** 崩溃恢复用：直接指定「已落盘基线」，让恢复出来的标签保持脏，journal 不被立刻清空。 */
      readonly savedText?: string
    }
  | { readonly type: 'activate'; readonly id: string }
  | { readonly type: 'close'; readonly id: string }
  | { readonly type: 'text'; readonly id: string; readonly text: string }
  | { readonly type: 'replace'; readonly id: string; readonly text: string; readonly name?: string }
  | {
      readonly type: 'saved'
      readonly id: string
      readonly name: string
      readonly pathHint?: string
      /** 「另存为」成功后丢掉旧句柄：浏览器模式下旧句柄仍指向原文件，不能留着写回。 */
      readonly dropHandle?: boolean
      /** 归一后的编辑器文本（脏标记按它比）。 */
      readonly text: string
      /** 实际写盘的换行捕获（下一次保存继续按它贴）。 */
      readonly eol: CapturedLineEndings
      /** 写盘后的新 mtime 基线（M1-7）；下载等拿不到时缺省。 */
      readonly mtimeMs?: number
    }
  /** 监听/保存比对发现磁盘被外部改过（M1-7）：挂仲裁横幅、暂停该文档 autosave。 */
  | { readonly type: 'disk-changed'; readonly id: string }
  /** 监听/重新载入发现文件已不在磁盘上（M1-7）：保存改走「另存为」。 */
  | { readonly type: 'disk-missing'; readonly id: string }
  /** 仲裁-重新载入（M1-7）：以磁盘文本为准整体重建，撤销栈由编辑器侧重建时清空。 */
  | {
      readonly type: 'reloaded'
      readonly id: string
      readonly text: string
      readonly mtimeMs?: number
    }
  /** 仲裁-保留当前（M1-7）：以编辑器内容为准；丢基线，下次保存前再确认一次（验收4）。 */
  | { readonly type: 'kept-current'; readonly id: string }
  /** 探测发现磁盘内容与基线一致（M1-7）：只刷 mtime 基线，不动文本与脏标记。 */
  | { readonly type: 'disk-synced'; readonly id: string; readonly mtimeMs?: number }
  /**
   * 磁盘上改名（M1-190）：只换标签的 `name` 与 `pathHint`，**不动 `tab.id`、不动 `docs` 键**。
   *
   * 为什么不用 `saved`：`saved` 会把 `savedText` 覆写成当前文本、清掉 `stale`，那是「写盘
   * 成功」的语义；改名没有写内容，脏缓冲与 mtime 基线必须原样留着。为什么不动 `id`：
   * `id` 是文件键，也是编辑器 session 的键，迁 id 等于换一个 CM6 实例，撤销栈与滚动位全丢。
   * 想从树里重开同一个文件不出现第二个标签，靠 `openDocument` 同时比对 `pathHint`。
   */
  | {
      readonly type: 'retarget'
      readonly id: string
      readonly name: string
      readonly pathHint: string
    }

export function createInitialStore(): EditorStore {
  const opened = openDocument(createTabsState(), { name: '未命名.md' })
  // m1-296：空文档没有换行可循，缺省取平台口径（mac LF／Windows CRLF）。
  const captured = captureLineEndings(INITIAL_TEXT, platformDefaultEol())
  return {
    tabs: opened.state,
    docs: {
      [opened.tab.id]: {
        text: captured.normalized,
        savedText: captured.normalized,
        eol: captured,
      },
    },
  }
}

function renameTab(state: TabsState, id: string, name: string): TabsState {
  const tab = tabOf(state, id)
  if (!tab || tab.name === name) return state
  return { ...state, tabs: state.tabs.map((item) => (item.id === id ? { ...item, name } : item)) }
}

export function editorReducer(state: EditorStore, action: EditorAction): EditorStore {
  switch (action.type) {
    case 'open': {
      const opened = openDocument(state.tabs, {
        name: action.doc.name,
        pathHint: action.doc.pathHint,
      })
      if (!opened.created) {
        const existing = state.docs[opened.tab.id]
        // 标签不存在（理论不可达，防御）或崩溃恢复的 savedText 指定：只激活
        if (!existing || action.savedText !== undefined) {
          return { tabs: opened.state, docs: state.docs }
        }
        // 已脏：只激活，不拿磁盘内容覆盖未保存的编辑（磁盘是否也变了由调用方探测仲裁）
        if (existing.text !== existing.savedText) {
          return { tabs: opened.state, docs: state.docs }
        }
        // 未脏重开重读（M1-7 验收6）：磁盘内容与 mtime 基线都按这次读取刷新
        const recaptured = captureLineEndings(action.doc.text)
        return {
          tabs: opened.state,
          docs: {
            ...state.docs,
            [opened.tab.id]: {
              text: recaptured.normalized,
              savedText: recaptured.normalized,
              eol: recaptured,
              handle: action.doc.handle ?? existing.handle,
              mtimeMs: action.doc.mtimeMs,
              stale: undefined,
              overwriteConfirm: undefined,
            },
          },
        }
      }
      // 单行文件同理：文件里没有任何换行时，新敲的行按平台缺省（win CRLF／mac LF）。
      const captured = captureLineEndings(action.doc.text, platformDefaultEol())
      return {
        tabs: opened.state,
        docs: {
          ...state.docs,
          [opened.tab.id]: {
            text: captured.normalized,
            savedText: action.savedText ?? captured.normalized,
            eol: captured,
            handle: action.doc.handle,
            mtimeMs: action.doc.mtimeMs,
          },
        },
      }
    }

    case 'activate':
      return { tabs: activateTab(state.tabs, action.id), docs: state.docs }

    case 'close': {
      const result = closeTab(state.tabs, action.id, { dirty: false })
      if (result.state === state.tabs) return state
      const docs = { ...state.docs }
      delete docs[action.id]
      return { tabs: result.state, docs }
    }

    case 'text': {
      const doc = state.docs[action.id]
      if (!doc || doc.text === action.text) return state
      return { ...state, docs: { ...state.docs, [action.id]: { ...doc, text: action.text } } }
    }

    case 'replace': {
      const doc = state.docs[action.id]
      const tabs = action.name ? renameTab(state.tabs, action.id, action.name) : state.tabs
      if (!doc) return { tabs, docs: state.docs }
      const captured = captureLineEndings(action.text)
      return {
        tabs,
        docs: {
          ...state.docs,
          [action.id]: {
            text: captured.normalized,
            savedText: captured.normalized,
            eol: captured,
            handle: doc.handle,
            // 整体替换（测试桥 loadMarkdown）后旧基线不再对应这次内容，丢弃更 deterministic
            mtimeMs: undefined,
            stale: undefined,
            overwriteConfirm: undefined,
          },
        },
      }
    }

    case 'saved': {
      const doc = state.docs[action.id]
      if (!doc) return state
      const tabs = renameTab(state.tabs, action.id, action.name)
      const withPath = action.pathHint
        ? {
            ...tabs,
            tabs: tabs.tabs.map((item) =>
              item.id === action.id ? { ...item, pathHint: action.pathHint } : item,
            ),
          }
        : tabs
      return {
        tabs: withPath,
        docs: {
          ...state.docs,
          [action.id]: {
            text: action.text,
            savedText: action.text,
            eol: action.eol,
            handle: action.dropHandle === true ? undefined : doc.handle,
            mtimeMs: action.mtimeMs,
            // 写盘成功即仲裁收尾：磁盘内容与编辑器一致了，过期标记全部清位
            stale: undefined,
            overwriteConfirm: undefined,
          },
        },
      }
    }

    case 'retarget': {
      if (!tabOf(state.tabs, action.id)) return state
      const tabs = renameTab(state.tabs, action.id, action.name)
      return {
        ...state,
        tabs: {
          ...tabs,
          tabs: tabs.tabs.map((item) =>
            item.id === action.id ? { ...item, pathHint: action.pathHint } : item,
          ),
        },
      }
    }

    case 'disk-changed':
    case 'disk-missing': {
      const doc = state.docs[action.id]
      if (!doc || doc.stale === action.type) return state
      return {
        ...state,
        docs: { ...state.docs, [action.id]: { ...doc, stale: action.type } },
      }
    }

    case 'reloaded': {
      const doc = state.docs[action.id]
      if (!doc) return state
      const captured = captureLineEndings(action.text)
      return {
        ...state,
        docs: {
          ...state.docs,
          [action.id]: {
            text: captured.normalized,
            savedText: captured.normalized,
            eol: captured,
            handle: doc.handle,
            mtimeMs: action.mtimeMs,
            stale: undefined,
            overwriteConfirm: undefined,
          },
        },
      }
    }

    case 'kept-current': {
      const doc = state.docs[action.id]
      if (!doc) return state
      return {
        ...state,
        docs: {
          ...state.docs,
          [action.id]: {
            ...doc,
            stale: undefined,
            // 知情覆盖：丢掉 mtime 基线，下次保存不再比对（验收4 还要求先确认一次）
            mtimeMs: undefined,
            overwriteConfirm: true,
          },
        },
      }
    }

    case 'disk-synced': {
      const doc = state.docs[action.id]
      if (!doc) return state
      if (doc.stale === undefined && doc.mtimeMs === action.mtimeMs) return state
      return {
        ...state,
        docs: {
          ...state.docs,
          [action.id]: { ...doc, stale: undefined, mtimeMs: action.mtimeMs },
        },
      }
    }

    default:
      return state
  }
}

/**
 * autosave 仲裁门判据（M1-7 验收4/5）。
 * Lead 2026-11-14 复核同意并补令：门关两向钉死——「保留当前」后磁盘再变、autosave
 * 不发写请求；确认保存成功（saved 落新基线）后门开、autosave 恢复。
 * App.tsx 的 gate 直接用本函数，单测钉同一判据，避免两处漂移。
 */
export function autosaveGateOpen(doc: DocumentState | undefined): boolean {
  return doc !== undefined && doc.stale === undefined && doc.overwriteConfirm !== true
}
