/**
 * M0-36 ②：行内装饰分片仓（纯模块；只 import CM6 类型与 `RangeSet.join`，不碰 DOM）。
 *
 * 刀口：`PreviewPlugin.commit` 每帧对全量 specs（万行文档 ≈4.5 万条）跑 spec→Range
 * 循环 + `Decoration.set` 建树，实测 ~12.5ms/帧且循环与建树各半——只省循环救不了，
 * 必须让未触及的片**不循环也不 set**。本仓把文档按顶层块分组为片（每 `WINDOW_TOPS`
 * 个 depth==0 的块一窗），每窗缓存自己的 DecorationSet 与 atomic RangeSet；帧内只对
 * 脏窗重跑 `buildChunk`（与单体路径同一份 spec→Range 转换，`preview.ts` 的
 * `chunkDecorationsOf`），干净窗按变更位移 `map`（无位移帧原引用复用），
 * `RangeSet.join` 层级链接出单值（实测 join(100 片) 0.046ms、全片逐片 map 0.225ms
 * ——稳态帧总成本亚毫秒）。
 *
 * 分段来源（Architect 前置②，与 A 门 `flushKillDanger` 同源吃 scan 的 BlockInfo）：
 * 窗界只落 depth==0 的**顶层块界**——先序深层块（容器内容）跟随所属顶层块，specs
 * 按 `from` 二分归属：窗域 `[from, to)` 右开、彼此无缝无重叠（窗 `to` = 下一窗首
 * 顶层块的 `from`，末窗到文档尾，首窗从 0 起），同 `from` 的 spec 不可能跨片；
 * 定义行 / 脚注定义行不在 BlockInfo 里（lezer 的 LinkReference / FootnoteDefinition
 * 不是块），其 gap 区的 specs 归**前窗**（域右开自然涵盖）。窗界若落在容器内部会
 * 造成窗域重叠、二分不唯一，故不允许。
 *
 * 脏判据（宁可多重建，绝不输出陈旧片——「半新半旧」红线由机制保证）：
 * 1. `fullRebuild`、变更段数 ≠1、`baseDoc` 身份与上帧提交 doc 不符（错位断言兜底
 *    成全量）、doc 变了却没有可映射的 `changes`——全量重建；
 * 2. 引用定义 / 脚注定义**内容签名**变化 → 全量重建：def 内容喂行内投影（引用
 *    解析降级、脚注上标），跨窗影响，保守闸一帧全量 ≈ 现状成本；
 * 3. 变更区间与窗域相交（新坐标，gap 归前窗口径）→ 该窗重建；
 * 4. 其余窗先验结构对位（旧窗域经变更映射后与新窗域逐点相等 + 顶层块数/块跨度
 *    相同），再过选区活动翻转（`selectionActivityEqual` 同源谓词的窗内子集）——
 *    对位或翻转失败 → 重建；通过 → 变更点之前的窗原引用复用、之后的窗按值内是否
 *    焊坐标分流：纯位置装饰（hide/mark/line/atomic/blockHide）`set.map(chs)` 位移
 *    复用；含 marker/widget 的窗重建——marker 的 `sourceFrom/sourceTo` 是文档绝对
 *    坐标（点击落点 / 勾选区间），`map` 移不动值内字段（等价性钉用 quote marker
 *    实证过这条红线）。
 *
 * 等价性钉：`preview-chunks.test.ts` 逐帧逐范围对拍单体输出（pos + kind + attrs
 * 逐字段；`Decoration.eq` 语义实证：mark 的 class/attributes 逐键比内容、widget 走
 * `compare`→结构化 `eq`、不同 kind 直接不等），并逐帧断言片区间不变量（每片起止
 * 对齐顶层块界）。
 */
import { RangeSet } from '@codemirror/state'
import type { ChangeSet, SelectionRange, Text } from '@codemirror/state'
import { Decoration, type DecorationSet } from '@codemirror/view'
import type { BlockInfo } from '@md-studio/markdown-core'
import { phaseBegin, phaseEnd } from './build-phase-stats'
import { resolveFlatSpecs, selectionActivityEqual, type DecorationSpec } from './decorations'

