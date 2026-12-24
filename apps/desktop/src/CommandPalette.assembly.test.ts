// @vitest-environment node
/**
 * R4-16（P4）App 装配源码断言（node 环境读 App.tsx 源文本）：
 * - Ctrl+Shift+P 全局捕获监听（window keydown capture，isPaletteShortcut 判据）与 paletteOpen 状态；
 * - CommandPalette 挂载在 App 内，onInvoke=handleAppMenuInvoke（与菜单同一分派表）、onClose=closePalette；
 * - P3′ kebab 入口仍在（variant="kebab"）。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const app = readFileSync(new URL('./App.tsx', import.meta.url), 'utf8')

describe('R4-16（P4）：App 装配（源码断言）', () => {
  it('Ctrl+Shift+P 全局捕获：window keydown capture + isPaletteShortcut + paletteOpen 开关', () => {
    expect(app).toContain("import { CommandPalette, isPaletteShortcut } from '@renderer/CommandPalette'")
    expect(app).toContain('const [paletteOpen, setPaletteOpen] = useState(false)')
    expect(app).toContain("window.addEventListener('keydown', onKeyDown, true)")
    expect(app).toContain('if (!isPaletteShortcut(event, currentKeymapPlatform())) return')
    expect(app).toContain('event.preventDefault()')
  })

  it('CommandPalette 挂载：onInvoke=handleAppMenuInvoke、onClose=closePalette（关闭还焦点编辑器）；kebab 入口仍在', () => {
    expect(app).toContain('<CommandPalette')
    expect(app).toContain('open={paletteOpen}')
    expect(app).toContain('onInvoke={handleAppMenuInvoke}')
    expect(app).toContain('onClose={closePalette}')
    expect(app).toContain('const closePalette = useCallback((): void => {')
    expect(app).toContain('restoreEditorFocus()')
    // P3′ 未回退：Tauri 工具栏最右 kebab 入口仍在
    expect(app).toContain('variant="kebab"')
    expect(app).toContain('hasTauriHost()')
  })
})
