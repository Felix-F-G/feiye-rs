/**
 * m1-296：宿主平台值域单测。
 *
 * 为什么要有这一张：mac 面的分支（最小应用菜单、菜单栏可见性）与诊断行
 * `app-start.extra.platform` 都读同一档名字，而 mac 之前这条值域里只有 `win32`。
 * 真机上判错只表现成「mac 上还是 Windows 那套菜单／诊断行读不到 darwin」，
 * 没有报错，所以在纯函数这一层钉死：
 * - `darwin` 在值域内，且 win 侧读数仍是 `win32`（历史读数字面不变）；
 * - 未知平台归 `other`，不冒充三档之一。
 */
import { describe, expect, it } from 'vitest'

import { HOST_PLATFORMS, hostPlatformOf, isMacHost } from './host-platform'

describe('hostPlatformOf：process.platform → 值域', () => {
  it('三档都有：darwin（mac）／win32（win 主目标）／linux（容器）', () => {
    expect(hostPlatformOf('darwin')).toBe('darwin')
    expect(hostPlatformOf('win32')).toBe('win32')
    expect(hostPlatformOf('linux')).toBe('linux')
  })

  it('值域常量含 darwin——诊断行的 platform 读数放得下 mac', () => {
    expect(HOST_PLATFORMS).toContain('darwin')
    // win 侧仍是 win32 字面量（出包与诊断读数字面不变）
    expect(HOST_PLATFORMS).toContain('win32')
  })

  it('未知平台归 other，不冒充三档之一', () => {
    expect(hostPlatformOf('freebsd')).toBe('other')
    expect(hostPlatformOf('')).toBe('other')
    expect(hostPlatformOf('MAC')).toBe('other')
  })
})

describe('isMacHost：菜单／菜单栏分支的唯一判据', () => {
  it('只有 darwin 是 mac：win32／linux／other 都不是', () => {
    expect(isMacHost('darwin')).toBe(true)
    expect(isMacHost('win32')).toBe(false)
    expect(isMacHost('linux')).toBe(false)
    expect(isMacHost('other')).toBe(false)
  })

  it('大小写敏感：不做归一化猜测（process.platform 只有小写原值）', () => {
    expect(isMacHost('Darwin')).toBe(false)
  })
})
