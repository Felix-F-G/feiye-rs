/**
 * M1-21 保存失败注入 store（签名冻结于 M1-21 票面「接口裁定」节：Host 提案、
 * Architect 评审通过、Chief 批准）。
 *
 * 只进浏览器 runtime 装配：组合根（services/index.ts 浏览器分支）建 store，把
 * `take()` 接进 `BrowserFileServiceDeps.saveFault`；Electron 适配器不接。产品路径
 * 不挂桥——store 仅经测试桥的 `saveFailure` 组暴露（App.tsx，`?e2e=1` 才装桥）。
 *
 * 语义（Chief 三钉，store 面）：`once` 被 `take()` 消费即归零；`always` 持续到
 * `restore()`；未注入时 `take()` 返回 null（零行为变化）。
 */

export type SaveFaultMode = 'once' | 'always'

export interface SaveFaultStore {
  /** 注入失败：`once` 单次（被消费即归零）/ `always` 持续（到 restore）。 */
  arm(mode: SaveFaultMode, message?: string): void
  /** 清除注入（once/always 通用），恢复真实保存路径。 */
  restore(): void
  /** 保存入口先问：有注入返回待抛的错误（once 取走即归零），无注入返回 null。 */
  take(): Error | null
}

export function createSaveFaultStore(): SaveFaultStore {
  let mode: SaveFaultMode | null = null
  let message = ''
  return {
    arm(next, msg = '') {
      mode = next
      message = msg
    },
    restore() {
      mode = null
      message = ''
    },
    take() {
      if (mode === null) return null
      const error = new Error(message)
      if (mode === 'once') {
        mode = null
        message = ''
      }
      return error
    },
  }
}
