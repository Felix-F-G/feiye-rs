// @vitest-environment jsdom
/**
 * `/registry` 的 seam 测试（DESIGN §6 S2）。
 *
 * 断言生命周期与降级：同步 create、占位→not 崩、去重上报、destroy 后不再写 DOM、
 * 首帧高度只走 `estimatedHeight()`（禁写死 px）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MdNode } from '@md-studio/markdown-core'
import type { WidgetContext } from '@md-studio/editor-core'
import { mermaidCacheKey } from '../render'
import { clearImageSizeCache, lookupImageSize } from './image-size'
import { createWidgetRegistry, THEME_FALLBACK, type WidgetDeps } from './index'
import { tableRowExtraHeight } from './metrics'
import { WIDGET_ACTION_EVENT } from './instance'

const katexHtml = '<span class="katex"><span class="katex-html">x</span></span>'

function makeDeps(overrides: Partial<WidgetDeps> = {}): WidgetDeps {
  return {
    math: { renderToString: () => katexHtml },
    diagram: { render: async () => '' },
    sanitize: (html) => html,
    cache: { get: () => undefined, set: () => {}, clear: () => {} },
    ...overrides,
  }
}

interface CtxOptions {
  node: MdNode
  source?: string
  resolveAsset?: (src: string) => string | null
  docPath?: string | null
  theme?: 'light' | 'dark'
  /** 本次实例的实际布局（`ctx.block`，M0-1 契约）：段落仅含图 → 块级。 */
  block?: boolean
}

function makeCtx(options: CtxOptions): {
  ctx: WidgetContext
  controller: AbortController
  errors: unknown[]
  measures: () => number
} {
  const controller = new AbortController()
  const errors: unknown[] = []
  let measured = 0
  const ctx: WidgetContext = {
    node: options.node,
    source: options.source ?? '',
    docPath: options.docPath ?? 'C:\\docs\\a.md',
    block: options.block ?? false,
    resolveAsset: options.resolveAsset ?? ((src) => `md-asset://doc/${src}`),
    reportError: (error) => errors.push(error),
    requestMeasure: () => {
      measured += 1
    },
    theme: options.theme ?? 'light',
    signal: controller.signal,
  }
  return { ctx, controller, errors, measures: () => measured }
}

const imageNode = (url: string, alt = ''): MdNode => ({ type: 'image', url, alt })
const mathNode = (value: string): MdNode => ({ type: 'math', value })
const inlineMathNode = (value: string): MdNode => ({ type: 'inlineMath', value })

/** 两列两行（含表头）的 GFM 表格，形状与 mdast 一致。 */
const tableNode = (rows: number): MdNode =>
  ({
    type: 'table',
    align: ['left', 'center'],
    children: Array.from({ length: rows }, (_, row) => ({
      type: 'tableRow',
      children: [0, 1].map((column) => ({
        type: 'tableCell',
        children: [{ type: 'text', value: `r${row}c${column}` }],
      })),
    })),
  }) as MdNode

describe('registry: 形态', () => {
  it('registers the six M0-3/M0-4/M0-15 kinds with their placement', () => {
    const registry = createWidgetRegistry(makeDeps())

    // 精确列表：少一个 kind 或漏注册都要红，不用 toContain 放宽
    expect([...registry.keys()].sort()).toEqual([
      'html',
      'image',
      'math-block',
      'math-inline',
      'mermaid',
      'table',
    ])
    // M1-71 落法②对账钉（@Widgets，Chief 群令认可）：六 kind placement 逐值钉死。
    // editor-core 测试侧 fixture 表 real-registry-placement.ts 依赖墙不许包 import、
    // 只能逐 kind 引本表（index.ts:104-112）——真声明一旦漂移，本钉先红，该表随本钉
    // 同步订正（Core 2026-11-16 口径：fixture 与真声明靠本钉锁死）。
    expect(registry.get('image')?.placement).toBe('inline')
    expect(registry.get('math-inline')?.placement).toBe('inline')
    expect(registry.get('math-block')?.placement).toBe('block')
    // 预览态只读表格：块级（编辑网格归 Core M0-2）
    expect(registry.get('table')?.placement).toBe('block')
    // 图永远块级；HTML 的 inline/block 由每次实例的 `ctx.block` 决定（DESIGN §1.8）
    expect(registry.get('mermaid')?.placement).toBe('block')
    expect(registry.get('html')?.placement).toBe('inline')
    // apiVersion 缺省即 1：widgets 不因运行时 import editor-core 破坏边界规则
    expect(registry.get('image')?.apiVersion).toBeUndefined()
  })
})

