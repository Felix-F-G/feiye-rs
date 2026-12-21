/**
 * M1-241 一键恢复出厂设置：把「设置」这一整块写回出厂表。
 *
 * 口径（票面写死）：
 * - 出厂值只有一个源——`@md-studio/host` 的 `DEFAULT_SETTINGS`，这里不复制第二份数值；
 * - 外观（形状轴，M1-250）归这一份出厂表：漏了它，点「恢复出厂」会留在用户当前皮；
 * - 一次恢复**整份**（主题／侧栏／自动保存／编辑器全组），不支持按项恢复；
 * - **不碰最近打开**：那是「最近使用记录」不是设置项，恢复出厂不该清掉用户的历史位置；
 * - 走的还是 `SettingsStore.update`，所以订阅者（App 的 `settings` state）会立刻拿到
 *   新值、设置面板立即反映出厂值，和手工改任何一个开关是同一条链路。
 */
import {
  DEFAULT_SETTINGS,
  type SettingsPatch,
  type SettingsStore,
  type WorkspaceSettings,
} from '@md-studio/host'

/**
 * 出厂补丁：逐组从 `DEFAULT_SETTINGS` 取值（不用展开运算整体传，免得哪天出厂表多出
 * `recentFiles` 之外的键被静默漏掉——漏一个键就成「恢复了一半」）。
 */
export function defaultSettingsPatch(): SettingsPatch {
  return {
    style: DEFAULT_SETTINGS.style,
    theme: DEFAULT_SETTINGS.theme,
    sidebar: {
      width: DEFAULT_SETTINGS.sidebar.width,
      collapsed: DEFAULT_SETTINGS.sidebar.collapsed,
    },
    autosave: {
      enabled: DEFAULT_SETTINGS.autosave.enabled,
      intervalMs: DEFAULT_SETTINGS.autosave.intervalMs,
    },
    editor: {
      fontSize: DEFAULT_SETTINGS.editor.fontSize,
      focusMode: DEFAULT_SETTINGS.editor.focusMode,
      typewriterMode: DEFAULT_SETTINGS.editor.typewriterMode,
      // M1-261：恢复出厂也回到「开」——出厂值只有这一个源，不另写 `true`。
      activeLineHighlight: DEFAULT_SETTINGS.editor.activeLineHighlight,
    },
  }
}

/** 恢复出厂设置；返回恢复后的整份设置（订阅者会另外收到通知）。 */
export function resetSettingsToDefaults(store: SettingsStore): WorkspaceSettings {
  return store.update(defaultSettingsPatch())
}
