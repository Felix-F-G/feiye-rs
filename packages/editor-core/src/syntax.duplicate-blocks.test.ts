// @vitest-environment jsdom
/**
 * M1-99 共享键活锁复现（Chief 2026-11-19 群令，复核挖出的结构性缺陷）：
 *
 * 缓存键按内容拼装（decorations.ts `buildDecorationsCached`：kind\0relFrom\0text\0…，
 * 不含块绝对位置）⟹ 两个**逐字节相同**的代码块共享同一条目。恢复走全量
 * `invalidateCodeBlocks()`，全量重建按文档序处理：视口外的前块先 miss → 门判视口外
 * 返回 [] → 往共享键写**裸条目**；视口内的后块命中这条裸的 → 仍无色 → ensure 判裸
 * → 再失效 → 再派 syntaxReady → 前块又先写裸的……微任务链不出让渲染＝整页卡死。
 *
 * 判据三条（Chief 原话）：后块 ≤2 帧出现 `cm-md-syn-*`；恢复派发次数有上界
 * （syntaxReady dispatch ≤3）；测试不超时/页面不挂。红了先报红再修。
 *
 * jsdom 装置：恢复链是 jump 后唯一的派发源，用实例级 dispatch 包装计数并在 >3 次
 * 时**吞掉派发**（不 commit 就不会续派）——活锁被断链器截断，页面不挂，红因呈
 * AssertionError 而非超时。
 */
import { EditorState, type Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, expect, test, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import { clearLanguageCache, findLanguage } from './languages'
import { clearSyntaxCache } from './syntax'
import { createDecorationBlockCache } from './decorations'
import { parseMarkdownTree, scanBlocks } from './scan'
import type { BlockInfo } from '@md-studio/markdown-core'

Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const contentOfCalls = vi.hoisted(() => ({ count: 0 }))

vi.mock('./decorations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./decorations')>()
  return {
    ...actual,
    codeBlockPartsOf: (...args: Parameters<typeof actual.codeBlockPartsOf>) => {
      const parts = actual.codeBlockPartsOf(...args)
      return {
        ...parts,
        contentOf: (...cArgs: Parameters<typeof parts.contentOf>) => {
          contentOfCalls.count += 1
          return parts.contentOf(...cArgs)
        },
      }
    },
  }
})

const js = findLanguage('js')
if (!js) throw new Error('语言表里没有 js')

/** 逐字节相同的两个围栏块 + 足量填充（把后块推出 jsdom 首屏 [0,~197]）+ 尾段。 */
const DUP_BLOCK = ['```js', 'let dup = 1', '```'].join('\n')
const filler = Array.from({ length: 40 }, (_, i) => `填充段落 ${i}`).join('\n\n')
const doc = [DUP_BLOCK, filler, DUP_BLOCK, '尾段落'].join('\n\n')

function intersects(block: BlockInfo, ranges: readonly { from: number; to: number }[]): boolean {
  return ranges.some((r) => block.from <= r.to && block.to >= r.from)
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

afterEach(() => {
  clearSyntaxCache()
  clearLanguageCache()
})

test(
  'M1-99 共享键活锁：相同双块滚入后块——恢复派发 ≤3、后块限时染色、页面不挂',
  { timeout: 30_000 },
  async () => {
    const cache = createDecorationBlockCache()
    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [createPreviewExtension({ widgets: new Map(), blockCache: cache })],
      }),
      parent: document.body,
    })

    // 形状伴随（M1-34）：解析面恰好两个 code 块，且逐字节相同（共享键的前提）。
    const codeBlocks = scanBlocks(parseMarkdownTree(doc), doc).filter((b) => b.kind === 'code')
    expect(codeBlocks).toHaveLength(2)
    expect(doc.slice(codeBlocks[0]!.from, codeBlocks[0]!.to)).toBe(
      doc.slice(codeBlocks[1]!.from, codeBlocks[1]!.to),
    )

    // 装载收敛前同步跳尾：前块 A 出视口、后块 B 入视口且非活动（光标在尾段落）。
    view.dispatch({ selection: { anchor: doc.length - 2 }, scrollIntoView: true })
    const ranges = view.visibleRanges
    expect(intersects(codeBlocks[0]!, ranges), '前置：前块 A 必须已出视口').toBe(false)
    expect(intersects(codeBlocks[1]!, ranges), '前置：后块 B 必须在视口内').toBe(true)
    const anchor = view.state.selection.main.anchor
    expect(anchor >= codeBlocks[1]!.from && anchor <= codeBlocks[1]!.to, '光标不得落在 B 内').toBe(
      false,
    )

    // 派发计数＋断链器：>3 次吞掉派发（不 commit 即不续派），活锁截断、页面不挂。
    let dispatched = 0
    let overflow = false
    let frameMsMax = 0
    const origDispatch = view.dispatch.bind(view)
    ;(view as unknown as { dispatch: (tr: unknown) => void }).dispatch = (tr) => {
      dispatched += 1
      if (dispatched > 3) {
        overflow = true
        return
      }
      const t0 = performance.now()
      origDispatch(tr as Transaction)
      frameMsMax = Math.max(frameMsMax, performance.now() - t0)
    }

    const missBefore = cache.misses
    const contentBefore = contentOfCalls.count
    const tWait0 = performance.now()
    let colored = false
    try {
      await vi.waitFor(() => {
        // A 已出视口：DOM 里任何 keyword 染色都只能是后块 B 的。
        expect(view.dom.querySelectorAll('.cm-md-syn-keyword').length).toBeGreaterThan(0)
      }, { timeout: 2000, interval: 10 })
      colored = true
    } catch {
      // 红路径：2s 内未染色（活锁被断链器截断后的稳态）。
    }
    const waitMs = Math.round((performance.now() - tWait0) * 10) / 10
    await sleep(100) // 让断链器截断后的链彻底落定，计数冻结

    const reading = {
      dispatched,
      overflow,
      colored,
      waitMs,
      frameMsMax: Math.round(frameMsMax * 10) / 10,
      recoveryMisses: cache.misses - missBefore,
      recoveryContentOf: contentOfCalls.count - contentBefore,
    }
    console.log(`[m1-99-dup] ${JSON.stringify(reading)}`)

    view.destroy()
    expect(view.state.doc.toString()).toBe(doc)
    expect(
      overflow,
      `恢复派发必须有上界（≤3）：实际 ${dispatched} 次${overflow ? '（断链器已截断＝活锁实证）' : ''}`,
    ).toBe(false)
    expect(colored, '滚入后块必须在恢复链 ≤3 派发内出现 cm-md-syn-*').toBe(true)
  },
)