describe('registry: image', () => {
  it('renders the resolved asset url through ctx.resolveAsset', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx, errors } = makeCtx({
      node: imageNode('./pics/a.png', '图 A'),
      resolveAsset: (src) => `md-asset://doc/${src}`,
    })

    const widget = registry.get('image')!.create(ctx)

    expect(widget.dom.querySelector('img')?.getAttribute('src')).toBe('md-asset://doc/./pics/a.png')
    expect(widget.dom.querySelector('img')?.getAttribute('alt')).toBe('图 A')
    expect(errors).toHaveLength(0)
    expect(widget.estimatedHeight?.()).toBe(0)
  })

  // M1-61：tile root 的原始 markdown src 戳（`data-md-src`，Chief 终裁命名），
  // Core 的 Ctrl+单击分派面。值＝`![alt](src)` 的 src 原文，不带 md-asset://——
  // 那是 `<img src>` 的渲染事实，两个属性各管一件事（Core 定的分工）。
  it('tile root 带原始 markdown src（data-md-src）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: imageNode('./pics/a.png', '图 A') })

    const widget = registry.get('image')!.create(ctx)

    expect(widget.dom.getAttribute('data-md-src')).toBe('./pics/a.png')
  })

  it('update 换图后 data-md-src 跟着刷（root 复用，不许留旧值）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: imageNode('./a.png') })

    const widget = registry.get('image')!.create(ctx)
    widget.update?.(imageNode('./b.png'), '')

    expect(widget.dom.getAttribute('data-md-src')).toBe('./b.png')
  })

  it('非 image kind 的 tile 不带 data-md-src（裸属性选择器不误命中）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: mathNode('x^2') })

    const widget = registry.get('math-inline')!.create(ctx)

    expect(widget.dom.hasAttribute('data-md-src')).toBe(false)
  })

  it('falls back to the unresolved placeholder and reports once per content', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx, errors } = makeCtx({
      node: imageNode('./pics/a.png', '图 A'),
      resolveAsset: () => null,
    })

    const widget = registry.get('image')!.create(ctx)
    const placeholder = widget.dom.querySelector('[data-md-state="unresolved"]')

    expect(placeholder?.textContent).toContain('图 A')
    expect(errors).toHaveLength(1)

    widget.update?.(imageNode('./pics/a.png', '图 A'), '')
    expect(errors).toHaveLength(1)
  })

  // M1-92：img 挂载后加载失败（CSP 拦截、文件被移走）必须降级成 unresolved 占位——
  // error 只握手不降级会让破图留在 DOM（ADR-0006「不出破图」）。占位与同步解析失败同形；
  // data-md-src 挂在 tile root 上（M1-61），降级只动 img 子元素，原文必须原样保留。
  it('img error 后降级成 unresolved 占位，data-md-src 原文保留（M1-92）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx, errors } = makeCtx({ node: imageNode('./pics/a.png', '图 A') })

    const widget = registry.get('image')!.create(ctx)
    const img = widget.dom.querySelector('img.md-image')
    expect(img).not.toBeNull()

    img!.dispatchEvent(new Event('error'))

    expect(widget.dom.querySelector('img.md-image')).toBeNull()
    const placeholder = widget.dom.querySelector('.md-image--unresolved')
    expect(placeholder).not.toBeNull()
    expect(placeholder!.getAttribute('data-md-state')).toBe('unresolved')
    expect(placeholder!.textContent).toContain('图 A')
    // tile root 的原文戳不动（Core Ctrl+单击分派面）
    expect(widget.dom.getAttribute('data-md-src')).toBe('./pics/a.png')
    // root 本身存活＝文档行不删的渲染面（只换渲染形态，不动文档内容）
    expect(widget.dom.classList.contains('md-widget')).toBe(true)
    expect(errors).toHaveLength(1)
  })

  it('img error 只 warn 一次，降级后不反复重试（M1-92）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx, errors } = makeCtx({ node: imageNode('./pics/a.png', '图 A') })

    const widget = registry.get('image')!.create(ctx)
    const img = widget.dom.querySelector('img.md-image')!
    img.dispatchEvent(new Event('error'))
    // 降级后 img 已出 DOM：再打 error 不新增上报、不再改 DOM（不重试）
    img.dispatchEvent(new Event('error'))

    expect(errors).toHaveLength(1)
    expect(widget.dom.querySelectorAll('img.md-image')).toHaveLength(0)
    expect(widget.dom.querySelectorAll('.md-image--unresolved')).toHaveLength(1)
  })

  it('旧 img 的迟到 error 不污染 update 后的新内容（M1-92）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx, errors } = makeCtx({ node: imageNode('./a.png', '旧图') })

    const widget = registry.get('image')!.create(ctx)
    const staleImg = widget.dom.querySelector('img.md-image')!
    widget.update?.(imageNode('./b.png', '新图'), '')

    staleImg.dispatchEvent(new Event('error'))

    // 旧图 error 只该作用于已被替换的旧节点：新图完好、无占位、无上报
    expect(widget.dom.querySelector('img.md-image')?.getAttribute('src')).toBe('md-asset://doc/./b.png')
    expect(widget.dom.querySelector('.md-image--unresolved')).toBeNull()
    expect(errors).toHaveLength(0)
  })

  it('reports again when the content changes', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx, errors } = makeCtx({ node: imageNode('./a.png'), resolveAsset: () => null })

    const widget = registry.get('image')!.create(ctx)
    widget.update?.(imageNode('./b.png'), '')

    expect(errors).toHaveLength(2)
  })

  // ADR-0001：`placement` 是 kind 能力，`ctx.block` 是本次实例的实际布局。
  // 段落仅含一张图 → Core 给 block，widget 按块级容器 + 行高占位。
  it('switches to block layout when ctx.block is set for the same kind', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: imageNode('./a.png', '图 A'), block: true })

    const widget = registry.get('image')!.create(ctx)

    expect(widget.dom.tagName).toBe('DIV')
    expect(widget.dom.classList.contains('md-widget--block')).toBe(true)
    expect(widget.dom.classList.contains('md-widget--inline')).toBe(false)
    expect(widget.estimatedHeight?.()).toBeGreaterThan(0)
  })

  it('keeps block-only kinds block even if ctx.block is false', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: mathNode('x^2'), block: false })

    const widget = registry.get('math-block')!.create(ctx)

    expect(widget.dom.tagName).toBe('DIV')
    expect(widget.dom.classList.contains('md-widget--block')).toBe(true)
  })
})

