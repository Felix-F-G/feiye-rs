// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { describe, expect, test } from 'vitest'
import { commandByName } from './commands'
import { editingKeymap } from './edit'
import { shortcuts } from './shortcuts'

// jsdom 没有布局：CM6 在 rAF 里 measure 时会调 getClientRects，不补会在测试末尾抛未捕获异常。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/**
 * 与 preview 里的挂载顺序一致：语言在前，M0-2 的 Tab 优先于列表缩进。
 *
 * `addKeymap: false`：Enter 只由 `shortcuts()` 一处接管。lang-markdown 自带的
 * Enter 绑定（默认开启）会在我们的命令返回 false 后继续插 `> `，表格回归就是这么来的。
 */
function view(doc: string, anchor: number, head = anchor, extra: Extension[] = []): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor, head },
      extensions: [markdown({ addKeymap: false }), editingKeymap(), shortcuts(), ...extra],
    }),
    parent: document.body,
  })
}

function press(
  target: EditorView,
  key: string,
  modifiers: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {},
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...modifiers,
  })
  target.contentDOM.dispatchEvent(event)
  return event
}

describe('Enter 续行（真实 keydown）', () => {
  test('无序列表：续出同级标记', () => {
    const editor = view('- a', 3)
    const event = press(editor, 'Enter')
    expect(event.defaultPrevented).toBe(true)
    expect(editor.state.doc.toString()).toBe('- a\n- ')
    editor.destroy()
  })

  test('`* ` 列表：与 `- ` 同一条续行路径（行首 `*` 不被自动吞成 `**`）', () => {
    const editor = view('* a', 3)
    expect(press(editor, 'Enter').defaultPrevented).toBe(true)
    expect(editor.state.doc.toString()).toBe('* a\n* ')
    editor.destroy()
  })

  test('有序列表：续出的编号递增', () => {
    const editor = view('1. a', 4)
    press(editor, 'Enter')
    expect(editor.state.doc.toString()).toBe('1. a\n2. ')
    editor.destroy()
  })

  test('引用：续出 `> `', () => {
    const editor = view('> a', 3)
    press(editor, 'Enter')
    expect(editor.state.doc.toString()).toBe('> a\n> ')
    editor.destroy()
  })

  test('任务列表：续出 `- [ ] `（lang-markdown 不管这个，本票补）', () => {
    const editor = view('- [x] done', 10)
    press(editor, 'Enter')
    expect(editor.state.doc.toString()).toBe('- [x] done\n- [ ] ')
    editor.destroy()
  })

  test('空列表项再 Enter 退出列表', () => {
    const editor = view('- a\n- ', 6)
    press(editor, 'Enter')
    expect(editor.state.doc.toString()).toBe('- a\n')
    editor.destroy()
  })
})

describe('Tab / Shift+Tab（真实 keydown）', () => {
  test('列表内 Tab 缩进两空格', () => {
    const editor = view('- a', 2)
    const event = press(editor, 'Tab')
    expect(event.defaultPrevented).toBe(true)
    expect(editor.state.doc.toString()).toBe('  - a')
    editor.destroy()
  })

  test('列表内 Shift+Tab 反缩进', () => {
    const editor = view('  - a', 4)
    const event = press(editor, 'Tab', { shiftKey: true })
    expect(event.defaultPrevented).toBe(true)
    expect(editor.state.doc.toString()).toBe('- a')
    editor.destroy()
  })

  test('代码块内 Tab 仍走 M0-2：插两个空格，不被列表缩进抢走', () => {
    const doc = ['```', 'x', '```'].join('\n')
    const editor = view(doc, doc.indexOf('x') + 1)
    press(editor, 'Tab')
    expect(editor.state.doc.toString()).toBe(['```', 'x  ', '```'].join('\n'))
    editor.destroy()
  })

  test('普通段落 Tab 不被吃掉，交给外壳', () => {
    const editor = view('para', 2)
    const event = press(editor, 'Tab')
    expect(event.defaultPrevented).toBe(false)
    expect(editor.state.doc.toString()).toBe('para')
    editor.destroy()
  })
})

