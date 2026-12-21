// @vitest-environment jsdom
/**
 * `renderToHtml` 的 seam 测试（DESIGN §6 S1）。
 *
 * 断言的是渲染器对外的 HTML/DOM 结果与降级路径，不断言内部函数。
 * 目标 DOM 结构在编辑期与导出期必须一致（ADR-0003），所以这里用 DOM 断言而不是字符串比对。
 */
import { describe, expect, it } from 'vitest'
import { parseDocument, type MdNode } from '@md-studio/markdown-core'
import { contentKey, mermaidCacheKey, renderToHtml, type RenderView, type WidgetEnv } from './index'
import { renderInlineNodes, type InlineNode } from './inline'

function makeEnv(overrides: Partial<WidgetEnv> = {}): WidgetEnv {
  return {
    theme: { id: 'light', mode: 'light', tokens: {} },
    math: { renderToString: () => '' },
    diagram: { render: async () => '' },
    sanitize: (html) => html,
    cache: { get: () => undefined, set: () => {}, clear: () => {} },
    settings: {},
    resolveAsset: (src) => `md-asset://doc/${src}`,
    baseUrl: 'C:\\docs',
    ...overrides,
  } as WidgetEnv
}

function renderHtml(node: MdNode, overrides: Partial<WidgetEnv> = {}): Document {
  const doc = document.implementation.createHTMLDocument('t')
  doc.body.innerHTML = renderToHtml(node, { env: makeEnv(overrides), mode: 'editor' })
  return doc
}

const imageNode = (url: string, alt = '', title?: string): MdNode => ({
  type: 'image',
  url,
  alt,
  ...(title === undefined ? {} : { title }),
})