// M1-146：图片加载前占位盒＋会话内自然尺寸缓存。机理：块级 tile 在 img 未 load 时
// 挂 min-height（估高函数与 3 行盒下限取大——纯估高只有单行盒，会被行盒 strut 吞掉），
// load/error 后原位清掉并
// requestMeasure（补偿链照走）；load 成功记 naturalWidth/Height 进会话缓存，同 URL
// 二次渲染写 width/height 属性——浏览器按宽高比预留，Tab 切换不再跳。
describe('registry: image 占位盒与尺寸缓存（M1-146）', () => {
  beforeEach(() => {
    clearImageSizeCache()
  })

  it('块级 tile 未 load 时有非零占位盒（估高函数取值，不写死 px）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({
      node: imageNode('./a.png', '图 A'),
      source: '![图 A](./a.png)',
      block: true,
    })

    const widget = registry.get('image')!.create(ctx)

    expect(widget.dom.getAttribute('data-md-image-loading')).toBe('true')
    const minHeight = Number.parseFloat(widget.dom.style.minHeight)
    expect(Number.isFinite(minHeight)).toBe(true)
    expect(minHeight).toBeGreaterThan(0)
  })

  it('占位盒不低于 3 行盒（段落量级下限；e2e 实证单行盒被行盒 strut 吞掉＝假绿，2026-11-22）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({
      node: imageNode('./a.png', '图 A'),
      source: '![图 A](./a.png)',
      block: true,
    })

    const widget = registry.get('image')!.create(ctx)

    // 3＝instance.ts 的 IMAGE_LOADING_MIN_LINES，这里留独立字面值钉住，防悄悄降回单行盒；
    // 高度由 THEME_FALLBACK（行高×字号）推导，不写死像素。
    const minHeight = Number.parseFloat(widget.dom.style.minHeight)
    expect(minHeight).toBeGreaterThanOrEqual(
      3 * THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize,
    )
  })

  // M1-164：占位高度语义钉死——「3 行盒」指**内容区**（不含 padding），Chief 2026-11-23 定案。
  // tile 全局 box-sizing: border-box（apps/desktop styles.css `*` 规则），`min-height` 写入值
  // 计入 `.md-widget--block` 的上下 `padding-block: var(--md-block-gap)`，故写入面补 2×blockGap。
  it('占位 min-height＝内容区 3 行盒＋上下 blockGap（border-box 写入面补偿，M1-164）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({
      node: imageNode('./a.png', '图 A'),
      source: '![图 A](./a.png)',
      block: true,
    })

    const widget = registry.get('image')!.create(ctx)

    // 换算公式独立重算（3＝IMAGE_LOADING_MIN_LINES 的字面值，防悄悄降回单行盒）：
    // 写入值 = ceil(3×行高×字号 + 2×blockGap)。修前写入面漏掉 2×blockGap，本用例红；
    // M1-216 起 ceil 取整（原 round）：round 在 token 值小数部分 <0.5 时写入值低于
    // 精确值，下穿下条用例的 content-box 下限契约，两条 M1-164 断言冲突。
    const minHeight = Number.parseFloat(widget.dom.style.minHeight)
    expect(minHeight).toBe(
      Math.ceil(
        3 * THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize + 2 * THEME_FALLBACK.blockGap,
      ),
    )
  })

  it('content-box 口径：写入值扣掉上下 padding 后即 3 行盒（取整尾差 <1px，M1-164）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({
      node: imageNode('./a.png', '图 A'),
      source: '![图 A](./a.png)',
      block: true,
    })

    const widget = registry.get('image')!.create(ctx)

    // 占位盒＝内容区 3 行行盒、不含 padding。写入值按 border-box 补了 2×blockGap，
    // 扣回后内容区不得低于 3 行盒，且不得多备超过取整进位（<1px）。
    const minHeight = Number.parseFloat(widget.dom.style.minHeight)
    const contentBox = minHeight - 2 * THEME_FALLBACK.blockGap
    const threeLines = 3 * THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize
    expect(contentBox).toBeGreaterThanOrEqual(threeLines)
    expect(contentBox - threeLines).toBeLessThan(1)
  })

  it('行内 tile 不挂占位盒（行高治理归段落行盒）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: imageNode('./a.png'), block: false })

    const widget = registry.get('image')!.create(ctx)

    expect(widget.dom.hasAttribute('data-md-image-loading')).toBe(false)
    expect(widget.dom.style.minHeight).toBe('')
  })

  it('load 后占位盒清掉、naturalWidth/Height 进会话缓存、重测请求发出', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx, measures } = makeCtx({ node: imageNode('./a.png'), block: true })

    const widget = registry.get('image')!.create(ctx)
    const img = widget.dom.querySelector('img.md-image')!
    const before = measures()
    Object.defineProperty(img, 'naturalWidth', { value: 800 })
    Object.defineProperty(img, 'naturalHeight', { value: 400 })
    img.dispatchEvent(new Event('load'))

    expect(widget.dom.hasAttribute('data-md-image-loading')).toBe(false)
    expect(widget.dom.style.minHeight).toBe('')
    expect(measures()).toBeGreaterThan(before)
    expect(lookupImageSize('md-asset://doc/./a.png')).toEqual({ width: 800, height: 400 })
  })

  it('同 URL 二次渲染 img 带 width/height 属性（Tab 切换受益）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const first = makeCtx({ node: imageNode('./a.png'), block: true })
    const widgetA = registry.get('image')!.create(first.ctx)
    const imgA = widgetA.dom.querySelector('img.md-image')!
    Object.defineProperty(imgA, 'naturalWidth', { value: 800 })
    Object.defineProperty(imgA, 'naturalHeight', { value: 400 })
    imgA.dispatchEvent(new Event('load'))

    const second = makeCtx({ node: imageNode('./a.png'), block: true })
    const widgetB = registry.get('image')!.create(second.ctx)
    const imgB = widgetB.dom.querySelector('img.md-image')!

    expect(imgB.getAttribute('width')).toBe('800')
    expect(imgB.getAttribute('height')).toBe('400')
  })

  it('error 降级后占位盒也清掉，不残留空盒（与 M1-92 降级并存）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx, errors } = makeCtx({ node: imageNode('./a.png'), block: true })

    const widget = registry.get('image')!.create(ctx)
    expect(widget.dom.getAttribute('data-md-image-loading')).toBe('true')
    widget.dom.querySelector('img.md-image')!.dispatchEvent(new Event('error'))

    expect(widget.dom.hasAttribute('data-md-image-loading')).toBe(false)
    expect(widget.dom.style.minHeight).toBe('')
    expect(widget.dom.querySelector('.md-image--unresolved')).not.toBeNull()
    expect(errors).toHaveLength(1)
  })

  it('旧图迟到 error 不清掉 update 后新图的占位盒（对齐 M1-92 迟到语义）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx, errors } = makeCtx({ node: imageNode('./a.png', '旧图'), block: true })

    const widget = registry.get('image')!.create(ctx)
    const staleImg = widget.dom.querySelector('img.md-image')!
    widget.update?.(imageNode('./b.png', '新图'), '')

    staleImg.dispatchEvent(new Event('error'))

    expect(widget.dom.getAttribute('data-md-image-loading')).toBe('true')
    expect(Number.parseFloat(widget.dom.style.minHeight)).toBeGreaterThan(0)
    expect(errors).toHaveLength(0)
  })

  // M1-149：update 换到同步 complete 的图（data: URI／浏览器缓存命中形态）走 :307-310
  // 分支——不挂 load 监听，旧占位盒若不在 render() 顶部清掉就永远残留在已加载的图上。
  it('update 换到同步 complete 的图后旧加载态不残留（M1-149）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: imageNode('./a.png'), block: true })

    const widget = registry.get('image')!.create(ctx)
    // 旧图走异步分支：占位盒先挂上
    expect(widget.dom.getAttribute('data-md-image-loading')).toBe('true')

    // jsdom 不解码图片：桩原型让所有 img 同步 complete（模拟缓存命中）
    const patch: Array<[string, () => number | boolean]> = [
      ['complete', () => true],
      ['naturalWidth', () => 800],
      ['naturalHeight', () => 400],
    ]
    const originals = patch.map(([name]) => [
      name,
      Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, name),
    ] as const)
    for (const [name, get] of patch) {
      Object.defineProperty(HTMLImageElement.prototype, name, { get, configurable: true })
    }
    try {
      widget.update?.(imageNode('./b.png', '新图'), '')

      // 修后：每轮 render 先清上一轮加载态；同步分支不挂新占位、也不许留旧占位
      expect(widget.dom.hasAttribute('data-md-image-loading')).toBe(false)
      expect(widget.dom.style.minHeight).toBe('')
      expect(widget.dom.querySelector('img.md-image')?.getAttribute('src')).toBe(
        'md-asset://doc/./b.png',
      )
    } finally {
      for (const [name, descriptor] of originals) {
        if (descriptor != null) {
          Object.defineProperty(HTMLImageElement.prototype, name, descriptor)
        } else {
          delete (HTMLImageElement.prototype as unknown as Record<string, unknown>)[name]
        }
      }
    }
  })
})

describe('registry: math', () => {
  it('renders inline math with displayMode false', () => {
    const calls: boolean[] = []
    const registry = createWidgetRegistry(
      makeDeps({
        math: {
          renderToString: (_tex, { displayMode }) => {
            calls.push(displayMode)
            return katexHtml
          },
        },
      }),
    )
    const { ctx } = makeCtx({ node: inlineMathNode('x^2') })

    const widget = registry.get('math-inline')!.create(ctx)

    expect(calls).toEqual([false])
    expect(widget.dom.querySelector('.katex')).not.toBeNull()
    expect(widget.estimatedHeight?.()).toBe(0)
  })

  it('renders block math with displayMode true and estimates height from theme vars', () => {
    document.documentElement.style.setProperty('--md-line-height', '2')
    document.documentElement.style.setProperty('--md-font-size', '10px')
    document.documentElement.style.setProperty('--md-block-gap', '4px')
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: mathNode('x'), source: '$$\nx\n$$' })

    const widget = registry.get('math-block')!.create(ctx)

    // 3 行 × 2 × 10px + 4px 块间距
    expect(widget.estimatedHeight?.()).toBe(64)
    document.documentElement.removeAttribute('style')
  })

  it('keeps the source in an error state when KaTeX throws', () => {
    const registry = createWidgetRegistry(
      makeDeps({
        math: {
          renderToString: () => {
            throw new Error('KaTeX parse error')
          },
        },
      }),
    )
    const { ctx } = makeCtx({ node: mathNode('\\frac{1}{'), source: '$$\n\\frac{1}{\n$$' })

    const widget = registry.get('math-block')!.create(ctx)
    const errorState = widget.dom.querySelector('[data-md-state="error"]')

    expect(errorState?.textContent).toContain('\\frac{1}{')
    expect(errorState?.getAttribute('role')).toBe('alert')
  })
})