describe('格式快捷键（真实 keydown）', () => {
  test('Ctrl-b 包裹选区', () => {
    const editor = view('hello', 0, 5)
    const event = press(editor, 'b', { ctrlKey: true })
    expect(event.defaultPrevented).toBe(true)
    expect(editor.state.doc.toString()).toBe('**hello**')
    editor.destroy()
  })

  test('Ctrl-i 包裹选区', () => {
    const editor = view('hi', 0, 2)
    press(editor, 'i', { ctrlKey: true })
    expect(editor.state.doc.toString()).toBe('*hi*')
    editor.destroy()
  })

  test('Ctrl-1 加一级标题，再按一次去掉', () => {
    const editor = view('title', 3)
    press(editor, '1', { ctrlKey: true })
    expect(editor.state.doc.toString()).toBe('# title')
    press(editor, '1', { ctrlKey: true })
    expect(editor.state.doc.toString()).toBe('title')
    editor.destroy()
  })

  test('代码块命令（Ctrl-Shift-k）：围栏包住选区', () => {
    // jsdom 里 Shift+字母的 event.key 与真浏览器不一致，这条走命令本体；
    // 键位映射本身由 Ctrl-b / Ctrl-i / Ctrl-1 三条真 keydown 覆盖。
    const editor = view('x', 0, 1)
    expect(commandByName('block.codeBlock')!.run(editor)).toBe(true)
    expect(editor.state.doc.toString()).toBe('```\nx\n```')
    editor.destroy()
  })
})

describe('快捷键可覆盖（Q9 的 seam）', () => {
  test('把加粗改到 Ctrl-Alt-b 后，Ctrl-b 不再加粗', () => {
    const editor = new EditorView({
      state: EditorState.create({
        doc: 'hello',
        selection: { anchor: 0, head: 5 },
        extensions: [
          markdown(),
          editingKeymap(),
          shortcuts({ overrides: { 'format.bold': 'Ctrl-Alt-b' } }),
        ],
      }),
      parent: document.body,
    })
    const stale = press(editor, 'b', { ctrlKey: true })
    expect(editor.state.doc.toString()).toBe('hello')
    expect(stale.defaultPrevented).toBe(false)

    press(editor, 'b', { ctrlKey: true, altKey: true })
    expect(editor.state.doc.toString()).toBe('**hello**')
    editor.destroy()
  })
})

describe('表格里的 Enter 不归续行（M0-12 增量回归）', () => {
  test('引用里的表格：末行回车放行默认行为，不插 `> `', () => {
    const doc = '> | c | d |\n> | - | - |'
    const editor = view(doc, doc.length)
    const event = press(editor, 'Enter')
    expect(event.defaultPrevented).toBe(false)
    expect(editor.state.doc.toString()).toBe(doc)
    editor.destroy()
  })

  test('列表项里的表格：末行回车放行默认行为，不插缩进', () => {
    const doc = '- | a | b |\n  | - | - |'
    const editor = view(doc, doc.length)
    const event = press(editor, 'Enter')
    expect(event.defaultPrevented).toBe(false)
    expect(editor.state.doc.toString()).toBe(doc)
    editor.destroy()
  })
})

