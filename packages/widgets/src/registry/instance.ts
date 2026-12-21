/**
 * `WidgetInstance` 的共用实现（DESIGN §1.4–§1.6）。
 *
 * 各 kind 的差别只有「怎么渲染」与「是不是块级」，生命周期同一套：
 * 同步 `create` → 整体 `innerHTML` 渲染 → 块级挂 `ResizeObserver` → `destroy` 后不再写 DOM。
 * Mermaid 是唯一的异步 kind（DESIGN §1.5）：先给骨架，可见时才真渲染，
 * 写 DOM 前过「未销毁 / 未 abort / 仍是当前这一代」三道闸。
 */
import type { MdNode } from '@md-studio/markdown-core'
import type { WidgetContext, WidgetInstance, WidgetKind } from '@md-studio/editor-core'
import type { RenderView, WidgetEnv } from '../render'
import type { InlineNode } from '../render/inline'
import type { TableCellNode, TableNode } from '../render/table'
import { contentKey as renderContentKey, imageErrorFallbackHtml, renderMermaidError, renderToHtml } from '../render'
import { lookupImageSize, rememberImageSize } from './image-size'
import { cachedSkeletonHeight, countLines, estimateHeight, mermaidHeightKey, readThemeMetrics, tableRowExtraHeight } from './metrics'

export interface NodeWidgetOptions {
  readonly kind: WidgetKind
  readonly placement: 'inline' | 'block'
  /** 已解析主题的渲染环境（`WidgetContext.theme` 在这里拼进去）。 */
  readonly env: WidgetEnv
  /** 是否给块级 widget 挂 `ResizeObserver`（默认块级挂）。 */
  readonly measure?: boolean
}

/** 交互元素上的动作，转成 Core/Host 能识别的 CustomEvent（DESIGN §2.3）。 */
export const WIDGET_ACTION_EVENT = 'md-widget-action'

/**
 * M1-65：`data-md-action="native"` ＝ 原生交互目标（details>summary 的 toggle），
 * editor 全链不认领：widget 吞事件保光标、click 监听不拦不派、Core 放行分支前置排除。
 * 值名与 editor-core `widget-adapter.ts` 的同名字面量一致——跨包常量不走 import
 * （ADR-0001 硬线，Chief 2026-11-16 裁定），一致性由 html-blocks e2e 守。
 * 该值只存在于编辑期 instance DOM 层，导出物没有。
 */
const NATIVE_ACTION = 'native'

/**
 * M1-65（同批契约）：`data-md-action="open-link"` ＝ 链接目标，对齐正文链接——
 * plain 单击吞（光标不动、widget 在，导航由 click 监听 preventDefault 拦）、
 * Ctrl+mousedown 放行进 CM6 links handler、contextmenu 放行（右键菜单）。
 * 值名 render 层（image.ts/inline.ts）与导出物本就使用，模块私有常量只收
 * instance DOM 层的盖标与分诊两处。
 */
const OPEN_LINK_ACTION = 'open-link'

/** 预取一屏，滚动时不至于每次看着骨架等（DESIGN §1.5 第 4 条）。 */
const DIAGRAM_ROOT_MARGIN = '200px'

/**
 * M1-146：未知尺寸图片占位盒的行数下限（量纲是行，不是像素）。图片源码只有 1 行，
 * 纯估高给的是一个行盒高，会被块 tile 的行盒 strut＋padding 吞掉（e2e 实测内容高
 * 27.19px＝假绿，QA 2026-11-22）。3 行盒＝正文段落量级，出处与估高函数同地基：
 * 行高×字号走主题 token（THEME_FALLBACK 兜底），主题缩放联动、不写死像素。对已
 * 实证几何（240×160 图）偏小——load 后内容自然下推展开，配合补偿锚方向自然；
 * 不用「默认宽高比×列宽」：instance 层无布局测量拿不到列宽，且对不撑满列宽的
 * 窄图会高估、把 load 跳幅反向放大。真实尺寸到手后清盒并进会话缓存，二次渲染零漂移。
 * M1-164：3 行盒量的是**内容区**（不含 padding）。tile 全局 box-sizing: border-box
 * （apps/desktop styles.css `*` 规则），`min-height` 写入值计入 `.md-widget--block` 的
 * 上下 `padding-block: var(--md-block-gap)`，写入面须补 2×blockGap——否则内容区被
 * padding 吃掉 1.18 行盒（修前 e2e 实测内容区 50px＝1.839 行盒，2026-11-23）。
 */
