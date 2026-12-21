// @vitest-environment jsdom
/**
 * 关窗拦截运行时分腿（M1-25）：确认只许有一个所有者。
 * Electron 腿（有 host 桥）绝不注册 beforeunload——主进程 confirmClose 唯一
 * 出处；浏览器腿（预览包 / e2e）保留提示面，不回退。
 *
 * 事件对象用 jsdom 真构造；handler 用假窗捕获逐用例隔离，避免共享 window
 * 跨用例累积（M1-24 诊断面测试同款教训）。
 */
import { describe, expect, it } from 'vitest'
import { installCloseGuard } from './close-guard'

type Handler = (event: BeforeUnloadEvent) => void

interface CapturedWindow {
  handlers: Map<string, Set<Handler>>
  addEventListener(type: string, handler: Handler): void
  removeEventListener(type: string, handler: Handler): void
}

function captureWindow(): CapturedWindow {
  const handlers = new Map<string, Set<Handler>>()
  return {
    handlers,
    addEventListener(type, handler) {
      const set = handlers.get(type) ?? new Set<Handler>()
      set.add(handler)
      handlers.set(type, set)
    },
    removeEventListener(type, handler) {
      handlers.get(type)?.delete(handler)
    },
  }
}

/**
 * 用 jsdom 真构造 BeforeUnloadEvent 逐个喂 handler，返回喂完的事件。
 * jsdom 31 直接 `new BeforeUnloadEvent(...)` 是 Illegal constructor（node 实证），
 * 合法姿势是 legacy `document.createEvent('BeforeUnloadEvent')` + initEvent；
 * cancelable 必须给 true，preventDefault 才会置 defaultPrevented。
 */
function fireBeforeUnload(win: CapturedWindow): BeforeUnloadEvent {
  const event = document.createEvent('BeforeUnloadEvent') as BeforeUnloadEvent
  event.initEvent('beforeunload', false, true)
  for (const handler of win.handlers.get('beforeunload') ?? []) handler(event)
  return event
}

function listenerCount(win: CapturedWindow): number {
  return win.handlers.get('beforeunload')?.size ?? 0
}

describe('M1-25 关窗拦截分腿：确认只许有一个所有者', () => {
  it('浏览器腿（无 host 桥）：active 时拦 beforeunload（preventDefault 置 canceled flag）', () => {
    const win = captureWindow()
    installCloseGuard(win as unknown as Window, { active: true, native: false })
    expect(listenerCount(win)).toBe(1)
    const event = fireBeforeUnload(win)
    // 拦截的真实机制是 canceled flag（spec：beforeunload 派发后 canceled 置位即拦下）。
    // returnValue 不在此断言：jsdom 31 的 BeforeUnloadEvent 继承 legacy
    // Event.returnValue（getter = !canceledFlag、setter 只认 false，置 '' 是无操作，
    // 读 dist Event-impl.js 实证）；真浏览器的 any-attribute 语义 jsdom 观测不到，
    // close-guard 里 `returnValue = ''` 这条 belt 的弹框观感归真机清单验。
    expect(event.defaultPrevented).toBe(true)
  })

  it('Electron 腿（有 host 桥）：绝不注册 beforeunload——主进程 confirmClose 唯一所有者', () => {
    const win = captureWindow()
    installCloseGuard(win as unknown as Window, { active: true, native: true })
    expect(listenerCount(win)).toBe(0)
    const event = fireBeforeUnload(win)
    expect(event.defaultPrevented).toBe(false)
  })

  it('没有未保存修改：两腿都不拦', () => {
    const browserWin = captureWindow()
    installCloseGuard(browserWin as unknown as Window, { active: false, native: false })
    const nativeWin = captureWindow()
    installCloseGuard(nativeWin as unknown as Window, { active: false, native: true })
    expect(listenerCount(browserWin)).toBe(0)
    expect(listenerCount(nativeWin)).toBe(0)
  })

  it('浏览器腿卸载后不再拦（挂/卸配对，不累积）', () => {
    const win = captureWindow()
    const off = installCloseGuard(win as unknown as Window, { active: true, native: false })
    off()
    expect(listenerCount(win)).toBe(0)
    const event = fireBeforeUnload(win)
    expect(event.defaultPrevented).toBe(false)
  })
})
