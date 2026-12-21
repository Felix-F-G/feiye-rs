/**
 * 串行队列（M1-189）：把并发到来的异步任务排成一条链，逐条执行。
 *
 * 用途是 main 侧的 mutation 通道——`ipcMain.handle` 并发到来时，文件树上的操作
 * 彼此有先后意义（同目录改名与新建撞同一个名字，并行执行的结果取决于调度）。
 * 语义三条：
 *
 * 1. **严格按入队顺序开始**：前一条落定（成功或失败）才起下一条；
 * 2. **失败不堵队列**：前一条 reject 不阻止后一条，后一条照常执行；
 * 3. **结果与错误原样回到各自的调用者**：队列不改写返回值，某一条失败也不会
 *    把失败传染给排在它后面的任务。
 */
export interface SerialQueue {
  /** 入队一条任务，返回它自己的结果（不返回队列状态）。 */
  run<T>(task: () => Promise<T>): Promise<T>
}

export function createSerialQueue(): SerialQueue {
  let tail: Promise<unknown> = Promise.resolve()

  return {
    run<T>(task: () => Promise<T>): Promise<T> {
      // `then(task, task)`：上一棒成功失败都接着跑；队列尾永远「落定不抛」
      const settled = tail.then(task, task)
      tail = settled.then(
        () => undefined,
        () => undefined,
      )
      return settled
    },
  }
}
