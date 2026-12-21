/**
 * 自动保存（M0-8）：键入停止 `intervalMs` 后把当前标签写盘。
 *
 * 硬口径：
 * - 只有「有落盘目标」的文档才自动存（有路径/句柄）；未命名文档自动存会弹「另存为」，
 *   所以由调用方判断能不能存，这里只负责节流与串行化；
 * - 一次只有一个保存在飞：保存过程中又有改动，等这次落盘完再排下一次，绝不并发写同一文件；
 * - 存储失败只上报（UI 显示「保存失败 + 重试」），内存内容一个字都不动。
 */

export interface AutosaveConfig {
  readonly enabled: boolean
  readonly intervalMs: number
}

export type AutosaveStatus = 'idle' | 'pending' | 'saving' | 'error'

export interface AutosaveEvent {
  readonly id: string
  readonly status: AutosaveStatus
  readonly error?: string
}

export interface AutosaveOptions {
  /** 真正执行保存；返回 Promise，reject 视为失败。 */
  readonly save: (id: string) => Promise<void>
  /**
   * 仲裁门（M1-7）：返回 false 就暂不落盘——计时器到点后按同一间隔再等，
   * 恢复（门放行）后自动续存，不丢待办也不并发写。stale 标签仲裁未完成期间挂起，
   * 防止自动保存把旧内容写回去、绕过「磁盘已变更」仲裁（Lead 2026-11-14 裁定进验收）。
   */
  readonly gate?: (id: string) => boolean
  /** 状态变化通知（状态栏/测试断言用）。 */
  readonly onEvent?: (event: AutosaveEvent) => void
  /** 定时器注入（测试用假时钟）。 */
  readonly setTimeoutFn?: (handler: () => void, ms: number) => number
  readonly clearTimeoutFn?: (handle: number) => void
}

export interface AutosaveController {
  /** 改设置（开关/间隔）即时生效；关掉时清掉待办。 */
  setConfig(config: AutosaveConfig): void
  /** 文档有改动：重置该 id 的计时器。 */
  noteChange(id: string): void
  /** 该 id 已经落盘（手动保存成功/标签关闭）：清掉待办与错误。 */
  noteSaved(id: string): void
  /**
   * 立刻落盘并等它结束（关窗/切标签/测试用）。
   * resolve 的语义是「该 id 的最新内容已经写完」：在飞的那次保存也会 await，
   * 写完若期间又有改动就立刻补写，不会把旧文本当成已保存。
   */
  flush(id?: string): Promise<void>
  /** 当前待办与在飞的 id（排障与测试）。 */
  pending(): readonly string[]
  dispose(): void
}

export function createAutosave(
  config: AutosaveConfig,
  options: AutosaveOptions,
): AutosaveController {
  let current = config
  const timers = new Map<string, number>()
  /** 每个 id 在飞的那次保存；flush 必须能 await 它，不能只看计时器。 */
  const inFlight = new Map<string, Promise<void>>()
  /** 保存期间又改了：等这次结束后补一次，不能丢改动也不能并发写。 */
  const dirtyWhileSaving = new Set<string>()
  let disposed = false

  const schedule = options.setTimeoutFn ?? ((handler, ms) => setTimeout(handler, ms) as unknown as number)
  const cancel = options.clearTimeoutFn ?? ((handle) => clearTimeout(handle))

  function emit(id: string, status: AutosaveStatus, error?: string): void {
    options.onEvent?.(error === undefined ? { id, status } : { id, status, error })
  }

  function clearTimer(id: string): void {
    const handle = timers.get(id)
    if (handle !== undefined) {
      cancel(handle)
      timers.delete(id)
    }
  }

  /**
   * 触发一次保存。该 id 已在飞时只记「期间又改过」并返回那次在飞的 promise，
   * 调用方（flush）据此能等到真正的落盘结束。
   */
  function run(id: string): Promise<void> {
    if (disposed) return Promise.resolve()
    const active = inFlight.get(id)
    if (active) {
      dirtyWhileSaving.add(id)
      return active
    }
    // 仲裁门关着（M1-7 stale）：不写盘，按同一间隔再等；门开后下一次到点自动续存
    if (options.gate && !options.gate(id)) {
      arm(id)
      return Promise.resolve()
    }
    clearTimer(id)
    emit(id, 'saving')
    const task = (async () => {
      try {
        await options.save(id)
        if (disposed) return
        if (dirtyWhileSaving.delete(id)) {
          // 保存期间又改过：按同一个节流间隔再排一次
          arm(id)
          return
        }
        emit(id, 'idle')
      } catch (error) {
        dirtyWhileSaving.delete(id)
        if (disposed) return
        emit(id, 'error', error instanceof Error ? error.message : String(error))
      } finally {
        inFlight.delete(id)
      }
    })()
    inFlight.set(id, task)
    return task
  }

  /**
   * 等这个 id 真的落盘：在飞的那次先 await；写完若期间又改过（补排了计时器）
   * 就立刻再写一轮，直到既没计时器也没在飞。给「切标签 / 关窗」用。
   */
  async function flushOne(id: string): Promise<void> {
    // 防御上限：最多 5 轮，避免「用户一直敲 + flush 一直补」把调用方挂住
    for (let round = 0; round < 5; round += 1) {
      const active = inFlight.get(id)
      if (active) {
        await active
        continue
      }
      if (!timers.has(id)) return
      // 仲裁门关着（M1-7 stale）：flush 也不许代写，待办原样留着等仲裁完成
      if (options.gate && !options.gate(id)) return
      clearTimer(id)
      await run(id)
    }
  }

  function arm(id: string): void {
    clearTimer(id)
    if (!current.enabled) {
      emit(id, 'idle')
      return
    }
    emit(id, 'pending')
    timers.set(
      id,
      schedule(() => {
        timers.delete(id)
        void run(id)
      }, current.intervalMs),
    )
  }

  return {
    setConfig(next: AutosaveConfig): void {
      current = next
      if (!next.enabled) {
        for (const id of [...timers.keys()]) {
          clearTimer(id)
          emit(id, 'idle')
        }
      }
    },

    noteChange(id: string): void {
      if (disposed) return
      if (inFlight.has(id)) {
        dirtyWhileSaving.add(id)
        return
      }
      arm(id)
    },

    noteSaved(id: string): void {
      clearTimer(id)
      dirtyWhileSaving.delete(id)
      emit(id, 'idle')
    },

    async flush(id?: string): Promise<void> {
      if (id !== undefined) {
        await flushOne(id)
        return
      }
      // 待办 + 在飞 + 保存期改过的都要算进去，否则关窗时会漏掉正在写的那篇
      const ids = new Set([...timers.keys(), ...inFlight.keys(), ...dirtyWhileSaving])
      for (const pendingId of ids) await flushOne(pendingId)
    },

    pending(): readonly string[] {
      return [...new Set([...timers.keys(), ...inFlight.keys()])]
    },

    dispose(): void {
      disposed = true
      for (const id of [...timers.keys()]) clearTimer(id)
      dirtyWhileSaving.clear()
    },
  }
}
