/**
 * 设置文件后端（M0-8）：main 进程用 userData 下的 `settings.json`。
 *
 * 校验/合并/夹范围全在 `settings.ts`（与渲染层共用一份），这里只解决「存在哪儿」：
 * - 损坏的文件**原样保留**并告警，不悄悄覆盖掉用户手改过的内容；
 * - v1 文件迁移成 v2 后立刻落盘，避免每次启动重迁；
 * - 写盘失败（只读盘/占用）不抛：本次会话的设置仍在内存里生效。
 */
import { readTextFileSync, writeTextFileSyncAtomic, type AppDataFileOptions } from './app-data-file'
import {
  createSettingsStore,
  serializeSettings,
  parseSettingsReport,
  type SettingsProblem,
  type SettingsStore,
} from './settings'

/**
 * 设置文件后端的可选项：`AppDataFileOptions`（告警/编码）+ m1-299 的平台轴。
 *
 * `platform` 只影响侧栏默认宽与坏值兜底（mac 新装 240）；缺省 `win32`，
 * main 进程显式传 `process.platform`——新装 240 必须穿过整条解析链，否则
 * 文件里没有 `sidebar.width` 时仍会落 win 的 300。
 */
export interface SettingsFileOptions extends AppDataFileOptions {
  readonly platform?: string
}

export interface SettingsFileStore extends SettingsStore {
  /** 启动时读文件的结果（`corrupt` / `unsupported-version` 需要告警）。 */
  readonly problem: SettingsProblem
  /** 设置文件的绝对路径（日志与「打开配置目录」用）。 */
  readonly path: string
}

export function createSettingsFileStore(
  path: string,
  options: SettingsFileOptions = {},
): SettingsFileStore {
  const raw = readTextFileSync(path, options)
  const { settings, problem } = parseSettingsReport(raw, options.platform)

  if (problem === 'corrupt' || problem === 'unsupported-version') {
    options.warn?.(
      `设置文件损坏或版本不认识（${path}），已回退默认值；原文件保留，可手工修复。`,
    )
  }

  const store = createSettingsStore(
    {
      read: () => raw,
      write: (value) => {
        try {
          writeTextFileSyncAtomic(path, value)
        } catch (error) {
          // 设置写不进去不该让编辑器崩；本次会话照常生效
          options.warn?.(`保存设置失败：${(error as Error).message}`)
        }
      },
    },
    { platform: options.platform },
  )

  if (problem === 'migrated') {
    // 迁移结果立刻落盘：下一次启动读到的就是当前版本（v3），不会每次启动都重迁
    try {
      writeTextFileSyncAtomic(path, serializeSettings(settings))
    } catch (error) {
      options.warn?.(`迁移设置文件失败：${(error as Error).message}`)
    }
  }

  return {
    get: store.get,
    update: store.update,
    applyExternal: store.applyExternal,
    subscribe: store.subscribe,
    problem,
    path,
  }
}
