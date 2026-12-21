import { describe, expect, it } from 'vitest'

import {
  DEFAULT_SHELL_STYLE,
  resolveShellStyle,
  SHELL_COMMAND_PADDING_LEFT,
  SHELL_METRICS,
  SHELL_METRICS_MAC,
  SHELL_TITLEBAR_SEPARATOR_HEIGHT,
  shellMetricsFor,
  shellPlatformOf,
} from './shell'

/**
 * M1-249 外壳四栏高（Designer v3 §6.1／spec 1.4 §2.4）的**取值锁**。
 *
 * 钉五件：
 * 1. 两套皮的四数逐字（标题行／命令栏／状态栏／标签条）——这是 main 的 overlay 高度、
 *    渲染层四个 CSS 变量、`.tabs` 定高的共同来源，改一个数就是四栏一起动；
 * 2. 命令栏两套同值（切皮时中间那行不动）；
 * 3. 缺省皮＝outlook（`data-style` 缺省即邮件向，spec 1.4 §1）；
 * 4. 解皮函数只认两个已知值，其余落默认（不许因一个错字让外壳变八栏都 undefined）；
 * 5. overlay 矩形＝标题行减 1px 分隔线（M1-115 让位）——两套标题行自 2026-11-30 起统一 44，
 *    overlay 两套同为 43；仍禁裸写 43，只许走 `shellMetricsFor(皮).titlebar − 分隔线`。
 */
describe('M1-249 外壳四栏高取值', () => {
  it('两套四数逐字（设置风 44/44/28/36、邮件风 44/44/26/34）', () => {
    expect(SHELL_METRICS.settings).toEqual({
      titlebar: 44,
      commandBar: 44,
      statusBar: 28,
      tabStrip: 36,
    })
    expect(SHELL_METRICS.outlook).toEqual({
      titlebar: 44,
      commandBar: 44,
      statusBar: 26,
      tabStrip: 34,
    })
  })

  it('命令栏两套同值：切皮时这一行不动', () => {
    expect(SHELL_METRICS.settings.commandBar).toBe(SHELL_METRICS.outlook.commandBar)
    expect(SHELL_METRICS.settings.commandBar).toBe(44)
  })

  it('少了哪一栏都不算一套皮：四个键各是正整数', () => {
    for (const style of ['settings', 'outlook'] as const) {
      const metrics = SHELL_METRICS[style]
      expect(Object.keys(metrics).sort()).toEqual(['commandBar', 'statusBar', 'tabStrip', 'titlebar'])
      for (const value of Object.values(metrics)) {
        expect(Number.isInteger(value) && value > 0).toBe(true)
      }
    }
  })

  it('默认皮＝outlook（data-style 缺省即邮件向）', () => {
    expect(DEFAULT_SHELL_STYLE).toBe('outlook')
    // 不传＝默认皮，与显式传默认皮同一份对象（没有第二份拷贝跟着漂）
    expect(shellMetricsFor()).toBe(SHELL_METRICS[DEFAULT_SHELL_STYLE])
    expect(shellMetricsFor(DEFAULT_SHELL_STYLE)).toBe(SHELL_METRICS[DEFAULT_SHELL_STYLE])
  })

  it('解皮只认两个已知值，其余（缺省/拼错/非串）落默认皮', () => {
    expect(resolveShellStyle('settings')).toBe('settings')
    expect(resolveShellStyle('outlook')).toBe('outlook')
    for (const junk of [undefined, null, '', 'Settings', 'classic', 0, 1, {}, [], true]) {
      expect(resolveShellStyle(junk)).toBe(DEFAULT_SHELL_STYLE)
    }
  })

  it('overlay 矩形＝标题行减 1px 分隔线，两套皮各自成立', () => {
    expect(SHELL_TITLEBAR_SEPARATOR_HEIGHT).toBe(1)
    const overlayHeight = (style: 'settings' | 'outlook'): number =>
      shellMetricsFor(style).titlebar - SHELL_TITLEBAR_SEPARATOR_HEIGHT
    expect(overlayHeight('outlook')).toBe(43)
    expect(overlayHeight('settings')).toBe(43)
    // 两套标题行统一 44（锋哥 2026-11-30 拍板 A）：overlay 高度相同是**预期**，不是漏接线。
    // 切皮仍必须重设 overlay（色值与其它三栏都要跟），只是高度这一次不再变化——
    // 「皮真的进来过」改由 App.style.test.tsx 的四栏变量与 window-chrome 的靠皮取常量来证。
    expect(overlayHeight('settings')).toBe(overlayHeight('outlook'))
  })
})

/**
 * m1-299 平台轴（spec 1.11.0 §2.2 ⑥）：mac 一套 44/36/22/32，两套皮同值；
 * `platform` 默认必须落 win——容器是 Linux，任何「按本机平台猜」都会把 win 判据跑成 mac。
 */
describe('m1-299 mac 一套与平台门控', () => {
  it('mac 四数逐字：标题行 44 / 命令栏 36 / 状态栏 22 / 标签条 32', () => {
    expect(SHELL_METRICS_MAC).toEqual({
      titlebar: 44,
      commandBar: 36,
      statusBar: 22,
      tabStrip: 32,
    })
  })

  it('mac 两套皮同值：平台轴与外观轴正交', () => {
    expect(shellMetricsFor('outlook', 'darwin')).toBe(SHELL_METRICS_MAC)
    expect(shellMetricsFor('settings', 'darwin')).toBe(SHELL_METRICS_MAC)
    // 不传皮也必须落 mac（切皮 effect 传的是当前皮，缺省皮同样成立）
    expect(shellMetricsFor(undefined, 'darwin')).toBe(SHELL_METRICS_MAC)
  })

  it('win 缺省：不传平台／win32／linux 都读 SHELL_METRICS，逐值不变', () => {
    expect(shellMetricsFor('outlook')).toBe(SHELL_METRICS.outlook)
    expect(shellMetricsFor('outlook', 'win32')).toBe(SHELL_METRICS.outlook)
    expect(shellMetricsFor('settings', 'win32')).toBe(SHELL_METRICS.settings)
    expect(shellMetricsFor('outlook', 'linux')).toBe(SHELL_METRICS.outlook)
    expect(shellMetricsFor('outlook')).toEqual({
      titlebar: 44,
      commandBar: 44,
      statusBar: 26,
      tabStrip: 34,
    })
  })

  it('命令栏左内衬：win 16 / mac 20（spec §2.2 ⑥ 红绿灯留白）', () => {
    expect(SHELL_COMMAND_PADDING_LEFT).toEqual({ win: 16, mac: 20 })
  })

  it('门控值只认 darwin，其余（含无桥 undefined）落 win', () => {
    expect(shellPlatformOf('darwin')).toBe('mac')
    for (const other of ['win32', 'linux', 'freebsd', '', undefined]) {
      expect(shellPlatformOf(other)).toBe('win')
    }
  })
})
