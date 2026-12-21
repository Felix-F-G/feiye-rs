// @vitest-environment jsdom
/**
 * M1-103 笔B 红测（订正版）：fail-closed 帧（视口门拒绝：快照缺失／块不在视口）
 * 不再白提代码块内容——红点挂 `buildDecorations` 直调面。
 *
 * 438c 订正（2026-11-19，探针实证，非实现让步）：deba1eb 版把期望写在模块缝
 * （vi.mock contentOf）上，实测该缝只拦 preview.ts:1219——`ensureVisibleSyntax`
 * 的拉取发起面（可见块、门已放行、syntaxSpans 首调发起 load 的正活，M1-99）；
 * decorations.ts:1733 的提取是模块内直呼，缝合拦不到。探针栈：
 * ensureVisibleSyntax (preview.ts:1219) ← commit (:1129) ← rebuild (:1070)
 * ← new PreviewPlugin (:921)。旧期望「同步期零提取」会把染色发起链判成违规
 * ——期望写错，红点移至直调面（extractGateOf 待实现字段）。
 *
 * 本文件三块：
 * ① 对照组（壳外，长期绿）：无代码块文档不触发提取——计数缝自证。
 * ② 守卫（壳外，长期绿）：fail-closed 帧新建视图，ensure 拉取发起面恰一次——
 *    笔B 实现不得过杀「门放行＋拉取」面（M1-99 恢复守卫的染色断言不重复）。
 * ③ 直调等值（红壳已删壳转正）：直调 `buildDecorations`＋计数 highlighter，
 *    extractGateOf 拒帧 ⟹ highlight 零调用＋spec 输出与缺省基线逐条等值。
 *    修前裸跑红（AssertionError: expected 1 to be +0，2026-11-19）；实现落地后
 *    挂壳确认「Expect test to fail」翻转再删壳，断言一字未改。
 *
 * 计数缝：`codeBlockPartsOf().contentOf` 包装（先例 syntax.duplicate-blocks.test.ts），
 * 零产品码改动；直调路径不经缝（模块内直呼），只经注入的计数 highlighter。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, expect, test, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import { buildDecorations, createDecorationBlockCache } from './decorations'
import type { BuildDecorationsInput, CodeHighlighter } from './decorations'
import { parseMarkdownTree, scanBlocks } from './scan'
import { clearLanguageCache, findLanguage } from './languages'
import { clearSyntaxCache } from './syntax'

Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const contentOfCalls = vi.hoisted(() => ({ count: 0 }))
const highlightCalls = vi.hoisted(() => ({ count: 0 }))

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

const CODE_BLOCK = ['```js', 'let x = 1', '```'].join('\n')
const doc = ['首段落', CODE_BLOCK, '尾段落'].join('\n\n')

/**
 * 门拒帧 highlighter（装载帧形态）：不问语言恒 `[]`（纯文本降级），只计数。
 * 生产里这一帧＝`gatedHighlighter` 门拒分支（快照缺失／块不在视口）——提取结果
 * 整帧丢弃，正是票面 O(块数) 来源②的白提段。
 */
const refusingHighlighter: CodeHighlighter = () => {
  highlightCalls.count += 1
  return []
}

/**
 * 直调输入。`extractGateOf` 是待实现字段（笔B）：实现入库前用 `as` 越过
 * `BuildDecorationsInput` 的类型面（删壳后此 cast 原样保留，断言一字不改）。
 * 极性同 `gatedOf`：返回 true＝该块被门拒绝（跳过提取与高亮）。
 */
const directInput = (extractGateOf?: () => boolean): BuildDecorationsInput =>
  ({
    doc,
    blocks: scanBlocks(parseMarkdownTree(doc), doc),
    selection: [],
    widgets: new Map(),
    highlight: refusingHighlighter,
    ...(extractGateOf ? { extractGateOf } : {}),
  }) as BuildDecorationsInput

afterEach(() => {
  clearSyntaxCache()
  clearLanguageCache()
  highlightCalls.count = 0
})

test('对照组（壳外，长期绿）：无代码块文档不触发 contentOf——计数缝自证', () => {
  clearSyntaxCache()
  const before = contentOfCalls.count
  const cache = createDecorationBlockCache()
  const view = new EditorView({
    state: EditorState.create({
      doc: '段落一\n\n段落二',
      extensions: [createPreviewExtension({ widgets: new Map(), blockCache: cache })],
    }),
    parent: document.body,
  })
  const plainBlocks = scanBlocks(
    parseMarkdownTree(view.state.doc.toString()),
    view.state.doc.toString(),
  )
  expect(plainBlocks.some((b) => b.kind === 'code')).toBe(false)
  expect(contentOfCalls.count).toBe(before)
  view.destroy()
})

test('M1-103 守卫（壳外，长期绿）：fail-closed 帧新建视图——ensure 拉取发起面恰一次', () => {
  clearSyntaxCache() // fail-closed 前置：syntax 快照为 null，染色发起走 pending（null）
  const before = contentOfCalls.count
  const cache = createDecorationBlockCache()
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [createPreviewExtension({ widgets: new Map(), blockCache: cache })],
    }),
    parent: document.body,
  })

  // 形状伴随（M1-34）：解析面恰一个 code 块，内容与整体 doc 完整。
  const codeBlocks = scanBlocks(parseMarkdownTree(doc), doc).filter((b) => b.kind === 'code')
  expect(codeBlocks).toHaveLength(1)
  expect(doc.slice(codeBlocks[0]!.from, codeBlocks[0]!.to)).toBe(CODE_BLOCK)
  expect(view.state.doc.toString()).toBe(doc)

  // 构建伴随：块照常构建（缓存 miss 记账），跳过白提不得演变成跳过构建。
  expect(cache.misses).toBeGreaterThanOrEqual(1)

  // 拉取发起面（M1-99）：门放行帧的提取恰一次（ensureVisibleSyntax 发起）。
  // 笔B 门拒帧跳提取后此值不变——实现过杀拉取面时本断言红。
  expect(contentOfCalls.count - before).toBe(1)

  view.destroy()
})

test(
  'M1-103 笔B：extractGateOf 拒帧 ⟹ highlight 零调用＋输出与缺省基线等值（438c 期望订正，直调面）',
  () => {
    // 基线（缺省行为同今）：无 extractGateOf——门拒帧照提取，highlight 每块一次。
    const baseline = buildDecorations(directInput())
    expect(highlightCalls.count).toBe(1)
    highlightCalls.count = 0

    // 拒帧输入：extractGateOf 恒拒（极性同 gatedOf，true＝拒绝）。
    const gated = buildDecorations(directInput(() => true))

    // 形状伴随（M1-34）：拒帧只省白提，渲染面输出与基线逐条等值——代码块行类、
    // 围栏折叠隐藏原样在，输出不得因门拒缺斤短两。
    expect(gated).toEqual(baseline)
    expect(
      baseline.some((s) => s.type === 'line' && s.className.includes('cm-md-code-block--first')),
    ).toBe(true)
    expect(
      baseline.some((s) => s.type === 'line' && s.className.includes('cm-md-code-block--collapsed')),
    ).toBe(true)
    expect(baseline.some((s) => s.type === 'hide')).toBe(true)

    // 笔B 落地面：门拒帧 highlight 零调用。修前红（=1，白提帧照调，
    // AssertionError: expected 1 to be +0），实现后转绿；断言一字未改。
    expect(highlightCalls.count).toBe(0)

    expect(gated.length).toBeGreaterThan(0)
  },
)