describe('renderToHtml: image', () => {
  it('resolves a relative image src through resolveAsset', () => {
    const doc = renderHtml(imageNode('./pics/a.png', '图 A'))

    const img = doc.querySelector('img.md-image')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('src')).toBe('md-asset://doc/./pics/a.png')
    expect(img?.getAttribute('alt')).toBe('图 A')
    expect(img?.getAttribute('loading')).toBe('lazy')
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer')
  })

  it('renders an unresolved placeholder when resolveAsset returns null (browser without baseUrl)', () => {
    const doc = renderHtml(imageNode('./pics/a.png', '图 A'), { resolveAsset: () => null })

    expect(doc.querySelector('img')).toBeNull()
    const placeholder = doc.querySelector('[data-md-state="unresolved"]')
    expect(placeholder).not.toBeNull()
    expect(placeholder?.textContent).toContain('图 A')
    const link = doc.querySelector('a.md-image-src')
    expect(link?.getAttribute('href')).toBe('./pics/a.png')
    expect(link?.getAttribute('data-md-action')).toBe('open-link')
  })

  // 0.26.0 真机物料（`tests/manual/fixtures-0.26.0/`）把图以 data URI 直接嵌进 md，所以
  // 「编辑期 data URI 图投影成图片 widget、不降级成 alt 占位」必须有机读钉。既有覆盖分层
  // 各管一段、不重复造：① e2e `tests/e2e/images.spec.ts` 已在真浏览器里断言 data URI 出真
  // `<img class="md-image">`（自然宽 >0、无 unresolved 壳）——那是端到端腿；② 本文件 :79-84
  // 是「远程 URL 经 resolveAsset 拿到 data URI」的导出内联腿；③ `packages/host/src/
  // asset-url.test.ts:80` 是 host 适配器对本层 data URI 的恒等返回。**缺口**：`data:image/*`
  // **作为输入本身**的那条短分支（`resolveImageSrc` 直接返回、不问 resolver）此前无单测——
  // 编辑期浏览器适配器没有 baseUrl 时 resolver 会返回 null，一旦这条分支被改成先问 resolver，
  // 图会静默降级成 alt 占位而 e2e 之外的层看不出来。本用例钉的就是这个短路。
  it('`data:image/*` 原样交付 `<img>`：不问 resolveAsset、不落 alt 占位（编辑期同源路径）', () => {
    const dataUri =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    let resolveCalls = 0
    // resolver 故意返回 null（＝浏览器适配器无 baseUrl 时的真实行为）：data URI 不得因此降级。
    const doc = renderHtml(imageNode(dataUri, '小图'), {
      resolveAsset: () => {
        resolveCalls += 1
        return null
      },
    })

    const img = doc.querySelector('img.md-image')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('src')).toBe(dataUri)
    expect(img?.getAttribute('alt')).toBe('小图')
    // 降级面两种壳都不许出现：同步解析失败壳与 alt 占位壳
    expect(doc.querySelector('[data-md-state="unresolved"]')).toBeNull()
    expect(doc.querySelector('.md-image-alt')).toBeNull()
    // 短路证明：data URI 分支不依赖 resolver，调用次数必须是 0
    expect(resolveCalls).toBe(0)
  })

  // 契约订正（2026-11-16，Chief M1-52 验收②）：远程图导出内联的唯一通道是 resolveAsset，
  // 远程分支必须先问 resolver。编辑期两只适配器对远程 URL 恒等返回（asset-url.test.ts:79、
  // renderer-host.test.ts:8），DOM 不变；旧断言「不碰 resolver」随需求改——非实现让步。
  it('http(s) 图片经 resolveAsset：恒等返回时原样透传（编辑期语义不变）', () => {
    let seen: string | undefined
    const doc = renderHtml(imageNode('https://example.com/a.png', '远程'), {
      resolveAsset: (src) => {
        seen = src
        return src
      },
    })

    expect(seen).toBe('https://example.com/a.png')
    expect(doc.querySelector('img.md-image')?.getAttribute('src')).toBe('https://example.com/a.png')
  })

  it('http(s) 图片 resolveAsset 返回 data URI 时内联（导出腿）', () => {
    const doc = renderHtml(imageNode('https://example.com/a.png', '远程'), {
      resolveAsset: () => 'data:image/png;base64,REM',
    })

    expect(doc.querySelector('img.md-image')?.getAttribute('src')).toBe('data:image/png;base64,REM')
  })

  it('http(s) 图片 resolveAsset 返回 null 时落占位（导出读失败腿）', () => {
    const doc = renderHtml(imageNode('https://example.com/a.png', '远程'), {
      resolveAsset: () => null,
    })

    expect(doc.querySelector('img')).toBeNull()
    expect(doc.querySelector('[data-md-state="unresolved"]')).not.toBeNull()
  })

  it('未配置 resolveAsset 时 http(s) 原样透传（旧环境兼容）', () => {
    const doc = renderHtml(imageNode('https://example.com/a.png', '远程'), {
      resolveAsset: undefined,
    })

    expect(doc.querySelector('img.md-image')?.getAttribute('src')).toBe('https://example.com/a.png')
  })

  it('falls back to the placeholder when remote images are disabled', () => {
    const doc = renderHtml(imageNode('https://example.com/a.png', '远程'), {
      settings: { remoteImages: false },
    })

    expect(doc.querySelector('img')).toBeNull()
    expect(doc.querySelector('[data-md-state="unresolved"]')).not.toBeNull()
  })

  it('never emits a javascript: URL, not even in the placeholder link', () => {
    const doc = renderHtml(imageNode('javascript:alert(1)', 'x'))

    expect(doc.querySelector('img')).toBeNull()
    expect(doc.querySelector('a.md-image-src')).toBeNull()
    expect(doc.body.innerHTML).not.toContain('javascript:')
  })

  it('escapes alt text and title instead of injecting markup', () => {
    const doc = renderHtml(imageNode('https://example.com/a.png', '<b>粗</b>"夸"', 'a"b'))

    const img = doc.querySelector('img.md-image')
    expect(img?.getAttribute('alt')).toBe('<b>粗</b>"夸"')
    expect(img?.getAttribute('title')).toBe('a"b')
    expect(doc.querySelector('b')).toBeNull()
  })
})