const IMAGE_LOADING_MIN_LINES = 3

/**
 * M1-161：Σ 表格 cell 内 `<br>` 数——两条渲染路都计，漏一条就是漏估：
 * ① mdast `break` 节点（cell 内硬换行，`render/inline.ts:72-73` 原样出 `<br>`）；
 * ② 行内 html 透传的 `<br>`／`<br/>`（`^<br\b` 前缀判定，`<b>` 等其他行内 html 不计）。
 * 只遍历 tableRow → tableCell 的后代（strong／link 等嵌套 inline 一并下钻）；
 * 纯 AST 静态计数，不需要布局信息（区别于「长文本换行量不可知」的已知残差）。
 */
/**
 * M1-161：Σ 表格 cell 内 `<br>` 数——两条渲染路都计，漏一条就是漏估：
 * ① mdast `break` 节点（`render/inline.ts:72-73` 原样出 `<br>`；源码路径不可达——
 *    GFM 管道表 cell 不跨行，break 仅程序化 AST 可达，但两条照盖不漏，QA review 附②）；
 * ② 行内 html 透传的 `<br>`／`<br/>`（`^<br\b` 前缀判定，`<b>` 等其他行内 html 不计）。
 * 只遍历 tableRow → tableCell 的后代（strong／link 等嵌套 inline 一并下钻）；
 * 纯 AST 静态计数，不需要布局信息（区别于「长文本换行量不可知」的已知残差）。
 * 入参用 `render/table.ts` 的结构化最小接口（同前例），mdast `Table` 同形可直传，不 import 'mdast'。
 */
function countCellBreaks(table: TableNode): number {
  let count = 0
  const walk = (node: InlineNode | TableCellNode): void => {
    for (const child of node.children ?? []) {
      if (child.type === 'break') count += 1
      else if (child.type === 'html' && /^<br\b/i.test(child.value ?? '')) count += 1
      walk(child)
    }
  }
  for (const row of table.children ?? []) {
    for (const cell of row.children ?? []) walk(cell)
  }
  return count
}

function findAction(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest('[data-md-action]') : null
}

/**
 * M1-65 盖标：给 html 沙箱内容里的原生交互元素补 `data-md-action`，让既有
 * findAction/ignoreEvent/放行链按值分诊——`details > summary` 盖 `native`
 *（原生 toggle，details 本体与相邻非交互元素不盖），带 href 的 `a` 盖
 * `open-link` + `data-href`（对齐正文链接，值＝href 原文）。
 * 只圈 `.md-html` 容器内部，不碰其它 kind 的 DOM（image 占位锚自带
 * open-link，无 data-href）。盖标只落编辑期 instance DOM 层：render/html.ts
 * 字符串层与导出物一个属性都不加（M0-9；导出管线共用 renderToHtml，walk.ts）。
 */
