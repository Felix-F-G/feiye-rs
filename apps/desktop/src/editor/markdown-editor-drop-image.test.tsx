// @vitest-environment jsdom
/**
 * M1-83/M1-84 产品接线回归：**一次 drop 只产生一次插入**，且非文档 drop 不冒泡到外层
 * 「拖入 md 打开」通道；md 家族反过来必须漏到外层（M1-84 三分类验收②）。
 *
 * 病根（Chief 点名的自查项，也是真机最可能的怪现象）：drop 落在 `.cm-content` 上时，
 * 冒泡链是
 *   `.cm-content`（CM6 在 contentDOM 上挂的唯一 listener → 依次跑 domEventHandlers）
 *   → `.cm-editor` → 编辑器外壳 div → App 的 `<main className="app__main" onDrop>`
 *     （「拖入 .md / .markdown / .txt 打开」通道）
 *   → React 根容器（React 17+ 把合成事件委托挂在根容器上，而不是逐个元素绑）
 * 编辑器接管后只 `preventDefault` 不停冒泡的话，外层 `<main>` 还会把同一批文件再处理
 * 一遍：图片就插两条 `![](...)`（真机表现＝一次拖动出现两张）。所以这里钉两件事：
 * ① `onDropFiles` 一次 drop **只被调一次**、文件按拖入顺序原样交出（上层串行插入
 *    的唯一入口，重不重复全看这一处）；
 * ② 非文档 drop 在外层 React 容器上**收不到**（`stopPropagation` 生效），并用 md 家族
 *    drop 做对照证明「收不到」是真截断、不是测量写错（对照组缺失＝假绿）；
 * ③ M1-84 三分类：图片与其它附件都在编辑器内接管（外层 0 次），md 家族漏到外层（1 次）。
 *
 * 装置照 markdown-editor-multiselect.test.tsx：挂**真装配组件**（不复制 extensionsOf，
 * 复制品测不出接线缺口）。jsdom 31 既没有 `DragEvent` 也没有 `DataTransfer`，按真实拖拽
 * 形状造最小替身（`new Event` + `defineProperty('dataTransfer')`）：CM6 的 handleEvent
 * 只读 `event.dataTransfer` 字段，不检查事件构造器。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（multiselect 测试同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = '# 拖入图片\n\n正文。\n'

/** `DataTransfer` 的最小替身：只补产品代码与 CM6 内建 handler 真正读到的字段。 */
interface FakeTransfer {
  readonly files: File[]
  readonly items: { readonly kind: string }[]
  dropEffect: string
  getData(type: string): string
}

function transferOf(files: File[], itemKinds: readonly string[] = []): FakeTransfer {
  return {
    files,
    items: itemKinds.length > 0 ? itemKinds.map((kind) => ({ kind })) : files.map(() => ({ kind: 'file' })),
    dropEffect: 'none',
    getData: () => '',
  }
}

/** 造一个带 `dataTransfer` 的拖拽事件（jsdom 无 DragEvent，形状与真实的一致）。 */
function dragEvent(type: 'dragover' | 'drop', transfer: FakeTransfer): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: transfer })
  return event
}

/** 图片文件：内容不重要（本测试只钉接线，落盘与解码在别的测试面）。 */
function imageFile(name: string, type = 'image/png'): File {
  return new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, { type })
}

