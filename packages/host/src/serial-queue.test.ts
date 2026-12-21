import { describe, expect, it } from 'vitest'

import { createSerialQueue } from './serial-queue'

/**
 * M1-189 串行队列：main 侧 mutation 通道靠它在并发 IPC 到来时保住先后语义
 * （「先 trash 后 deleteHard」这类顺序不能靠调度运气）。三条语义各一条用例。
 */

/** 手动控制 settle 的探针：让第一条任务悬着，观察后面的任务有没有抢跑。 */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('createSerialQueue', () => {
  it('严格按入队顺序开始：前一条未落定时后一条不执行', async () => {
    const queue = createSerialQueue()
    const started: string[] = []
    const first = deferred<void>()

    const a = queue.run(async () => {
      started.push('a')
      await first.promise
      started.push('a-done')
    })
    const b = queue.run(async () => {
      started.push('b')
    })

    // 先让它跑一拍：a 已开始、b 必须还等着
    await Promise.resolve()
    await Promise.resolve()
    expect(started).toEqual(['a'])

    first.resolve()
    await Promise.all([a, b])
    expect(started).toEqual(['a', 'a-done', 'b'])
  })

  it('前一条失败不堵队列：后一条照常执行并拿到自己的结果', async () => {
    const queue = createSerialQueue()

    const failing = queue.run(async () => {
      throw new Error('第一步失败')
    })
    const following = queue.run(async () => '第二步结果')

    await expect(failing).rejects.toThrow('第一步失败')
    await expect(following).resolves.toBe('第二步结果')
  })

  it('结果与错误各自回到调用者，不互相传染', async () => {
    const queue = createSerialQueue()

    const results = await Promise.allSettled([
      queue.run(async () => 1),
      queue.run(async () => {
        throw new Error('中间那条')
      }),
      queue.run(async () => 3),
    ])

    expect(results[0]).toEqual({ status: 'fulfilled', value: 1 })
    expect(results[1].status).toBe('rejected')
    expect(results[2]).toEqual({ status: 'fulfilled', value: 3 })
  })
})
