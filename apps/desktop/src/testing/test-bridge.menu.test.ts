// @vitest-environment jsdom
/**
 * M1-1 菜单桥结构钉与行为单测。
 *
 * 结构钉照 renderer-host.test.ts 先例（编译期钉住桥面与产品类型的可赋值关系）。
 * MenuSpec 本体**不钉双向**：disabled 归一 boolean、builtin 收窄 string 是序列化
 * 面的有意差异，双向钉必然假红——这层语义由下方行为单测与 QA e2e 覆盖。
 *
 * 判定链依赖 markdown 语法树（link/image 档），makeView 照 editor-core
 * context-menu.test.ts 先例带 `markdown()`；桥侧无其它扩展依赖。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { describe, expect, it, vi } from 'vitest'
import { findMenuItem, type DomMenuHit, type MenuHit, type MenuSpec } from '@md-studio/editor-core'
import {
  createContextMenuBridge,
  type MdStudioTestBridgeDomHit,
  type MdStudioTestBridgeMenuHit,
  type MdStudioTestBridgeMenuItem,
  type MdStudioTestBridgeMenuSpec,
} from './test-bridge'

// jsdom 无布局：CM6 建 view 需要（editor-core context-menu.test.ts 同款 stub）
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList
// jsdom 未实现 elementFromPoint（无命中即 null 语义）：桥判定链第一环需要；
// 浏览器/e2e 里是原生实现，不受此 stub 影响
document.elementFromPoint ??= () => null

type TwoWayAssignable<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
type OneWayAssignable<A, B> = [A] extends [B] ? true : false

describe('菜单桥结构钉', () => {
  it('editor-core DomMenuHit ↔ 桥 DomHit 双向可赋值', () => {
    const pin: TwoWayAssignable<DomMenuHit, MdStudioTestBridgeDomHit> = true
    expect(pin).toBe(true)
  })

  it('editor-core MenuHit → 桥 MenuHit 单向可赋值（三档扁平化，反向不成立）', () => {
    const pin: OneWayAssignable<MenuHit, MdStudioTestBridgeMenuHit> = true
    expect(pin).toBe(true)
  })
})

function makeView(doc: string): EditorView {
  return new EditorView({
    state: EditorState.create({ doc, extensions: [markdown()] }),
    parent: document.body,
  })
}

describe('getContextMenuAt', () => {
  it('generic 档：产品判定链出模型，disabled 归一为显式 boolean', async () => {
    const view = makeView('# 标题')
    vi.spyOn(view, 'posAtCoords').mockReturnValue(0)
    const bridge = createContextMenuBridge({ getView: () => view })

    const model = await bridge.getContextMenuAt(10, 10)

    expect(model).not.toBeNull()
    expect(model?.domHit).toBeNull() // jsdom 无布局：elementFromPoint → null
    expect(model?.hit.tier).toBe('generic')
    // JSON 克隆模拟 e2e 结构克隆：断言面上 disabled 必须是显式 boolean
    const cloned = JSON.parse(JSON.stringify(model?.items)) as MdStudioTestBridgeMenuSpec[]
    const items = cloned.filter((s): s is MdStudioTestBridgeMenuItem => s.kind === 'item')
    expect(items.length).toBeGreaterThan(0)
    for (const item of items) expect(typeof item.disabled).toBe('boolean')
    // 模型即产品 buildContextMenu 产物（含子菜单）；读回产品判定用 cast
    const productItems = (model?.items ?? []) as unknown as MenuSpec[]
    expect(findMenuItem(productItems, 'copyAsMarkdown')).not.toBeNull()
    expect(findMenuItem(productItems, 'format.bold')).not.toBeNull()
  })

  it('图片档：runtime=browser 只置灰 copyImage，其余三项可用（Lead 2026-11-14 群内裁定）', async () => {
    const doc = '前文\n\n![图](img/a.png)\n\n后文'
    const view = makeView(doc)
    vi.spyOn(view, 'posAtCoords').mockReturnValue(doc.indexOf('img/a.png'))
    const bridge = createContextMenuBridge({ getView: () => view })

    const model = await bridge.getContextMenuAt(10, 10)

    expect(model?.hit.tier).toBe('image')
    expect(model?.hit.url).toBe('img/a.png')
    const productItems = (model?.items ?? []) as unknown as MenuSpec[]
    expect(findMenuItem(productItems, 'copyImage')?.disabled).toBe(true)
    expect(findMenuItem(productItems, 'openImage')?.disabled ?? false).toBe(false)
    expect(findMenuItem(productItems, 'copyImagePath')?.disabled ?? false).toBe(false)
    expect(findMenuItem(productItems, 'showImageInFolder')?.disabled ?? false).toBe(false)
  })
})

describe('runContextMenuItemAt', () => {
  it('置灰项不执行：reason=item-disabled 且 hostCalls 空（诚实边界执行面）', async () => {
    const doc = '![图](img/a.png)'
    const view = makeView(doc)
    vi.spyOn(view, 'posAtCoords').mockReturnValue(doc.indexOf('img/a.png'))
    const bridge = createContextMenuBridge({ getView: () => view })

    const exec = await bridge.runContextMenuItemAt(10, 10, 'copyImage')

    expect(exec).toEqual({ executed: false, reason: 'item-disabled', hostCalls: [] })
  })

  it('链接档 copyLinkAddress：stub 记录 + 写真实 navigator.clipboard', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const doc = '看 [链接](https://e.com/a) 与后文'
    const view = makeView(doc)
    vi.spyOn(view, 'posAtCoords').mockReturnValue(doc.indexOf('e.com'))
    const bridge = createContextMenuBridge({ getView: () => view })

    const exec = await bridge.runContextMenuItemAt(10, 10, 'copyLinkAddress')

    expect(exec).toEqual({
      executed: true,
      hostCalls: [{ method: 'copyText', text: 'https://e.com/a' }],
    })
    expect(writeText).toHaveBeenCalledWith('https://e.com/a')
  })

  it('item-not-found：模型在但 id 查无', async () => {
    const view = makeView('x')
    vi.spyOn(view, 'posAtCoords').mockReturnValue(0)
    const bridge = createContextMenuBridge({ getView: () => view })

    const exec = await bridge.runContextMenuItemAt(10, 10, 'nope')

    expect(exec).toEqual({ executed: false, reason: 'item-not-found', hostCalls: [] })
  })

  it('非 disabled 失败不冒充置灰：空选区 copyAsMarkdown → executed:false 无 reason', async () => {
    const view = makeView('abc')
    vi.spyOn(view, 'posAtCoords').mockReturnValue(1)
    const bridge = createContextMenuBridge({ getView: () => view })

    const exec = await bridge.runContextMenuItemAt(10, 10, 'copyAsMarkdown')

    expect(exec?.executed).toBe(false)
    expect(exec !== null && 'reason' in exec).toBe(false)
  })

  it('view 未就绪 → 两方法都返回 null', async () => {
    const bridge = createContextMenuBridge({ getView: () => null })
    expect(await bridge.getContextMenuAt(1, 1)).toBeNull()
    expect(await bridge.runContextMenuItemAt(1, 1, 'copy')).toBeNull()
  })
})
