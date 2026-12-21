/**
 * M1-152 「全部保存并关闭」保存序列（L1 纯逻辑面）。
 * Chief 三条红线逐条钉：全部成功才算完、任何一步失败立刻中止、未命名取消即中止。
 * 另加一条串行取证：同一时刻在途的 saveOne 恒为一个（保存中不许并发修改）。
 */
import { describe, expect, it, vi } from 'vitest'

import {
  closeSaveTargetsOf,
  runCloseSaveSequence,
  type CloseSaveStatus,
  type CloseSaveTarget,
} from './sequence'

const TARGETS: readonly CloseSaveTarget[] = [
  { id: 't-a', name: 'a.md', unnamed: false },
  { id: 't-b', name: 'b.md', unnamed: false },
  { id: 't-c', name: 'c.md', unnamed: false },
]

describe('M1-152 全部保存并关闭：保存序列', () => {
  it('三个脏标签全存上 → ok，按标签顺序逐个调用', async () => {
    const order: string[] = []
    const result = await runCloseSaveSequence({
      targets: TARGETS,
      saveOne: (target) => {
        order.push(target.name)
        return Promise.resolve('saved')
      },
    })
    expect(result).toEqual({ ok: true, aborted: null, failures: [], abortedFile: null })
    expect(order).toEqual(['a.md', 'b.md', 'c.md'])
  })

  it('第二步抛错 → 立刻中止，第三步不跑，失败清单点名与原因都带出来', async () => {
    const saveOne = vi.fn((target: CloseSaveTarget): Promise<CloseSaveStatus> => {
      if (target.name === 'b.md') return Promise.reject(new Error('EROFS: 只读文件系统'))
      return Promise.resolve('saved')
    })
    const result = await runCloseSaveSequence({ targets: TARGETS, saveOne })
    expect(result.ok).toBe(false)
    expect(result.aborted).toBe('failed')
    expect(result.abortedFile).toBe('b.md')
    expect(result.failures).toEqual([{ file: 'b.md', reason: 'EROFS: 只读文件系统' }])
    expect(saveOne).toHaveBeenCalledTimes(2)
    expect(saveOne.mock.calls.map(([target]) => target.name)).toEqual(['a.md', 'b.md'])
  })

  it('返回 failed 而不抛错也算失败，原因给通用文案', async () => {
    const result = await runCloseSaveSequence({
      targets: TARGETS,
      saveOne: (target) => Promise.resolve(target.name === 'a.md' ? 'failed' : 'saved'),
    })
    expect(result.aborted).toBe('failed')
    expect(result.failures).toHaveLength(1)
    expect(result.failures[0]).toMatchObject({ file: 'a.md' })
    expect(result.failures[0]?.reason).not.toBe('')
  })

  it('未命名文档取消保存位置 → aborted=cancel，不算失败，也不跳过这个文件', async () => {
    const saveOne = vi.fn((target: CloseSaveTarget): Promise<CloseSaveStatus> =>
      Promise.resolve(target.name === 'b.md' ? 'canceled' : 'saved'),
    )
    const result = await runCloseSaveSequence({ targets: TARGETS, saveOne })
    expect(result).toEqual({
      ok: false,
      aborted: 'cancel',
      failures: [],
      abortedFile: 'b.md',
    })
    // c.md 没有被跳过：序列直接停了，等用户重新决定
    expect(saveOne).toHaveBeenCalledTimes(2)
  })

  it('串行取证：同一时刻在途的 saveOne 恒为一个', async () => {
    let inFlight = 0
    let maxInFlight = 0
    await runCloseSaveSequence({
      targets: TARGETS,
      saveOne: async () => {
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        await Promise.resolve()
        inFlight -= 1
        return 'saved'
      },
    })
    expect(maxInFlight).toBe(1)
  })

  it('没有脏标签时直接 ok（不调 saveOne）', async () => {
    const saveOne = vi.fn(() => Promise.resolve<CloseSaveStatus>('saved'))
    const result = await runCloseSaveSequence({ targets: [], saveOne })
    expect(result.ok).toBe(true)
    expect(saveOne).not.toHaveBeenCalled()
  })

  it('重试只写没存上的：已成功的不重复写（判据 L1-10 的替代口径）', async () => {
    // 判据 §5② 原本要序列返回 `savedIds`；实现不给这个字段，改由「脏标签重算」兜——
    // 存成功即清脏，重试的 targets 自然不含它。这条用例把该机制钉住：a 只写一次。
    const dirty = new Set(['a', 'b', 'c'])
    const writes: string[] = []
    const tabs = () =>
      ['a', 'b', 'c'].map((id) => ({
        id: `tab-${id}`,
        name: `${id}.md`,
        unnamed: false,
        dirty: dirty.has(id),
      }))
    let bAttempts = 0
    const saveOne = async (target: CloseSaveTarget): Promise<CloseSaveStatus> => {
      const id = target.id.slice('tab-'.length)
      writes.push(id)
      if (id === 'b' && ++bAttempts === 1) throw new Error('EACCES')
      dirty.delete(id)
      return 'saved'
    }

    const first = await runCloseSaveSequence({ targets: closeSaveTargetsOf(tabs()), saveOne })
    expect(first.ok).toBe(false)
    expect(first.failures).toEqual([{ file: 'b.md', reason: 'EACCES' }])
    expect([...dirty]).toEqual(['b', 'c']) // a 真存上了，c 还没轮到

    const second = await runCloseSaveSequence({ targets: closeSaveTargetsOf(tabs()), saveOne })
    expect(second.ok).toBe(true)
    expect(writes.filter((id) => id === 'a')).toHaveLength(1) // 已成功的不重复写
    expect(writes).toEqual(['a', 'b', 'b', 'c'])
  })

  it('closeSaveTargetsOf 只挑脏标签，id 与未命名标记原样带出', () => {
    expect(
      closeSaveTargetsOf([
        { id: 'tab-1', name: '干净.md', unnamed: false, dirty: false },
        { id: 'tab-2', name: '脏的.md', unnamed: false, dirty: true },
        { id: 'tab-3', name: '未命名文档', unnamed: true, dirty: true },
      ]),
    ).toEqual([
      { id: 'tab-2', name: '脏的.md', unnamed: false },
      { id: 'tab-3', name: '未命名文档', unnamed: true },
    ])
  })
})
