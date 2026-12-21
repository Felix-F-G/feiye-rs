import type { HostApi } from '../shared/api'
import { readHostBridge } from './electron-file-service'

/**
 * 本地图片白名单的渲染侧适配器（M0-16）。
 *
 * 渲染层不决定「能读哪些目录」——它只是把当前打开文档的路径整体推给 main，
 * 由 main 的协议处理器据此放行。浏览器预览包不注册任何协议，这里是空实现。
 */

export interface AssetRoots {
  /** 用「当前全部文档路径」整体替换 main 的白名单；空数组 = 一切 404。 */
  sync(docPaths: readonly (string | null | undefined)[]): void
}

const NOOP: AssetRoots = {
  sync(): void {
    // 浏览器没有主进程；相对图片走 `resolveAssetUrl` 的 baseUrl 降级
  },
}

export function createBrowserAssetRoots(): AssetRoots {
  return NOOP
}

export function createElectronAssetRoots(bridge: HostApi | undefined = readHostBridge()): AssetRoots {
  const assets = bridge?.assets
  if (!assets) return NOOP
  return {
    sync(docPaths: readonly (string | null | undefined)[]): void {
      const paths = docPaths.filter((path): path is string => typeof path === 'string' && path !== '')
      assets.sync(paths)
    },
  }
}