describe('renderToHtml: image width（M1-239 渲染面）', () => {
  // 回归红线钉：无宽度注记（含 data 缺失/形状不对）时输出逐字节不变——这是字符串
  // 层的等值断言，不是「没坏」式的存在性检查；渲染器是纯字符串函数，字节等值可钉。
  const NO_WIDTH_IMG =
    '<img class="md-image" src="md-asset://doc/https://example.com/a.png" alt="图" loading="lazy" referrerpolicy="no-referrer">'
  const view: RenderView = { env: makeEnv(), mode: 'editor' }
  const widthNode = (data: unknown): MdNode =>
    ({ ...imageNode('https://example.com/a.png', '图'), data }) as MdNode
  const mdWidth = (width: unknown): unknown => ({ mdImageWidth: { width, attrFrom: 11, attrTo: 15 } })

  it('有宽度：按 W 出 style="width:min(Wpx, 100%)"，不设 width/height 属性（等比走 .md-image 的 height:auto）', () => {
    expect(renderToHtml(widthNode(mdWidth(100)), view)).toBe(
      '<img class="md-image" src="md-asset://doc/https://example.com/a.png" alt="图" style="width:min(100px, 100%)" loading="lazy" referrerpolicy="no-referrer">',
    )
    const img = renderHtml(widthNode(mdWidth(100))).querySelector('img.md-image')
    expect(img?.hasAttribute('width')).toBe(false)
    expect(img?.hasAttribute('height')).toBe(false)
  })

  it('小数宽度原样进声明，不取整', () => {
    expect(renderToHtml(widthNode(mdWidth(100.5)), view)).toContain('style="width:min(100.5px, 100%)"')
  })

  it('无宽度：data 缺失、空 data、别的注记，输出逐字节不变（回归红线）', () => {
    const bare = { ...imageNode('https://example.com/a.png', '图') } as MdNode
    expect(renderToHtml(bare, view)).toBe(NO_WIDTH_IMG)
    expect(renderToHtml(widthNode({}), view)).toBe(NO_WIDTH_IMG)
    expect(renderToHtml(widthNode({ mdFootnoteIndex: 1 }), view)).toBe(NO_WIDTH_IMG)
  })

  it('异常值兜底：0、负数、非数字、非有限数、缺字段、科学计数全落回现行输出', () => {
    for (const data of [
      mdWidth(0),
      mdWidth(-50),
      mdWidth(NaN),
      mdWidth(Infinity),
      mdWidth('100'),
      { mdImageWidth: { width: 100 } },
      { mdImageWidth: '100' },
      { mdImageWidth: null },
      mdWidth(1e21),
    ]) {
      expect(renderToHtml(widthNode(data), view)).toBe(NO_WIDTH_IMG)
    }
  })

  it('W 大于容器可用宽：min() 的 100% 腿兜底夹住，声明本身即钳制（引用块/列表/表格同规则）', () => {
    expect(renderToHtml(widthNode(mdWidth(5000)), view)).toContain('style="width:min(5000px, 100%)"')
  })

  it('占位路径不吃宽度注记：解析失败仍落现行占位，不出 img 也不出 style', () => {
    const doc = renderHtml(widthNode(mdWidth(100)), { resolveAsset: () => null })
    expect(doc.querySelector('img')).toBeNull()
    expect(doc.querySelector('[data-md-state="unresolved"]')?.getAttribute('style')).toBeNull()
  })

  it('行内路径 data 透传（inline.ts）：段落混排图拿到宽度', () => {
    const html = renderInlineNodes(
      [
        { type: 'text', value: '前' },
        {
          type: 'image',
          url: 'https://example.com/a.png',
          alt: '图',
          data: { mdImageWidth: { width: 100, attrFrom: 11, attrTo: 15 } },
        },
        { type: 'text', value: '后' },
      ],
      view,
    )
    expect(html).toBe(
      '前<img class="md-image" src="md-asset://doc/https://example.com/a.png" alt="图" style="width:min(100px, 100%)" loading="lazy" referrerpolicy="no-referrer">后',
    )
  })

  it('行内路径无 data：输出逐字节不变（透传改动自身零回归）', () => {
    expect(renderInlineNodes([{ type: 'image', url: 'https://example.com/a.png', alt: '图' }], view)).toBe(
      NO_WIDTH_IMG,
    )
  })
})

