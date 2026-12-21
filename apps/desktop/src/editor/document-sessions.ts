/**
 * 多标签文档状态（M0-7）。
 *
 * 每个标签**一个 `EditorState` 实例**，切换标签是 `view.setState(别的 state)`，
 * 不是往同一个 doc 里灌新文本。这是硬约束：撤销栈、光标、选区都住在 `EditorState`
 * 里，用 `dispatch({changes})` 覆盖同一个 doc 会把撤销历史串台（甚至清空）。
 *
 * 纯 state 层，不碰 DOM：Node 单测里可以只造 state 断言「A 的 undo 不动 B」。
 * 滚动位（M1-134）同样只记纯数字——scrollDOM 是跨 state 共享的同一个 DOM，它的
 * 读写全部留在 MarkdownEditor 的切换 effect（Chief #21684 裁定①）。
 *
 * M1-143 起账本多存一份**锚点行快照**（ADR-0021 路 A 的 capture 结果）。它与像素位
 * 并列而不是替换：恢复侧只用锚点，像素位只服务回退分支（ADR 边界附笔，Chief
 * 2026-11-21 裁定）。两者同生共死，`dispose`／`clear` 一并清。
 */
import type { EditorState, Extension } from '@codemirror/state'
import { EditorState as EditorStateFactory } from '@codemirror/state'
import { phaseBegin, phaseEnd, previewDocStringSeed } from '@md-studio/editor-core'
import type { ScrollRestoreAnchor } from '@md-studio/editor-core'

/** `EditorView` 在切换时真正需要的那一小块接口（单测可以给个假的）。 */
export interface StateHost {
  readonly state: EditorState
  setState(state: EditorState): void
}

/** M1-134：一个标签记住的滚动位（纯数字；left 在折行开启下通常为 0）。 */
export interface ScrollPos {
  top: number
  left: number
}

export interface DocumentSessions {
  /** 取（必要时新建）某个标签的 state；同一个 key 永远返回同一个对象。 */
  stateOf(key: string, initialText: string): EditorState
  /**
   * 切换标签：当前 state 原样留在缓存里（撤销栈、光标都在），再换上目标 state。
   * 目标不存在时用 `initialText` 建一个。
   */
  switchTo(host: StateHost, key: string, initialText: string): EditorState
  /**
   * 该 key 是否已有缓存 state。切标签前用来区分「新建腿 / 命中腿」（M1-108：新建腿
   * 已在 `extensionsOf` 里装过 preview 扩展，不必再冷建一次）。
   */
  has(key: string): boolean
  /** M1-134：记一个标签的滚动位（纯数字账本；重复记以最后一次为准）。 */
  rememberScroll(key: string, scroll: ScrollPos): void
  /** M1-134：取记住的滚动位；没记过返 null。返回副本，改返回值不串账本。 */
  scrollOf(key: string): ScrollPos | null
  /**
   * M1-143（ADR-0021 路 A）：记一个标签的**锚点行快照**（切走前 `captureScrollRestore`
   * 的结果）。`null` 是合法值，表示「离开那一刻 capture 失败」，与「从未记过」在恢复
   * 侧同义——两条都走像素回退，所以账本不区分三态。
   */
  rememberAnchor(key: string, anchor: ScrollRestoreAnchor | null): void
  /** M1-143：取锚点快照；没记过或记的是 null 都返 null（调用方据此走像素回退）。 */
  anchorOf(key: string): ScrollRestoreAnchor | null
  /** 关闭标签时丢掉它的 state，避免重开同名文件时捡到旧撤销栈。 */
  dispose(key: string): void
  /** 当前激活标签的 key；还没切过时是 null。 */
  activeKey(): string | null
  clear(): void
}

/**
 * @param extensionsOf 按标签生成扩展集（含 `history()`）。每个标签必须拿到
 * 自己的扩展实例——`history()` 的撤销栈是 state field，共用实例也不会串，
 * 但 preview 扩展带 docPath，必须按标签区分。
 * @param onStateCreated M1-108：某个 key 的 state **刚建好**时回调一次（命中缓存不调）。
 * 调用方用它记下「建 state 时装进去的那份 options 签名」，切标签时据此判断新建腿
 * 要不要补一次 preview 重配——不靠「新建了所以一定一致」推断。
 */
