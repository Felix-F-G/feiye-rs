import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAutosave, type AutosaveEvent } from './autosave'

const CONFIG = { enabled: true, intervalMs: 2000 }

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function setup(save: (id: string) => Promise<void>) {
  const events: AutosaveEvent[] = []
  const controller = createAutosave(CONFIG, { save, onEvent: (event) => events.push(event) })
  return { controller, events }
}

describe('createAutosave', () => {
  it('改动后等满间隔才写盘（不是每个按键都写）', async () => {
    const save = vi.fn(() => Promise.resolve())
    const { controller } = setup(save)

    controller.noteChange('t1')
    await vi.advanceTimersByTimeAsync(1999)
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith('t1')
  })

  it('连续输入只重置计时器：一路敲到停手才写一次', async () => {
    const save = vi.fn(() => Promise.resolve())
    const { controller } = setup(save)

    for (let i = 0; i < 10; i += 1) {
      controller.noteChange('t1')
      await vi.advanceTimersByTimeAsync(500)
    }
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2000)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('关掉自动保存后不再写盘；重新打开后照常', async () => {
    const save = vi.fn(() => Promise.resolve())
    const { controller } = setup(save)

    controller.setConfig({ enabled: false, intervalMs: 2000 })
    controller.noteChange('t1')
    await vi.advanceTimersByTimeAsync(5000)
    expect(save).not.toHaveBeenCalled()

    controller.setConfig({ enabled: true, intervalMs: 2000 })
    controller.noteChange('t1')
    await vi.advanceTimersByTimeAsync(2000)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('间隔可配：改成 5s 就等 5s', async () => {
    const save = vi.fn(() => Promise.resolve())
    const { controller } = setup(save)
    controller.setConfig({ enabled: true, intervalMs: 5000 })
    controller.noteChange('t1')
    await vi.advanceTimersByTimeAsync(4000)
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('保存中又有改动：不并发写，落盘完再补一次', async () => {
    // 用对象持有 resolve：TS 不跟踪闭包里的赋值，直接 `let x: (() => void) | null`
    // 会被窄化成 null，`x?.()` 报 "type never has no call signatures"。
    const pending: { release: () => void } = { release: () => undefined }
    const save = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          pending.release = resolve
        }),
    )
    const { controller, events } = setup(save)

    controller.noteChange('t1')
    await vi.advanceTimersByTimeAsync(2000)
    expect(save).toHaveBeenCalledTimes(1)

    // 第一次还没写完又敲了一个字
    controller.noteChange('t1')
    expect(save).toHaveBeenCalledTimes(1)

    pending.release()
    await vi.advanceTimersByTimeAsync(0)
    expect(events.some((event) => event.status === 'pending')).toBe(true)

    await vi.advanceTimersByTimeAsync(2000)
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('保存失败上报 error（不抛、不丢待办语义），重试由调用方发起', async () => {
    const save = vi.fn(() => Promise.reject(new Error('磁盘只读')))
    const { controller, events } = setup(save)

    controller.noteChange('t1')
    await vi.advanceTimersByTimeAsync(2000)

    const failure = events.find((event) => event.status === 'error')
    expect(failure?.error).toBe('磁盘只读')
    expect(controller.pending()).toEqual([])
  })

  it('flush 立刻写一次（关窗前/切标签），不等节流', async () => {
    const save = vi.fn(() => Promise.resolve())
    const { controller } = setup(save)

    controller.noteChange('t1')
    await controller.flush()
    expect(save).toHaveBeenCalledTimes(1)

    // 已经 flush 过：原来的计时器不该再触发一次
    await vi.advanceTimersByTimeAsync(5000)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('flush 等在飞的那次保存写完（C2：不能报假成功）', async () => {
    let release: (() => void) | undefined
    const save = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    const { controller, events } = setup(save)

    controller.noteChange('t1')
    await vi.advanceTimersByTimeAsync(2000)
    expect(save).toHaveBeenCalledTimes(1)

    let settled = false
    const flushed = controller.flush('t1').then(() => {
      settled = true
    })
    await Promise.resolve()
    // 写还在飞：flush 此时 resolve 就是假成功
    expect(settled).toBe(false)

    release?.()
    await flushed
    expect(settled).toBe(true)
    expect(events.at(-1)?.status).toBe('idle')
    expect(controller.pending()).toEqual([])
  })

  it('在飞期间又改动：flush 等它写完再把新内容补写一次，不把旧文本当已保存', async () => {
    const resolvers: Array<() => void> = []
    const save = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve)
        }),
    )
    const { controller } = setup(save)

    controller.noteChange('t1')
    await vi.advanceTimersByTimeAsync(2000)
    expect(save).toHaveBeenCalledTimes(1)

    // 保存期间又敲了字：这次改动必须等第一轮写完后再落一次
    controller.noteChange('t1')
    const flushed = controller.flush('t1')

    resolvers[0]?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenCalledTimes(2)

    resolvers[1]?.()
    await flushed
    expect(controller.pending()).toEqual([])
  })

  it('noteSaved 清掉待办（手动保存成功后不该再自动存一遍）', async () => {
    const save = vi.fn(() => Promise.resolve())
    const { controller } = setup(save)

    controller.noteChange('t1')
    controller.noteSaved('t1')
    await vi.advanceTimersByTimeAsync(5000)
    expect(save).not.toHaveBeenCalled()
    expect(controller.pending()).toEqual([])
  })

  it('dispose 之后不再写盘（组件卸载/关窗）', async () => {
    const save = vi.fn(() => Promise.resolve())
    const { controller } = setup(save)

    controller.noteChange('t1')
    controller.dispose()
    await vi.advanceTimersByTimeAsync(5000)
    expect(save).not.toHaveBeenCalled()
  })

  it('多个标签各自独立节流', async () => {
    const save = vi.fn(() => Promise.resolve())
    const { controller } = setup(save)

    controller.noteChange('t1')
    await vi.advanceTimersByTimeAsync(1000)
    controller.noteChange('t2')
    await vi.advanceTimersByTimeAsync(1000)

    expect(save).toHaveBeenCalledWith('t1')
    expect(controller.pending()).toEqual(['t2'])
  })
})

// M1-7 仲裁门（Lead 2026-11-14 裁定进验收）：stale 标签自动保存挂起，仲裁完成后恢复
describe('createAutosave 仲裁门（gate）', () => {
  it('gate 关着时到点不写盘，门开后下一个间隔自动续存', async () => {
    const save = vi.fn(() => Promise.resolve())
    let stale = true
    const controller = createAutosave(CONFIG, {
      save,
      gate: () => !stale,
      onEvent: () => undefined,
    })

    controller.noteChange('t1')
    await vi.advanceTimersByTimeAsync(10000)
    // 仲裁未完成：挂起，一个字都不写
    expect(save).not.toHaveBeenCalled()

    stale = false
    // 挂起是「按同一间隔再等」，门开后最迟一个间隔内落盘
    await vi.advanceTimersByTimeAsync(2000)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith('t1')
  })

  it('gate 关着时 flush 不代写（关窗/切标签也不许绕过仲裁）', async () => {
    const save = vi.fn(() => Promise.resolve())
    const controller = createAutosave(CONFIG, {
      save,
      gate: () => false,
      onEvent: () => undefined,
    })

    controller.noteChange('t1')
    await controller.flush()
    expect(save).not.toHaveBeenCalled()

    // flush 之后待办还在：门开后照常落盘，不丢改动
    expect(controller.pending()).toEqual(['t1'])
  })

  it('gate 只挡指名的 stale 标签，别的标签照常自动保存', async () => {
    const save = vi.fn(() => Promise.resolve())
    const controller = createAutosave(CONFIG, {
      save,
      gate: (id) => id !== 'stale-tab',
      onEvent: () => undefined,
    })

    controller.noteChange('stale-tab')
    controller.noteChange('clean-tab')
    await vi.advanceTimersByTimeAsync(2000)

    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith('clean-tab')
  })
})
