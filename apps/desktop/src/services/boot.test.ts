// @vitest-environment jsdom
/**
 * R4-1a：首帧启动对象 `window.__FEIYE_BOOT__` 消费 + settings/journal/shell 桥。
 *
 * 裁定（docs/status/r4-decisions.md ①）：Tauri initialization_script 在页面脚本前注入
 * `{ platform: 'win32'|'darwin'|'linux', settings: string|null, mica: boolean }`；
 * 前端首帧前消费 platform（键位/EOL/data-platform）、settings 原文（data-style/shell metrics）、
 * mica（data-mica='on'）；无 boot（浏览器/e2e）走原 fallback、不设属性。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { currentKeymapPlatform } from '@md-studio/editor-core'
import { applyFirstFrame, readBoot } from './boot'
import { platformDefaultEol, defaultEolForPlatform } from './line-endings'
import { createTauriHostBridge, type TauriHostBridgeDeps } from './tauri-host-bridge'
import { DEFAULT_SHELL_STYLE, SHELL_COMMAND_GAP, SHELL_COMMAND_PADDING_LEFT } from '../shared/shell'

type Boot = { platform: 'win32' | 'darwin' | 'linux'; settings: string | null; mica: boolean }

function setBoot(boot: unknown): void {
  ;(window as unknown as Record<string, unknown>).__FEIYE_BOOT__ = boot
}

function fakeInvoke(handler: (command: string, args?: unknown) => unknown): {
  invoke: TauriHostBridgeDeps['invoke']
  calls: { command: string; args: unknown }[]
} {
  const calls: { command: string; args: unknown }[] = []
  const impl = async (command: string, args?: unknown): Promise<unknown> => {
    calls.push({ command, args })
    return handler(command, args)
  }
  return { invoke: impl as unknown as TauriHostBridgeDeps['invoke'], calls }
}

function fakeListen(): {
  listen: TauriHostBridgeDeps['listen']
  events: { event: string; handler: (payload: unknown) => void }[]
} {
  const events: { event: string; handler: (payload: unknown) => void }[] = []
  const impl = async (event: string, handler: (payload: unknown) => void) => {
    events.push({ event, handler })
    return vi.fn()
  }
  return { listen: impl as unknown as TauriHostBridgeDeps['listen'], events }
}

const SETTINGS_RAW = JSON.stringify({ version: 3, style: 'settings', theme: 'light' })

beforeEach(() => {
  const root = document.documentElement
  delete root.dataset['platform']
  delete root.dataset['style']
  delete root.dataset['mica']
  root.removeAttribute('style')
})

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__FEIYE_BOOT__
  const root = document.documentElement
  delete root.dataset['platform']
  delete root.dataset['style']
  delete root.dataset['mica']
  root.removeAttribute('style')
  vi.restoreAllMocks()
})

describe('readBoot（首帧启动对象读取/校验）', () => {
  it('合法形状原样返回；无 boot 返回 undefined', () => {
    const boot: Boot = { platform: 'darwin', settings: SETTINGS_RAW, mica: true }
    setBoot(boot)
    expect(readBoot()).toEqual(boot)
    delete (window as unknown as Record<string, unknown>).__FEIYE_BOOT__
    expect(readBoot()).toBeUndefined()
  })

  it('形状不对（缺字段/坏 platform/坏 settings/坏 mica）返回 undefined（不半信）', () => {
    for (const bad of [
      null,
      'x',
      {},
      { platform: 'linux2', settings: null, mica: false },
      { platform: 'win32', settings: 1, mica: false },
      { platform: 'win32', settings: null, mica: 'yes' },
    ]) {
      setBoot(bad)
      expect(readBoot(), JSON.stringify(bad)).toBeUndefined()
    }
  })
})

describe('boot → Tauri 桥首帧值（platform/settings.snapshot/shell.mica）', () => {
  it('有 boot：桥暴露 platform 原值、settings.snapshot() 原文、shell.mica', () => {
    setBoot({ platform: 'darwin', settings: SETTINGS_RAW, mica: true })
    const bridge = createTauriHostBridge({ invoke: fakeInvoke(() => null).invoke })
    expect(bridge.platform).toBe('darwin')
    expect(bridge.settings?.snapshot()).toBe(SETTINGS_RAW)
    expect(bridge.shell?.mica).toBe(true)
  })

  it('无 boot（浏览器/e2e/旧壳）：platform undefined、snapshot null、mica false（走原 fallback）', () => {
    const bridge = createTauriHostBridge({ invoke: fakeInvoke(() => null).invoke })
    expect(bridge.platform).toBeUndefined()
    expect(bridge.settings?.snapshot()).toBeNull()
    expect(bridge.shell?.mica).toBe(false)
  })
})

describe('applyFirstFrame（首帧前落 DOM）', () => {
  it('有 boot（darwin + style=settings + mica）：data-platform=mac、data-style=settings、data-mica=on，键位/EOL/shell metrics 同步', () => {
    setBoot({ platform: 'darwin', settings: SETTINGS_RAW, mica: true })
    const bridge = createTauriHostBridge({ invoke: fakeInvoke(() => null).invoke })
    applyFirstFrame(bridge)

    const root = document.documentElement
    expect(root.dataset['platform']).toBe('mac')
    expect(root.dataset['style']).toBe('settings')
    expect(root.dataset['mica']).toBe('on')
    expect(currentKeymapPlatform()).toBe('mac')
    expect(platformDefaultEol()).toBe(defaultEolForPlatform('darwin'))
    expect(root.style.getPropertyValue('--shell-titlebar-height')).not.toBe('')
    expect(root.style.getPropertyValue('--shell-command-gap')).toBe(`${SHELL_COMMAND_GAP}px`)
    expect(root.style.getPropertyValue('--shell-command-padding-left')).toBe(
      `${SHELL_COMMAND_PADDING_LEFT.mac}px`,
    )
  })

  it('无 boot：走原 fallback（win 缺省/默认皮/不设 mica），不回归', () => {
    applyFirstFrame(undefined)

    const root = document.documentElement
    expect(root.dataset['platform']).toBe('win')
    expect(root.dataset['style']).toBe(DEFAULT_SHELL_STYLE)
    expect(root.dataset['mica']).toBeUndefined()
    expect(currentKeymapPlatform()).not.toBe('mac')
    expect(platformDefaultEol()).toBe(defaultEolForPlatform(undefined))
    expect(root.style.getPropertyValue('--shell-command-padding-left')).toBe(
      `${SHELL_COMMAND_PADDING_LEFT.win}px`,
    )
  })

  it('mica=false 不置 data-mica；坏 settings 原文落默认皮（不崩）', () => {
    setBoot({ platform: 'win32', settings: '{', mica: false })
    const bridge = createTauriHostBridge({ invoke: fakeInvoke(() => null).invoke })
    applyFirstFrame(bridge)
    expect(document.documentElement.dataset['mica']).toBeUndefined()
    expect(document.documentElement.dataset['style']).toBe(DEFAULT_SHELL_STYLE)
    expect(document.documentElement.dataset['platform']).toBe('win')
  })
})

describe('R4-1a：settings/journal/shell 桥命令名与入参（crates/ipc 口径）', () => {
  it('settings：read→host_settings_read；write→host_settings_write {raw} 返回归一原文；flush 单向 {raw}', async () => {
    const { invoke, calls } = fakeInvoke((command) => {
      if (command === 'host_settings_read') return { raw: '{}', problem: 'ok' }
      if (command === 'host_settings_write') return '{"normalized":true}'
      return null
    })
    const bridge = createTauriHostBridge({ invoke })
    await expect(bridge.settings?.read()).resolves.toEqual({ raw: '{}', problem: 'ok' })
    await expect(bridge.settings?.write('{"a":1}')).resolves.toBe('{"normalized":true}')
    bridge.settings?.flush?.('{"a":2}')
    expect(calls).toEqual([
      { command: 'host_settings_read', args: undefined },
      { command: 'host_settings_write', args: { raw: '{"a":1}' } },
      { command: 'host_settings_flush', args: { raw: '{"a":2}' } },
    ])
  })

  it('journal：read/write/clear/flush 走 host_journal_*（write/flush 传 {entries}）', async () => {
    const entries = [
      { id: 'tab-1', name: 'a.md', text: 'draft', savedText: 'saved', updatedAt: 1 },
    ]
    const { invoke, calls } = fakeInvoke((command) => {
      if (command === 'host_journal_read') return entries
      return null
    })
    const bridge = createTauriHostBridge({ invoke })
    await expect(bridge.journal?.read()).resolves.toEqual(entries)
    await expect(bridge.journal?.write(entries)).resolves.toBeUndefined()
    await expect(bridge.journal?.clear()).resolves.toBeUndefined()
    bridge.journal?.flush?.(entries)
    expect(calls).toEqual([
      { command: 'host_journal_read', args: undefined },
      { command: 'host_journal_write', args: { entries } },
      { command: 'host_journal_clear', args: undefined },
      { command: 'host_journal_flush', args: { entries } },
    ])
  })

  it('settings.onChanged 订阅 host://settings/changed；shell.reportTitlebarColors 单向 host_shell_report_titlebar', async () => {
    const { invoke, calls } = fakeInvoke(() => null)
    const { listen, events } = fakeListen()
    const bridge = createTauriHostBridge({ invoke, listen })
    const seen: string[] = []
    const off = bridge.settings?.onChanged((raw) => seen.push(raw)) ?? (() => undefined)
    expect(events.map((e) => e.event)).toContain('host://settings/changed')
    events.find((e) => e.event === 'host://settings/changed')?.handler('{"raw":1}')
    expect(seen).toEqual(['{"raw":1}'])
    off()
    bridge.shell?.reportTitlebarColors({ color: '#fff', symbolColor: '#000' })
    expect(calls).toEqual([
      {
        command: 'host_shell_report_titlebar',
        args: { color: '#fff', symbolColor: '#000' },
      },
    ])
  })
})
