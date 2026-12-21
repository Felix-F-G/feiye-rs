/**
 * WCO 安全区量测（M1-50，ued.md §8.3）：纯函数三态 + 安装面行为。
 *
 * fake window 全手造（照 diagnostics.test.ts 手造精神，node 环境零 jsdom）：
 * 只给 installWcoInsetMeter 用到的最小面（innerWidth / navigator /
 * document.documentElement.style / addEventListener·removeEventListener）。
 * windowControlsOverlay 契约值不虚构—— getTitlebarAreaRect() 返回带 right 的
 * rect、geometrychange 事件名取自 WCO 规范 ongeometrychange（ued.md §8.3 原文）。
 */
import { describe, expect, it } from 'vitest'
import { computeWcoInsetRight, installWcoInsetMeter } from './wco-inset'

type Listener = () => void

/** WCO fake：rect 可改、事件可手动 emit，监听表可见（断言卸载真摘了）。 */
class FakeOverlay {
  right: number | null
  listeners = new Map<string, Set<Listener>>()
  constructor(right: number | null) {
    this.right = right
  }
  getTitlebarAreaRect(): { right: number } | null {
    return this.right === null ? null : { right: this.right }
  }
  addEventListener(type: 'geometrychange', listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>()
    set.add(listener)
    this.listeners.set(type, set)
  }
  removeEventListener(type: 'geometrychange', listener: Listener): void {
    this.listeners.get(type)?.delete(listener)
  }
  emit(type: 'geometrychange'): void {
    for (const l of this.listeners.get(type) ?? []) l()
  }
}

/** 手造最小 window：style 写进 Map 可断言；resize 监听表可见。 */
function fakeWindow(opts: { overlay?: FakeOverlay; innerWidth?: number }): {
  win: Window
  style: Map<string, string>
  resizeListeners: Set<Listener>
} {
  const style = new Map<string, string>()
  const resizeListeners = new Set<Listener>()
  const win = {
    innerWidth: opts.innerWidth ?? 1171,
    navigator: opts.overlay
      ? { windowControlsOverlay: opts.overlay }
      : ({ /* 浏览器腿：无 WCO API */ } as Navigator),
    document: {
      documentElement: {
        style: {
          setProperty: (k: string, v: string): void => {
            style.set(k, v)
          },
        },
      },
    },
    addEventListener: (type: string, listener: Listener): void => {
      if (type === 'resize') resizeListeners.add(listener)
    },
    removeEventListener: (type: string, listener: Listener): void => {
      if (type === 'resize') resizeListeners.delete(listener)
    },
  } as unknown as Window
  return { win, style, resizeListeners }
}

describe('computeWcoInsetRight（纯函数三态）', () => {
  it('合法 rect：inset = innerWidth - rect.right', () => {
    // bug4 取证同源几何：1171 宽，按钮区左缘 1080 → 保留 91px
    expect(computeWcoInsetRight(1171, 1080)).toBe(91)
  })

  it('满宽 rect（浏览器腿无 WCO 时 titlebar-area 即全窗）：inset = 0', () => {
    expect(computeWcoInsetRight(1171, 1171)).toBe(0)
  })

  it('非法 rect 不采用：right≤0、right>innerWidth、null/undefined/NaN、innerWidth≤0 → null', () => {
    expect(computeWcoInsetRight(1171, 0)).toBeNull()
    expect(computeWcoInsetRight(1171, -3)).toBeNull()
    expect(computeWcoInsetRight(1171, 1172)).toBeNull()
    expect(computeWcoInsetRight(1171, null)).toBeNull()
    expect(computeWcoInsetRight(1171, undefined)).toBeNull()
    expect(computeWcoInsetRight(1171, Number.NaN)).toBeNull()
    expect(computeWcoInsetRight(0, 0)).toBeNull()
  })
})

describe('installWcoInsetMeter（安装面）', () => {
  it('浏览器腿：WCO API 缺 → 不写变量（恒缺省 → CSS max 兜底 16px，M1-6 fallback 等价）', () => {
    const { win, style } = fakeWindow({})
    installWcoInsetMeter(win)
    expect(style.has('--shell-wco-inset-right')).toBe(false)
  })

  it('WCO 在 + 合法 rect：首帧即写入（首渲染前完成，不闪遮）', () => {
    const { win, style } = fakeWindow({ overlay: new FakeOverlay(1080) })
    installWcoInsetMeter(win)
    expect(style.get('--shell-wco-inset-right')).toBe('91px')
  })

  it('WCO 在 + 满宽 rect：写 0px（max(16px, 0px) = 16px，可观察行为等价）', () => {
    const { win, style } = fakeWindow({ overlay: new FakeOverlay(1171) })
    installWcoInsetMeter(win)
    expect(style.get('--shell-wco-inset-right')).toBe('0px')
  })

  it('非法帧不采用、保留上一帧：91px 后 rect 变 0，geometrychange 后仍 91px', () => {
    const overlay = new FakeOverlay(1080)
    const { win, style } = fakeWindow({ overlay })
    installWcoInsetMeter(win)
    overlay.right = 0
    overlay.emit('geometrychange')
    expect(style.get('--shell-wco-inset-right')).toBe('91px')
  })

  it('geometrychange 跟随合法变化：1080 → 1000 → 171px', () => {
    const overlay = new FakeOverlay(1080)
    const { win, style } = fakeWindow({ overlay })
    installWcoInsetMeter(win)
    overlay.right = 1000
    overlay.emit('geometrychange')
    expect(style.get('--shell-wco-inset-right')).toBe('171px')
  })

  it('resize 跟随重测：innerWidth 变化后变量按新宽更新', () => {
    const overlay = new FakeOverlay(1080)
    const { win, style, resizeListeners } = fakeWindow({ overlay })
    installWcoInsetMeter(win)
    ;(win as { innerWidth: number }).innerWidth = 1300
    for (const l of resizeListeners) l()
    expect(style.get('--shell-wco-inset-right')).toBe('220px')
  })

  it('卸载函数真摘监听：cleanup 后 geometrychange / resize 都不再写', () => {
    const overlay = new FakeOverlay(1080)
    const { win, style, resizeListeners } = fakeWindow({ overlay })
    const cleanup = installWcoInsetMeter(win)
    cleanup()
    overlay.right = 500
    overlay.emit('geometrychange')
    for (const l of resizeListeners) l()
    expect(style.get('--shell-wco-inset-right')).toBe('91px')
  })
})
