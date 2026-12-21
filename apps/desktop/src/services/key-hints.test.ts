/**
 * m1-296：外壳键帽按平台列；win 列随 m1-294（1.12.0）改键。
 *
 * 侧栏与主题直切是 App 键路，不在 editor-core 的命令表里；文案却出现在状态栏、
 * `aria-label`、`title` 好几处。这里钉住两列各自的键帽（win 自 m1-294 起照
 * Typora Windows 官方表：侧栏 `Ctrl+Shift+L`、主题 `Ctrl+Shift+T`），
 * 同时钉住 mac 侧的官方键。
 */
import { setKeymapPlatform } from '@md-studio/editor-core'
import { afterEach, describe, expect, it } from 'vitest'

import { collapseSidebarLabel, showSidebarLabel, sidebarKeyHint, themeKeyHint } from './key-hints'

describe('key-hints（m1-296／m1-294）', () => {
  afterEach(() => {
    setKeymapPlatform(null)
  })

  it('win 列：Ctrl+Shift+L 收侧栏、Ctrl+Shift+T 切主题（1.12.0 起）', () => {
    setKeymapPlatform('win')
    expect(sidebarKeyHint()).toBe('Ctrl+Shift+L')
    expect(themeKeyHint()).toBe('Ctrl+Shift+T')
    expect(collapseSidebarLabel()).toBe('隐藏侧栏（Ctrl+Shift+L）')
    expect(showSidebarLabel()).toBe('显示侧栏（Ctrl+Shift+L）')
  })

  it('mac 列：Cmd+Shift+L 收侧栏、Cmd+Option+L 切主题', () => {
    setKeymapPlatform('mac')
    expect(sidebarKeyHint()).toBe('Cmd+Shift+L')
    expect(themeKeyHint()).toBe('Cmd+Option+L')
    expect(collapseSidebarLabel()).toBe('隐藏侧栏（Cmd+Shift+L）')
    expect(showSidebarLabel()).toBe('显示侧栏（Cmd+Shift+L）')
  })
})
