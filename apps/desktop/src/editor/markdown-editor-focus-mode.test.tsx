// @vitest-environment jsdom
/**
 * M1-86 产品接线回归：**设置里的专注模式开关真的接到了编辑器装饰上**。
 *
 * 装饰语义本身在 Core 的 `focus-mode.test.ts`（8 条）；这里只钉 Host 的三件接线事实，
 * 装真装配组件（不复制 extensionsOf，复制品测不出「开关没接」）：
 * ① 开启态：非当前段落行套 `md-focus-dim`，当前段落行不淡化；
 * ② 关闭态：装饰清空、回到全亮（不残留）；
 * ③ 开启态下切标签：新标签的 state 也带淡化（切回旧标签仍在）——`EditorState` 是每标签
 *    一份的，只在挂载时派发一次会让切标签后静默失效。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（同 multiselect 测试）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = '# 标题\n\n第一段。\n\n第二段。\n'

describe('M1-86 产品接线：专注模式（settings → 编辑器装饰）', () => {
  let root: Root
  let container: HTMLDivElement
  let view: EditorView
  let handle: { current: MarkdownEditorHandle | null }

  beforeEach(() => {
    document.body.innerHTML = ''
    // 每个用例一套全新 root：跨用例复用已卸载的 root 会报
    // 「Cannot update an unmounted root」，红因就成了装置自伤而不是接线缺口。
    root = undefined as unknown as Root
    container = undefined as unknown as HTMLDivElement
    handle = undefined as unknown as { current: MarkdownEditorHandle | null }
  })

  afterEach(async () => {
    await act(async () => {
      root?.unmount()
    })
    container?.remove()
    vi.restoreAllMocks()
  })

  async function render(focusMode: boolean, docKey = 'm1-86', value = DOC): Promise<void> {
    container ??= document.createElement('div')
    if (!container.isConnected) document.body.appendChild(container)
    root ??= createRoot(container)
    handle ??= { current: null }
    await act(async () => {
      root.render(
        <MarkdownEditor
          ref={handle}
          docKey={docKey}
          value={value}
          onChange={() => {}}
          focusMode={focusMode}
        />,
      )
    })
    const current = handle.current?.getView()
    if (!current) throw new Error('产品 view 未挂载（getView() 为 null）')
    view = current
  }

  /** 当前被淡化的行文本（顺序即文档顺序）。 */
  function dimLines(): string[] {
    return Array.from(view.dom.querySelectorAll('.cm-line.md-focus-dim'), (line) =>
      line.textContent ?? '',
    )
  }

  it('开启态：非当前段落行淡化、当前段落行不淡化', async () => {
    await render(true)
    const dimmed = dimLines()
    expect(dimmed).toContain('第一段。')
    expect(dimmed).toContain('第二段。')
    expect(dimmed).not.toContain('标题')
    // 当前行（光标初始在 doc 第 1 行＝标题行）不许淡化：它是「全亮」的对照面。
    // 按 DOM 顺序取第一个 `.cm-line` 定位，不按 textContent 找——标题行被标题装饰
    // 包裹，textContent 不保证等于裸文本（第一版按文本 `.find` 拿到 undefined，
    // 红因是装置自伤，不是接线缺口）。
    const lines = Array.from(view.dom.querySelectorAll('.cm-line'))
    expect(lines.length).toBeGreaterThan(0)
    expect(lines[0].textContent).toContain('标题')
    expect(lines[0].classList.contains('md-focus-dim')).toBe(false)
  })

  it('关闭态：装饰清空、不残留（同一个 view 切回全亮）', async () => {
    await render(true)
    expect(dimLines().length).toBeGreaterThan(0)
    await render(false)
    expect(dimLines()).toEqual([])
  })

  it('开启态下切标签：新标签的 state 也带淡化，切回旧标签仍在', async () => {
    await render(true)
    await render(true, '另一个标签')
    expect(dimLines()).toContain('第一段。')
    await render(true)
    expect(dimLines()).toContain('第一段。')
  })

  it('开态下重载同一文档（M1-7 reloadDocument 路径）：重建 state 后仍淡化', async () => {
    await render(true)
    expect(dimLines().length).toBeGreaterThan(0)
    // 重载＝dispose + switchTo：新 EditorState 里 focusMode field 是关闭态，
    // 不按当前设置补派发就会静默丢淡化（e2e「刷新后仍淡化」红出来的真缺口）。
    await act(async () => {
      handle.current?.reloadDocument('m1-86', DOC)
    })
    expect(dimLines().length).toBeGreaterThan(0)
  })

  it('空文档开态挂载后再整体换文本（setText）：装饰按新文档重建', async () => {
    // 真机「重启后打开文件」的形态：窗口先起来（空文档）→ 设置里开着 → 文档才到位。
    // 空文档的当前块起点是 0，整篇替换后新首块起点也是 0，Core 的同块判定会判成
    // 「同块」只 map 旧的空集合 —— 不强制重建就一直是零淡化（e2e「刷新后仍淡化」红因）。
    await render(true, 'm1-86', '')
    expect(dimLines()).toEqual([])
    await act(async () => {
      handle.current?.setText(DOC)
    })
    expect(dimLines()).toContain('第一段。')
    expect(dimLines()).toContain('第二段。')
  })

  it('挂载时就是关闭态：零装饰（默认不开，不悄悄开）', async () => {
    await render(false)
    expect(dimLines()).toEqual([])
  })
})
