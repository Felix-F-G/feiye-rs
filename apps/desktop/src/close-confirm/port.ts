/**
 * M1-152 关窗确认的装配端口（渲染层）。
 *
 * 为什么要有这一层：`HostApi.close` 是 IPC 桥，浏览器腿根本没有 main（也就没有
 * close 事件）。组件只认这个端口，`available` 决定「这条腿到底会不会有人来问」。
 *
 * 产品路径上浏览器腿恒 `false`；e2e 的 L2 靠测试桥 `closeConfirm.open` 直接拉起
 * 弹窗，所以**弹窗组件本身不依赖这个端口可用**（判据文档的硬约束：L2 必须在
 * `App.tsx` 那条订阅腿之外也能跑）。
 */

import type { HostCloseAnswer, HostCloseBridge } from '../shared/api'

export interface CloseConfirmPort {
  /** 这条腿有没有 main 侧的 close 握手；`false` 时 `onPrompt` 永不回调。 */
  readonly available: boolean
  /** 订阅「要关窗了，N 个标签没存」；返回退订函数。 */
  onPrompt(listener: (unsaved: number) => void): () => void
  /** 回话三选一。端口不可用时是 no-op（浏览器腿 / 单文件预览包）。 */
  answer(choice: HostCloseAnswer): Promise<void>
}

const NO_OP_UNSUBSCRIBE = (): void => {}

/**
 * 浏览器腿 / 预览包 / 文件桥缺失：没有人会来问关窗。
 *
 * 这个实现故意**不抛错**：装配缺失时弹窗照旧可以经测试桥拉起（L2），生产路径则
 * 因为没人发 prompt 而永远停在 `idle`——不许用「调用即抛」把缺腿变成运行时崩溃。
 */
export const UNAVAILABLE_CLOSE_CONFIRM: CloseConfirmPort = {
  available: false,
  onPrompt: () => NO_OP_UNSUBSCRIBE,
  answer: () => Promise.resolve(),
}

/** Electron 腿：`HostApi.close` 在就接真 IPC。事件只透传数量，标签明细在渲染层。 */
export function createHostCloseConfirmPort(bridge: HostCloseBridge): CloseConfirmPort {
  return {
    available: true,
    onPrompt: (listener) => bridge.onPrompt((event) => listener(event.unsaved)),
    answer: (choice) => bridge.answer(choice),
  }
}
