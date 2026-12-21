/**
 * `md-asset://` 的目录白名单（M0-16）。
 *
 * 协议处理器**只服务当前打开文档所在的目录及其子目录**：不放开整盘，也不靠
 * 「路径里没有 `..`」这种字符串判断。白名单随文档生命周期同步（打开 / 另存为 /
 * 关标签），渲染层每次把「当前所有文档路径」整体推过来，main 侧据此重建。
 *
 * 纯函数、不碰 fs：真正常驻的是 main 进程里的一个实例，判定逻辑全部在这里单测。
 */

import { assetRootKey, assetUrlToPath } from './asset-url'
import { toFileKey } from './windows-path'

export interface AssetWhitelist {
  /**
   * 用「当前打开的全部文档路径」重建白名单。
   *
   * 传空数组 = 没有任何可服务的目录（例如只剩未保存标签），一切请求 404。
   * 用整体替换而不是增删两个方法：少一个「忘了删」的泄漏点。
   */
  sync(docPaths: readonly (string | null | undefined)[]): void
  /** 当前允许的目录（原始大小写，诊断/测试用）。 */
  roots(): readonly string[]
  /** 绝对路径是否落在某个允许目录内（大小写不敏感、分隔符不敏感）。 */
  allows(absolutePath: string): boolean
}

export function createAssetWhitelist(): AssetWhitelist {
  /** 目录比较键 → 目录原样（展示与诊断用）。 */
  const entries = new Map<string, string>()

  return {
    sync(docPaths) {
      entries.clear()
      for (const docPath of docPaths) {
        if (!docPath) continue
        const key = assetRootKey(docPath)
        if (!key) continue
        if (entries.has(key)) continue
        // 展示用目录：比较键已经规范化过大小写与分隔符，这里只去掉尾部反斜杠
        // （盘根 `c:\` 必须保留，否则变成相对语义的 `c:`）
        const directory = key.replace(/\\+$/, '')
        entries.set(key, /^[a-z]:$/.test(directory) ? `${directory}\\` : directory)
      }
    },

    roots() {
      return [...entries.values()]
    },

    allows(absolutePath) {
      const key = toFileKey(absolutePath)
      for (const root of entries.keys()) {
        if (key === root) return true
        if (key.startsWith(root.endsWith('\\') ? root : `${root}\\`)) return true
      }
      return false
    },
  }
}

/**
 * 协议请求 → 允许读取的绝对路径；越界、非法 URL、文件不存在之外的任何异常都返回 null。
 *
 * 返回 null 时 main 侧回 404（未保存文档、相对路径越界都是正常路径，不报错）。
 */
export function resolveAssetRequest(
  url: string,
  whitelist: AssetWhitelist,
): string | null {
  const path = assetUrlToPath(url)
  if (!path) return null
  if (!whitelist.allows(path)) return null
  return path
}
