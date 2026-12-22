import { expect, test } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M1-91 dev 腿证据：大纲 worker 是真的活着在回包，且全程没有 worker 死亡留痕。
 *
 * 为什么需要这条（M1-64 教训的延续）：worker 腿出生即死时，调度器每键静默落同步兜底，
 * 界面形态与「worker 正常」一模一样——ui 断言看不出任何差别。所以这条不测大纲内容，
 * 只测「worker 被创建 + 真的收到过回包 + 没报 error + 没有 [diag] worker 死」，
 * 这是 dev 预打包解析条件修好与否的**唯一**可观测点。
 *
 * trace 手段：`addInitScript` 在应用脚本之前替换 `window.Worker`，包一层计数——
 * 不改产品代码，不挂产品测试桥开关（那会把证据面变成需要产品配合的东西）。
 * 判据机读：workers.created ≥1、posts ≥1、messages ≥1、errors = 0、diag 里 0 条死亡。
 */
const DOC = ['# 大纲 worker', '', '## 小标题', '', '正文一段。', '', ''].join('\n')

type Trace = {
  readonly created: number
  readonly posts: number
  readonly messages: number
  readonly errors: number
  readonly urls: readonly string[]
}

test.describe('M1-91：大纲 worker 腿解析条件（dev 腿）', () => {
  test('worker 真实回包、零 error、零 [diag] worker 死', async ({ page }) => {
    const diag: string[] = []
    page.on('console', (message) => {
      const text = message.text()
      if (text.includes('[diag]')) diag.push(text)
    })

    // 必须在 goto 之前注入：应用脚本一跑，`?worker` 构造器就拿着当时的 window.Worker
    await page.addInitScript(() => {
      const scope = window as unknown as {
        Worker: typeof Worker
        __m191Trace?: {
          created: number
          posts: number
          messages: number
          errors: number
          urls: string[]
        }
      }
      const Original = scope.Worker
      const trace = { created: 0, posts: 0, messages: 0, errors: 0, urls: [] as string[] }
      scope.__m191Trace = trace
      const Traced = function (this: unknown, url: string | URL, options?: WorkerOptions): Worker {
        const worker = new Original(url, options)
        trace.created += 1
        trace.urls.push(String(url))
        const post = worker.postMessage.bind(worker)
        worker.postMessage = ((message: unknown, transfer?: Transferable[]) => {
          trace.posts += 1
          if (transfer) post(message, transfer)
          else post(message)
        }) as Worker['postMessage']
        const add = worker.addEventListener.bind(worker)
        worker.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, opts?: unknown) => {
          if (type === 'message') {
            const wrapped = (event: Event): void => {
              trace.messages += 1
              if (typeof listener === 'function') listener.call(worker, event)
              else listener.handleEvent(event)
            }
            add(type, wrapped, opts as AddEventListenerOptions)
            return
          }
          if (type === 'error' || type === 'messageerror') {
            const wrapped = (event: Event): void => {
              trace.errors += 1
              if (typeof listener === 'function') listener.call(worker, event)
              else listener.handleEvent(event)
            }
            add(type, wrapped, opts as AddEventListenerOptions)
            return
          }
          add(type, listener, opts as AddEventListenerOptions)
        }) as Worker['addEventListener']
        return worker
      }
      scope.Worker = Traced as unknown as typeof Worker
    })

    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm191.md')

    // 截止点：大纲 worker 至少回过一次包（调度器 request → worker 结果）
    await page.waitForFunction(
      () => {
        const trace = (window as unknown as { __m191Trace?: Trace }).__m191Trace
        return Boolean(trace && trace.messages > 0)
      },
      undefined,
      { timeout: 15_000 },
    )

    const trace = await page.evaluate(
      () => (window as unknown as { __m191Trace?: Trace }).__m191Trace as Trace,
    )
    expect(trace.created).toBeGreaterThanOrEqual(1)
    expect(trace.urls.some((url) => url.includes('outline'))).toBe(true)
    expect(trace.posts).toBeGreaterThanOrEqual(1)
    expect(trace.messages).toBeGreaterThanOrEqual(1)
    // 出生即死是这一票的病根形态：error 计数必须为 0
    expect(trace.errors, `worker 报错：${JSON.stringify(trace)}`).toBe(0)
    // 留痕面在修好后必须是空的：有任何一条 outline-worker-death 都算红
    expect(diag.filter((text) => text.includes('outline-worker-death'))).toEqual([])
  })
})