describe('registry: 生命周期', () => {
  it('stops writing to the DOM after destroy', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx, controller } = makeCtx({ node: inlineMathNode('x') })
    const widget = registry.get('math-inline')!.create(ctx)
    const before = widget.dom.innerHTML

    widget.destroy()
    controller.abort()
    widget.update?.(inlineMathNode('y'), '')

    expect(widget.dom.innerHTML).toBe(before)
  })

  it('changes contentKey with the node content and keeps it stable otherwise', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: inlineMathNode('x') })
    const widget = registry.get('math-inline')!.create(ctx)
    const key = widget.contentKey?.()

    expect(widget.contentKey?.()).toBe(key)
    widget.update?.(inlineMathNode('x + 1'), '')
    expect(widget.contentKey?.()).not.toBe(key)
  })

  it('forwards actionable clicks as md-widget-action instead of opening links', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: imageNode('./a.png'), resolveAsset: () => null })
    const widget = registry.get('image')!.create(ctx)
    document.body.append(widget.dom)

    const seen: unknown[] = []
    widget.dom.addEventListener(WIDGET_ACTION_EVENT, (event) => {
      seen.push((event as CustomEvent).detail)
    })
    // 点链接内部的元素：`closest()` 仍能找到动作元素，且不触发 jsdom 的锚点导航桩
    const target = document.createElement('span')
    widget.dom.querySelector('[data-md-action="open-link"]')!.append(target)
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    target.dispatchEvent(click)

    expect(seen).toEqual([{ action: 'open-link', href: './a.png' }])
    // widgets 永不自己打开链接：默认导航被拦，交给 Core → Host
    expect(click.defaultPrevented).toBe(true)
    widget.destroy()
    widget.dom.remove()
  })

  it('image 占位锚 ignoreEvent 分 ctrlKey：plain/无型吞、Ctrl/contextmenu 放行（M1-65 订正，Chief 终裁 2026-11-16）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: imageNode('./a.png'), resolveAsset: () => null })
    const widget = registry.get('image')!.create(ctx)
    document.body.append(widget.dom)

    const link = widget.dom.querySelector('[data-md-action]')!
    expect(widget.ignoreEvent?.(new MouseEvent('click', { bubbles: true }) as Event)).toBe(true)
    // 原钉「actionable 放行」（无型 fake）→ 新契约 open-link 除 Ctrl mousedown／contextmenu 外一律吞。
    // 契约变更＝Chief 终裁 supersede「现行放行」，非期望写错（M1-34 纪律标注）。
    expect(widget.ignoreEvent?.({ target: link } as unknown as Event)).toBe(true)
    const at = (event: Event, target: Element): Event => {
      Object.defineProperty(event, 'target', { value: target })
      return event
    }
    // Ctrl+mousedown 放行（links/image 既有通道）＋contextmenu 放行（右键菜单 M1-54 image shell）
    expect(
      widget.ignoreEvent?.(at(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ctrlKey: true }), link)),
    ).toBe(false)
    expect(
      widget.ignoreEvent?.(at(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }), link)),
    ).toBe(false)

    widget.destroy()
    widget.dom.remove()
  })
})

describe('registry: metrics', () => {
  let deps: WidgetDeps

  beforeEach(() => {
    deps = makeDeps()
  })

  it('falls back to theme defaults when variables are missing', () => {
    const { ctx } = makeCtx({ node: mathNode('x'), source: 'x' })
    const widget = createWidgetRegistry(deps).get('math-block')!.create(ctx)

    expect(widget.estimatedHeight?.()).toBe(
      THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize + THEME_FALLBACK.blockGap,
    )
  })

  it('counts CRLF / CR sources as lines', () => {
    const { ctx } = makeCtx({ node: mathNode('x'), source: 'a\r\nb\rc' })
    const widget = createWidgetRegistry(deps).get('math-block')!.create(ctx)

    expect(widget.estimatedHeight?.()).toBe(
      3 * THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize + THEME_FALLBACK.blockGap,
    )
  })
})

describe('registry: 测量', () => {
  it('re-measures when the block resizes past the 0.5px threshold', () => {
    const observers: Array<{ callback: ResizeObserverCallback; disconnect: () => void }> = []
    const original = globalThis.ResizeObserver
    // jsdom 没有 ResizeObserver：这里注一个假的，验证回调到 requestMeasure 的连线
    globalThis.ResizeObserver = class {
      private readonly entry: { callback: ResizeObserverCallback; disconnect: () => void }
      constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, disconnect: vi.fn() }
        observers.push(this.entry)
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {
        this.entry.disconnect()
      }
    } as unknown as typeof ResizeObserver

    try {
      const registry = createWidgetRegistry(makeDeps())
      const { ctx, measures } = makeCtx({ node: mathNode('x'), source: 'x' })
      const widget = registry.get('math-block')!.create(ctx)

      observers[0]!.callback(
        [{ contentRect: { height: 40 } } as unknown as ResizeObserverEntry],
        {} as ResizeObserver,
      )
      expect(measures()).toBe(1)
      // 阈值内的抖动不触发重测
      observers[0]!.callback(
        [{ contentRect: { height: 40.2 } } as unknown as ResizeObserverEntry],
        {} as ResizeObserver,
      )
      expect(measures()).toBe(1)

      widget.destroy()
      expect(observers[0]!.disconnect).toHaveBeenCalledTimes(1)
    } finally {
      globalThis.ResizeObserver = original
    }
  })
})

describe('registry: table（M0-15）', () => {
  it('renders a read-only preview table inside a block widget', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx, errors } = makeCtx({
      node: tableNode(3),
      source: '|a|b|\n|-|-|\n|1|2|',
      block: true,
    })

    const widget = registry.get('table')!.create(ctx)

    expect(widget.dom.getAttribute('data-md-kind')).toBe('table')
    expect(widget.dom.classList.contains('md-widget--block')).toBe(true)
    expect(widget.dom.querySelectorAll('table thead th')).toHaveLength(2)
    expect(widget.dom.querySelectorAll('table tbody tr')).toHaveLength(2)
    expect(widget.dom.querySelector('th')?.textContent).toBe('r0c0')
    expect(errors).toHaveLength(0)
    // 表头 + 数据行按行高估计，不按源码行数（少算分隔行）
    expect(widget.estimatedHeight?.()).toBeGreaterThan(0)
  })

  // M1-148：表格估高补每行 padding/border 项——旧公式只算行数×行高，系统性低估。
  it('表格估高含每行单元格垂直 padding 与 collapse 边框项（M1-148）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: tableNode(4), source: '|a|b|', block: true })

    const widget = registry.get('table')!.create(ctx)

    // 4 行 × (行高×字号) + 块间距 + 4 行 × (上下 padding 2×4px + collapse 摊 1px)
    expect(widget.estimatedHeight?.()).toBe(
      4 * THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize +
        THEME_FALLBACK.blockGap +
        4 * 9,
    )
    widget.destroy()
  })

  // 形状断言（不钉死数值）：非换行表「估高 ≥ 实测 × 容差」；对照证明旧公式过不了这道门。
  it('非换行表估高 ≥ 理想实测 × 容差，纯行高公式达不到（M1-148）', () => {
    // token 值对齐 themes/src/tokens.ts 的 light 套（4px / 1px），走真 computedStyle 读取
    document.documentElement.style.setProperty('--md-space-1', '4px')
    document.documentElement.style.setProperty('--md-table-border-width', '1px')
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: tableNode(4), source: '|a|b|', block: true })

    try {
      const widget = registry.get('table')!.create(ctx)
      const rows = 4
      // 理想无换行实测：每行 = 行盒 + 上下 padding + collapse 摊一条水平边框
      const perRow =
        THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize + 2 * 4 + 1
      const measuredIdeal = rows * perRow + THEME_FALLBACK.blockGap

      expect(widget.estimatedHeight!()).toBeGreaterThanOrEqual(measuredIdeal * 0.95)
      // 判别力对照：纯行高旧公式低于同一道门（容差救不了漏项）
      expect(
        rows * THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize + THEME_FALLBACK.blockGap,
      ).toBeLessThan(measuredIdeal * 0.95)
      widget.destroy()
    } finally {
      document.documentElement.removeAttribute('style')
    }
  })

  it('degrades an illegal table to source text and reports once', () => {
    const registry = createWidgetRegistry(makeDeps())
    const illegal = { type: 'table', align: [], children: [] } as MdNode
    const { ctx, errors } = makeCtx({ node: illegal, source: '|a|', block: true })

    const widget = registry.get('table')!.create(ctx)
    const fallback = widget.dom.querySelector('pre.md-widget__source')

    expect(fallback?.textContent).toBe('|a|')
    expect(fallback?.getAttribute('data-md-state')).toBe('error')
    expect(fallback?.getAttribute('role')).toBe('alert')
    expect(errors).toHaveLength(1)

    // 同一份内容不重复上报
    widget.update?.(illegal, '|a|')
    expect(errors).toHaveLength(1)

    // 结构恢复 → 回到表格，源码降级消失
    widget.update?.(tableNode(2), '|a|b|\n|-|-|\n|1|2|')
    expect(widget.dom.querySelector('pre.md-widget__source')).toBeNull()
    expect(widget.dom.querySelector('table')).not.toBeNull()
  })

  it('stays stable over 100 create/destroy cycles (block widget always observes)', () => {
    const original = globalThis.ResizeObserver
    const observed: Element[] = []
    let disconnected = 0
    globalThis.ResizeObserver = class {
      constructor() {}
      observe(target: Element): void {
        observed.push(target)
      }
      unobserve(): void {}
      disconnect(): void {
        disconnected += 1
      }
    } as unknown as typeof ResizeObserver

    try {
      const registry = createWidgetRegistry(makeDeps())
      const host = document.createElement('div')
      document.body.append(host)
      const baseline = document.body.querySelectorAll('*').length

      for (let i = 0; i < 100; i += 1) {
        const { ctx } = makeCtx({ node: tableNode(3), block: true })
        const widget = registry.get('table')!.create(ctx)
        host.append(widget.dom)
        widget.destroy()
        widget.dom.remove()
      }

      expect(document.body.querySelectorAll('*').length).toBe(baseline)
      expect(observed).toHaveLength(100)
      expect(disconnected).toBe(100)
      host.remove()
    } finally {
      globalThis.ResizeObserver = original
    }
  })
})

