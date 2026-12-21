/**
 * 渲染层大纲 Web Worker（M1-64 浏览器腿，Vite `?worker` 独立 chunk）。
 *
 * 适用面：e2e / 静态产物 perf (a) 腿 / 无 preload 的浏览器 runtime——http 同源下
 * worker-src 缺省回退 script-src 'self'，CSP 零改动。Electron 产线是 file://
 * origin，Chromium 拦 file:// worker，走 IPC 腿（host.outline → main worker_threads）；
 * 两腿与 jsdom 同步兜底共用同一份引擎（`@md-studio/host` 的 buildOutlineData）。
 *
 * 消息契约与主进程 worker 完全同形（shared/api.ts 的 HostOutlineWorkerIn/Out），
 * 坏入参静默丢弃（装配层已校验，这里是纵深防御），解析抛错按 requestId 回错误。
 */
import { buildOutlineData } from '@md-studio/host'
import type { HostOutlineWorkerIn, HostOutlineWorkerOut } from '../shared/api'

function post(message: HostOutlineWorkerOut): void {
  // DOM lib 下 self 是 Window，postMessage 形状不同；worker 作用域里取 Worker 的签名
  ;(self as unknown as Worker).postMessage(message)
}

self.addEventListener('message', (event: MessageEvent<HostOutlineWorkerIn>) => {
  const input = event.data
  if (
    !input ||
    input.kind !== 'build' ||
    typeof input.requestId !== 'number' ||
    !Number.isFinite(input.requestId) ||
    typeof input.tabId !== 'string' ||
    input.tabId === '' ||
    typeof input.text !== 'string'
  ) {
    return
  }
  try {
    post({ kind: 'result', requestId: input.requestId, data: buildOutlineData(input.tabId, input.text) })
  } catch (error) {
    post({
      kind: 'error',
      requestId: input.requestId,
      message: error instanceof Error ? error.message : String(error),
    })
  }
})
