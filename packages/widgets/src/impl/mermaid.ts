/**
 * Mermaid → `DiagramRenderer` 适配器（DESIGN §2.2、D5；ADR-0005 修订；M1-63 修订）。
 *
 * 硬约束：
 * - **懒加载**：`import('mermaid')` 只在第一次真要出图时触发，主 bundle 零负担。
 * - **串行**：`mermaid.initialize` 是模块级全局配置（themeVariables 每渲染注入），
 *   队列保证「initialize 与 render」成对进行不被插队，否则并发图串色；
 *   队列是模块级的（不是 per-renderer），导出期与编辑期共用同一条。
 * - **私有容器（M1-63）**：每次渲染进自管的隐藏容器跑——mermaid 的 container 分支
 *   不做全局 id 清场，同文档同 key 的其他图（编辑期活 SVG、相邻相同图）不再被
 *   `getElementById(id).remove()` 删掉；导出物元素 id 不变（M0-9 口径不动）。
 * - **不读 DOM 采色**：配色只能来自注入的 `themeVariables`，mermaid 也不许自己量样式。
 *
 * 产物再过一次 DOMPurify svg profile（双保险，DESIGN §2.2），HTML 白名单不复用：
 * 那个白名单把 `svg` 整棵剔掉，因为用户 HTML 不收 svg。
 */
import { mermaidElementId } from '../render/mermaid'
import type { DiagramRenderer } from '../render/types'
import { createSvgSanitizer } from './sanitizer'

/** mermaid 的公开面只用到这两个方法；不引它的类型图，升级版本不牵连 typecheck。 */
interface MermaidApi {
  initialize(config: Record<string, unknown>): void
  /** 第三参 container：走 container 分支、跳过全局 id 清场（M1-63；dist :1289-1300）。 */
  render(id: string, text: string, svgContainingElement?: HTMLElement): Promise<{ svg: string }>
}

export interface MermaidRendererOptions {
  /** 覆盖加载器（单测用假实现；默认动态 `import('mermaid')`）。 */
  readonly loader?: () => Promise<MermaidApi>
  /** 覆盖 SVG 净化（默认用当前 `window` 建 DOMPurify svg profile）。 */
  readonly sanitizeSvg?: (svg: string) => string
  /** 单图超时，默认 5s（DESIGN §2.2：防恶意大图卡死）。 */
  readonly timeoutMs?: number
}

/** DESIGN §2.2 的配置基线；`themeVariables` 每次渲染前按注入值覆盖。 */
const BASE_CONFIG: Record<string, unknown> = {
  startOnLoad: false,
  securityLevel: 'strict',
  htmlLabels: false,
  flowchart: { htmlLabels: false },
  suppressErrorRendering: true,
  maxTextSize: 50_000,
  maxEdges: 500,
  theme: 'base',
}

async function defaultLoader(): Promise<MermaidApi> {
  const module = (await import('mermaid')) as unknown as { default?: MermaidApi }
  const api = module.default ?? (module as unknown as MermaidApi)
  if (typeof api.render !== 'function' || typeof api.initialize !== 'function') {
    throw new Error('mermaid 模块缺少 initialize()/render()')
  }
  return api
}

let defaultSanitizer: ((svg: string) => string) | null = null

/**
 * 默认净化：主窗口渲染层必有 `window`。
 * 没有 DOM 时**抛错而不是原样返回**（QA M0-4 顺手项）：fail-open 会让「忘了在渲染层调用」
 * 变成静默不净化，而 SVG 是唯一会把 mermaid 输出直接塞进 DOM 的路径。
 */
function sanitizeSvgByDefault(svg: string): string {
  const win = (globalThis as { window?: Window & { document: Document } }).window
  if (win == null) {
    throw new Error('mermaid SVG 净化需要 window（DOMPurify）；请在主窗口渲染层里调用')
  }
  defaultSanitizer ??= createSvgSanitizer(win)
  return defaultSanitizer(svg)
}

/**
 * 渲染必须有 document：私有容器要挂在真实树上（M1-63），mermaid 的布局测量也走它。
 * 没有 DOM 时**抛错而不是退回无容器分支**——那条分支入口做全局 id 清场（M1-63 病根），
 * fail-open 等于把 bug 留成一条静默路径。
 */
