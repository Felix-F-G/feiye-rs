/**
 * M1-143 桥面 `reloadFromDisk()` 单测（Chief 2026-11-21 UTC 15:15 第三版契约；
 * 2026-11-24 回修：键口径并入 M1-144 的 `resolveVirtualFile`）。
 *
 * 这一层只钉「取文与选路」：无活动文档／无路径／无虚拟表／表里定位不到 一律 `false`
 * 且一个字都不动；唯一命中才把文本交给与横幅按钮同一个应用段，并同步返回 `true`。
 * 真正的「reload 后回到顶部」在组件测试（jsdom，第一道）与 QA 的 e2e（终证）里证。
 *
 * 回修病根（Chief 2026-11-24 令，A 案回修 M1-143）：原先钉「`pathHint` 逐字同串」，而
 * 真实注入通道 `store.setFiles` 注入即归一（`/qa/x` → `qa/x`）、`toFileKey` 又把反斜杠
 * 折掉，三种键格式永不相等。单测直接注入数组、绕过了 `setFiles`，所以只在单测里绿；
 * 只有 e2e 走真实注入通道才暴露（`m1-143-reload-scroll-top.spec.ts:80`）。
 * 新契约＝与浏览器腿 `fileService.readText` 同一套解析器：双侧归一、唯一命中才认、并列不猜。
 */
import { describe, expect, it, vi } from 'vitest'

import {
  createReloadFromDiskBridge,
  createScrollRestoreCountersBridge,
  type ReloadFromDiskBridgeDeps,
} from './test-bridge'

const PATH = 'C:\\qa\\m1-143-reload.md'

function makeDeps(overrides: Partial<ReloadFromDiskBridgeDeps> = {}): ReloadFromDiskBridgeDeps {
  return {
    activeDocument: () => ({ id: 'tab-1', pathHint: PATH }),
    virtualFiles: () => [{ path: PATH, text: '# 磁盘上的第二版\n' }],
    reloadDocument: vi.fn(),
    ...overrides,
  }
}