describe('m1-281 产品键优先于 defaultKeymap（真实 keydown）', () => {
  // 与外壳同构（MarkdownEditor.tsx:525 起）：defaultKeymap 在前、shortcuts()
  // （含 registry.keymap()）在后。m1-281 之前两者同优先级，defaultKeymap 的
  // `Shift-Mod-k`（deleteLine）先注册先中，把产品的 Ctrl-Shift-k 影子掉。
  //
  // jsdom 不从 key 算 keyCode（探针实证 keyCode=0），而 Shift+字母在真机上
  // event.key 是大写（'K'），CM 靠 w3c-keyname 的 base[keyCode]（75→'k'）回退
  // 才查得到 'Ctrl-Shift-k'——keyCode 缺失时整条链查不到任何 handler，影子
  // 复现不了（这也是既有测试绕开 Shift+字母、走命令本体的原因）。这里用
  // defineProperty 把 keyCode 补成真机值，事件形状即与真机一致。
  function view281(doc: string, anchor: number, head = anchor): EditorView {
    return new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor, head },
        extensions: [
          markdown({ addKeymap: false }),
          editingKeymap(),
          keymap.of(defaultKeymap.filter((binding) => binding.key !== 'Mod-/')),
          shortcuts(),
        ],
      }),
      parent: document.body,
    })
  }
  function pressCode(
    target: EditorView,
    key: string,
    keyCode: number,
    modifiers: { shiftKey?: boolean; ctrlKey?: boolean } = {},
  ): KeyboardEvent {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...modifiers,
    })
    Object.defineProperty(event, 'keyCode', { get: () => keyCode })
    target.contentDOM.dispatchEvent(event)
    return event
  }

  test('Ctrl-Shift-K 插代码围栏，不再被 defaultKeymap 的 deleteLine 影子吃掉', () => {
    const editor = view281('甲\n', 2)
    const event = pressCode(editor, 'K', 75, { ctrlKey: true, shiftKey: true })
    expect(event.defaultPrevented).toBe(true)
    expect(editor.state.doc.toString()).toBe('甲\n```\n\n```')
    editor.destroy()
  })

  test('Ctrl-Shift-I 插图片（光标落 URL 括号内），insertImage 不回归', () => {
    const editor = view281('甲\n', 2)
    pressCode(editor, 'I', 73, { ctrlKey: true, shiftKey: true })
    expect(editor.state.doc.toString()).toBe('甲\n![]()')
    expect(editor.state.selection.main.anchor).toBe(6)
    editor.destroy()
  })

  test('Ctrl-Shift-Q 引用不回归', () => {
    const editor = view281('甲', 1)
    pressCode(editor, 'Q', 81, { ctrlKey: true, shiftKey: true })
    expect(editor.state.doc.toString()).toBe('> 甲')
    editor.destroy()
  })

  test('Ctrl-0 正文（m1-282 回 Typora 原键）：取消标题不回归', () => {
    const editor = view281('# 甲', 3)
    const event = pressCode(editor, '0', 48, { ctrlKey: true })
    expect(event.defaultPrevented).toBe(true)
    expect(editor.state.doc.toString()).toBe('甲')
    editor.destroy()
  })

  test('Ctrl-Shift-{（真机 shift+[ 的 event.key）有序列表不回归', () => {
    const editor = view281('甲', 1)
    pressCode(editor, '{', 219, { ctrlKey: true, shiftKey: true })
    expect(editor.state.doc.toString()).toBe('1. 甲')
    editor.destroy()
  })

  test('Ctrl-Shift-}（真机 shift+] 的 event.key）无序列表不回归', () => {
    const editor = view281('甲', 1)
    pressCode(editor, '}', 221, { ctrlKey: true, shiftKey: true })
    expect(editor.state.doc.toString()).toBe('- 甲')
    editor.destroy()
  })

  // m1-294 判据 4：清除格式回 Typora 原键 `Ctrl-\`（无 Shift），键名路径直达、不再走
  // 本批物理键兜底（兜底只收 `shift` 为真的键）；旧 Shift 形态在纯文本里是删除线等键帽，
  // 一并让出，故下一条钉「不再清除格式」。
  test('Ctrl-\\（清除格式，m1-294 判据 4 回原键）不回归', () => {
    const editor = view281('**甲**', 2)
    pressCode(editor, '\\', 220, { ctrlKey: true })
    expect(editor.state.doc.toString()).toBe('甲')
    editor.destroy()
  })

  test('Ctrl-Shift-|（旧 Shift 形态）不再清除格式', () => {
    const editor = view281('**甲**', 2)
    const event = pressCode(editor, '|', 220, { ctrlKey: true, shiftKey: true })
    expect(event.defaultPrevented).toBe(false)
    expect(editor.state.doc.toString()).toBe('**甲**')
    editor.destroy()
  })

  test('Ctrl-Shift-~（真机 shift+` 的 event.key）行内代码不回归', () => {
    const editor = view281('甲', 0, 1)
    pressCode(editor, '~', 192, { ctrlKey: true, shiftKey: true })
    expect(editor.state.doc.toString()).toBe('`甲`')
    editor.destroy()
  })

  test('Ctrl-e 不再插高亮：键归「选中当前格式文本」（m1-289）', () => {
    const editor = view281('**甲**', 2)
    const event = pressCode(editor, 'e', 69, { ctrlKey: true })
    expect(event.defaultPrevented).toBe(true)
    expect(editor.state.doc.toString()).toBe('**甲**')
    expect([editor.state.selection.main.from, editor.state.selection.main.to]).toEqual([2, 3])
    editor.destroy()
  })
})