describe('renderToHtml: math', () => {
  const inlineMath: MdNode = { type: 'inlineMath', value: 'x^2' }
  const blockMath: MdNode = { type: 'math', value: 'x^2' }

  it('renders inline math through the injected renderer (displayMode false)', () => {
    const calls: Array<{ tex: string; displayMode: boolean }> = []
    const doc = renderHtml(inlineMath, {
      math: {
        renderToString: (tex, { displayMode }) => {
          calls.push({ tex, displayMode })
          return '<span class="katex">x²</span>'
        },
      },
    })

    expect(calls).toEqual([{ tex: 'x^2', displayMode: false }])
    const wrapper = doc.querySelector('.md-math--inline')
    expect(wrapper?.querySelector('.katex')?.textContent).toBe('x²')
  })

  it('renders block math in display mode', () => {
    const calls: boolean[] = []
    renderHtml(blockMath, {
      math: {
        renderToString: (_tex, { displayMode }) => {
          calls.push(displayMode)
          return '<span class="katex">x²</span>'
        },
      },
    })

    expect(calls).toEqual([true])
  })

  it('语法错 → 可读错误面板（渲染绝不抛）：源码原文 + 一行摘要 + 出错位置标记', () => {
    let html = ''
    expect(() => {
      html = renderToHtml(blockMath, {
        env: makeEnv({
          math: {
            renderToString: () => {
              throw new Error('adapter internal')
            },
            classify: () => ({
              kind: 'syntax',
              message: 'Undefined control sequence: \\foo',
              position: 2,
            }),
          },
        }),
        mode: 'editor',
      })
    }).not.toThrow()

    const doc = document.implementation.createHTMLDocument('t')
    doc.body.innerHTML = html
    const panel = doc.querySelector('.md-math--error')
    expect(panel?.getAttribute('data-md-state')).toBe('error')
    expect(panel?.getAttribute('role')).toBe('alert')
    expect(panel?.querySelector('.md-math-error__summary')?.textContent).toBe(
      'Undefined control sequence: \\foo',
    )
    const source = panel?.querySelector('.md-math-error__source')
    expect(source?.textContent).toBe('x^2')
    // position 是 0 基偏移：标记包住出错的那一个字符，在已转义文本上包裹，不重拼 HTML
    expect(source?.querySelector('.md-math-error__token')?.textContent).toBe('2')
    expect(panel?.querySelector('script, img, [onclick]')).toBeNull()
  })

  it('源码末尾出错（position = 长度）→ end 标记，不造出源码里没有的字符', () => {
    const doc = renderHtml({ type: 'math', value: '\\frac{1}{' }, {
      math: {
        renderToString: () => {
          throw new Error('adapter internal')
        },
        classify: () => ({ kind: 'syntax', message: 'Unexpected end of input', position: 9 }),
      },
    })

    const source = doc.querySelector('.md-math-error__source')
    expect(source?.textContent).toBe('\\frac{1}{')
    expect(source?.querySelector('.md-math-error__token')?.textContent).toBe('')
    expect(source?.querySelector('.md-math-error__token--end')).not.toBeNull()
  })

  it('行内公式错误面板用行内标签，不打断段落流', () => {
    const doc = renderHtml(inlineMath, {
      math: {
        renderToString: () => {
          throw new Error('adapter internal')
        },
        classify: () => ({ kind: 'syntax', message: 'Unexpected end of input', position: null }),
      },
    })

    const panel = doc.querySelector('span.md-math--error')
    expect(panel).not.toBeNull()
    expect(panel?.querySelector('div, p, pre')).toBeNull()
    expect(panel?.querySelector('.md-math-error__token')).toBeNull()
    expect(panel?.querySelector('.md-math-error__source')?.textContent).toBe('x^2')
  })

  it('判不出 kind（classify 缺省或返回 null）→ 通用「渲染失败」，不外泄内部异常文本', () => {
    const secret = 'secret-internal-stack <img src=x onerror=alert(1)>'
    const thrower = () => {
      throw new Error(secret)
    }

    const noClassify = renderHtml(blockMath, { math: { renderToString: thrower } })
    const classifiedNull = renderHtml(blockMath, {
      math: { renderToString: thrower, classify: () => null },
    })

    for (const doc of [noClassify, classifiedNull]) {
      const panel = doc.querySelector('.md-math--error')
      expect(panel?.getAttribute('data-md-state')).toBe('error')
      expect(panel?.querySelector('.md-math-error__summary')?.textContent).toBe('渲染失败')
      expect(panel?.textContent).not.toContain('secret-internal-stack')
      expect(panel?.querySelector('img')).toBeNull()
      expect(panel?.querySelector('.md-math-error__token')).toBeNull()
    }
  })

  it('源码与摘要一律转义：恶意 message 不产可执行 HTML（M1-28 硬要求③的单元腿）', () => {
    const doc = renderHtml({ type: 'math', value: '<script>alert(1)</script>' }, {
      math: {
        renderToString: () => {
          throw new Error('x')
        },
        classify: () => ({ kind: 'syntax', message: '<img src=x onerror=alert(1)>', position: 0 }),
      },
    })

    const panel = doc.querySelector('.md-math--error')
    expect(panel?.querySelector('script, img')).toBeNull()
    expect(panel?.querySelector('.md-math-error__summary')?.textContent).toBe(
      '<img src=x onerror=alert(1)>',
    )
    expect(panel?.querySelector('.md-math-error__token')?.textContent).toBe('<')
  })

  it('treats an empty renderer result as an error panel and keeps the source', () => {
    const doc = renderHtml(blockMath, { math: { renderToString: () => '' } })

    expect(
      doc.querySelector('.md-math--error')?.querySelector('.md-math-error__source')?.textContent,
    ).toBe('x^2')
  })
})