function stampNativeActions(root: HTMLElement): void {
  const host = root.querySelector<HTMLElement>('.md-html')
  if (host == null) return
  for (const summary of host.querySelectorAll<HTMLDetailsElement>('details > summary')) {
    if (!summary.hasAttribute('data-md-action')) summary.setAttribute('data-md-action', NATIVE_ACTION)
  }
  for (const anchor of host.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (anchor.hasAttribute('data-md-action')) continue
    anchor.setAttribute('data-md-action', OPEN_LINK_ACTION)
    anchor.setAttribute('data-href', anchor.getAttribute('href') ?? '')
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message
  return String(error)
}

export function createNodeWidget(ctx: WidgetContext, options: NodeWidgetOptions): WidgetInstance {
  const { kind, placement, env } = options
  const root = document.createElement(placement === 'inline' ? 'span' : 'div')
  root.className = `md-widget md-widget--${kind} md-widget--${placement}`
  root.setAttribute('data-md-kind', kind)

  let node: MdNode = ctx.node
  let source = ctx.source
  let destroyed = false
  let reportedAssetError = false
  let reportedRenderError = false
  // M1-92：img 加载失败（error 事件）的上报去重——与解析失败路径（reportedAssetError）
  // 互斥但独立计，update 换内容后允许下一次内容的首次失败再报。
  let reportedImgError = false
  let observer: ResizeObserver | null = null
  let lastHeight = 0

  // 异步出图的状态：generation 是竞态闸门（切块/更新即自增，旧结果一律丢弃）
  let generation = 0
  let diagramObserver: IntersectionObserver | null = null
  let mountRetried = false
  let readyPromise: Promise<void> | null = null
  let settleReady: (() => void) | null = null

  const view: RenderView = { env, mode: 'editor', placement }

  const current = (gen: number): boolean => !destroyed && !ctx.signal.aborted && gen === generation

  const beginReady = (): void => {
    if (readyPromise != null) return
    readyPromise = new Promise<void>((resolve) => {
      settleReady = resolve
    })
  }

  /** 收敛上一轮的 `ready`：销毁/更新时调用方不该被旧握手吊住。 */
  const finishReady = (): void => {
    settleReady?.()
    settleReady = null
    readyPromise = null
  }

  const cancelAsync = (): void => {
    generation += 1
    diagramObserver?.disconnect()
    diagramObserver = null
    mountRetried = false
    finishReady()
  }

  const runDiagram = async (
    placeholder: HTMLElement,
    gen: number,
    code: string,
    key: string,
    themeVariables: Readonly<Record<string, string>>,
  ): Promise<void> => {
    try {
      const svg = await env.diagram.render(code, key, themeVariables)
      // 三道闸：销毁 / abort / 已被下一次 update 顶替。竞态用例就压在这里。
      if (!current(gen)) return
      if (svg.length === 0) throw new Error('mermaid 渲染器返回空 SVG')
      env.cache.set(key, svg)
      placeholder.setAttribute('data-md-state', 'ready')
      placeholder.removeAttribute('aria-busy')
      placeholder.innerHTML = svg
      // M1-147：出图落地量真实盒高，按主题无关键（源码哈希）单独记入同一缓存；
      // 量到 0 / NaN 不记（jsdom、未连接、隐藏页），宁缺勿假，下次退行数估算。
      const measured = placeholder.getBoundingClientRect().height
      if (Number.isFinite(measured) && measured > 0) {
        env.cache.set(mermaidHeightKey(code), String(Math.round(measured)))
      }
      ctx.requestMeasure()
    } catch (error) {
      if (!current(gen)) return
      // 失败不吞内容：错误信息 + 源码（DESIGN §1.7），上报一次，不抛给编辑器
      root.innerHTML = renderMermaidError(errorMessage(error), source)
      if (!reportedRenderError) {
        reportedRenderError = true
        ctx.reportError(error)
      }
    } finally {
      if (gen === generation) finishReady()
    }
  }

  /**
   * 骨架已经在 DOM 里了，这里只负责「什么时候真渲染」。
   * 无 IntersectionObserver（jsdom / 老环境）就直接渲染；
   * createDOM 时节点还没插进文档（CM6 随后 insert），等一次微任务再看，避免块块都急渲染。
   */
  const startDiagram = (): void => {
    const placeholder = root.querySelector<HTMLElement>('.md-diagram[data-md-state="loading"]')
    if (placeholder == null) return
    const gen = generation
    const code = node.type === 'code' ? node.value : ''
    const key = placeholder.getAttribute('data-md-key') ?? ''
    const mapper = env.mermaidTheme
    const themeVariables = mapper == null ? {} : mapper(env.theme.tokens ?? {})
    const run = (): void => {
      void runDiagram(placeholder, gen, code, key, themeVariables)
    }

    beginReady()
    if (typeof IntersectionObserver === 'undefined') {
      run()
      return
    }
    if (!root.isConnected) {
      if (mountRetried) {
        run()
        return
      }
      mountRetried = true
      queueMicrotask(startDiagram)
      return
    }
    diagramObserver ??= new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        diagramObserver?.disconnect()
        diagramObserver = null
        run()
      },
      { rootMargin: DIAGRAM_ROOT_MARGIN },
    )
    diagramObserver.observe(placeholder)
  }

  /** 首帧估高：表格按行数、其余按源码行数；内联不占额外高度（DESIGN §1.6）。 */
  const measureEstimatedHeight = (): number => {
    if (placement === 'inline') return 0
    // 变量继承自主题容器；挂载前（jsdom / 首帧）读不到就退到 `:root`
    const host = root.isConnected ? root : root.ownerDocument.documentElement
    if (node.type === 'table') {
      // 表格按行数估计（表头 + 数据行），比源码行数少算分隔行（DESIGN §1.6）；
      // M1-161：cell 内 `<br>` 产生视觉第二行但不产生新 tableRow——行数加 Σcell 内
      // `<br>` 数，两条渲染路都计（mdast `break` 节点＋行内 html 透传，见 countCellBreaks）。
      const rows = Math.max(1, node.children?.length ?? 0)
      const brs = countCellBreaks(node)
      // M1-148：每行补单元格垂直 padding（--md-space-1 ×2）+ collapse 摊一条边框——
      // 旧公式只算行数×行高，系统性低估；长单元格换行量不可知，是已知残差（不设门）。
      // M1-161：padding 项仍按行数——`<br>` 只加文本行，不加行的 padding/border，
      // 跟着 brs 走会每处多算一个 tableRowExtraHeight（registry.test.ts 精确钉拦）。
      return (
        estimateHeight(rows + brs, readThemeMetrics(host), true) +
        rows * tableRowExtraHeight(host)
      )
    }
    return estimateHeight(countLines(source), readThemeMetrics(host), true)
  }

  const render = (): void => {
    if (destroyed || ctx.signal.aborted) return
    // 先取消上一轮的异步任务，再整体重渲染（更新后旧图不许回填）
    cancelAsync()
    // M1-146：摘掉上一轮的图片加载占位盒（update 换图后按新内容重挂，不许残留旧值）；
    // M1-149：定义后立刻调用——同步 complete 分支（:307-310）不挂 load 监听，
    // 旧占位盒若不在这里清就永远残留在已加载的图上（每轮 render 先清、本轮按需重挂）。
    const clearImageLoadingBox = (): void => {
      root.removeAttribute('data-md-image-loading')
      root.style.removeProperty('min-height')
    }
    clearImageLoadingBox()
    // M1-61：tile root 挂原始 markdown src 戳 `data-md-src`（值＝`![alt](src)` 的 src 原文，
    // 不带 md-asset://——那是 <img src> 的渲染事实；本属性只服务 Core 的 Ctrl+单击分派）。
    // 放 render() 里每次同步：update() 复用同一个 root，换图要跟着刷防 stale；
    // 节点不再是图（降级/换型）时摘掉，防误命中 Core 的分派链。
    if (node.type === 'image' && node.url.length > 0) root.setAttribute('data-md-src', node.url)
    else root.removeAttribute('data-md-src')
    const html = renderToHtml(node, view)
    // 渲染器不认这个节点（结构非法 / 尚未实现的 kind）：降级显示源码，不留空白、
    // 不吞内容、不抛（ADR-0001）。上报一次，供状态栏提示。
    if (html.length === 0 && source.length > 0) {
      const fallback = document.createElement('pre')
      fallback.className = 'md-widget__source'
      fallback.setAttribute('data-md-state', 'error')
      fallback.setAttribute('role', 'alert')
      fallback.textContent = source
      root.replaceChildren(fallback)
      if (!reportedRenderError) {
        reportedRenderError = true
        ctx.reportError(new Error(`render fallback for ${kind}`))
      }
      return
    }
    root.innerHTML = html
    // M1-65：html 沙箱内容补交互目标戳。只在 instance DOM 层（innerHTML 之后），
    // renderToHtml 的字符串层不动——导出共用该层，盖标绝不能漏进导出物。
    if (kind === 'html') stampNativeActions(root)
    // M1-92：img 挂载后加载失败（CSP 拦截、文件被移走等）降级成 unresolved 占位——
    // error 只握手不降级会让破图留在 DOM（ADR-0006「不出破图」）。要点：
    // ① 捕获渲染时点的 node：error 可能晚于 update 到达，占位必须用本张图的 url/alt；
    // ② img 被 innerHTML 换掉后不再是本 tile 的活图（root.contains=false），
    //    迟到 error 直接丢弃，不污染新内容——守卫相对 tile root 判，不依赖 document 连接；
    // ③ once＋降级即出 DOM＝不重试；上报去重走 reportedImgError（一次）。
    // data-md-src 在 tile root 上（M1-61），本替换只动 img 子元素，原文戳不动；
    // ready 握手的 error listener 职责不变（收敛 Promise），与本降级并存。
    if (node.type === 'image') {
      const renderedNode = node
      const img = root.querySelector<HTMLImageElement>('img.md-image')
      if (img != null) {
        img.addEventListener(
          'error',
          () => {
            if (destroyed || ctx.signal.aborted || !root.contains(img)) return
            img.outerHTML = imageErrorFallbackHtml(renderedNode)
            if (!reportedImgError) {
              reportedImgError = true
              ctx.reportError(new Error(`image load failed: ${renderedNode.url}`))
            }
          },
          { once: true, signal: ctx.signal },
        )
        // M1-146：加载前占位盒＋会话内自然尺寸缓存。img 无尺寸属性时盒高为 0，
        // lazy 又推迟加载——加载瞬间下方内容整段下跳（跳幅＝图片实际高度）。
        // 两段防御：① 会话缓存命中（同 URL 画过）→ 写 width/height 属性，浏览器
        // 按宽高比预留真盒（行内 tile 也受益：行盒高度不再随加载跳）；② 缓存未
        // 命中且块级 → tile 挂 min-height（估高函数与 IMAGE_LOADING_MIN_LINES 的
        // 3 行盒下限取大，见该常量的出处注；行内不挂：行高治理归段落行盒，
        // estimatedHeight 本就报 0）。
        // load／error 后原位清占位并 requestMeasure——补偿链照走（widget 只发测量
        // 请求，不自己改滚动），浏览器按真实几何重测。守卫用 current(gen)：update
        // 换图后旧图的迟到事件不许清掉新图的占位盒（对齐 M1-92 的迟到语义）。
        const gen = generation
        const src = img.getAttribute('src') ?? ''
        const cachedSize = lookupImageSize(src)
        if (cachedSize != null) {
          img.setAttribute('width', String(cachedSize.width))
          img.setAttribute('height', String(cachedSize.height))
        }
        if (img.complete && img.naturalWidth > 0) {
          // 浏览器缓存命中（同步拿到尺寸）：不挂占位，尺寸照记，供下次直接写属性
          if (img.naturalHeight > 0) rememberImageSize(src, img.naturalWidth, img.naturalHeight)
        } else {
          if (placement === 'block') {
            // 占位高＝估高函数与 3 行盒下限取大（见 IMAGE_LOADING_MIN_LINES 的出处注）。
            // M1-164：下限是**内容区** 3 行盒（不含 padding）；写入面是 border-box，补上
            // 下 padding-block（2×blockGap）后才等于常量语义。相邻块 tile 的 padding-start
            // 折叠（widgets.css）只会多备 16px，方向安全（占位略高、load 后跳幅只小不大）。
            // 估高分支量纲未动：图片源码恒 1 行，恒小于下限、不参与取大。
            const host = root.isConnected ? root : root.ownerDocument.documentElement
            const metrics = readThemeMetrics(host)
            const floorHeight =
              IMAGE_LOADING_MIN_LINES * metrics.lineHeight * metrics.fontSize +
              2 * metrics.blockGap
            const estimated = Math.max(measureEstimatedHeight(), floorHeight)
            if (estimated > 0) {
              root.setAttribute('data-md-image-loading', 'true')
              // min-height 是下限语义，写入取整必须向上（ceil）：round 在 1.8 token 下
              // 会把 3 行盒 floor（86.4）写成 86，下穿 M1-164 的 3 行盒下限（M1-216）。
              root.style.minHeight = `${Math.ceil(estimated)}px`
            }
          }
          img.addEventListener(
            'load',
            () => {
              if (!current(gen)) return
              if (img.naturalWidth > 0 && img.naturalHeight > 0)
                rememberImageSize(src, img.naturalWidth, img.naturalHeight)
              clearImageLoadingBox()
              ctx.requestMeasure()
            },
            { once: true, signal: ctx.signal },
          )
          img.addEventListener(
            'error',
            () => {
              // M1-92 的降级监听先挂先跑（img 已被换成 unresolved 占位），这里只清
              // 占位盒 + 请求重测：降级占位有自己的内容高度，min-height 不许残留
              if (!current(gen)) return
              clearImageLoadingBox()
              ctx.requestMeasure()
            },
            { once: true, signal: ctx.signal },
          )
        }
      }
    }
    // 未解析资源：占位已由 `renderToHtml` 输出，这里只做一次去重上报（ADR-0006）
    if (!reportedAssetError && root.querySelector('[data-md-state="unresolved"]') != null) {
      reportedAssetError = true
      ctx.reportError(new Error(`unresolved asset in ${kind}: ${String(source)}`))
    }
    // 缓存命中的图已由 `renderToHtml` 同步换成 SVG，这里不会找到骨架
    const skeleton = root.querySelector<HTMLElement>('.md-diagram__skeleton')
    if (skeleton != null) {
      // 骨架先占住高度，出图时下面的内容不跳（DESIGN §1.7）：M1-147——同源码有实测高
      // （切主题必 miss SVG、必见骨架）就直接用，miss 才退行数估算（首开真 miss 的残差
      // 是已知近似，M1-147 票面）。哈希源与 SVG cacheKey 同用 `node.value`。
      const code = node.type === 'code' ? node.value : ''
      const height = cachedSkeletonHeight(
        env.cache.get(mermaidHeightKey(code)),
        measureEstimatedHeight(),
      )
      if (height > 0) skeleton.style.height = `${Math.round(height)}px`
    }
    startDiagram()
  }

  render()

  root.addEventListener(
    'click',
    (event) => {
      const action = findAction(event.target)
      if (action == null) return
      // M1-65：native 目标不拦不派——原生 toggle 必须活着（现行「action 一律
      // preventDefault」会掐死 details 收展，这是 native 必须独立成值的硬理由）。
      if (action.getAttribute('data-md-action') === NATIVE_ACTION) return
      // widgets 永不自行打开链接：拦住默认导航，交给 Core → Host（DESIGN §2.3）
      event.preventDefault()
      const detail = {
        action: action.getAttribute('data-md-action'),
        href: action.getAttribute('href'),
      }
      root.dispatchEvent(new CustomEvent(WIDGET_ACTION_EVENT, { detail, bubbles: true }))
    },
    { signal: ctx.signal },
  )

  const shouldMeasure = options.measure ?? placement === 'block'
  if (shouldMeasure && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver((entries) => {
      const height = entries[0]?.contentRect.height ?? 0
      // 0.5px 阈值：抑制字体替换/滚动条出现导致的振荡（DESIGN §1.6）
      if (height > 0 && Math.abs(height - lastHeight) > 0.5) {
        lastHeight = height
        ctx.requestMeasure()
      }
    })
    observer.observe(root)
  }

  return {
    dom: root,

    update(nextNode: MdNode, nextSource: string): void {
      if (destroyed || ctx.signal.aborted) return
      const before = renderContentKey(node)
      node = nextNode
      source = nextSource
      if (renderContentKey(nextNode) === before) return
      reportedAssetError = false
      reportedRenderError = false
      // M1-92：update 换内容后，新内容的首张失败图允许重新上报（去重只管同一次渲染）
      reportedImgError = false
      render()
    },

    destroy(): void {
      if (destroyed) return
      destroyed = true
      generation += 1
      diagramObserver?.disconnect()
      diagramObserver = null
      finishReady()
      observer?.disconnect()
      observer = null
    },

    contentKey(): string {
      return `${kind}:${env.theme.id}:${renderContentKey(node)}`
    },

    estimatedHeight(): number {
      return measureEstimatedHeight()
    },

    // 交互元素由 Core 放行；其余事件 widget 自己吞，不打断光标（DESIGN §1.4）。
    // M1-65：native ＝「原生交互目标，editor 全链不认领」——盖标后 findAction 会
    // 命中，必须维持吞（与盖标前的 null 路径同效）；Core 放行分支亦前置排除同名值。
    // M1-65 订正（Chief 终裁 2026-11-16，QA e2e plain 腿打回）：open-link 分 ctrlKey——
    // plain mousedown／click 等一律吞（放行会让 CM6 内建落光标块首→活动块露源码摘
    // widget，QA 截图 sha256 d9bc58ec…），导航由 click 监听 preventDefault 拦；
    // Ctrl+mousedown 放行进 CM6 links handler（preview.ts:1108 唯一开链通道，与
    // adapter M1-61 分支同口径只认 ctrlKey，Windows 唯一目标）；contextmenu 维持
    // 放行（终裁枚举外，右键菜单 context-menu.ts:827 走 CM6 domEventHandlers，
    // image shell 含 a.md-image-src，吞了砸 M1-54 既有面——已群报请 Chief 追认）。
    // 其余戳值（code-lang 胶囊等）维持现行放行。Core 配套：M1-55 分支排除扩成
    // 「任何 data-md-action 戳」，两笔同批落库缺一即红（QA 双向推演核过）。
    ignoreEvent(event: Event): boolean {
      const action = findAction(event.target)
      if (action == null) return true
      const value = action.getAttribute('data-md-action')
      if (value === NATIVE_ACTION) return true
      if (value === OPEN_LINK_ACTION) {
        if (event.type === 'mousedown' && event instanceof MouseEvent && event.ctrlKey) return false
        if (event.type === 'contextmenu') return false
        return true
      }
      return false
    },

    get ready(): Promise<void> | undefined {
      // 异步图优先：导出/测试的握手要等它落地
      if (readyPromise != null) return readyPromise
      const img = root.querySelector('img')
      if (img == null) return undefined
      if (img.complete) return Promise.resolve()
      return new Promise<void>((resolve) => {
        const done = (): void => resolve()
        img.addEventListener('load', done, { once: true, signal: ctx.signal })
        img.addEventListener('error', done, { once: true, signal: ctx.signal })
        // abort 后 Promise 也要收敛，否则调用方（测试/导出握手）会挂住
        ctx.signal.addEventListener('abort', done, { once: true })
      })
    },
  }
}