/** 每窗顶层块数。万行文档 ≈2 千+ 顶层块 → 数十窗；缝语料测试按此常量构造缝位。 */
export const WINDOW_TOPS = 50

/** 行内插件喂给分片仓的一帧输入（字段与 `ViewUpdate`/field 产物一一对应）。 */
export interface ChunkFrame {
  /** 本帧文档（提交后的 `state.doc`）。 */
  readonly doc: Text
  /** 上一帧提交时的文档（`changes` 声称的基线）；与仓内记录不符即兜底全量。 */
  readonly baseDoc?: Text
  /** 本帧的单段变更；纯光标帧缺省。多段变更由调用方拆开或走 `fullRebuild`。 */
  readonly changes?: ChangeSet
  /**
   * field 产出的全量 specs（A1，M1-89）：base 锚定引用，**按解析位**（`from + delta`）
   * 全局有序——切片二分的地基，钉里逐帧断言。数组引用跨帧稳定（缓存条目复用）。
   */
  readonly specs: readonly DecorationSpec[]
  /**
   * 与 specs 平行的平移量（A1）：`specs[i]` 的绝对位 = `specs[i].from + deltas[i]`。
   * 缓存命中帧 specs 引用不动、位移只落在这份 Int32Array 里。
   */
  readonly deltas: Int32Array
  /** scan 的先序块序列（含全深度）；分段唯一来源，仓内不另切。 */
  readonly blocks: readonly BlockInfo[]
  readonly selection: readonly SelectionRange[]
  readonly definitions: readonly { readonly from: number; readonly to: number }[]
  readonly footnoteDefs: Iterable<{ readonly from: number; readonly to: number }>
  /** 显式全量重建（reconfigure / viewport 遗产路径）。 */
  readonly fullRebuild?: boolean
  /**
   * 本帧视口（`view.visibleRanges` 映射，新 doc 坐标；M1-15）。缺省（undefined）＝
   * 全文档；空数组＝空视口，兜底走全量（防真实浏览器冷启动读数为空时输出空集）。
   * must-build ＝ 视口窗 ∪ 各外扩 1 窗：must-build 窗按各分支原语义建/复用，
   * 其余窗「未建占位」（built=false、贡献空集）——滚入帧先建后画，无陈旧输出。
   * 出窗退未建：离开 must-build 的已建窗退回未建占位（不保留旧装饰）。
   */
  readonly visible?: readonly { readonly from: number; readonly to: number }[]
  /**
   * 本帧 specs 实际变化的区间（新 doc 坐标，M1-29 b2）：只在「doc 未变、无变更段、
   * 无全量信号」的帧生效（syntaxReady 形态）——相交窗强制重建，其余窗结构对位复用。
   * 红线：复用判据**不看 specs 内容**，调用方必须让 dirty 覆盖所有 specs 变化的块，
   * 漏标块的窗会拿到陈旧片。doc 变了 / 有 changes / fullRebuild / 首帧 → 忽略
   * dirty，走原有路径兜底。
   */
  readonly dirty?: readonly { readonly from: number; readonly to: number }[]
  /**
   * 在途未建块索引区间（M1-103 fix⑥）：切片/排空路径的本帧未建尾部（field
   * `pendingBlocks` 帧快照，与 specs 流同步——块建完才从在途面减掉并随片并入流）。
   * 与窗相交的窗按未建占位处理：specs 流是「已建前缀」，缺窗内 spec，二分切片必
   * 空集——建空窗再被 reusable 复用＝永久裸窗（r6 探针实证）。缺省＝无在途面
   * （全量路径），所有窗照常建。
   */
  readonly pendingBlocks?: readonly { readonly from: number; readonly to: number }[]
  /** 单窗构建：与单体路径同一份 spec→Range 转换（`chunkDecorationsOf`）。 */
  readonly buildChunk: (
    slice: readonly DecorationSpec[],
  ) => { set: DecorationSet; atomic: RangeSet<Decoration> }
}

