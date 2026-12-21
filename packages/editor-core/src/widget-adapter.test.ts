// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import type { EditorView } from '@codemirror/view'
import type { WidgetDescriptor, WidgetRegistry } from './widget-api'
import { MarkdownWidget, widgetFor, type WidgetEnv, type WidgetSpec } from './widget-adapter'

const ENV: WidgetEnv = { theme: 'light', themeId: 'default', docPath: null }

function spec(source: string, kind: WidgetSpec['kind'] = 'image'): WidgetSpec {
  const node = { type: kind === 'image' ? 'image' : 'table', url: '', alt: '' }
  return { kind, from: 0, to: source.length, block: kind === 'table', source, node: node as never }
}

function registry(kind: WidgetSpec['kind'], create: WidgetDescriptor['create']): WidgetRegistry {
  return new Map([[kind, { kind, placement: kind === 'table' ? 'block' : 'inline', create }]])
}

const fakeView = { requestMeasure() {} } as unknown as EditorView

describe('estimatedHeight（ADR-0001 第 5 条）', () => {
  test('create() 之前返回 -1（交给 CM6 用行高兜底，不许塌成零高）', () => {
    const widget = widgetFor(
      registry('table', () => ({ dom: document.createElement('div'), destroy() {} })),
      spec('| a |', 'table'),
      ENV,
    ) as MarkdownWidget
    expect(widget.estimatedHeight).toBe(-1)
  })

  test('create() 之后用实例给的值', () => {
    const widget = widgetFor(
      registry('table', () => ({
        dom: document.createElement('div'),
        estimatedHeight: () => 120,
        destroy() {},
      })),
      spec('| a |', 'table'),
      ENV,
    ) as MarkdownWidget
    widget.toDOM(fakeView)
    expect(widget.estimatedHeight).toBe(120)
  })
})

describe('ctx.resolveAsset 透传 null', () => {
  test('没注入 resolver：返回 null（unresolved 占位，不伪装成可加载）', () => {
    let seen: string | null | undefined
    const widget = widgetFor(
      registry('image', (ctx) => {
        seen = ctx.resolveAsset('a.png')
        return { dom: document.createElement('div'), destroy() {} }
      }),
      spec('![a](a.png)'),
      ENV,
    )
    widget?.toDOM(fakeView)
    expect(seen).toBeNull()
  })

  test('resolver 返回 null：原样透传 null', () => {
    let seen: string | null | undefined
    const widget = widgetFor(
      registry('image', (ctx) => {
        seen = ctx.resolveAsset('a.png')
        return { dom: document.createElement('div'), destroy() {} }
      }),
      spec('![a](a.png)'),
      { ...ENV, resolveAsset: () => null },
    )
    widget?.toDOM(fakeView)
    expect(seen).toBeNull()
  })

  test('resolver 返回 URL：透传 URL', () => {
    let seen: string | null | undefined
    const widget = widgetFor(
      registry('image', (ctx) => {
        seen = ctx.resolveAsset('a.png')
        return { dom: document.createElement('div'), destroy() {} }
      }),
      spec('![a](a.png)'),
      { ...ENV, resolveAsset: () => 'md-asset://x' },
    )
    widget?.toDOM(fakeView)
    expect(seen).toBe('md-asset://x')
  })
})

describe('ctx.block（ADR-0001 修订九）', () => {
  test('块级实例：ctx.block 为 true', () => {
    let seen: boolean | undefined
    const widget = widgetFor(
      registry('table', (ctx) => {
        seen = ctx.block
        return { dom: document.createElement('div'), destroy() {} }
      }),
      spec('| a |', 'table'),
      ENV,
    )
    widget?.toDOM(fakeView)
    expect(seen).toBe(true)
  })

  test('行内实例：ctx.block 为 false（即使 kind 具备块级能力）', () => {
    let seen: boolean | undefined
    const widget = widgetFor(
      registry('image', (ctx) => {
        seen = ctx.block
        return { dom: document.createElement('div'), destroy() {} }
      }),
      { ...spec('![a](a.png)'), block: false },
      ENV,
    )
    widget?.toDOM(fakeView)
    expect(seen).toBe(false)
  })

  test('同一个 kind 换布局：eq 为 false，必须重建', () => {
    const inline = widgetFor(
      registry('image', () => ({ dom: document.createElement('div'), destroy() {} })),
      { ...spec('![a](a.png)'), block: false },
      ENV,
    ) as MarkdownWidget
    const block = widgetFor(
      registry('image', () => ({ dom: document.createElement('div'), destroy() {} })),
      { ...spec('![a](a.png)'), block: true },
      ENV,
    ) as MarkdownWidget
    expect(inline.eq(block)).toBe(false)
  })
})

describe('eq() 的主题维度（ADR-0001 修订十，M0-1 验收）', () => {
  const make = (env: Partial<WidgetEnv>): MarkdownWidget =>
    widgetFor(
      registry('table', () => ({ dom: document.createElement('div'), destroy() {} })),
      spec('| a |', 'table'),
      { ...ENV, ...env },
    ) as MarkdownWidget

  test('同 mode 不同 themeId → false（两个 dark 主题不能错误复用）', () => {
    expect(
      make({ theme: 'dark', themeId: 'midnight' }).eq(make({ theme: 'dark', themeId: 'ocean' })),
    ).toBe(false)
  })

  test('同 themeId → true（选区内移动光标不重建）', () => {
    expect(
      make({ theme: 'dark', themeId: 'midnight' }).eq(make({ theme: 'dark', themeId: 'midnight' })),
    ).toBe(true)
  })

  test('换 mode → false', () => {
    expect(
      make({ theme: 'light', themeId: 'default' }).eq(make({ theme: 'dark', themeId: 'default' })),
    ).toBe(false)
  })
})