describe('renderToHtml: dispatch and identity', () => {
  it('leaves non-mermaid fences to the editor language packs (source fallback)', () => {
    const code: MdNode = { type: 'code', lang: 'ts', value: 'const a = 1' }

    expect(renderToHtml(code, { env: makeEnv(), mode: 'editor' })).toBe('')
  })

  it('contentKey is stable for identical content and changes with the source', () => {
    const a = imageNode('./a.png', 'A')
    const b = imageNode('./a.png', 'A')
    const c = imageNode('./b.png', 'A')

    expect(contentKey(a)).toBe(contentKey(b))
    expect(contentKey(a)).not.toBe(contentKey(c))
  })

  it('contentKey ignores source positions so editing above does not rebuild', () => {
    const at = (line: number): MdNode => ({
      type: 'image',
      url: './a.png',
      alt: 'A',
      position: {
        start: { line, column: 1, offset: line * 10 },
        end: { line, column: 9, offset: line * 10 + 8 },
      },
    })

    expect(contentKey(at(1))).toBe(contentKey(at(7)))
  })
})

/**
 * 验收第 8 条（QA 收紧版）：两个**同 mode**、只有 token 值不同的主题，
 * 渲染产物必须逐字节相同且不出现 token 值。谁把 token 写进产出，这里立刻红。
 */