/** 一个片的缓存：文档域 + 结构摘要 + 两份装饰集。 */
interface Chunk {
  readonly from: number
  readonly to: number
  /** 窗内顶层块数（结构对位键之一）。 */
  readonly tops: number
  /** 窗内 blocks 索引跨度（含深层后代；结构对位键之二）。 */
  readonly span: number
  /** 窗内全是纯位置装饰（值内无坐标）——唯一允许 `set.map` 位移复用的窗。 */
  readonly mappable: boolean
  /**
   * 已建（M1-15）：true＝set/atomic 是本窗当前 specs 的真实构建；false＝未建占位
   * （Decoration.none / RangeSet.empty 单例，贡献空集）。「空集＝未建」必须有此
   * 标志区分「已建且真空」——查询面不许把空集当「这窗没内容」（M1-15 反例护栏）。
   */
  readonly built: boolean
  set: DecorationSet
  atomic: RangeSet<Decoration>
}

/**
 * 纯位置装饰：值里不带任何文档绝对坐标，`RangeSet.map` 位移区间即完全等价于新帧
 * 重建。`marker` 的 `sourceFrom/sourceTo`（点击落点 / M0-22 勾选区间，decorations.ts
 * 「随块平移」条）与 `widget` 的 source/attrs 都可能焊着编辑前坐标，`map` 移不动
 * 值内字段——含它们的窗一律重建（等价性钉用 quote marker 实证过这条红线）。
 * `toc` 永不入缓存，防御性归入重建侧。
 */
function isPositionOnly(spec: DecorationSpec): boolean {
  return (
    spec.type === 'hide' ||
    spec.type === 'mark' ||
    spec.type === 'line' ||
    spec.type === 'atomic' ||
    spec.type === 'blockHide'
  )
}

/** 窗口规划（每帧从 blocks 重算，O(块数)）：文档域 + 结构摘要 + blocks 索引起点。 */
interface PlannedChunk {
  readonly from: number
  readonly to: number
  readonly tops: number
  readonly span: number
  /** 窗内首块的 blocks 索引（翻转判定的窗内块切片用）。 */
  readonly bi0: number
}

/** `ChangeSet.iterChanges` 的单段形状。 */
interface OneChange {
  readonly fromA: number
  readonly toA: number
  readonly fromB: number
  readonly toB: number
}

/**
 * 顶层块分组：每 `WINDOW_TOPS` 个 depth==0 的块一窗；深层块跟随所属顶层块。
 * 首窗从 0 起（文档头 gap 归首窗），窗 `to` = 下一窗首顶层块 `from`（右开无缝），
 * 末窗到文档尾。零块文档（空文档 / 全定义行）退化为单窗全域。
 */
function planWindows(blocks: readonly BlockInfo[], docLength: number): PlannedChunk[] {
  const out: PlannedChunk[] = []
  let topStart = -1
  let tops = 0
  for (let bi = 0; bi < blocks.length; bi += 1) {
    if (blocks[bi]!.depth !== 0) continue
    if (tops === WINDOW_TOPS) {
      out.push({
        from: topStart === 0 ? 0 : blocks[topStart]!.from,
        to: blocks[bi]!.from,
        tops,
        span: bi - topStart,
        bi0: topStart,
      })
      tops = 0
    }
    if (tops === 0) topStart = bi
    tops += 1
  }
  if (tops > 0) {
    out.push({
      from: topStart === 0 ? 0 : blocks[topStart]!.from,
      to: docLength,
      tops,
      span: blocks.length - topStart,
      bi0: topStart,
    })
  }
  if (out.length === 0) out.push({ from: 0, to: docLength, tops: 0, span: 0, bi0: 0 })
  return out
}

