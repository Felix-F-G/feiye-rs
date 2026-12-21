// @vitest-environment jsdom
/**
 * `/impl` Mermaid 适配器的 seam 测试（DESIGN §6 S2；M0-4 验收第 7 条，ADR-0005 修订口径）。
 *
 * 前一半用**真 mermaid 11.17.2**，压的是「配色只来自注入的 themeVariables」：
 * ① 同一 mapper 两次 → 同输出；② 只差 token 值的两个 mapper → 输出必须不同；
 * ③ 渲染过程不调 `getComputedStyle`；④ 自身再净化一遍。
 * 后一半用假加载器，压超时、串行、懒加载与失败不堵队列——那些与 mermaid 内部实现无关。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mermaidCacheKey, mermaidElementId } from '../render/mermaid'
import { createMermaidRenderer } from './mermaid'

/**
 * jsdom 没有 SVG 布局 API，mermaid 量文字宽时会直接抛。
 * 真实浏览器（编辑期/导出链）都有，这里只补最小桩，不是产品代码的一部分。
 */
function installSvgMeasureStubs(): () => void {
  const proto = SVGElement.prototype as unknown as {
    getBBox?: () => { x: number; y: number; width: number; height: number }
    getComputedTextLength?: () => number
  }
  const hadBox = 'getBBox' in proto
  const hadLength = 'getComputedTextLength' in proto
  proto.getBBox = () => ({ x: 0, y: 0, width: 120, height: 24 })
  proto.getComputedTextLength = function (this: SVGElement): number {
    return Math.max(8, (this.textContent ?? '').length * 8)
  }
  const elementProto = Element.prototype as unknown as { getBBox?: () => unknown }
  const hadElementBox = 'getBBox' in elementProto
  elementProto.getBBox = proto.getBBox
  return () => {
    if (!hadBox) delete proto.getBBox
    if (!hadLength) delete proto.getComputedTextLength
    if (!hadElementBox) delete elementProto.getBBox
  }
}

/** 冲若干轮微任务：用于「队列是否已放行」这类只靠 promise 链推进的断言。 */
async function flushMicrotasks(rounds = 12): Promise<void> {
  for (let index = 0; index < rounds; index += 1) await Promise.resolve()
}

const CODE = 'flowchart TB\n A[开始] --> B{判断}\n B -->|是| C[结束]'

/** 两套只有颜色值不同的 token（模拟 light/dark 的 mermaid 映射结果）。 */
const LIGHT: Record<string, string> = {
  primaryColor: '#112233',
  primaryTextColor: '#ffffff',
  primaryBorderColor: '#112233',
}
const DARK: Record<string, string> = {
  primaryColor: '#ffee00',
  primaryTextColor: '#000000',
  primaryBorderColor: '#ffee00',
}

/**
 * 这组跑**真的** mermaid + jsdom 布局，单条正常 ~0.9s；整仓 68 worker 并发时实测可到 8.5s，
 * 撞 vitest 默认 5s 超时变成假红（M0-26 收口后 QA 定性为偶发：两文件自 `d711269` 起
 * git log/diff 全空，基线树 873ms 过、HEAD 单文件连跑 5/5 过、整仓复跑全绿）。
 * 所以只放宽这组的超时到 15s，断言一条不改——放宽的是环境余量，不是验收口径。
 */
