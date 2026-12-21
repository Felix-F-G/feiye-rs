// @vitest-environment jsdom
/**
 * M1-103 A1 docString 直通车——红测（Chief 2026-11-21 拍板，TDD 两笔制）。
 *
 * 主张：装载帧（field.create）读到同源 docString 种子（previewDocStringSeed
 * Facet）且校验通过时，免 `state.doc.toString()` 冗余物化——docMaterialize 相位
 * 计数 1→0；校验不过（同长异容／CRLF 长度门）必须回退物化路径，行为与接线前
 * 逐字节一致（装饰位置序列与控制组相同）。
 *
 * 红测形态（M1-103 甲案先例）：本笔只带 Facet 声明（inert 缝，field 不消费），
 * 「种子命中」用例的红因必须是 AssertionError（count 1≠0），不许是编译错；实现
 * 笔接消费点后转绿。控制组与两条回退用例在红测笔就已绿（现状即如此），不进红壳。
 *
 * 观测口：build-phase-stats 的 docMaterialize 相位（M1-103 阶段计时第 1 项，只在
 * toString 物化腿计数，applyDocString 拼串腿不计）。纯 state 级装配，不挂 view。
 * 装饰等价：位置序列按值比较（RangeSet cursor 收 `${from}-${to}`），不比 spec 深
 * 等——widget 实例引用不同属正常；函数形装饰条目（视口惰性面）无 view 不可解析，
 * 只记占位符，两态间比条目数。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  enableBuildPhaseStats,
  getBuildPhaseStats,
  resetBuildPhaseStats,
} from './build-phase-stats'
import { createPreviewExtension, previewDocStringSeed } from './preview'

// 小档 fixture（标题＋段落＋js 围栏＋列表，LF）：远低于装载切片门（600 块），
// field.create 走整建路径，docMaterialize 计数语义唯一（每 EditorState.create 恰一次）。
const DOC = [
  '# 标题',
  '',
  '一段正文，含 **强调** 与 `inline code`。',
  '',
  '```js',
  'const x = 1',
  '```',
  '',
  '- 列表一',
  '- 列表二',
  '',
].join('\n')

function createState(seed?: string): EditorState {
  return EditorState.create({
    doc: DOC,
    extensions: [
      createPreviewExtension({ widgets: new Map() }),
      ...(seed !== undefined ? [previewDocStringSeed.of(seed)] : []),
    ],
  })
}

/** 装饰位置序列：全 facet 逐条 RangeSet cursor 收 `${from}-${to}`；fn 条目记占位。 */
function decorationPositions(state: EditorState): string[] {
  const positions: string[] = []
  for (const input of state.facet(EditorView.decorations)) {
    if (typeof input === 'function') {
      positions.push('fn')
      continue
    }
    const cursor = input.iter()
    while (cursor.value != null) {
      positions.push(`${cursor.from}-${cursor.to}`)
      cursor.next()
    }
  }
  return positions
}

function docMaterializeCount(): number {
  return getBuildPhaseStats()?.phases.docMaterialize.count ?? -1
}

beforeEach(() => {
  enableBuildPhaseStats()
  resetBuildPhaseStats()
})

describe('M1-103 A1 装载帧 docString 种子', () => {
  it('控制组：无种子，装载帧物化一次（count===1）且装饰面非空', () => {
    const state = createState()
    expect(docMaterializeCount()).toBe(1)
    expect(decorationPositions(state).length).toBeGreaterThan(0)
  })

  it('种子命中：同源串直通 parse 零物化（count===0），装饰位置序列与控制组一致', () => {
    const state = createState(DOC)
    expect(docMaterializeCount()).toBe(0)
    resetBuildPhaseStats()
    const control = createState()
    expect(docMaterializeCount()).toBe(1)
    expect(decorationPositions(state)).toEqual(decorationPositions(control))
  })

  it('同长异容种子：校验不过回退物化（count===1），装饰仍与控制组一致', () => {
    const state = createState('x' + DOC.slice(1))
    expect(docMaterializeCount()).toBe(1)
    resetBuildPhaseStats()
    const control = createState()
    expect(docMaterializeCount()).toBe(1)
    expect(decorationPositions(state)).toEqual(decorationPositions(control))
  })

  it('CRLF 种子：长度门不过回退物化（count===1）', () => {
    createState(DOC.replaceAll('\n', '\r\n'))
    expect(docMaterializeCount()).toBe(1)
  })
})