/** specs 按解析位 `from + delta` 有序（钉逐帧断言），二分取窗域 `[from, to)` 的起点。 */
function lowerBoundFrom(specs: readonly DecorationSpec[], deltas: Int32Array, pos: number): number {
  let lo = 0
  let hi = specs.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (specs[mid]!.from + deltas[mid]! < pos) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** 窗内引用定义（闭开相交；def 行横跨窗界的病态下两侧窗都认领——保守正确）。 */
function defsIn(
  defs: readonly { readonly from: number; readonly to: number }[],
  window: { readonly from: number; readonly to: number },
): { readonly from: number; readonly to: number }[] {
  return defs.filter((def) => def.from < window.to && window.from < def.to)
}

/**
 * 窗是否被「在途未建块」盖到（M1-103 fix⑥）：pendingBlocks 是块索引区间，换算成
 * 文档域后与窗相交 ⟺ 窗内有块未建 ⟺ 流缺窗内 spec。与流同步（块建完才减在途面），
 * 判定零猜测。
 */
function pendingHits(
  frame: ChunkFrame,
  window: { readonly from: number; readonly to: number },
): boolean {
  const pending = frame.pendingBlocks
  if (pending == null || pending.length === 0) return false
  for (const range of pending) {
    const startBlock = frame.blocks[range.from]
    const endBlock = frame.blocks[Math.min(range.to, frame.blocks.length) - 1]
    if (startBlock == null || endBlock == null) continue
    if (startBlock.from < window.to && window.from < endBlock.to) return true
  }
  return false
}

/** 定义内容签名：只拼区间文本、不含坐标——编辑点之后的定义整体平移时签名不变。 */
function contentSig(defs: Iterable<{ readonly from: number; readonly to: number }>, doc: Text): string {
  let sig = ''
  for (const def of defs) sig += `${doc.sliceString(def.from, def.to)}\u0000`
  return sig
}

export class ChunkedDecorationStore {
  /** 上帧提交的文档（`baseDoc` 身份断言与「doc 变了没 changes」兜底的基准）。 */
  private builtFor: Text | null = null
  private windows: Chunk[] = []
  private lastSelection: readonly SelectionRange[] = []
  private lastDefSig = ''
  private lastFnSig = ''

  decorations: DecorationSet = Decoration.none
  atomic: RangeSet<Decoration> = RangeSet.empty

  /** 片区间不变量的观测面（测试逐帧断言窗界对齐顶层块界；生产路径不读）。
   * `built` 是 M1-15 观测面：区分「未建」（built=false、贡献空集）与「已建且真空」。 */
  get windowBounds(): readonly {
    readonly from: number
    readonly to: number
    readonly tops: number
    readonly built: boolean
  }[] {
    return this.windows
  }

  update(frame: ChunkFrame): void {
    const fnDefs = [...frame.footnoteDefs]
    const defSig = contentSig(frame.definitions, frame.doc)
    const fnSig = contentSig(fnDefs, frame.doc)

    let change: OneChange | null = null
    let rebuildAll =
      frame.fullRebuild === true || defSig !== this.lastDefSig || fnSig !== this.lastFnSig

    if (frame.changes != null) {
      if (frame.baseDoc != null && frame.baseDoc !== this.builtFor) rebuildAll = true
      const list: OneChange[] = []
      frame.changes.iterChanges((fromA, toA, fromB, toB) => {
        list.push({ fromA, toA, fromB, toB })
      })
      if (list.length === 1) change = list[0]!
      else rebuildAll = true
    } else if (this.builtFor !== null && this.builtFor !== frame.doc) {
      // doc 变了却没有可映射的变更：拿不准就是全量。
      rebuildAll = true
    }

    // M1-103 阶段计时：分片仓窗级映射（planWindows＋viewportHits）。
    const tMap = phaseBegin('chunkWindowMap')
    const planned = planWindows(frame.blocks, frame.doc.length)
    // M1-15 视口化：must-build ＝ 视口窗 ∪ 各外扩 1 窗。visible 缺省＝全文档
    // （全部 must-build，等价旧语义）。空数组＝空视口 → 归一为「全文档」兜底
    // （防真实浏览器冷启动读数为空时输出全未建空集）。出窗退未建：离开
    // must-build 的已建窗退回占位——含 defSig / fullRebuild 帧（批准口径：
    // 这些帧「只建 must-build」，未建窗滚入现建天然新鲜，绝不留旧装饰）。
    const rawVisible = frame.visible
    const visible = rawVisible != null && rawVisible.length === 0 ? undefined : rawVisible
    const viewportHits =
      visible == null
        ? null
        : planned.map((w) => visible.some((r) => r.from < w.to && w.from < r.to))
    phaseEnd('chunkWindowMap', tMap)
    const mustBuild = (index: number): boolean => {
      if (viewportHits == null) return true
      for (let j = Math.max(0, index - 1); j <= Math.min(planned.length - 1, index + 1); j += 1) {
        if (viewportHits[j]) return true
      }
      return false
    }
    const chs = frame.changes
    const dirty = frame.dirty
    // M1-29 b2 脏窗增量：syntaxReady 形态（doc 未变、无变更段、有 dirty 标记）。
    const dirtyOnly =
      !rebuildAll &&
      change === null &&
      dirty != null &&
      dirty.length > 0 &&
      this.builtFor === frame.doc
    // 纯光标帧：无变更、无全量信号、文档就是上帧提交的那份——窗域必与上帧相同。
    const cursorOnly =
      !dirtyOnly && change === null && !rebuildAll && this.builtFor === frame.doc

    const chunks: Chunk[] = []
    let rebuilt = false

    if (dirtyOnly) {
      const ranges = dirty!
      const intersects = (w: PlannedChunk): boolean => {
        for (const range of ranges) {
          if (range.from < w.to && w.from < range.to) return true
        }
        return false
      }
      for (let index = 0; index < planned.length; index += 1) {
        const next = planned[index]!
        const old = this.windows[index] ?? null
        if (!mustBuild(index)) {
          // 出窗退未建：dirty 标记不越视口语义——滚入时按当前 specs 现建（标记即事实）。
          if (old != null && old.built) rebuilt = true
          chunks.push(this.placeholderFor(next, old))
          continue
        }
        if (intersects(next)) {
          // 红线：dirty 窗无条件 buildOne——specs 内容不进判据，标记即事实。
          // fix⑥：唯一例外＝在途未建块盖到的窗——没有料，退未建占位等流到位。
          rebuilt = true
          chunks.push(this.buildOrPlaceholder(frame, next, old))
          continue
        }
        // 干净窗：doc 未变 → 结构对位 + 活动翻转判定，过则原引用复用。
        const reusable =
          old != null &&
          old.built &&
          old.from === next.from &&
          old.to === next.to &&
          old.tops === next.tops &&
          old.span === next.span &&
          this.activityUnchanged(frame, fnDefs, next)
        if (reusable) chunks.push(old)
        else {
          rebuilt = true
          chunks.push(this.buildOrPlaceholder(frame, next, old))
        }
      }
    } else if (cursorOnly) {
      for (let index = 0; index < planned.length; index += 1) {
        const next = planned[index]!
        const old = this.windows[index] ?? null
        if (!mustBuild(index)) {
          // 出窗退未建：纯光标帧只保视口附近窗的新鲜度。
          if (old != null && old.built) rebuilt = true
          chunks.push(this.placeholderFor(next, old))
          continue
        }
        const reusable =
          old != null &&
          old.built &&
          old.from === next.from &&
          old.to === next.to &&
          old.tops === next.tops &&
          old.span === next.span &&
          this.activityUnchanged(frame, fnDefs, next)
        if (reusable) chunks.push(old)
        else {
          rebuilt = true
          chunks.push(this.buildOrPlaceholder(frame, next, old))
        }
      }
    } else if (!rebuildAll && change !== null && chs != null) {
      const ch = change
      const delta = ch.toB - ch.fromB - (ch.toA - ch.fromA)
      // 旧窗界 → 新坐标；落在变更区间内部的窗界视为「被吞没」（NaN，配对失败）。
      const assoc = (pos: number): number =>
        pos <= ch.fromA ? pos : pos >= ch.toA ? pos + delta : Number.NaN
      let oldIndex = 0
      for (const [index, next] of planned.entries()) {
        // M1-280：纯删除段（fromB==toB）B 侧是空区间，与窗的相交判定退化为「点
        // fromB 落在窗内」。旧判定 `next.from < ch.toB` 在删除点==窗左缘时恒假
        //（doc 起始删 ATX 前缀正中首窗 from=0），窗躲过变更窗重建、经下方匹配
        // map 旧装饰沿用——heading→paragraph 的行类（cm-md-hN）残留、hide 塌缩
        // 不可见（单块文档实测，多行对照因 tops 变化走重建而干净）。空段按点计、
        // 含左缘：fromB ∈ [next.from, next.to) 即变更窗。
        const bHit =
          ch.fromB < next.to &&
          (next.from < ch.toB || (ch.fromB === ch.toB && next.from === ch.toB))
        if (bHit) {
          // 变更窗：must-build 才建；未建窗（出视口）随结构平移保持未建，
          // 滚入时按当前 specs 现建。rebuilt 置真：下游窗 map 位移需要重 join。
          const stale = oldIndex < this.windows.length ? this.windows[oldIndex]! : null
          rebuilt = true
          chunks.push(
            mustBuild(index)
              ? this.buildOrPlaceholder(frame, next, stale)
              : this.placeholderFor(next, stale),
          )
          continue
        }
        let matched: Chunk | null = null
        while (oldIndex < this.windows.length) {
          const cand = this.windows[oldIndex]!
          const mappedFrom = assoc(cand.from)
          const mappedTo = assoc(cand.to)
          if (Number.isNaN(mappedFrom) || Number.isNaN(mappedTo)) {
            oldIndex += 1
            continue
          }
          if (mappedFrom < next.from) {
            oldIndex += 1
            continue
          }
          if (
            mappedFrom === next.from &&
            mappedTo === next.to &&
            cand.tops === next.tops &&
            cand.span === next.span
          ) {
            matched = cand
            oldIndex += 1
          }
          break
        }
        if (matched != null && !matched.built) {
          // 未建窗随结构平移保持未建（配对成功即结构一致；无装饰可 map）。
          chunks.push({ ...matched, from: next.from, to: next.to })
          continue
        }
        if (matched == null || !this.activityUnchanged(frame, fnDefs, next)) {
          if (mustBuild(index)) {
            rebuilt = true
            chunks.push(this.buildOrPlaceholder(frame, next, matched))
          } else {
            // 出窗退未建：不重算、不留旧装饰。
            if (matched != null && matched.built) rebuilt = true
            chunks.push(this.placeholderFor(next, matched))
          }
          continue
        }
        if (next.to <= ch.fromA) {
          chunks.push(matched) // 变更点之前：所有装饰位置不受影响，原引用复用
        } else if (matched.mappable) {
          chunks.push({
            ...matched,
            // 簿记跟进新坐标（装饰由 map 位移；配对条件已保证 mapped 界 === next 界）。
            from: next.from,
            to: next.to,
            set: matched.set.map(chs),
            atomic: matched.atomic.map(chs),
          })
        } else {
          // 变更点之后但值内焊着坐标（marker/widget）：map 移不出正确值，重建。
          rebuilt = true
          chunks.push(this.buildOrPlaceholder(frame, next, matched))
        }
      }
    } else {
      // 全量兜底（fullRebuild / defSig 变 / baseDoc 失配 / 首帧；空视口已归一为全文档）。
      // visible 缺省＝全文档建满；带视口时即使 fullRebuild（defSig/reconfigure/多段编辑/
      // composing 恢复）也只建 must-build——未建窗出窗退未建、滚入现建天然新鲜（批准口径）。
      const buildAll = visible == null
      for (let index = 0; index < planned.length; index += 1) {
        const next = planned[index]!
        const old = this.windows[index] ?? null
        if (buildAll || mustBuild(index)) {
          rebuilt = true
          chunks.push(this.buildOrPlaceholder(frame, next, old))
        } else {
          if (old != null && old.built) rebuilt = true
          chunks.push(this.placeholderFor(next, old))
        }
      }
    }

    this.windows = chunks
    this.builtFor = frame.doc
    this.lastSelection = frame.selection
    this.lastDefSig = defSig
    this.lastFnSig = fnSig

    // 全复用且无位移：输出引用原样保留（no-op 帧契约；CM6 沿用上帧装饰）。
    if (!rebuilt) return
    this.decorations =
      chunks.length === 1 ? chunks[0]!.set : RangeSet.join(chunks.map((chunk) => chunk.set))
    this.atomic =
      chunks.length === 1 ? chunks[0]!.atomic : RangeSet.join(chunks.map((chunk) => chunk.atomic))
  }

  /** 选区活动未翻转（窗内子集）：块活动 + 引用定义行 / 脚注定义行 hidden 均无变化。 */
  private activityUnchanged(
    frame: ChunkFrame,
    fnDefs: readonly { readonly from: number; readonly to: number }[],
    window: PlannedChunk,
  ): boolean {
    return selectionActivityEqual(
      this.lastSelection,
      frame.selection,
      frame.blocks.slice(window.bi0, window.bi0 + window.span),
      defsIn(frame.definitions, window),
      defsIn(fnDefs, window),
    )
  }

  /**
   * 单窗重建：specs 按解析位二分切片 → 与单体路径同一份转换。
   * A1：切片后仅当窗内确有 delta≠0（编辑点之后的块整体位移）才 resolveFlatSpecs
   * 物化绝对位——O(窗)，其余窗零 spec 对象新建；delta 全 0 的窗切片原引用直通。
   */
  /**
   * fix⑥ 统一入口：在途未建块盖到的窗退未建占位（流还没有窗内 spec，二分切片
   * 只会切出空集——建空窗再被 reusable 复用＝永久裸窗）；流到位后由既有「未建窗
   * 现建」语义自然重建，不依赖恢复链兜底。rebuilt 记账由各分支原有语句保持。
   */
  private buildOrPlaceholder(frame: ChunkFrame, window: PlannedChunk, old: Chunk | null): Chunk {
    if (pendingHits(frame, window)) {
      // M1-103 fix⑧：pendingBlocks 只说窗内还有未建块，不代表流里没有窗内 spec——
      // 已建块的 spec 随片并入流（fix⑦ 归并保序），二分切得非空就现建「部分彩窗」。
      // 无脑占位把已建块的料也裸掉：末窗含未排空的块 4987（在途面 doc 域延伸到
      // ~132456 与窗相交），已建尾哨兵块的 syn spec 陪葬占位 → 块面恒裸 → ensure
      // 恒判 stale → 恢复环真驱动（round17 窗级探针定罪：连续 7 帧 PLACEHOLDER）。
      // 未建块面空，与占位等价；排空建完必落 committedRanges → dirty commit 刷新
      // 本窗，不会裸滞留。fix⑥ 防「空窗被 reusable 复用」不变：切空（hi==lo）仍占位。
      const lo = lowerBoundFrom(frame.specs, frame.deltas, window.from)
      const hi = lowerBoundFrom(frame.specs, frame.deltas, window.to)
      if (hi > lo) return this.buildOne(frame, window)
      return this.placeholderFor(window, old)
    }
    return this.buildOne(frame, window)
  }

  private buildOne(frame: ChunkFrame, window: PlannedChunk): Chunk {
    const lo = lowerBoundFrom(frame.specs, frame.deltas, window.from)
    const hi = lowerBoundFrom(frame.specs, frame.deltas, window.to)
    let slice: readonly DecorationSpec[] = frame.specs.slice(lo, hi)
    const sliceDeltas = frame.deltas.slice(lo, hi)
    let shifted = false
    for (let index = 0; index < sliceDeltas.length; index += 1) {
      if (sliceDeltas[index] !== 0) {
        shifted = true
        break
      }
    }
    if (shifted) slice = resolveFlatSpecs({ specs: slice, deltas: sliceDeltas })
    const built = frame.buildChunk(slice)
    return {
      from: window.from,
      to: window.to,
      tops: window.tops,
      span: window.span,
      mappable: slice.every(isPositionOnly),
      built: true,
      set: built.set,
      atomic: built.atomic,
    }
  }

  /**
   * 未建占位（M1-15）：不建不画，贡献空集。结构未变的旧占位原引用复用（no-op 帧
   * 契约）；`old` 已建则给新占位——调用方负责在出窗退未建时置 `rebuilt`。
   */
  private placeholderFor(next: PlannedChunk, old: Chunk | null): Chunk {
    if (
      old != null &&
      !old.built &&
      old.from === next.from &&
      old.to === next.to &&
      old.tops === next.tops &&
      old.span === next.span
    ) {
      return old
    }
    return {
      from: next.from,
      to: next.to,
      tops: next.tops,
      span: next.span,
      mappable: false,
      built: false,
      set: Decoration.none,
      atomic: RangeSet.empty,
    }
  }
}
