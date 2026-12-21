// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test, vi } from 'vitest'
import { codeLangBadges } from './code-lang'
import { createPreviewExtension } from './preview'
import { parseMarkdownTree, scanBlocks } from './scan'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/**
 * M1-45 回归钉（边界①）：生产装配（preview field 在场）下，CodeLangOverlay 的
 * refresh 必须消费 field 的增量解析产物（`parse.blocks`），**不再每键跑全量
 * `parseDocument`**——m0-25 老债（memo 按整 doc 串判等、打字每帧必 miss）×
 * M1-9 Highlight 加重，就是 +14.5ms/键的主载体。
 *
 * 计数用 `vi.mock('./scan')` 穿透包装（行为原样透传，只加计数）：`parseDocument`
 * 是 scan 模块的公共出口，code-lang 消费它属于跨模块契约，不是私有内窥。产品侧
 * 每键入帧路径只有 code-lang 还会调它（commands/context-menu/find/edit 是命令级，
 * 不在打字帧；preview.ts 的 parseDocument 只服务无 field 回退路径）。
 *
 * 边界①等价关系：逐键断言浮层 DOM 徽章（数量/顺序/lang/label）与「全量解析
 * 独立构造的期望」（`parseMarkdownTree`+`scanBlocks`，不经被计数的出口）一致。
 * from/anchor 的等价不进 DOM（jsdom 无坐标），由 scan.incremental.test.ts 的
 * 「增量 ≡ 全量逐字段对拍」守住 blocks 本身——两层合起来钉死徽章等价。
 */
const parseCalls = vi.hoisted(() => ({ count: 0 }))

vi.mock('./scan', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./scan')>()
  return {
    ...actual,
    parseDocument: (...args: Parameters<typeof actual.parseDocument>) => {
      parseCalls.count += 1
      return actual.parseDocument(...args)
    },
  }
})

describe('M1-45：CodeLangOverlay 消费增量块序列，不再每键全量解析', () => {
  test('带 preview field 打字与结构编辑：parseDocument 零调用，徽章逐键 ≡ 全量解析期望', () => {
    const base = ['```js', 'const a = 1', '```', '', '正文', ''].join('\n')
    const view = new EditorView({
      state: EditorState.create({
        doc: base,
        selection: { anchor: base.indexOf('正文') + 1 },
        extensions: [createPreviewExtension({ widgets: new Map() })],
      }),
      parent: document.body,
    })

    /** 全量解析期望：独立走 parseMarkdownTree+scanBlocks（不经被计数的出口）。 */
    const expected = () => {
      const doc = view.state.doc.toString()
      const selection = view.state.selection.ranges.map((range) => ({
        anchor: range.anchor,
        head: range.head,
      }))
      return codeLangBadges(doc, scanBlocks(parseMarkdownTree(doc), doc), selection, new Map())
    }
    const domBadges = () =>
      Array.from(view.dom.querySelectorAll<HTMLButtonElement>('.md-code-lang')).map((button) => ({
        lang: button.dataset.lang ?? '',
        label: button.textContent ?? '',
      }))
    const assertEquivalent = () => {
      const want = expected()
      expect(domBadges()).toEqual(want.map((badge) => ({ lang: badge.lang, label: badge.label })))
    }

    // 装配帧（constructor refresh）就不许碰全量解析。
    expect(parseCalls.count).toBe(0)
    assertEquivalent()

    // ① 普通打字：段落里连敲三键——m0-25 债的现场（每键 doc 变、memo 必 miss）。
    for (let i = 0; i < 3; i += 1) {
      view.dispatch({ changes: { from: view.state.selection.main.anchor, insert: '字' } })
      expect(parseCalls.count).toBe(0)
      assertEquivalent()
    }

    // ② 光标进出代码块：活动判定翻转，徽章消失再出现。
    view.dispatch({ selection: { anchor: base.indexOf('const') + 1 } })
    expect(parseCalls.count).toBe(0)
    expect(view.dom.querySelector('.md-code-lang')).toBeNull()
    view.dispatch({ selection: { anchor: view.state.doc.length } })
    expect(parseCalls.count).toBe(0)
    assertEquivalent()

    // ③ 结构编辑：新增一个 python 围栏块——块序列增长，增量产物同步。
    const doc2 = `${view.state.doc.toString()}`
    view.dispatch({
      changes: { from: doc2.length, insert: ['```python', 'x = 1', '```', ''].join('\n') },
    })
    expect(parseCalls.count).toBe(0)
    assertEquivalent()

    // ④ 围栏翻转：敲掉 python 块闭围栏的一个反引号，块定性变化、徽章随之变化。
    const broken = view.state.doc.toString()
    const closeFence = broken.lastIndexOf('```')
    view.dispatch({ changes: { from: closeFence + 2, to: closeFence + 3, insert: '' } })
    expect(parseCalls.count).toBe(0)
    assertEquivalent()

    view.destroy()
  })
})
