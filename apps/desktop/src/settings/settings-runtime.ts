/**
 * 设置的运行时选择（M0-8）：Electron 走 main 进程的 `userData/settings.json`（IPC），
 * 浏览器预览包退回 localStorage。校验/夹范围两边同一份（`@md-studio/host`）。
 *
 * 为什么 Electron 要真落文件：用户清浏览器数据不该抹掉桌面端设置，多窗口也要看到同一份。
 */
import {
  createSettingsStore,
  type SettingsProblem,
  type SettingsStore,
  type ThemeMode,
  type WorkspaceSettings,
} from '@md-studio/host'
import type { HostSettingsBridge } from '../shared/api'
import { readHostBridge } from '../services/electron-file-service'
import { readHostPlatform } from '../services/shell-platform'
import { createLocalSettingsStore, detectLocalStorage, type KeyValueStorage } from './local-settings'

export interface SettingsRuntime {
  readonly store: SettingsStore
  /** 设置存在哪儿（状态栏/设置页展示，排障时有用）。 */
  readonly backend: 'userData' | 'localStorage' | 'memory'
  /**
   * 启动诊断：`corrupt` / `unsupported-version` 要告警，`migrated` 记一笔。
   * 首帧拿不到（同步快照不带这个字段），所以是异步的。
   */
  diagnose(): Promise<SettingsProblem>
  /** 别的窗口改了设置 → 回流到本窗口；浏览器模式返回 no-op 的取消函数。 */
  subscribeExternal(listener: (settings: WorkspaceSettings) => void): () => void
}

export interface SettingsRuntimeDeps {
  /** Electron 的设置桥；不传就自己从 `window.host` 探测。 */
  readonly bridge?: HostSettingsBridge
  /** 浏览器后端的存储；不传就探测 localStorage（隐私模式下退内存）。 */
  readonly storage?: KeyValueStorage | null
}

function detectBridge(): HostSettingsBridge | undefined {
  return readHostBridge()?.settings
}

/** 主题模式 → 真正生效的亮/暗（`system` 跟随操作系统）。纯函数，单测直接喂。 */
export function resolveTheme(mode: ThemeMode, systemPrefersDark: boolean): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode
  return systemPrefersDark ? 'dark' : 'light'
}

export function createSettingsRuntime(deps: SettingsRuntimeDeps = {}): SettingsRuntime {
  const bridge = 'bridge' in deps ? deps.bridge : detectBridge()

  if (bridge) {
    // 启动瞬间的同步快照：首帧就按用户宽度/主题渲染，不闪默认布局
    const snapshot = bridge.snapshot()
    // m1-299：平台轴进合并链（只影响非有限宽度回落到哪一档默认值）；快照本身已由
    // main 按同一平台归一，这里传平台是让「渲染层再写一次」与磁盘口径一致。
    const store = createSettingsStore(
      {
        read: () => snapshot,
        write: (value) => {
          // main 会再用同一套校验归一后落盘并广播；这里失败不影响本次会话
          void bridge.write(value).catch(() => undefined)
        },
      },
      { platform: readHostPlatform() },
    )
    return {
      store,
      backend: 'userData',
      diagnose: () =>
        bridge.read().then(
          (result) => result.problem,
          () => 'empty' as const,
        ),
      subscribeExternal: (listener) => {
        const off = bridge.onChanged((raw) => {
          listener(store.applyExternal(raw))
        })
        return off
      },
    }
  }

  const storage = 'storage' in deps ? deps.storage : detectLocalStorage()
  return {
    store: createLocalSettingsStore(storage ?? null),
    backend: storage ? 'localStorage' : 'memory',
    diagnose: () => Promise.resolve('ok'),
    subscribeExternal: () => () => undefined,
  }
}
