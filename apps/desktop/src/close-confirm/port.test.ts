/**
 * M1-152 关窗端口（L1 装配面）。
 *
 * 两条腿各自钉：浏览器腿必须 `available:false` 且调用不炸（生产路径没人发 prompt，
 * L2 靠测试桥拉起，不许把缺腿变崩溃）；Electron 腿必须把数量事件收窄成 `number`
 * 并原样转发回话。
 */
import { describe, expect, it, vi } from 'vitest'

import type { HostCloseAnswer, HostCloseBridge, HostClosePromptEvent } from '../shared/api'
import { createHostCloseConfirmPort, UNAVAILABLE_CLOSE_CONFIRM } from './port'

describe('M1-152 关窗端口：浏览器腿', () => {
  it('available=false，订阅返回可调用的退订函数，监听器永不被调用', () => {
    expect(UNAVAILABLE_CLOSE_CONFIRM.available).toBe(false)
    const listener = vi.fn()
    const off = UNAVAILABLE_CLOSE_CONFIRM.onPrompt(listener)
    expect(typeof off).toBe('function')
    expect(() => off()).not.toThrow()
    expect(() => off()).not.toThrow()
    expect(listener).not.toHaveBeenCalled()
  })

  it('answer 是 no-op：不抛、返回已兑现的 Promise', async () => {
    await expect(UNAVAILABLE_CLOSE_CONFIRM.answer('save-all')).resolves.toBeUndefined()
    await expect(UNAVAILABLE_CLOSE_CONFIRM.answer('cancel')).resolves.toBeUndefined()
  })
})

describe('M1-152 关窗端口：Electron 腿', () => {
  function fakeBridge(): {
    bridge: HostCloseBridge
    emit: (unsaved: number) => void
    answer: ReturnType<typeof vi.fn>
    off: ReturnType<typeof vi.fn>
  } {
    let onEvent: ((event: HostClosePromptEvent) => void) | null = null
    const off = vi.fn()
    const answer = vi.fn(() => Promise.resolve())
    const bridge: HostCloseBridge = {
      onPrompt: (listener) => {
        onEvent = listener
        return off
      },
      answer,
    }
    return {
      bridge,
      emit: (unsaved: number) => onEvent?.({ unsaved }),
      answer,
      off,
    }
  }

  it('available=true，事件只透传数量（渲染层不接其它字段）', () => {
    const fake = fakeBridge()
    const port = createHostCloseConfirmPort(fake.bridge)
    expect(port.available).toBe(true)

    const listener = vi.fn()
    port.onPrompt(listener)
    fake.emit(3)
    expect(listener).toHaveBeenCalledWith(3)
  })

  it('退订转给 IPC 桥，回话原样转发（三选一不在这里净化）', async () => {
    const fake = fakeBridge()
    const port = createHostCloseConfirmPort(fake.bridge)
    const off = port.onPrompt(() => {})
    off()
    expect(fake.off).toHaveBeenCalledTimes(1)

    const choices: HostCloseAnswer[] = ['cancel', 'discard', 'save-all']
    for (const choice of choices) {
      await port.answer(choice)
      expect(fake.answer).toHaveBeenCalledWith(choice)
    }
    expect(fake.answer).toHaveBeenCalledTimes(3)
  })
})