// M1-161：表格估高行数＝tableRow 数＋Σcell 内 `<br>` 数——`<br>` 有两条渲染路，都在
// cell 内产生视觉第二行但不产生新 tableRow：mdast `break` 节点（inline.ts:72-73）与
// 行内 html 透传（:88-92）。padding 项仍按行数（M1-148）：<br> 只加文本行，不加行的
// padding/border——把 brs 并进 padding 乘数会每处多算 9px，第 1、3 条精确钉拦。
describe('registry: table 估高计 cell 内 <br>（M1-161）', () => {
  /** 3 行表：r1c0 放 nb 个 mdast `break`，r2c1 放 nh 个行内 html `<br>`（两条路＋多 cell）。
   *  纯字面量＋整体单一 `as MdNode`（照 tableNode 前例，不写内标——text/break 不在
   *  MdNode 六类白名单里，内标反而红）。 */
  const tableWithBr = (nb: number, nh: number): MdNode =>
    ({
      type: 'table',
      align: ['left', 'center'],
      children: [0, 1, 2].map((row) => ({
        type: 'tableRow',
        children: [0, 1].map((col) => ({
          type: 'tableCell',
          children: [
            { type: 'text', value: `r${row}c${col}` },
            ...(row === 1 && col === 0
              ? Array.from({ length: nb }, () => ({ type: 'break' }))
              : []),
            ...(row === 2 && col === 1
              ? Array.from({ length: nh }, () => ({ type: 'html', value: '<br>' }))
              : []),
          ],
        })),
      })),
    }) as MdNode

  it('公式精确钉：break＋html 两路都进行高项，padding 项仍按行数', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: tableWithBr(2, 1), source: '|a|b|', block: true })

    const widget = registry.get('table')!.create(ctx)

    // 3 行 + 3 个 <br> 各一行盒 + 块间距 + padding 项 3×rowExtra（不是 (3+3)×rowExtra）
    expect(widget.estimatedHeight?.()).toBe(
      (3 + 3) * THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize +
        THEME_FALLBACK.blockGap +
        3 * tableRowExtraHeight(),
    )
    widget.destroy()
  })

  it('判别力对照：旧算法（只数 tableRow）达不到同一期望（红自证静态形态）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: tableWithBr(2, 1), source: '|a|b|', block: true })

    const widget = registry.get('table')!.create(ctx)
    const lineBox = THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize
    const oldFormula = 3 * lineBox + THEME_FALLBACK.blockGap + 3 * tableRowExtraHeight()

    // 新算法恰比旧公式高 3 个行盒；「> 旧+2 行盒」保证接回旧算法必红
    expect(widget.estimatedHeight?.()).toBeGreaterThan(oldFormula + 2 * lineBox)
    widget.destroy()
  })

  it('估高侧差分（k≥2 整组，红自证形态）：Δ估高＝k×行盒，padding 不随 br 走', () => {
    const registry = createWidgetRegistry(makeDeps())
    const read = (nb: number, nh: number): number => {
      const { ctx } = makeCtx({ node: tableWithBr(nb, nh), source: '|a|b|', block: true })
      const widget = registry.get('table')!.create(ctx)
      const height = widget.estimatedHeight!()
      widget.destroy()
      return height
    }

    const lineBox = THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize
    // 单 <br>：Δ 恰 1 行盒（线性基准；旧算法此处 Δ=0，差值恰落判据内，故红自证不用单步）
    expect(read(1, 0) - read(0, 0)).toBeCloseTo(lineBox, 6)
    // 整组 0→3：break 路 3 个／html 路 3 个。若 padding 误随 br 走，Δ＝3×(行盒+9)，这两条必红
    expect(read(3, 0) - read(0, 0)).toBeCloseTo(3 * lineBox, 6)
    expect(read(0, 3) - read(0, 0)).toBeCloseTo(3 * lineBox, 6)
  })

  it('嵌套 inline 后代里的 <br> 也计（strong／link 内的 break 与 `<br/>`）', () => {
    const nested = {
      type: 'table',
      align: ['left'],
      children: [
        {
          type: 'tableRow',
          children: [
            {
              type: 'tableCell',
              children: [
                { type: 'strong', children: [{ type: 'text', value: 'x' }, { type: 'break' }] },
                {
                  type: 'link',
                  url: 'https://a.b',
                  children: [{ type: 'text', value: 'y' }, { type: 'html', value: '<br/>' }],
                },
              ],
            },
          ],
        },
      ],
    } as MdNode
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: nested, source: '|a|', block: true })

    const widget = registry.get('table')!.create(ctx)

    // 1 行 + 2 个嵌套 <br>（`<br/>` 同计）+ 块间距 + padding 项 1×rowExtra
    expect(widget.estimatedHeight?.()).toBe(
      (1 + 2) * THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize +
        THEME_FALLBACK.blockGap +
        1 * tableRowExtraHeight(),
    )
    widget.destroy()
  })

  it('反例：无 <br> 表与 M1-148 公式逐位一致（brs=0 不扰动现状）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: tableWithBr(0, 0), source: '|a|b|', block: true })

    const widget = registry.get('table')!.create(ctx)
    expect(widget.estimatedHeight?.()).toBe(
      3 * THEME_FALLBACK.lineHeight * THEME_FALLBACK.fontSize +
        THEME_FALLBACK.blockGap +
        3 * tableRowExtraHeight(),
    )
    widget.destroy()
  })
})

/**
 * 验收第 5 条：反复切块（create → destroy）100 次后 DOM 节点数与 observer 数都稳定。
 * 漏 `disconnect` 或把节点挂在别处不摘，这里立刻红。
 */
