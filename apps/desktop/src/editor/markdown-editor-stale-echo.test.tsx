// @vitest-environment jsdom
/**
 * M1-114 回归：同标签「外部改文本才覆盖」分支不许拿**滞后一拍**的 `props.value` 整篇覆盖。
 *
 * 形态（e2e 里是随机红，这里做成确定性装置）：编辑器连续插入两条，父组件**只**把第一条
 * 的回声提交上去（React state 滞后一拍），effect 拿「第一条之后」的值跑，而此时文档已经是
 * 两条之后——旧实现只按 `current === value` 判，字符串不等就当成外部改文本整篇覆盖回去，
 * 刚插的文本被抹掉，光标还被 change map（assoc −1）送回 0，下一条插入变成前置。
 *
 * 装置照 `markdown-editor-drop-image.test.tsx`：挂**真装配组件**（不复制扩展列表）。
 * 这里不重放 React 的调度细节，只把「父组件提交的是旧值」这一拍**手动摆到** effect 前面。
 */
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（同仓 e2e 装置一致）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = '# 附件\n\n'
const KEY = 'm1-114'

describe('M1-114 同标签外部覆盖：滞后回声不许整篇覆盖', () => {
  let root: Root
  let container: HTMLDivElement
  let handle: { current: MarkdownEditorHandle | null }
  /** 编辑器交出的每一次文本（＝父组件会收到的 onChange 序列）。 */
  let emitted: string[]
  /** 手动摆「父组件把某个值提交上去」——真实 React 里就是 setState 后的那次渲染。 */
  let setCommitted: (value: string) => void

  beforeEach(() => {
    document.body.innerHTML = ''
    emitted = []
    handle = { current: null }
  })

  afterEach(async () => {
    await act(async () => {
      root?.unmount()
    })
    container?.remove()
  })

  function view(): EditorView {
    const current = handle.current?.getView()
    if (!current) throw new Error('产品 view 未挂载（getView() 为 null）')
    return current
  }

  /** 受控宿主：把编辑器交出的文本记下来，并交出手动提交某个值的 setter。 */
  function Harness(): React.JSX.Element {
    const [committed, setValue] = useState(DOC)
    setCommitted = setValue
    return (
      <MarkdownEditor
        ref={handle}
        docKey={KEY}
        value={committed}
        onChange={(text) => {
          emitted.push(text)
        }}
      />
    )
  }

  /** 挂载：初始 value＝DOC，onChange 只记账（滞后一拍由测试手动摆）。 */
  async function mount(): Promise<void> {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => {
      root.render(<Harness />)
    })
  }

  /** 文末插入（与产品插入通道同形：一次 changes 事务＋光标落在插入之后）。 */
  function insertAtCursor(text: string): void {
    const v = view()
    const end = v.state.doc.length
    act(() => {
      v.dispatch(
        v.state.update({
          changes: { from: end, insert: text },
          selection: { anchor: end + text.length },
        }),
      )
    })
  }

  it('父组件提交旧值时不覆盖：第二条插入保留、光标不被打回行首', async () => {
    await mount()
    insertAtCursor('[pdf](assets/report.pdf)')
    const afterFirst = view().state.doc.toString()
    expect(emitted.at(-1)).toBe(afterFirst)

    insertAtCursor('[notes.txt](assets/notes.txt)')
    const afterSecond = view().state.doc.toString()
    expect(emitted.at(-1)).toBe(afterSecond)
    expect(afterSecond).toContain('[notes.txt](assets/notes.txt)')
    const caret = view().state.selection.main.head
    expect(caret).toBe(afterSecond.length)

    // 父组件这一拍只提交了**第一条**之后的文本（滞后一拍）。
    await act(async () => {
      setCommitted(afterFirst)
    })

    // 旧实现：整篇覆盖回 afterFirst，notes 链接消失、光标按映射回 0。
    expect(view().state.doc.toString()).toBe(afterSecond)
    expect(view().state.doc.toString()).toContain('[notes.txt](assets/notes.txt)')
    expect(view().state.selection.main.head).toBe(caret)
  })

  it('对照组：真外部改文本照旧整篇覆盖（回声判据没把外部通道一起堵死）', async () => {
    await mount()
    const external = '# 外部替换\n\n来自磁盘。\n'
    await act(async () => {
      setCommitted(external)
    })
    expect(view().state.doc.toString()).toBe(external)
  })

  it('对照组：父组件提交的正是当前文本时照旧早退（不白跑一次覆盖）', async () => {
    await mount()
    insertAtCursor('abc')
    const current = view().state.doc.toString()
    await act(async () => {
      setCommitted(current)
    })
    expect(view().state.doc.toString()).toBe(current)
    expect(view().state.selection.main.head).toBe(current.length)
  })
})
