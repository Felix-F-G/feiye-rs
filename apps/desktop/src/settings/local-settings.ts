/**
 * 渲染层的设置落地（M0-6）：localStorage 后端。
 *
 * 这里只解决「存在哪儿」，校验/合并/夹宽度全在 `@md-studio/host` 的
 * `settings.ts`。浏览器预览包与 Electron 渲染层都有 localStorage，所以两条
 * 交付路径都能「重启后恢复」。
 *
 * M0-8 起 Electron 走 main 进程的 userData 文件（typed IPC，见 `settings-runtime.ts`），
 * 这里的 localStorage 后端只留给浏览器预览包——用户清浏览器数据不该抹掉桌面端设置。
 */
import { createSettingsStore, type SettingsStore } from '@md-studio/host'

export const SETTINGS_STORAGE_KEY = 'hehymd:settings:v1'

/** 定名前的旧 key（M0-49）：建 store 时一次性读入迁移；之后不再读、不再写，字节原样保留。 */
export const LEGACY_SETTINGS_STORAGE_KEY = 'md-studio:settings:v1'

/** 最小存储接口（`Storage` 的子集，单测给假的）。 */
export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/**
 * 探测可用的 localStorage：隐私模式/企业策略下**访问即抛**，
 * 这里退成内存后端（本次会话生效，重启不保留），不让设置把 App 起不来。
 */
export function detectLocalStorage(scope: Window = window): KeyValueStorage | null {
  try {
    const storage = scope.localStorage
    const probe = '__md_studio_probe__'
    storage.setItem(probe, '1')
    storage.removeItem(probe)
    return storage
  } catch {
    return null
  }
}

/**
 * 定名迁移（M0-49）：新 key 无值而旧 key 有值 → 原文复制到新 key。
 * 字节级照抄（坏 JSON 也照抄，校验/兜底在 `@md-studio/host` 的 settings 层）；
 * 旧 key 不写不删（与 userData 迁移「旧目录不删不改」同一口径），写路径只落新 key。
 */
function migrateLegacySettingsKey(storage: KeyValueStorage): void {
  try {
    if (storage.getItem(SETTINGS_STORAGE_KEY) !== null) return
    const legacy = storage.getItem(LEGACY_SETTINGS_STORAGE_KEY)
    if (legacy !== null) storage.setItem(SETTINGS_STORAGE_KEY, legacy)
  } catch {
    // 存储访问被禁用等情况：迁移做不了就退默认值，别让设置挡启动
  }
}

export function createLocalSettingsStore(storage: KeyValueStorage | null): SettingsStore {
  if (!storage) {
    return createSettingsStore({ read: () => null, write: () => undefined })
  }
  migrateLegacySettingsKey(storage)
  return createSettingsStore({
    read: () => {
      try {
        return storage.getItem(SETTINGS_STORAGE_KEY)
      } catch {
        return null
      }
    },
    write: (value) => {
      storage.setItem(SETTINGS_STORAGE_KEY, value)
    },
  })
}
