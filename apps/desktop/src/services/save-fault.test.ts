// M1-21 保存失败注入 store 的单测面（Chief 三钉在 store 层的原语钉；e2e 行为投影
// 在 tests/e2e/save-failure.spec.ts，两层各有测试面——M1-5 双腿教训）。
import { describe, expect, it } from 'vitest'
import { createSaveFaultStore } from './save-fault'

describe('M1-21 save-fault store', () => {
  it('①once：take() 取走即归零，第二次 take() 返回 null', () => {
    const store = createSaveFaultStore()
    store.arm('once', '磁盘只读（注入）')

    const first = store.take()
    expect(first, 'take 返回待抛错误，message 原物').toBeInstanceOf(Error)
    expect(first?.message).toBe('磁盘只读（注入）')
    expect(store.take(), 'once 被消费后归零').toBeNull()
  })

  it('②always：持续到 restore()，restore 后归零', () => {
    const store = createSaveFaultStore()
    store.arm('always', '权限不足（注入）')

    expect(store.take()?.message).toBe('权限不足（注入）')
    expect(store.take()?.message).toBe('权限不足（注入）')
    store.restore()
    expect(store.take(), 'restore 后恢复真实保存路径').toBeNull()
  })

  it('③不注入：take() 返回 null（零行为变化的 store 面）', () => {
    const store = createSaveFaultStore()
    expect(store.take()).toBeNull()
  })

  it('restore 对未消费的 once 同样清账', () => {
    const store = createSaveFaultStore()
    store.arm('once', '磁盘只读（注入）')
    store.restore()
    expect(store.take()).toBeNull()
  })
})
