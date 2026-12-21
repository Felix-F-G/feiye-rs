/**
 * M1-152 「全部保存并关闭」的保存序列（渲染层，纯逻辑面）。
 *
 * 为什么在渲染层而不是 main：脏标签、未命名文档、保存链路（含「未命名先弹保存
 * 位置」）本来就是渲染层的 `FileService` 面；main 只认得「几个标签没保存」这个数
 * 字，拿不到标签清单。序列放这里还顺带满足判据 L2 的注入要求——浏览器腿可以直接
 * 注入 `saveOne`，复用现有 `saveFailure` seam 制造失败，不必给 main 开洞。
 *
 * 语义（Chief 2026-11-22 三条红线）：
 * - 逐个保存，**全部成功**才 `ok`；
 * - 任何一步失败立刻中止，窗口不动、脏状态一个不丢，返回失败清单；
 * - 未命名文档的保存位置由 `saveOne` 内部触发（main 的 `dialog.showSaveDialog`），
 *   用户取消 → 返回 `canceled`，序列中止且**不跳过**这个文件。
 */

import type { CloseConfirmFailure } from './state'

/** 一个标签这一步的结局。`canceled` 只可能来自「未命名文档没选保存位置」。 */
export type CloseSaveStatus = 'saved' | 'canceled' | 'failed'

export interface CloseSaveTarget {
  /** 标签 id：接线处用它调 `saveById`，序列自己不认标签表。 */
  readonly id: string
  /** 标签名／文件名：失败文案要点名的就是它。 */
  readonly name: string
  /** 是否未命名（没有磁盘路径）。仅作文案与断言用，弹对话框的责任在 `saveOne`。 */
  readonly unnamed: boolean
}

export interface CloseSaveSequenceInput {
  readonly targets: readonly CloseSaveTarget[]
  /** 存一个标签；返回 `failed` 或直接抛错都算失败（抛错的消息当原因）。 */
  saveOne(target: CloseSaveTarget): Promise<CloseSaveStatus>
}

export interface CloseSaveSequenceResult {
  readonly ok: boolean
  /** 走到哪一步停下：`null`＝全存完了。 */
  readonly aborted: 'cancel' | 'failed' | null
  readonly failures: readonly CloseConfirmFailure[]
  /** 中止时正在存哪个标签（`cancel` 时用来给一句「已取消保存位置」）。 */
  readonly abortedFile: string | null
}

const FAILED_REASON = '保存失败，原因未知'

function reasonOf(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message
  if (typeof error === 'string' && error.trim() !== '') return error
  return FAILED_REASON
}

/**
 * 串行跑完保存序列。逐次 `await` 是「保存中不许并发」的实现本体——同一时刻
 * 在途的 `saveOne` 恒为一个，不需要额外的互斥量。
 */
export async function runCloseSaveSequence(
  input: CloseSaveSequenceInput,
): Promise<CloseSaveSequenceResult> {
  const failures: CloseConfirmFailure[] = []
  for (const target of input.targets) {
    let status: CloseSaveStatus
    try {
      status = await input.saveOne(target)
    } catch (error) {
      failures.push({ file: target.name, reason: reasonOf(error) })
      return { ok: false, aborted: 'failed', failures, abortedFile: target.name }
    }
    if (status === 'saved') continue
    if (status === 'canceled') {
      return { ok: false, aborted: 'cancel', failures: [], abortedFile: target.name }
    }
    failures.push({ file: target.name, reason: FAILED_REASON })
    return { ok: false, aborted: 'failed', failures, abortedFile: target.name }
  }
  return { ok: true, aborted: null, failures: [], abortedFile: null }
}

/**
 * 接线处的标签视图：`unnamed` 由调用方算好（只有那里同时拿得到 `doc.handle` 与
 * `tab.pathHint`，序列不该去猜「什么算未命名」）。
 */
export interface CloseSaveTabLike {
  readonly id: string
  readonly name: string
  readonly unnamed: boolean
  readonly dirty: boolean
}

/** 从标签表里挑出要存的（脏的那几个，按标签顺序）——供接线处复用，别各写一份。 */
export function closeSaveTargetsOf(tabs: readonly CloseSaveTabLike[]): readonly CloseSaveTarget[] {
  return tabs
    .filter((tab) => tab.dirty)
    .map((tab) => ({ id: tab.id, name: tab.name, unnamed: tab.unnamed }))
}
