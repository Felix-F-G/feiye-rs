// @vitest-environment jsdom
/**
 * M1-151 种子直通修法（Chief 放行 2026-11-22，TDD 两笔制）——红测笔。
 *
 * 病根（定因＝种子直通链）：种子 facet 在建 state 时烘入、终身不刷新；切标签命中
 * 腿一律 compartment reconfigure，重配帧跑新 field 的 create 重读种子；旧校验
 * （长度门＋头/中/尾三点抽查）对「同长度、改动行落三窗外」的串放行，旧串（勾选
 * 前文本）被当 parse 输入直通 → 装饰按 `[ ]` 画，doc 仍是 `[x]`。
 *
 * 修法四条硬约束（Chief 2026-11-22 批）：① 校验改流式全等（逐行分段比，不整串
 * 物化）；② 种子单用寿命——只对建 state 那一帧有效，读到即消费，重配帧的 create
 * 一律拒；③ 回归两条（本文件：红测①窗外勾选经重配帧框仍勾、红测②种子与 doc 差
 * 一字符必被拒）＋对照实验①② 改作单测正面控制；④ A1 收益不退——挂载帧直通
 * count===0 保持。
 *
 * 观测口：build-phase-stats 的 docMaterialize 相位（toString 物化腿；直通不计数）。
 * 纯 state 级装配（Compartment 手工重配模拟切标签腿），不挂 view。装饰等价按位置
 * 序列对照「直接挂载已勾版本」的参照 state（同构建路径，序列应逐条一致）。
 */
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  enableBuildPhaseStats,
  getBuildPhaseStats,
  resetBuildPhaseStats,
} from './build-phase-stats'
import { createPreviewExtension, previewDocStringSeed } from './preview'

const preview = new Compartment()

function mount(doc: string, seed: string): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      preview.of(createPreviewExtension({ widgets: new Map() })),
      previewDocStringSeed.of(seed),
    ],
  })
}

/** 切标签腿：compartment reconfigure（新 previewExtension 实例，与产品重配帧同构）。 */
function reconfigurePreview(state: EditorState): EditorState {
  return state
    .update({ effects: preview.reconfigure(createPreviewExtension({ widgets: new Map() })) })
    .state
}

/**
 * 合成 13KB 档清单装置：109 行／17 个任务项，UTF-8 体量 13KB 量级（约 6.8k 字符），
 * 头/中/尾三个 64 字符抽查窗（合计 ≤192 字符）远小于全文——同长度改动可落在窗外。
 * 确定性生成（无随机），行长度稳定。
 */
function makeChecklistDoc(): string {
  const lines: string[] = ['# 种子寿命红测装置（合成清单，M1-151）', '']
  let task = 0
  for (let n = 1; lines.length < 108; n++) {
    if (n % 6 === 0 && task < 16) {
      task += 1
      lines.push(`- [ ] 任务项 ${task}：常规清单行，未被点击`)
    } else {
      lines.push(
        `正文段落 ${n}：混合中英内容 ${'x'.repeat(40)} 与中文说明文字保持行长度与体量稳定用于窗外勾选红测。`,
      )
    }
  }
  lines.push('- [ ] 任务项 17：点击目标行（同长度替换）')
  return lines.join('\n')
}

/** 三窗（head/mid/tail 各 64 字符）的闭区间表。 */
function probeWindows(len: number): Array<[number, number]> {
  const mid = Math.floor(len / 2)
  return [
    [0, Math.min(64, len)],
    [mid, Math.min(mid + 64, len)],
    [Math.max(0, len - 64), len],
  ]
}

/** 位置是否与任一抽查窗相交（±margin 余量）。 */
function nearAnyWindow(at: number, len: number, margin = 32): boolean {
  return probeWindows(len).some(([a, b]) => at + margin >= a && at - margin <= b)
}

/** 选一个三窗外的 `- [ ]` 行，返回其行号（1-based）。 */
function pickOutsideTaskLine(doc: string): number {
  const lines = doc.split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('- [ ]')) continue
    const from = lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0)
    if (!nearAnyWindow(from, doc.length)) return i + 1
  }
  throw new Error('装置缺陷：找不到三窗外的任务项行')
}

/** 把指定 `- [ ]` 行替换为 `- [x]`（同长度），返回新串与空格位（doc 坐标）。 */
function checkLine(doc: string, lineNumber: number): { text: string; boxPos: number } {
  const prefix = doc
    .split('\n')
    .slice(0, lineNumber - 1)
    .reduce((n, l) => n + l.length + 1, 0)
  const idx = prefix + 3 // '- [ ]' 的第 4 字符是空格
  return { text: doc.slice(0, idx) + 'x' + doc.slice(idx + 1), boxPos: idx }
}

function docMaterializeCount(): number {
  return getBuildPhaseStats()?.phases.docMaterialize.count ?? -1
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

beforeEach(() => {
  enableBuildPhaseStats()
  resetBuildPhaseStats()
})

describe('M1-151 修前红（种子直通链复现）', () => {
  it('红测①：13KB 档、勾选行落三窗外、经 reconfigure 帧——docMaterialize 必须计 1（回退物化），装饰与「直接挂载已勾版」一致', () => {
    const T0 = makeChecklistDoc()
    const taskLine = pickOutsideTaskLine(T0)
    const { text: T1, boxPos } = checkLine(T0, taskLine)
    expect(T1.length).toBe(T0.length) // 同长度替换：长度门挡不住这一案

    let state = mount(T0, T0)
    state = state.update({ changes: { from: boxPos, to: boxPos + 1, insert: 'x' } }).state
    state = reconfigurePreview(state)

    expect(docMaterializeCount()).toBe(1)
    const reference = mount(T1, T1)
    expect(decorationPositions(state)).toEqual(decorationPositions(reference))
  })

  it('红测②：种子与 doc 差一字符（窗外）必被拒——docMaterialize 计 1', () => {
    const doc = makeChecklistDoc()
    const at = pickOutsideTaskLine(doc) // 借窗外行定位一个窗外位
    const from = doc.split('\n').slice(0, at - 1).reduce((n, l) => n + l.length + 1, 0)
    const seed = doc.slice(0, from) + 'x' + doc.slice(from + 1)
    mount(doc, seed)
    expect(docMaterializeCount()).toBe(1)
  })

  it('寿命：同 state 的 reconfigure 帧即使 doc===seed 也拒（种子单用，count===1）', () => {
    const doc = makeChecklistDoc()
    const state = mount(doc, doc)
    expect(docMaterializeCount()).toBe(0) // 挂载帧直通（A1）
    resetBuildPhaseStats()
    reconfigurePreview(state)
    expect(docMaterializeCount()).toBe(1)
  })
})

describe('M1-151 修后正面控制（修前即绿，锁定语义）', () => {
  it('对照实验①正面控制：差异落头 64 字符窗内必被拒（count===1）', () => {
    const doc = makeChecklistDoc()
    mount(doc, 'x' + doc.slice(1))
    expect(docMaterializeCount()).toBe(1)
  })

  it('寿命按 state 隔离：第二个 state 的挂载帧种子仍有效（count===0，非全局一次）', () => {
    const doc = makeChecklistDoc()
    mount(doc, doc)
    resetBuildPhaseStats()
    mount(doc, doc)
    expect(docMaterializeCount()).toBe(0)
  })
})