describe('impl: 真 Mermaid 适配器', { timeout: 60_000 }, () => {
  let restore: () => void
  beforeAll(() => {
    restore = installSvgMeasureStubs()
  })
  afterAll(() => {
    restore()
  })

  it('同一 mapper 连续渲染两次输出相同（不吃全局状态）', async () => {
    const renderer = createMermaidRenderer()

    const first = await renderer.render(CODE, 'stable-key', LIGHT)
    const second = await renderer.render(CODE, 'stable-key', LIGHT)

    expect(first.length).toBeGreaterThan(0)
    expect(second).toBe(first)
  })

  it('只差 token 值的两个 mapper 输出必须不同（themeVariables 真的被读）', async () => {
    const renderer = createMermaidRenderer()

    const light = await renderer.render(CODE, 'theme-key', LIGHT)
    const dark = await renderer.render(CODE, 'theme-key', DARK)

    expect(light).not.toBe(dark)
    expect(light).toContain('112233')
    expect(light).not.toContain('ffee00')
    expect(dark).toContain('ffee00')
    expect(dark).not.toContain('112233')
  })

  it('渲染时不读 DOM 采色（不调 getComputedStyle）', async () => {
    const renderer = createMermaidRenderer()
    const spy = vi.spyOn(globalThis, 'getComputedStyle')

    await renderer.render(CODE, 'dom-key', LIGHT)

    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('产物自带 svg 主题样式（脱离本页 CSS 仍可读），且自身再净化一遍', async () => {
    const renderer = createMermaidRenderer()

    const svg = await renderer.render(CODE, 'sanitize-key', LIGHT)

    expect(svg.startsWith('<svg')).toBe(true)
    // mermaid 把主题色写在 svg 内联 <style> 里：导出物换查看器也要有颜色
    expect(svg).toContain('<style')
    expect(svg).not.toContain('<script')
    expect(svg).not.toContain('onload=')
  })

  it('语法错误以 rejected promise 报给调用方（由 widget 转源码 + 错误态）', async () => {
    const renderer = createMermaidRenderer()

    await expect(renderer.render('这不是一张图', 'broken-key', LIGHT)).rejects.toThrow()
  })
})

describe('impl: Mermaid 适配器（假加载器）', () => {
  it('并发调用被串成一条队列（initialize/render 临界区）', async () => {
    let running = 0
    let maxRunning = 0
    const order: string[] = []
    const renderer = createMermaidRenderer({
      sanitizeSvg: (svg) => svg,
      loader: async () => ({
        initialize: () => {},
        render: async (id) => {
          running += 1
          maxRunning = Math.max(maxRunning, running)
          await new Promise<void>((resolve) => setTimeout(resolve, 5))
          running -= 1
          order.push(id)
          return { svg: `<svg id="${id}"/>` }
        },
      }),
    })

    await Promise.all([
      renderer.render('a', 'k1'),
      renderer.render('b', 'k2'),
      renderer.render('c', 'k3'),
    ])

    expect(maxRunning).toBe(1)
    expect(order).toHaveLength(3)
  })

  it('超时后 reject，不把编辑器吊死', async () => {
    const renderer = createMermaidRenderer({
      timeoutMs: 20,
      sanitizeSvg: (svg) => svg,
      loader: async () => ({
        initialize: () => {},
        render: () => new Promise<{ svg: string }>(() => {}),
      }),
    })

    await expect(renderer.render('a', 'k')).rejects.toThrow(/超时/)
  })

  it('一次失败不堵住后续渲染', async () => {
    let call = 0
    const renderer = createMermaidRenderer({
      sanitizeSvg: (svg) => svg,
      loader: async () => ({
        initialize: () => {},
        render: async () => {
          call += 1
          if (call === 1) throw new Error('boom')
          return { svg: '<svg id="ok"/>' }
        },
      }),
    })

    await expect(renderer.render('a', 'k1')).rejects.toThrow('boom')
    await expect(renderer.render('b', 'k2')).resolves.toBe('<svg id="ok"/>')
  })

  it('超时不会放行队列：底层 render 还在飞时下一张不启动', async () => {
    const started: number[] = []
    const release: Array<() => void> = []
    const renderer = createMermaidRenderer({
      sanitizeSvg: (svg) => svg,
      timeoutMs: 50,
      loader: async () => ({
        initialize: () => {},
        render: async (_id, text) => {
          started.push(Number(text))
          await new Promise<void>((resolve) => {
            release.push(resolve)
          })
          return { svg: `<svg id="${text}"/>` }
        },
      }),
    })

    await expect(renderer.render('1', 'k1')).rejects.toThrow('超时')
    const second = renderer.render('2', 'k2')
    // 只切断调用方的等待：第二次必须还排在底层第一次后面。
    // 用微任务冲刷判断（宽限计时器是宏任务，正常路径上还没到），避免计时抖动。
    await flushMicrotasks()
    expect(started).toEqual([1])

    release[0]!()
    await flushMicrotasks()
    expect(started).toEqual([1, 2])

    release[1]!()
    await expect(second).resolves.toBe('<svg id="2"/>')
  })

  it('宽限从超时之后起算：底层卡死时下一张要等满 timeoutMs + 宽限', async () => {
    vi.useFakeTimers()
    try {
      const started: number[] = []
      const renderer = createMermaidRenderer({
        sanitizeSvg: (svg) => svg,
        timeoutMs: 50,
        loader: async () => ({
          initialize: () => {},
          // 真卡死：永不 settle，只能靠宽限放行。
          render: async (_id, text) => {
            started.push(Number(text))
            return new Promise<{ svg: string }>(() => {})
          },
        }),
      })

      const first = renderer.render('1', 'k1')
      const firstRejected = expect(first).rejects.toThrow(/超时/)
      const second = renderer.render('2', 'k2')
      second.catch(() => undefined)

      // 超时到点，调用方拿到错误——此时宽限才开始计时，队列必须还堵着。
      await vi.advanceTimersByTimeAsync(50)
      await firstRejected
      expect(started).toEqual([1])

      await vi.advanceTimersByTimeAsync(49)
      expect(started).toEqual([1])

      // 第二个 timeoutMs 到点才放行（旧实现从入队起算，这里会是 [1,2]）。
      await vi.advanceTimersByTimeAsync(1)
      expect(started).toEqual([1, 2])

      // 排干队列：第二张也超时 + 走完宽限，否则模块级 queueTail 会拖住后面的用例。
      await vi.advanceTimersByTimeAsync(50)
      await vi.advanceTimersByTimeAsync(50)
    } finally {
      vi.useRealTimers()
    }
  })

  it('懒加载：多次渲染只加载一次 mermaid', async () => {
    const loader = vi.fn(async () => ({
      initialize: () => {},
      render: async () => ({ svg: '<svg/>' }),
    }))
    const renderer = createMermaidRenderer({ loader, sanitizeSvg: (svg) => svg })

    await renderer.render('a', 'k1')
    await renderer.render('b', 'k2')

    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('把注入的 themeVariables 原样交给 mermaid.initialize', async () => {
    const configs: Array<Record<string, unknown>> = []
    const renderer = createMermaidRenderer({
      sanitizeSvg: (svg) => svg,
      loader: async () => ({
        initialize: (config) => {
          configs.push(config)
        },
        render: async () => ({ svg: '<svg/>' }),
      }),
    })

    await renderer.render('a', 'k', { primaryColor: '#112233' })

    expect(configs).toHaveLength(1)
    expect(configs[0]?.themeVariables).toEqual({ primaryColor: '#112233' })
    // 安全基线跟着每次 initialize 一起下发，不会被 per-call 配置吞掉
    expect(configs[0]?.securityLevel).toBe('strict')
    expect(configs[0]?.theme).toBe('base')
    expect(configs[0]?.htmlLabels).toBe(false)
  })
})

describe('impl: Mermaid 适配器（无 window 防御位）', () => {
  // 两条用户可读串的钉子（M1-199）：无 window 时抛错而非静默放行（fail-closed），
  // 串里指的落点是主窗口渲染层——编辑期与导出链都在那里跑（widget-registry / export-assets）。
  it('渲染前没有 window：renderDocument 抛错，串指向主窗口渲染层', async () => {
    const win = globalThis.window
    ;(globalThis as unknown as { window?: unknown }).window = undefined
    try {
      const renderer = createMermaidRenderer({
        loader: async () => ({ initialize: () => {}, render: async () => ({ svg: '' }) }),
      })

      await expect(renderer.render('a', 'k')).rejects.toThrow(
        'mermaid 渲染需要 window（私有容器挂载点）；请在主窗口渲染层里调用',
      )
    } finally {
      ;(globalThis as unknown as { window?: unknown }).window = win
    }
  })

  it('渲染中途 window 没了：净化防御位 fail-closed，不返回未净化 SVG', async () => {
    const win = globalThis.window
    const renderer = createMermaidRenderer({
      loader: async () => ({
        initialize: () => {},
        render: async () => {
          ;(globalThis as unknown as { window?: unknown }).window = undefined
          return { svg: '<svg/>' }
        },
      }),
    })
    try {
      await expect(renderer.render('a', 'k')).rejects.toThrow(
        'mermaid SVG 净化需要 window（DOMPurify）；请在主窗口渲染层里调用',
      )
    } finally {
      ;(globalThis as unknown as { window?: unknown }).window = win
    }
  })
})

/**
 * M1-63 红测（Chief 拍板采私有 container 方案；M1-57 定位窗口只写不跑，解冻后应红）。
 *
 * 机理：mermaid 11.17.2 的 `render(id, text)` 在**不传 container** 的分支入口会
 * `removeExistingElements(document, id)`——把同一 document 里所有同 id 元素删掉。
 * 编辑期活 SVG 的 id = `mermaidElementId(key)`（registry/instance.ts 挂载），导出腿与
 * 编辑腿同 code 同主题 → 同 key → 同 id；两个 renderer 实例共享 mermaid 模块单例、
 * 跑在同一 document 上 → 导出一跑，编辑期活图被删。不恢复的原因：contentKey 未变
 * 不重渲（instance.ts update 短路）。修复＝给 `mermaid.render` 传私有 container
 * （container 分支跳过全局清场），两条同时转绿；导出物 svg id 不变（M0-9 口径不动）。
 *
 * 两条都断言 doc 形状 + 渲染结果（红测纪律，M1-34）：
 * ① 导出腿渲染后，编辑期已挂载的活 SVG 必须原样还在（同一节点、仍连在文档上）；
 * ② 同文档两张相同图（同 key）互不清场。
 * 超时按「真 Mermaid 适配器」同款放宽到 15s（同一环境余量：jsdom + 真 mermaid，
 * 整仓高并发下单条实测可到 8.5s，先例 3690c05）；断言口径不因超时放宽。
 */
describe('impl: Mermaid 渲染与文档共存（M1-63）', { timeout: 60_000 }, () => {
  let restore: () => void
  beforeAll(() => {
    restore = installSvgMeasureStubs()
  })
  afterAll(() => {
    restore()
  })

  it('导出腿渲染同 key 图，不清掉编辑期已挂载的活 SVG（M1-63 ①）', async () => {
    const key = mermaidCacheKey(CODE, 'm1-63-export-theme')
    // 两个 renderer 实例 = 真实拓扑：编辑期 widget-registry.ts:36 与导出侧
    // export-assets.ts:121 各持一个，共享 mermaid 模块单例。
    const editorRenderer = createMermaidRenderer()
    const exportRenderer = createMermaidRenderer()

    // 编辑期 widget 出图后的 DOM 形态（registry/instance.ts runDiagram 成功分支）。
    const tile = document.createElement('div')
    tile.className = 'md-diagram'
    tile.setAttribute('data-md-state', 'ready')
    document.body.appendChild(tile)
    try {
      const editorSvg = await editorRenderer.render(CODE, key, LIGHT)
      tile.innerHTML = editorSvg
      const liveSvg = tile.querySelector('svg')
      expect(liveSvg?.getAttribute('id')).toBe(mermaidElementId(key))

      // 导出腿：walk.ts 对同 code 同主题用同 key 渲染，产物本身必须照常出图。
      const exportSvg = await exportRenderer.render(CODE, key, LIGHT)
      expect(exportSvg.startsWith('<svg')).toBe(true)

      // 导出完成后，编辑期活图必须原样还在：同一节点、仍连在文档上。
      expect(tile.querySelector('svg')).toBe(liveSvg)
      expect(liveSvg?.isConnected).toBe(true)
    } finally {
      tile.remove()
    }
  })

  it('导出物 svg id 与现口径一致（M0-9 可复现性不回退）', async () => {
    // 对照守卫，不是红：现状本就绿（svg 在清场前已序列化），container 方案落地后
    // 必须仍绿——私有容器不许动导出物的元素 id（M0-9 用同一份渲染器复现口径）。
    const key = mermaidCacheKey(CODE, 'm1-63-export-id-theme')
    const renderer = createMermaidRenderer()

    const svg = await renderer.render(CODE, key, LIGHT)

    expect(svg).toContain(`id="${mermaidElementId(key)}"`)
  })

  it('同文档两张相同图互不清场（M1-63 ②）', async () => {
    const key = mermaidCacheKey(CODE, 'm1-63-dup-theme')
    // 相邻两个 mermaid 块内容相同 → 同 key，编辑期共用同一 env.diagram 实例。
    const renderer = createMermaidRenderer()

    const tileA = document.createElement('div')
    const tileB = document.createElement('div')
    document.body.append(tileA, tileB)
    try {
      tileA.innerHTML = await renderer.render(CODE, key, LIGHT)
      const firstSvg = tileA.querySelector('svg')
      expect(firstSvg).not.toBeNull()

      tileB.innerHTML = await renderer.render(CODE, key, LIGHT)
      expect(tileB.querySelector('svg')).not.toBeNull()

      // 第二张出图不得把第一张已挂载的图从文档里删掉。
      expect(tileA.querySelector('svg')).toBe(firstSvg)
      expect(firstSvg?.isConnected).toBe(true)
    } finally {
      tileA.remove()
      tileB.remove()
    }
  })
})
