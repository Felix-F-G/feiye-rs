/**
 * 宿主平台口径（m1-296，scope §9／gap §七）。
 *
 * 为什么要有这一层：平台判定只许两处——键位列（editor-core 的 `keymap.ts` seam，
 * 渲染层一处设定）与本文件（主进程的菜单／可见性分支）。散写
 * `process.platform === 'darwin'` 会让「哪些地方认 mac」没人说得清。
 *
 * 值域照 Node 原值，**不映射成 win/mac 短名**：
 * - Windows 仍是 `win32`（诊断行 `app-start.extra.platform` 的历史读数一字不变）；
 * - macOS 是 `darwin`（m1-296 之前的判据里没有这一档，现在显式列入值域）。
 *
 * 纯函数、不碰 Electron／Node API 以外的运行时（`process.platform` 由调用方传入），
 * 单测直接给字符串。
 */

/** 诊断／平台问答里认得的三档；其余平台归 `other`（Linux 不做产品目标，但容器要能跑）。 */
export const HOST_PLATFORMS = ['win32', 'darwin', 'linux'] as const

/** 值域＝三档已知平台 ＋ `other`（域外平台，诊断里如实标，不冒充 win）。 */
export type HostPlatform = (typeof HOST_PLATFORMS)[number] | 'other'

/** 任意 `process.platform` → 值域内的一档。 */
export function hostPlatformOf(platform: string): HostPlatform {
  return (HOST_PLATFORMS as readonly string[]).includes(platform)
    ? (platform as HostPlatform)
    : 'other'
}

/** 是否 macOS：菜单（最小应用菜单）与菜单栏可见性两处分支的唯一判据。 */
export function isMacHost(platform: string): boolean {
  return platform === 'darwin'
}
