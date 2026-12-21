// @vitest-environment jsdom
/**
 * M1-251 外壳四栏高的唯一注入点（jsdom 腿）：`applyShellMetrics` 把一套皮的四数写成
 * `<html>` 内联变量，切皮时再写一遍就整套覆盖（不残留上一套的栏高）。
 *
 * 为什么单独测这个函数：启动（main.tsx）与切皮（App.tsx）走的是同一个函数，行为真值在
 * 这里；App 级那条只证「切皮调到了它」。真实像素由 e2e 腿证。
 */
import { beforeEach, describe, expect, it } from 'vitest'

import { applyShellMetrics } from './shell-metrics'

const HEIGHT_VARIABLES = [
  '--shell-titlebar-height',
  '--shell-command-bar-height',
  '--shell-status-bar-height',
  '--shell-tabstrip-height',
] as const

function rootValues(): readonly string[] {
  return HEIGHT_VARIABLES.map((name) =>
    document.documentElement.style.getPropertyValue(name).trim(),
  )
}

beforeEach(() => {
  for (const name of HEIGHT_VARIABLES) document.documentElement.style.removeProperty(name)
})

describe('M1-251 四栏高注入（唯一入口）', () => {
  it('邮件风（缺省皮）：标题行 44 / 命令栏 44 / 状态栏 26 / 标签条 34', () => {
    const metrics = applyShellMetrics('outlook')
    expect(rootValues()).toEqual(['44px', '44px', '26px', '34px'])
    // 返回值就是写进去的那四个数（测试与排障读同一份，不另算）
    expect(metrics).toEqual({ titlebar: 44, commandBar: 44, statusBar: 26, tabStrip: 34 })
  })

  // 标题行两套统一 44（锋哥 2026-11-30 拍板 A）：两套的差只剩状态栏与标签条。
  it('设置风：标题行 44 / 命令栏 44 / 状态栏 28 / 标签条 36', () => {
    const metrics = applyShellMetrics('settings')
    expect(rootValues()).toEqual(['44px', '44px', '28px', '36px'])
    expect(metrics).toEqual({ titlebar: 44, commandBar: 44, statusBar: 28, tabStrip: 36 })
  })

  it('切皮当场覆盖：同一元素上只留当前那套皮的四数，不残留旧值', () => {
    applyShellMetrics('settings')
    applyShellMetrics('outlook')
    expect(rootValues()).toEqual(['44px', '44px', '26px', '34px'])
    applyShellMetrics('settings')
    expect(rootValues()).toEqual(['44px', '44px', '28px', '36px'])
  })

  // m1-299：平台轴。mac 两套皮同值，四个变量一次写成 44/36/22/32。
  it('mac（darwin）：44 / 36 / 22 / 32，两套皮同值', () => {
    const outlook = applyShellMetrics('outlook', 'darwin')
    expect(rootValues()).toEqual(['44px', '36px', '22px', '32px'])
    expect(outlook).toEqual({ titlebar: 44, commandBar: 36, statusBar: 22, tabStrip: 32 })
    const settings = applyShellMetrics('settings', 'darwin')
    expect(rootValues()).toEqual(['44px', '36px', '22px', '32px'])
    expect(settings).toEqual(outlook)
  })

  it('win 缺省不变：不传平台与传 win32 写出的四数逐值相同', () => {
    applyShellMetrics('outlook', 'win32')
    expect(rootValues()).toEqual(['44px', '44px', '26px', '34px'])
    applyShellMetrics('settings', 'win32')
    expect(rootValues()).toEqual(['44px', '44px', '28px', '36px'])
  })

  it('mac → win 切回：变量整套覆盖，不残留 mac 的栏高', () => {
    applyShellMetrics('outlook', 'darwin')
    applyShellMetrics('outlook', 'win32')
    expect(rootValues()).toEqual(['44px', '44px', '26px', '34px'])
  })
})