describe('createReloadFromDiskBridge', () => {
  it('无活动文档／活动文档没有 pathHint（App 侧两种都报 null）：返回 false 且不重载', () => {
    const reloadDocument = vi.fn()
    const bridge = createReloadFromDiskBridge(makeDeps({ activeDocument: () => null, reloadDocument }))
    expect(bridge.reloadFromDisk()).toBe(false)
    expect(reloadDocument).not.toHaveBeenCalled()
  })

  it('没有虚拟工作区表（Electron 腿）：返回 false 且不重载', () => {
    const reloadDocument = vi.fn()
    const bridge = createReloadFromDiskBridge(makeDeps({ virtualFiles: () => null, reloadDocument }))
    expect(bridge.reloadFromDisk()).toBe(false)
    expect(reloadDocument).not.toHaveBeenCalled()
  })

  it('真实注入形态：表项已被 setFiles 归一成 `qa/x`，宿主原始 pathHint `/qa/x` 仍命中', () => {
    // 回归点（e2e m1-143-reload-scroll-top.spec.ts:80）：逐字比较在这一形态下必 false。
    const reloadDocument = vi.fn()
    const bridge = createReloadFromDiskBridge(
      makeDeps({
        activeDocument: () => ({ id: 'tab-1', pathHint: '/qa/m1-143-reload.md' }),
        virtualFiles: () => [{ path: 'qa/m1-143-reload.md', text: '归一后的版本\n' }],
        reloadDocument,
      }),
    )
    expect(bridge.reloadFromDisk()).toBe(true)
    expect(reloadDocument).toHaveBeenCalledWith('tab-1', '归一后的版本\n')
  })

  it('Windows 绝对 pathHint 经段边界后缀命中相对表项（根的深度只有注入方知道）', () => {
    const reloadDocument = vi.fn()
    const bridge = createReloadFromDiskBridge(
      makeDeps({
        activeDocument: () => ({ id: 'tab-1', pathHint: 'C:\\proj\\docs\\a.md' }),
        virtualFiles: () => [{ path: 'docs/a.md', text: '相对表项\n' }],
        reloadDocument,
      }),
    )
    expect(bridge.reloadFromDisk()).toBe(true)
    expect(reloadDocument).toHaveBeenCalledWith('tab-1', '相对表项\n')
  })

  it('精确键优先于同名兜底：同名两处分在不同目录，精确键那一处胜出', () => {
    const reloadDocument = vi.fn()
    const bridge = createReloadFromDiskBridge(
      makeDeps({
        activeDocument: () => ({ id: 'tab-1', pathHint: '/qa/m1-143-reload.md' }),
        virtualFiles: () => [
          { path: 'qa/m1-143-reload.md', text: '精确命中\n' },
          { path: 'other/m1-143-reload.md', text: '同名兜底\n' },
        ],
        reloadDocument,
      }),
    )
    expect(bridge.reloadFromDisk()).toBe(true)
    expect(reloadDocument).toHaveBeenCalledWith('tab-1', '精确命中\n')
  })

  it('并列不猜：两处同名只能同名兜底时返回 false，不按注入序挑一个伪造文本', () => {
    const reloadDocument = vi.fn()
    const bridge = createReloadFromDiskBridge(
      makeDeps({
        activeDocument: () => ({ id: 'tab-1', pathHint: 'C:\\proj\\a.md' }),
        virtualFiles: () => [
          { path: 'docs/a.md', text: 'docs 下的\n' },
          { path: 'notes/a.md', text: 'notes 下的\n' },
        ],
        reloadDocument,
      }),
    )
    expect(bridge.reloadFromDisk()).toBe(false)
    expect(reloadDocument).not.toHaveBeenCalled()
  })

  it('表里没有这个文件（名字都不同）：返回 false 且不重载', () => {
    const reloadDocument = vi.fn()
    const bridge = createReloadFromDiskBridge(
      makeDeps({
        virtualFiles: () => [{ path: 'qa/some-other.md', text: '别的文件\n' }],
        reloadDocument,
      }),
    )
    expect(bridge.reloadFromDisk()).toBe(false)
    expect(reloadDocument).not.toHaveBeenCalled()
  })

  it('命中：把 tab id 与表里的文本交给共用应用段，同步返回 true', () => {
    const reloadDocument = vi.fn()
    const bridge = createReloadFromDiskBridge(makeDeps({ reloadDocument }))
    expect(bridge.reloadFromDisk()).toBe(true)
    expect(reloadDocument).toHaveBeenCalledTimes(1)
    expect(reloadDocument).toHaveBeenCalledWith('tab-1', '# 磁盘上的第二版\n')
  })

  it('空表（注入 null 后残留空数组）：返回 false，不拿空文本覆盖文档', () => {
    const reloadDocument = vi.fn()
    const bridge = createReloadFromDiskBridge(makeDeps({ virtualFiles: () => [], reloadDocument }))
    expect(bridge.reloadFromDisk()).toBe(false)
    expect(reloadDocument).not.toHaveBeenCalled()
  })
})

describe('createScrollRestoreCountersBridge', () => {
  it('没有过恢复时原样返回 null；有过恢复后跨调用返回同一个对象（不拷贝）', () => {
    let counters: { frames: number; writes: number; stopReason: 'settled' } | null = null
    const bridge = createScrollRestoreCountersBridge({ getCounters: () => counters })
    expect(bridge.getScrollRestoreCounters()).toBeNull()

    counters = { frames: 3, writes: 1, stopReason: 'settled' }
    const first = bridge.getScrollRestoreCounters()
    expect(first).toBe(counters)
    // 收敛循环在原地改 stopReason：桥读到的必须是同一个对象，才看得到后续变化
    counters.stopReason = 'user-scroll' as never
    expect(bridge.getScrollRestoreCounters()).toBe(first)
    expect(bridge.getScrollRestoreCounters()?.stopReason).toBe('user-scroll')
  })
})