describe('renderToHtml: theme tokens never leak into output', () => {
  const node: MdNode = { type: 'image', url: './a.png', alt: 'A' }
  const math: MdNode = { type: 'math', value: 'x^2' }

  function renderWithTokens(target: MdNode, color: string): string {
    return renderToHtml(target, {
      env: makeEnv({
        theme: {
          id: 'probe',
          mode: 'dark',
          tokens: { '--md-math-color': color, '--md-image-border': color },
        },
        math: { renderToString: () => '<span class="katex">x²</span>' },
      }),
      mode: 'editor',
    })
  }

  it.each([
    ['image', node],
    ['math', math],
  ])('keeps %s output identical across token sets', (_label, target) => {
    const red = renderWithTokens(target, 'red')
    const blue = renderWithTokens(target, 'blue')

    expect(red).toBe(blue)
    expect(red).not.toContain('red')
    expect(red).not.toContain('blue')
  })
})

describe('renderToHtml: mermaid（M0-4）', () => {
  const mermaid: MdNode = { type: 'code', lang: 'mermaid', value: 'flowchart TB\n A-->B' }

  it('emits a skeleton with a theme-scoped cache key when the svg is not cached', () => {
    const doc = renderHtml(mermaid)
    const diagram = doc.querySelector('.md-diagram')

    expect(diagram?.getAttribute('data-md-state')).toBe('loading')
    expect(diagram?.getAttribute('aria-busy')).toBe('true')
    expect(diagram?.querySelector('.md-diagram__skeleton')).not.toBeNull()
    expect(diagram?.getAttribute('data-md-key')).toMatch(/^mermaid:light:/)
  })

  it('inlines the cached svg synchronously (no skeleton flash)', () => {
    const cache = new Map<string, string>()
    const key = mermaidCacheKey('flowchart TB\n A-->B', 'light')
    cache.set(key, '<svg id="md-mermaid-x"><text>图</text></svg>')
    const doc = renderHtml(mermaid, {
      cache: { get: (k) => cache.get(k), set: () => {}, clear: () => {} },
    })
    const diagram = doc.querySelector('.md-diagram')

    expect(diagram?.getAttribute('data-md-state')).toBe('ready')
    expect(diagram?.getAttribute('aria-busy')).toBeNull()
    expect(diagram?.querySelector('svg text')?.textContent).toBe('图')
  })

  it('scopes the cache key by themeId so a theme switch repaints', () => {
    expect(mermaidCacheKey('a-->b', 'light')).not.toBe(mermaidCacheKey('a-->b', 'dark'))
    const doc = renderHtml(mermaid, { theme: { id: 'dark', mode: 'dark', tokens: {} } })

    expect(doc.querySelector('.md-diagram')?.getAttribute('data-md-key')).toMatch(/^mermaid:dark:/)
  })
})

describe('renderToHtml: raw html（M0-4）', () => {
  const htmlNode = (value: string): MdNode => ({ type: 'html', value })

  it('wraps sanitized markup and drops what the whitelist rejects', () => {
    const doc = renderHtml(htmlNode('<div><b>粗</b></div><script>alert(1)</script>'), {
      sanitize: (html) => html.replace(/<script>[\s\S]*?<\/script>/g, ''),
    })
    const host = doc.querySelector('.md-html')

    expect(host).not.toBeNull()
    expect(host?.querySelector('b')?.textContent).toBe('粗')
    expect(host?.innerHTML).not.toContain('script')
  })

  it('falls back to the source when sanitizing leaves nothing', () => {
    expect(
      renderToHtml(htmlNode('<script>alert(1)</script>'), {
        env: makeEnv({ sanitize: () => '' }),
        mode: 'editor',
      }),
    ).toBe('')
  })
})

