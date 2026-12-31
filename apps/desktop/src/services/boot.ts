/**
 * R4-1a 首帧启动对象（`window.__FEIYE_BOOT__`）读取与首帧落地。
 *
 * Tauri 真壳用 `initialization_script` 在页面脚本前注入只读启动对象：
 * `window.__FEIYE_BOOT__ = { platform: 'win32'|'darwin'|'linux', settings: string|null, mica: boolean }`
 * （M4 裁定 ①，`docs/status/r4-decisions.md`）。同步首帧的唯一来源：旧 Electron 的
 * `settings.snapshot`/`platform`/`mica` 是 sendSync/argv，Tauri `invoke` 异步，首帧前拿不到。
 *
 * 无 boot（浏览器预览包 / e2e 浏览器腿）时 `readBoot()` 返回 undefined，
 * `tauri-host-bridge` 的 platform/settings.snapshot/shell.mica 回落到 undefined/null/false，
 * `applyFirstFrame` 走原 fallback（win 缺省、默认皮、无 mica）——不回归。
 */
import { parseSettings } from '@md-studio/host'
import { setKeymapPlatform } from '@md-studio/editor-core'
import type { HostApi } from '../shared/api'
import {
  resolveShellStyle,
  SHELL_COMMAND_GAP,
  SHELL_COMMAND_GROUP_GAP,
  SHELL_COMMAND_PADDING_LEFT,
  shellPlatformOf,
} from '../shared/shell'
import { defaultEolForPlatform, setPlatformDefaultEol } from './line-endings'
import { applyShellMetrics } from './shell-metrics'

export type BootPlatform = 'win32' | 'darwin' | 'linux'

export interface FeiyeBoot {
  readonly platform: BootPlatform
  /** `settings.json` 原文（`null` = 没有配置文件）；由 `parseSettings` 归一后消费。 */
  readonly settings: string | null
  /** Mica 握手值（旧 Electron 的 `MICA_ARGV_FLAG`）：true 才置 `data-mica='on'`。 */
  readonly mica: boolean
}

/**
 * 读并校验启动对象；缺失/形状不对返回 undefined（无 boot 腿保持现状）。
 *
 * **无 window 环境安全**（node 单测 / 非 DOM 运行）：`readBoot()` 无参在 node 下返回
 * undefined 而不是在默认参数里求值 `window` 抛 ReferenceError（R4-1a 回归：anchor-link.test
 * 是 node 环境，经 createTauriHostBridge → readBoot() 无参）。调用方可显式传 `win`。
 */
export function readBoot(win?: Window): FeiyeBoot | undefined {
  const w = win ?? (typeof window === 'undefined' ? undefined : window)
  if (w === undefined) return undefined
  const raw = (w as Window & { __FEIYE_BOOT__?: unknown }).__FEIYE_BOOT__
  if (typeof raw !== 'object' || raw === null) return undefined
  const candidate = raw as Record<string, unknown>
  const platform = candidate['platform']
  if (platform !== 'win32' && platform !== 'darwin' && platform !== 'linux') return undefined
  const settings = candidate['settings']
  if (settings !== null && typeof settings !== 'string') return undefined
  const mica = candidate['mica']
  if (typeof mica !== 'boolean') return undefined
  return { platform, settings, mica }
}

/**
 * 首帧前（React 挂载前）把桥/boot 读数落成 DOM 与模块状态：
 * - `platform` → 键位 seam（`setKeymapPlatform`）/默认 EOL（`setPlatformDefaultEol`）/`data-platform`；
 * - `settings.snapshot()` 原文 → `parseSettings(raw).style` → `data-style` + shell metrics；
 * - `shell.mica === true` → `data-mica='on'`（Mica 一次性握手，晚一帧会闪底色）。
 * 无桥（浏览器/e2e）走原 fallback：win 缺省、默认皮、无 mica、键位落 editor-core 探测口径。
 */
export function applyFirstFrame(bridge: HostApi | undefined, win?: Window): void {
  const w = win ?? (typeof window === 'undefined' ? undefined : window)
  if (w === undefined) return
  const doc = w.document
  const root = doc.documentElement
  const hostPlatform = bridge?.platform
  setKeymapPlatform(hostPlatform === undefined ? null : hostPlatform === 'darwin' ? 'mac' : 'win')
  setPlatformDefaultEol(defaultEolForPlatform(hostPlatform))
  const shellPlatform = shellPlatformOf(hostPlatform)
  root.dataset['platform'] = shellPlatform

  const raw = bridge?.settings?.snapshot()
  const initialSettings = raw ? parseSettings(raw) : undefined
  const initialStyle = resolveShellStyle(initialSettings?.style)
  root.dataset['style'] = initialStyle
  applyShellMetrics(initialStyle, hostPlatform)
  // R7-6 2.1.0：首帧带出护眼模式（无桥/无 boot 不置；后续 App effect 接管）。
  if (initialSettings?.eyeCare === true) root.dataset['eyeCare'] = '1'

  root.style.setProperty('--shell-command-gap', `${SHELL_COMMAND_GAP}px`)
  root.style.setProperty(
    '--shell-command-padding-left',
    `${SHELL_COMMAND_PADDING_LEFT[shellPlatform]}px`,
  )
  root.style.setProperty('--shell-command-group-gap', `${SHELL_COMMAND_GROUP_GAP}px`)

  if (bridge?.shell?.mica === true) root.dataset['mica'] = 'on'
}