function renderDocument(): Document {
  const doc = (globalThis as { window?: Window & { document: Document } }).window?.document
  if (doc == null) {
    throw new Error('mermaid 渲染需要 window（私有容器挂载点）；请在主窗口渲染层里调用')
  }
  return doc
}

/**
 * 串行队列的任务：**对调用方暴露的结果**与**底层真实工作**分开。
 *
 * 分开是为了超时：`withTimeout` 只决定调用方多早拿到错误，底层 `mermaid.render` 该跑完还得跑完。
 * 队列尾部必须等 `underlying` settle，否则超时后下一张图会在「上一张还在往 document.body
 * 插临时节点、复用 id」的状态下并发启动（QA M0-4 必改 1 实测 `started=[1,2]`）。
 */
interface QueuedTask<T> {
  readonly exposed: Promise<T>
  readonly underlying: Promise<unknown>
}

/** 模块级串行队列：失败不堵后续任务。 */
let queueTail: Promise<unknown> = Promise.resolve()

/**
 * 等底层工作 settle，但**有上限**：超时已经把错误报给调用方，队列再给底层一个同样的宽限窗口。
 *
 * 为什么要上限：真卡死的 `render`（mermaid 内部死循环）如果不设界，会把之后所有图表
 * 永久堵在队尾——一张坏图拖垮整个编辑器。宽限耗尽后放行属于已知取舍：宁可极小概率
 * 让某张卡的图与下一张短暂共存，也不让队列变砖。
 *
 * **起点是调用方拿到错误之后**（QA M0-4 复验条件）：若从任务入队就起算，而宽限恰好等于
 * `timeoutMs`，计时器会和超时同时到点——宽限等于零，下一张仍会在上一张还在飞时启动。
 */
function settleWithin(work: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    const done = (): void => {
      clearTimeout(timer)
      resolve()
    }
    work.then(done, done)
  })
}

/** 只关心 settle，不关心值/错误。 */
const noop = (): void => undefined

function serialize<T>(start: () => Promise<QueuedTask<T>>, graceMs: number): Promise<T> {
  const started = queueTail.then(start, start)
  queueTail = started.then(
    // 先等 `exposed` settle（正常路径随 underlying 一起落；超时路径在 timeoutMs 落），
    // 宽限窗口从这一刻起算，而不是从任务入队起算。
    (job) => job.exposed.then(noop, noop).then(() => settleWithin(job.underlying, graceMs)),
    () => undefined,
  )
  return started.then((job) => job.exposed)
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`mermaid 渲染超时（${ms}ms）`)), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}

export function createMermaidRenderer(options: MermaidRendererOptions = {}): DiagramRenderer {
  const load = options.loader ?? defaultLoader
  const sanitizeSvg = options.sanitizeSvg ?? sanitizeSvgByDefault
  const timeoutMs = options.timeoutMs ?? 5_000
  let api: Promise<MermaidApi> | null = null

  return {
    render(code, key, themeVariables = {}) {
      return serialize(async () => {
        const mermaid = await (api ??= load())
        // mermaid 11 没有 per-render config：`themeVariables` 只能经 initialize 进去，
        // 而队列保证「initialize 与 render」之间不被别的图插队（否则会串色）。
        mermaid.initialize({ ...BASE_CONFIG, themeVariables: { ...themeVariables } })
        // 私有容器（M1-63）：container 分支不做全局 id 清场，编辑期活 SVG 与同文档
        // 同 key 的相邻图不再被删。容器必须挂在真实树上（mermaid 布局测量走 DOM），
        // 隐藏＋移出视口，不产生布局副作用；渲染 settle 后（无论成败）立即摘走。
        const doc = renderDocument()
        const container = doc.createElement('div')
        container.setAttribute('aria-hidden', 'true')
        const style = container.style
        style.position = 'absolute'
        style.left = '-99999px'
        style.top = '0'
        doc.body.appendChild(container)
        const underlying = (async () => {
          try {
            return await mermaid.render(mermaidElementId(key), code, container)
          } finally {
            container.remove()
          }
        })()
        // 超时只切断调用方的等待；底层进队尾，宁可后续图多等，也不并发踩共享状态。
        const exposed = withTimeout(underlying, timeoutMs).then(({ svg }) => sanitizeSvg(svg))
        return { exposed, underlying }
      }, timeoutMs)
    },
  }
}