describe('registry: 反复切换不泄漏', () => {
  it('keeps the DOM node count stable and disconnects every observer over 100 cycles', () => {
    const original = globalThis.ResizeObserver
    const observed: Element[] = []
    let disconnected = 0
    globalThis.ResizeObserver = class {
      constructor(private readonly callback: ResizeObserverCallback) {
        void this.callback
      }
      observe(target: Element): void {
        observed.push(target)
      }
      unobserve(): void {}
      disconnect(): void {
        disconnected += 1
      }
    } as unknown as typeof ResizeObserver

    try {
      const registry = createWidgetRegistry(makeDeps())
      const host = document.createElement('div')
      document.body.append(host)
      const baseline = document.body.querySelectorAll('*').length

      for (let i = 0; i < 100; i += 1) {
        // 块级图片走 observer；行内不挂，两种形态都过一遍
        const { ctx } = makeCtx({ node: imageNode('./a.png', 'A'), block: i % 2 === 0 })
        const widget = registry.get('image')!.create(ctx)
        host.append(widget.dom)
        widget.destroy()
        widget.dom.remove()
      }

      expect(document.body.querySelectorAll('*').length).toBe(baseline)
      expect(observed).toHaveLength(50)
      expect(disconnected).toBe(50)
      host.remove()
    } finally {
      globalThis.ResizeObserver = original
    }
  })
})

/**
 * M0-4：异步出图的协议（DESIGN §1.5）。
 * 骨架 → 替换一次 → 测量；切块/销毁后旧结果一律不许回填。
 */