describe('M1-83 产品接线：拖入图片文件只处理一次、不停在外层', () => {
  let root: Root
  let container: HTMLDivElement
  let view: EditorView
  /** 编辑器交出的每一次接管（正常情况下一次 drop 只该有一条）。 */
  let dropCalls: { readonly files: readonly File[]; readonly docKey: string }[]
  /** 外层「拖入 .md」通道收到的 drop（React 合成事件层）。 */
  let outerDrops: Event[]

  beforeEach(() => {
    document.body.innerHTML = ''
    dropCalls = []
    outerDrops = []
  })

  afterEach(async () => {
    await act(async () => {
      root?.unmount()
    })
    container?.remove()
    vi.restoreAllMocks()
  })

  async function mountEditor(): Promise<void> {
    const handle: { current: MarkdownEditorHandle | null } = { current: null }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => {
      root.render(
        // 外层 div ＝ App 的 `<main onDrop>`（「拖入 .md 打开」通道）的最小替身
        <div
          onDrop={(event) => {
            outerDrops.push(event.nativeEvent)
          }}
        >
          <MarkdownEditor
            ref={handle}
            docKey="m1-83"
            value={DOC}
            onChange={() => {}}
            onDropFiles={(files: readonly File[], docKey: string) => {
              dropCalls.push({ files, docKey })
            }}
          />
        </div>,
      )
    })
    const current = handle.current?.getView()
    if (!current) throw new Error('产品 view 未挂载（getView() 为 null）')
    view = current
  }

  /** 在 `.cm-content` 上派发，包一层 act（同步回调里可能有 React 更新）。 */
  function dispatchOnContent(event: Event): void {
    act(() => {
      view.contentDOM.dispatchEvent(event)
    })
  }

  it('一次 drop 两张图片：上层只被调一次，文件按拖入顺序原样交出', async () => {
    await mountEditor()
    const files = [imageFile('第一张 截图.png'), imageFile('second.JPG', 'image/jpeg')]
    const event = dragEvent('drop', transferOf(files))

    dispatchOnContent(event)

    // 只一次：插两次的根因在冒泡，不在这一层
    expect(dropCalls).toHaveLength(1)
    expect(dropCalls[0]!.files.map((file) => file.name)).toEqual(['第一张 截图.png', 'second.JPG'])
    expect(dropCalls[0]!.docKey).toBe('m1-83')
    // 接管即拦默认：CM6 内建的「文件当文本读」drop 不许再跑，文档零改动
    expect(event.defaultPrevented).toBe(true)
    expect(view.state.doc.toString()).toBe(DOC)
  })

  it('图片 drop 停在编辑器内：外层「拖入 .md」通道一次也收不到', async () => {
    await mountEditor()
    const event = dragEvent('drop', transferOf([imageFile('a.png')]))

    dispatchOnContent(event)

    expect(dropCalls).toHaveLength(1)
    // 冒泡链在 `.cm-content` 处被截断 → 外层 React onDrop 收不到（否则同一批文件处理两遍）
    expect(outerDrops).toHaveLength(0)
  })

  it('对照：md 家族 drop 不接管，照常冒泡到外层（证明上一条的测量不是假绿）', async () => {
    await mountEditor()
    // md 家族＝M1-84 三分类里唯一该走外层「打开文档」的类，编辑器必须放行
    const event = dragEvent('drop', transferOf([new File(['# a\n'], 'a.md')]))

    dispatchOnContent(event)

    expect(dropCalls).toHaveLength(0)
    // 关键对照：外层确实收到了同一事件——所以上一条「收不到」是真截断，不是测量假绿
    expect(outerDrops).toHaveLength(1)
    // 拦默认 ≠ 停冒泡：md 家族被 preventDefault（掐掉 CM6 内建「把文件当文本插进文档」），
    // 但不 stopPropagation，所以外层「打开文档」照常收到——两件事必须各自成立。
    expect(event.defaultPrevented).toBe(true)
  })

  it('M1-84：非图片附件（txt／带空格的中文名）同样在编辑器内接管，外层 0 次', async () => {
    await mountEditor()
    const files = [new File(['备注'], 'notes.txt'), new File(['报告'], '季度 报告.pdf')]
    const event = dragEvent('drop', transferOf(files))

    dispatchOnContent(event)

    // 三分类里「其余」全部归附件腿：一次 drop 一次交口、顺序原样
    expect(dropCalls).toHaveLength(1)
    expect(dropCalls[0]!.files.map((file) => file.name)).toEqual(['notes.txt', '季度 报告.pdf'])
    expect(event.defaultPrevented).toBe(true)
    expect(outerDrops).toHaveLength(0)
    // 文档零改动：附件插入由上层在落盘成功后写，这一层不碰 doc
    expect(view.state.doc.toString()).toBe(DOC)
  })

  it('dragover：带文件项才放行并置 copy，非文件项一律放行', async () => {
    await mountEditor()

    const withFile = transferOf([], ['file'])
    const allowed = dragEvent('dragover', withFile)
    dispatchOnContent(allowed)
    expect(allowed.defaultPrevented).toBe(true)
    expect(withFile.dropEffect).toBe('copy')

    const withString = transferOf([], ['string'])
    const passthrough = dragEvent('dragover', withString)
    dispatchOnContent(passthrough)
    expect(passthrough.defaultPrevented).toBe(false)
    expect(withString.dropEffect).toBe('none')
  })
})