export function createDocumentSessions(
  extensionsOf: (key: string) => readonly Extension[],
  onStateCreated?: (key: string) => void,
): DocumentSessions {
  const states = new Map<string, EditorState>()
  // M1-134：滚动位账本，随 state 缓存同进退（dispose/clear 一并清账，重开同名文件
  // 不捡旧滚动位）。
  const scrolls = new Map<string, ScrollPos>()
  // M1-143：锚点行快照账本。值允许是 null（离开时 capture 失败），与「没记过」在
  // 恢复侧同义，故不做三态区分。
  const anchors = new Map<string, ScrollRestoreAnchor | null>()
  let active: string | null = null

  function stateOf(key: string, initialText: string): EditorState {
    const existing = states.get(key)
    if (existing) return existing
    // M1-103 装载阶段计时（Chief 2026-11-20 接线令）：`stateCreate` 段包在**真正的**
    // `EditorState.create` 调用点上。产品侧创建只有两条入口——`MarkdownEditor` 挂载时
    // 的 `stateOf`、以及切到未缓存标签/重载时经 `switchTo → stateOf`——包在这里两处
    // 都覆盖（包在 `MarkdownEditor` 的 `stateOf` 调用处只会测到挂载那一次）。
    // 未开启时 `phaseBegin` 返 0、`phaseEnd` 见 0 即返回：一次布尔判直通、零分配，
    // 行为与接线前逐字节一致（Core 口径见 `build-phase-stats.ts` 模块头）。
    const phaseT0 = phaseBegin('stateCreate')
    const created = EditorStateFactory.create({
      doc: initialText,
      // M1-103 A1 接线（Core `c25ea94` 的消费点）：种子与 `doc:` 必须收同一个
      // `initialText` 变量——同源契约由这一行保证，预览层据此跳过装载期的
      // `doc.toString()` 冗余物化；种子校验不过时它自行回退 toString。
      extensions: [...extensionsOf(key), previewDocStringSeed.of(initialText)],
    })
    phaseEnd('stateCreate', phaseT0)
    states.set(key, created)
    onStateCreated?.(key)
    return created
  }

  return {
    stateOf,

    switchTo(host: StateHost, key: string, initialText: string): EditorState {
      const target = stateOf(key, initialText)
      if (host.state === target) {
        active = key
        return target
      }

      // 当前编辑结果（含新的撤销记录）先归位到它自己的 key，再换 state。
      // 优先按引用找 owner：view 还没切过任何标签时 active 是 null，
      // 但它的 state 可能已经在缓存里（调用方先 stateOf 再挂载）。
      let owner = active
      for (const [otherKey, state] of states) {
        if (state === host.state) {
          owner = otherKey
          break
        }
      }
      if (owner !== null) states.set(owner, host.state)

      host.setState(target)
      active = key
      return target
    },

    has(key: string): boolean {
      return states.has(key)
    },

    rememberScroll(key: string, scroll: ScrollPos): void {
      // 存副本：调用方手里的对象后续被改不应串进账本。
      scrolls.set(key, { top: scroll.top, left: scroll.left })
    },

    scrollOf(key: string): ScrollPos | null {
      const saved = scrolls.get(key)
      // 返回副本：改返回值不应串回账本。
      return saved ? { top: saved.top, left: saved.left } : null
    },

    rememberAnchor(key: string, anchor: ScrollRestoreAnchor | null): void {
      // 快照是 editor-core 造的**不可变**三元组（anchorFrom／yMargin／docLength），
      // 与像素位不同，没有「调用方后续改写」的风险，原样存、原样取即可。
      anchors.set(key, anchor)
    },

    anchorOf(key: string): ScrollRestoreAnchor | null {
      return anchors.get(key) ?? null
    },

    dispose(key: string): void {
      states.delete(key)
      scrolls.delete(key)
      anchors.delete(key)
      if (active === key) active = null
    },

    activeKey(): string | null {
      return active
    },

    clear(): void {
      states.clear()
      scrolls.clear()
      anchors.clear()
      active = null
    },
  }
}