describe('registry: mermaid（M0-4）', () => {
  const mermaidNode = (value: string): MdNode => ({ type: 'code', lang: 'mermaid', value })
  const mermaidSource = (value: string): string => '```mermaid\n' + value + '\n```'
  const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

  it('replaces the skeleton with the svg once, caches it and re-measures', async () => {
    const keys: string[] = []
    const stored = new Map<string, string>()
    const registry = createWidgetRegistry(
      makeDeps({
        diagram: {
          render: async (_code, key) => {
            keys.push(key)
            return '<svg class="flowchart"><text>图</text></svg>'
          },
        },
        cache: {
          get: (key) => stored.get(key),
          set: (key, value) => stored.set(key, value),
          clear: () => stored.clear(),
        },
      }),
    )
    const { ctx, measures } = makeCtx({
      node: mermaidNode('flowchart TB\n A-->B'),
      source: mermaidSource('flowchart TB\n A-->B'),
      block: true,
    })

    const widget = registry.get('mermaid')!.create(ctx)

    // create 同步返回：先骨架
    const loading = widget.dom.querySelector('.md-diagram')!
    expect(loading.getAttribute('data-md-state')).toBe('loading')
    expect(loading.getAttribute('aria-busy')).toBe('true')

    await flush()

    const ready = widget.dom.querySelector('.md-diagram')!
    expect(ready.getAttribute('data-md-state')).toBe('ready')
    expect(ready.getAttribute('aria-busy')).toBeNull()
    expect(ready.querySelector('text')?.textContent).toBe('图')
    expect(keys).toHaveLength(1)
    expect([...stored.keys()]).toEqual(keys)
    expect(measures()).toBe(1)

    widget.destroy()
  })

  it('gives the skeleton the estimated height before the svg lands (DESIGN §1.7)', () => {
    const registry = createWidgetRegistry(
      makeDeps({ diagram: { render: async () => '<svg></svg>' } }),
    )
    const code = 'flowchart TB\n A-->B\n B-->C'
    const { ctx } = makeCtx({
      node: mermaidNode(code),
      source: mermaidSource(code),
      block: true,
    })

    const widget = registry.get('mermaid')!.create(ctx)
    const skeleton = widget.dom.querySelector<HTMLElement>('.md-diagram__skeleton')

    // 骨架先按主题度量占位（估高），出图时下面的内容才不跳；数值不写死
    expect(skeleton?.style.height).toMatch(/^\d+px$/)
    expect(Number.parseFloat(skeleton!.style.height)).toBe(widget.estimatedHeight!())

    widget.destroy()
  })

  // M1-147：实测高度按主题无关键（源码哈希）单独记入，SVG 仍按含主题键（Chief #24313）。
  it('records the measured box height under a theme-less key after the svg lands (M1-147)', async () => {
    const stored = new Map<string, string>()
    let svgKey = ''
    const registry = createWidgetRegistry(
      makeDeps({
        diagram: {
          render: async (_code, key) => {
            svgKey = key
            return '<svg class="flowchart"><text>图</text></svg>'
          },
        },
        cache: {
          get: (key) => stored.get(key),
          set: (key, value) => stored.set(key, value),
          clear: () => stored.clear(),
        },
      }),
    )
    const code = 'flowchart TB\n A-->B\n B-->C'
    const { ctx } = makeCtx({ node: mermaidNode(code), source: mermaidSource(code), block: true })

    const original = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = () =>
      ({ height: 188, width: 100 }) as unknown as DOMRect
    try {
      const widget = registry.get('mermaid')!.create(ctx)
      // 出图落地前什么都没有：高度只从成功路径记录，渲染本身不写
      expect(stored.size).toBe(0)
      await flush()

      const heightKeys = [...stored.keys()].filter((key) => key !== svgKey)
      expect(heightKeys).toHaveLength(1)
      expect(heightKeys[0]).toMatch(/^mermaid-height:/)
      expect(stored.get(heightKeys[0]!)).toBe('188')
      widget.destroy()
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original
    }
  })

  // 切主题（同一文档、同一 cache、同源码）：key 含 themeId 必 miss → 骨架重现，
  // 此时骨架高必须直接拿上一次实测高，不是行数估算（相对断言）。
  it('gives the theme-switch skeleton the previous measured height instead of the estimate (M1-147)', async () => {
    const stored = new Map<string, string>()
    let svgKey = ''
    const registry = createWidgetRegistry(
      makeDeps({
        diagram: {
          render: async (_code, key) => {
            svgKey = key
            return '<svg class="flowchart"><text>图</text></svg>'
          },
        },
        cache: {
          get: (key) => stored.get(key),
          set: (key, value) => stored.set(key, value),
          clear: () => stored.clear(),
        },
      }),
    )
    const code = 'flowchart TB\n A-->B\n B-->C'
    const { ctx } = makeCtx({ node: mermaidNode(code), source: mermaidSource(code), block: true })

    const original = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = () =>
      ({ height: 188, width: 100 }) as unknown as DOMRect
    try {
      // 第一画：出图量得 188
      const first = registry.get('mermaid')!.create(ctx)
      await flush()
      expect(stored.size).toBe(2)
      first.destroy()

      // 切主题：删 SVG 键模拟新主题首画；高度键主题无关、保留
      stored.delete(svgKey)
      const second = registry.get('mermaid')!.create(ctx)
      const skeleton = second.dom.querySelector<HTMLElement>('.md-diagram__skeleton')
      expect(skeleton).not.toBeNull()
      expect(skeleton!.style.height).toBe('188px')
      expect(Number.parseFloat(skeleton!.style.height)).not.toBe(second.estimatedHeight!())
      second.destroy()
      await flush()
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original
    }
  })

  // 量不到就不记（宁缺勿假，Chief 令：0 或 NaN 一律不记）。
  it('records nothing when the box measures 0 or NaN (M1-147)', async () => {
    const original = HTMLElement.prototype.getBoundingClientRect
    try {
      for (const height of [0, Number.NaN]) {
        const stored = new Map<string, string>()
        const registry = createWidgetRegistry(
          makeDeps({
            diagram: { render: async () => '<svg class="flowchart"><text>图</text></svg>' },
            cache: {
              get: (key) => stored.get(key),
              set: (key, value) => stored.set(key, value),
              clear: () => stored.clear(),
            },
          }),
        )
        const code = 'flowchart TB\n A-->B'
        const { ctx } = makeCtx({
          node: mermaidNode(code),
          source: mermaidSource(code),
          block: true,
        })
        HTMLElement.prototype.getBoundingClientRect = () =>
          ({ height, width: 100 }) as unknown as DOMRect
        const widget = registry.get('mermaid')!.create(ctx)
        await flush()
        expect(stored.size).toBe(1) // 只有 SVG 键，没有高度键
        widget.destroy()
      }
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original
    }
  })

  // 缓存命中（同步出 SVG）路径不变：无骨架、不调适配器、不做任何盒测量。
  it('keeps the cached-svg path free of skeleton measuring (M1-147)', () => {
    let rectCalls = 0
    let renderCalls = 0
    const code = 'flowchart TB\n A-->B'
    const key = mermaidCacheKey(code, 'light')
    const registry = createWidgetRegistry(
      makeDeps({
        diagram: {
          render: async () => {
            renderCalls += 1
            return '<svg/>'
          },
        },
        cache: {
          get: (lookup) => (lookup === key ? '<svg id="cached"><text>c</text></svg>' : undefined),
          set: () => {},
          clear: () => {},
        },
      }),
    )
    const original = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = () => {
      rectCalls += 1
      return { height: 0, width: 0 } as unknown as DOMRect
    }
    try {
      const { ctx } = makeCtx({ node: mermaidNode(code), source: code, block: true })
      const widget = registry.get('mermaid')!.create(ctx)

      expect(widget.dom.querySelector('text')?.textContent).toBe('c')
      expect(renderCalls).toBe(0)
      expect(rectCalls).toBe(0)
      widget.destroy()
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original
    }
  })

  it('never lets a late svg overwrite the block that replaced it', async () => {
    const pending: Array<(svg: string) => void> = []
    const registry = createWidgetRegistry(
      makeDeps({
        diagram: {
          render: () =>
            new Promise<string>((resolve) => {
              pending.push(resolve)
            }),
        },
      }),
    )
    const { ctx } = makeCtx({ node: mermaidNode('graph A'), source: 'A', block: true })

    const widget = registry.get('mermaid')!.create(ctx)
    // 编辑把这一块换成另一张图：旧任务还在飞
    widget.update?.(mermaidNode('graph B'), 'B')
    pending[0]!('<svg id="old"><text>old</text></svg>')
    await flush()

    // 旧结果被竞态闸门丢掉：还是新块的骨架，不是 old
    expect(widget.dom.querySelector('text')).toBeNull()
    expect(widget.dom.querySelector('.md-diagram')?.getAttribute('data-md-state')).toBe('loading')

    pending[1]!('<svg id="new"><text>new</text></svg>')
    await flush()

    expect(widget.dom.querySelector('text')?.textContent).toBe('new')
    widget.destroy()
  })

  it('writes neither dom nor cache after destroy', async () => {
    const stored = new Map<string, string>()
    // 用对象挂回调：直接 `let fn` 会被 TS 的控制流分析窄成 never（赋值发生在 Promise 执行器里）
    const deferred: { resolve?: (svg: string) => void } = {}
    const registry = createWidgetRegistry(
      makeDeps({
        diagram: {
          render: () =>
            new Promise<string>((resolve) => {
              deferred.resolve = resolve
            }),
        },
        cache: {
          get: (key) => stored.get(key),
          set: (key, value) => stored.set(key, value),
          clear: () => stored.clear(),
        },
      }),
    )
    const { ctx } = makeCtx({ node: mermaidNode('graph A'), source: 'A', block: true })

    const widget = registry.get('mermaid')!.create(ctx)
    widget.destroy()
    deferred.resolve?.('<svg><text>x</text></svg>')
    await flush()

    expect(widget.dom.querySelector('text')).toBeNull()
    expect(stored.size).toBe(0)
  })

  it('shows the source plus the parser message when the adapter rejects', async () => {
    const registry = createWidgetRegistry(
      makeDeps({
        diagram: {
          render: async () => {
            throw new Error('Parse error on line 1')
          },
        },
      }),
    )
    const source = mermaidSource('flowchart maybe')
    const { ctx, errors } = makeCtx({ node: mermaidNode('flowchart maybe'), source, block: true })

    const widget = registry.get('mermaid')!.create(ctx)
    await flush()

    const error = widget.dom.querySelector('[data-md-state="error"]')!
    expect(error.getAttribute('role')).toBe('alert')
    expect(error.textContent).toContain('Parse error on line 1')
    expect(error.textContent).toContain(source)
    expect(errors).toHaveLength(1)

    widget.destroy()
  })

  it('treats an empty adapter result as a failure instead of an empty block', async () => {
    const registry = createWidgetRegistry(makeDeps({ diagram: { render: async () => '' } }))
    const { ctx, errors } = makeCtx({ node: mermaidNode('graph A'), source: 'A', block: true })

    const widget = registry.get('mermaid')!.create(ctx)
    await flush()

    expect(widget.dom.querySelector('[data-md-state="error"]')).not.toBeNull()
    expect(errors).toHaveLength(1)
    widget.destroy()
  })

  it('uses a cached svg synchronously and skips the adapter', () => {
    let calls = 0
    const code = 'flowchart TB\n A-->B'
    const key = mermaidCacheKey(code, 'light')
    const registry = createWidgetRegistry(
      makeDeps({
        diagram: {
          render: async () => {
            calls += 1
            return '<svg/>'
          },
        },
        cache: {
          get: (lookup) => (lookup === key ? '<svg id="cached"><text>c</text></svg>' : undefined),
          set: () => {},
          clear: () => {},
        },
      }),
    )
    const { ctx } = makeCtx({ node: mermaidNode(code), source: code, block: true })

    const widget = registry.get('mermaid')!.create(ctx)

    expect(widget.dom.querySelector('text')?.textContent).toBe('c')
    expect(widget.dom.querySelector('.md-diagram')?.getAttribute('data-md-state')).toBe('ready')
    expect(calls).toBe(0)
    widget.destroy()
  })

  it('feeds the adapter the themeVariables built from injected tokens (ADR-0005 修订)', async () => {
    const seen: Array<Readonly<Record<string, string>> | undefined> = []
    const registry = createWidgetRegistry(
      makeDeps({
        diagram: {
          render: async (_code, _key, themeVariables) => {
            seen.push(themeVariables)
            return '<svg/>'
          },
        },
        theme: (mode) => ({ id: `t-${mode}`, mode, tokens: { '--md-accent': '#112233' } }),
        mermaidTheme: (tokens) => ({ primaryColor: tokens['--md-accent'] ?? '' }),
      }),
    )
    const { ctx } = makeCtx({
      node: mermaidNode('graph A'),
      source: 'A',
      block: true,
      theme: 'dark',
    })

    const widget = registry.get('mermaid')!.create(ctx)
    await flush()

    expect(seen).toEqual([{ primaryColor: '#112233' }])
    // 缓存 key 带 themeId：切主题必须重画
    expect(widget.contentKey?.()).toContain('t-dark')
    widget.destroy()
  })
})