// —— m1-283：零属性 `<br>` 窄口子，编辑期与导出期同构 ——
// 导出面不传 sanitize 时 `DROP_HTML_BLOCK` 恒空、回落转义；编辑期若喂 identity 净化器，
// 两路必须出同一个字符串。真 DOMPurify 那条由 e2e 覆盖（这里不起 DOM 白名单链）。
describe('m1-283 零属性 <br> 窄口子（行内渲染器）', () => {
  const inlineView = (): RenderView => ({ env: makeEnv(), mode: 'editor' })

  it('单节点 <br> 走窄口子：不出净化器、不转义', () => {
    const html = renderInlineNodes([{ type: 'text', value: '苹果' }, { type: 'html', value: '<br>' }, { type: 'text', value: '派' }], inlineView())
    expect(html).toBe('苹果<br>派')
  })

  it('变体 <BR> / <br/> / <br /> 都归一 <br>', () => {
    for (const variant of ['<BR>', '<br/>', '<br />']) {
      const html = renderInlineNodes([{ type: 'html', value: variant }], inlineView())
      expect(html, `变体 ${variant}`).toBe('<br>')
    }
  })

  it('属性形态不放开：走原路（identity 净化器原样返回）', () => {
    const html = renderInlineNodes([{ type: 'html', value: '<br class="x">' }], inlineView())
    expect(html).toBe('<br class="x">')
  })

  it('DROP_HTML_BLOCK（恒空）下属性形态回落转义，窄口子仍出 <br>', () => {
    const dropping = (): string => ''
    const html = renderInlineNodes(
      [{ type: 'html', value: '<br>' }, { type: 'text', value: '甲' }, { type: 'html', value: '<br class="x">' }],
      { env: makeEnv({ sanitize: dropping }), mode: 'export' },
    )
    // 属性形态走原路：净化器恒空 → escapeHtml 原文（引号同样转义成 &quot;，与主路径一致）。
    expect(html).toBe('<br>甲&lt;br class=&quot;x&quot;&gt;')
  })

  it('其余行内 html 一字不改：<kbd> 平衡区间仍整体净化', () => {
    const html = renderInlineNodes(
      [{ type: 'html', value: '<kbd>' }, { type: 'text', value: 'Ctrl' }, { type: 'html', value: '</kbd>' }],
      inlineView(),
    )
    expect(html).toBe('<kbd>Ctrl</kbd>')
  })
})

// m1-287：编辑期表格格与导出共用 `renderInlineNodes`（本文件按 seam 测），上下标在这里出原生
// 元素；节点由 AST 直接给（`data.hName` sup/sub），不含任何 HTML 通道，所以净化面动不到它。
describe('renderInlineNodes: 上标/下标（m1-287）', () => {
  const inlineMarkup = (src: string): string => {
    const { ast } = parseDocument(src)
    const paragraph = ast.children[0] as { children: readonly InlineNode[] }
    return renderInlineNodes(paragraph.children, { env: makeEnv(), mode: 'editor' })
  }

  const toDoc = (html: string): Document => {
    const doc = document.implementation.createHTMLDocument('t')
    doc.body.innerHTML = html
    return doc
  }

  it('a^2^ 出 <sup class="md-sup">，文本里不再有 ^', () => {
    const doc = toDoc(inlineMarkup('a^2^'))

    expect(doc.querySelector('sup.md-sup')?.textContent).toBe('2')
    expect(doc.body.textContent).toBe('a2')
  })

  it('H~2~O 出 <sub class="md-sub">，删除线各归各', () => {
    const doc = toDoc(inlineMarkup('H~2~O 与 ~~划掉~~'))

    expect(doc.querySelector('sub.md-sub')?.textContent).toBe('2')
    expect(doc.querySelector('del')?.textContent).toBe('划掉')
    expect(doc.querySelector('sup.md-sup')).toBeNull()
  })

  it('嵌套：加粗里的上标 <strong> ⊃ <sup>', () => {
    const doc = toDoc(inlineMarkup('**加粗 ^2^**'))

    expect(doc.querySelector('strong sup.md-sup')?.textContent).toBe('2')
  })

  it('不带内联 style（字号与位移归主题，内联值会压过 themes）', () => {
    const doc = toDoc(inlineMarkup('a^2^ H~2~O'))

    expect(doc.querySelector('sup.md-sup')?.hasAttribute('style')).toBe(false)
    expect(doc.querySelector('sub.md-sub')?.hasAttribute('style')).toBe(false)
  })
})