describe('registry: 原始 HTML（M0-4）', () => {
  it('renders the sanitized markup inside the html widget', () => {
    const registry = createWidgetRegistry(
      makeDeps({ sanitize: (html) => html.replace(/<script>[\s\S]*?<\/script>/g, '') }),
    )
    const { ctx } = makeCtx({
      node: { type: 'html', value: '<div class="raw"><b>粗</b></div><script>alert(1)</script>' },
      source: '<div class="raw"><b>粗</b></div><script>alert(1)</script>',
    })

    const widget = registry.get('html')!.create(ctx)
    const host = widget.dom.querySelector('.md-html')!

    expect(host.querySelector('b')?.textContent).toBe('粗')
    expect(widget.dom.innerHTML).not.toContain('script')
    expect(widget.dom.getAttribute('data-md-kind')).toBe('html')
  })

  it('degrades to the source when sanitizing leaves nothing', () => {
    const registry = createWidgetRegistry(makeDeps({ sanitize: () => '' }))
    const { ctx, errors } = makeCtx({
      node: { type: 'html', value: '<script>alert(1)</script>' },
      source: '<script>alert(1)</script>',
    })

    const widget = registry.get('html')!.create(ctx)
    const fallback = widget.dom.querySelector('pre.md-widget__source')!

    expect(fallback.textContent).toContain('alert(1)')
    expect(widget.dom.querySelector('.md-html')).toBeNull()
    expect(errors).toHaveLength(1)
  })
})

describe('html 沙箱原生交互目标（M1-65）', () => {
  // M1-65 盖标只认 kind==='html' 且圈定 .md-html 容器内部；值集新增 'native'（与 editor-core
  // widget-adapter 同名字面量，一致性由 html-blocks e2e 守，不走跨包 import——Chief 2026-11-16 裁定）。
  const htmlWidget = (value: string) => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: { type: 'html', value }, source: value })
    const widget = registry.get('html')!.create(ctx)
    document.body.append(widget.dom)
    return widget
  }

  it('盖标：summary 盖 native，details 本体与相邻非交互元素不盖（红——当前无盖标）', () => {
    const widget = htmlWidget('<details><summary>展开</summary><p>正文</p></details>')

    const summary = widget.dom.querySelector('summary')!
    expect(summary.getAttribute('data-md-action')).toBe('native')
    // 盖标圈定交互元素本体：native 语义靠「值为 native」承载，容器不代盖
    expect(summary.closest('details')!.getAttribute('data-md-action')).toBeNull()
    expect(widget.dom.querySelector('p')!.getAttribute('data-md-action')).toBeNull()

    widget.destroy()
    widget.dom.remove()
  })

  it('盖标：a[href] 复用 open-link 并带 data-href，无 href 的 a 不盖（红——当前无盖标）', () => {
    const widget = htmlWidget('<p><a href="https://e.com/x">链</a><a id="bare">裸</a></p>')

    const link = widget.dom.querySelector('a[href]')!
    expect(link.getAttribute('data-md-action')).toBe('open-link')
    expect(link.getAttribute('data-href')).toBe('https://e.com/x')
    expect(widget.dom.querySelector('#bare')!.getAttribute('data-md-action')).toBeNull()

    widget.destroy()
    widget.dom.remove()
  })

  it('盖标随 update 重建仍同步（红——当前无盖标）', () => {
    const widget = htmlWidget('<details><summary>旧</summary></details>')
    widget.update?.({ type: 'html', value: '<details><summary>新</summary><p>x</p></details>' }, '')

    const summary = widget.dom.querySelector('summary')!
    expect(summary.textContent).toBe('新')
    expect(summary.getAttribute('data-md-action')).toBe('native')

    widget.destroy()
    widget.dom.remove()
  })

  it('盖标圈定 .md-html：image 占位锚不被补 data-href（守卫——现状绿，M1-21）', () => {
    const registry = createWidgetRegistry(makeDeps())
    const { ctx } = makeCtx({ node: imageNode('./missing.png'), resolveAsset: () => null })
    const widget = registry.get('image')!.create(ctx)

    const anchor = widget.dom.querySelector('[data-md-action="open-link"]')!
    expect(anchor.getAttribute('data-md-action')).toBe('open-link')
    expect(anchor.getAttribute('data-href')).toBeNull()
  })

  it('ignoreEvent：native 维持吞、非交互吞（守卫）；open-link 分 ctrlKey——plain/click 吞、Ctrl/contextmenu 放行（M1-65 订正，Chief 终裁 2026-11-16）', () => {
    const widget = htmlWidget(
      '<details><summary>开</summary></details><p><a href="https://e.com/x">链</a></p><p id="plain">段</p><span id="lang" data-md-action="code-lang">TS</span>',
    )
    const summary = widget.dom.querySelector('summary')!
    const link = widget.dom.querySelector('a[href]')!
    const plain = widget.dom.querySelector('#plain')!
    const lang = widget.dom.querySelector('#lang')!
    const at = (event: Event, target: Element): Event => {
      Object.defineProperty(event, 'target', { value: target })
      return event
    }

    // native：盖标后 findAction 命中 'native' 仍必须吞（M1-65 原腿守卫；红相时走「无标→null→吞」旧路径也真）
    expect(widget.ignoreEvent?.({ target: summary } as unknown as Event)).toBe(true)
    expect(widget.ignoreEvent?.({ target: plain } as unknown as Event)).toBe(true)
    // open-link plain mousedown：吞（红——现行放行；打回链＝放行→CM6 内建落光标块首→活动块露源码摘 widget，
    // QA 截图 sha256 d9bc58ec…。契约变更＝Chief 终裁 supersede「open-link 现行语义一字未改」，非期望写错）
    expect(
      widget.ignoreEvent?.(at(new MouseEvent('mousedown', { bubbles: true, cancelable: true }), link)),
    ).toBe(true)
    // open-link click 照吞（终裁枚举；导航拦截归 click 监听 preventDefault，不经 ignoreEvent）
    expect(widget.ignoreEvent?.(at(new MouseEvent('click', { bubbles: true, cancelable: true }), link))).toBe(true)
    // open-link Ctrl+mousedown：放行进 CM6 links handler（preview.ts:1108 唯一开链通道；
    // 与 adapter M1-61 分支同口径只认 ctrlKey，Windows 唯一目标）
    expect(
      widget.ignoreEvent?.(at(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ctrlKey: true }), link)),
    ).toBe(false)
    // contextmenu 维持放行（终裁枚举外；右键菜单 context-menu.ts:827 走 CM6 domEventHandlers，
    // image shell 明含 a.md-image-src——吞了砸 M1-54 既有面，已在群报请 Chief 追认）
    expect(
      widget.ignoreEvent?.(at(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }), link)),
    ).toBe(false)
    // 其余戳值现行放行不动：code-lang 胶囊（M0-25 既有通道，防本订正误伤）
    expect(widget.ignoreEvent?.({ target: lang } as unknown as Event)).toBe(false)

    widget.destroy()
    widget.dom.remove()
  })

  it('click：native 不拦不派（守卫——现状经 action==null 早退真）；open-link 拦截并派发（红）', () => {
    const widget = htmlWidget(
      '<details><summary>开</summary></details><p><a href="https://e.com/x">链</a></p>',
    )
    const seen: unknown[] = []
    widget.dom.addEventListener(WIDGET_ACTION_EVENT, (event) => {
      seen.push((event as CustomEvent).detail)
    })

    // 原生 toggle 不许被掐：不 preventDefault、不派发
    const nativeClick = new MouseEvent('click', { bubbles: true, cancelable: true })
    widget.dom.querySelector('summary')!.dispatchEvent(nativeClick)
    expect(nativeClick.defaultPrevented).toBe(false)
    expect(seen).toEqual([])

    // open-link 复用既有动作链：拦默认导航＋派发（红——当前无标，早退后两断言皆假）
    const target = document.createElement('span')
    widget.dom.querySelector('a[href]')!.append(target)
    const linkClick = new MouseEvent('click', { bubbles: true, cancelable: true })
    target.dispatchEvent(linkClick)
    expect(seen).toEqual([{ action: 'open-link', href: 'https://e.com/x' }])
    expect(linkClick.defaultPrevented).toBe(true)

    widget.destroy()
    widget.dom.remove()
  })
})
