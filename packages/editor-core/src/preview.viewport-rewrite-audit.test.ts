// @vitest-environment jsdom
/**
 * M1-118 §十一 eq 审计 ／ M1-128 绊线载体（Core 写区、零产品码）。
 *
 * M1-128 绊线口径（Chief 2026-11-21 UTC 群令，已执行完毕）：
 * - 稳态护栏断言（编辑点后方标记源坐标每键漂移 → `MarkerWidget.eq` 判不等 →
 *   CM6 重建该行 DOM，而渲染产物不变）曾按门禁口径以 `test.fails` 带票号 M1-128
 *   入库，**断言一字不改**；修复（eq 放宽＋点击动态解析，preview.ts）落地后先确认
 *   「expected to fail, but passed」（/tmp/m1-128-fix-check1.log），再删壳转真断言。
 * - 对照组留在壳外且必须绿：facet 产出非空＋编辑点之前行（第 1 行标题标记、
 *   第 3 行行内标记等稳态 eq=true 的行）判等零失败——修复不得改红它们。
 *
 * （M1-118 原口径）审计对象：每次键入事务后，**非变更行**的装饰是否被整批换新（「每键重写视口」
 * 假设＝M1-118 机制候选 1 的代码面判据）。
 *
 * 期望口径（Chief 令写死，两者不等价、不混用）：
 * - **主断言＝CM6 重绘判据本身**：非变更行逐条 `oldDeco.eq(newDeco)`
 *   （`Decoration.eq`：widget 走各 WidgetType 覆写的 eq()，mark/line/replace 走字段值）。
 *   `eq=false` 即 CM6 会把该条当变化、重写所在行 DOM。
 * - **deep-equal 不作判据**：深层结构相等 ≠ CM6 判等，deep-equal 绿不能当重写不成立
 *   的证据（本文件不使用 deep-equal）。
 * - **引用相等率只作副报**（我方缓存层健康度），不参与红绿：引用不等而值（eq）相等时
 *   CM6 不重写，引用口径过严会误报。
 *
 * 键入走真实 `view.dispatch` 带 selection（M1-10 纪律）；装饰取自
 * `EditorState.facet(EditorView.decorations)`（field 经 preview.ts `provide` 供给）。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { createPreviewExtension } from './preview'
import { fakeRegistry } from './decorations.corpora'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/** jsdom 缺 rAF 时落 setTimeout，调度面与产品缺省一致（不注入、走公开缺省路径）。同 preview-load-slicing.test.ts。 */
function nextFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()))
  }
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/** 排空初次 build/排空队列后再采基线——rAF 不自发，不静置会把「初始化未完」误记成键入变化。 */
async function settle(frames = 30): Promise<void> {
  for (let i = 0; i < frames; i++) await nextFrame()
}

const DOC = [
  '# 标题一',
  '',
  '第一段落，含 **强调** 与 `行内代码` 与 [链接](https://example.com)。',
  '',
  '第二段落，普通文本行，键入点在这一行的中间。',
  '',
  '- 列表项甲',
  '- 列表项乙',
  '',
  '> 引用行',
  '',
  '尾段落行。',
].join('\n')

/**
 * facet 值＝输入数组（首跑装置红：`.size` 读在数组上——订正）。且输入可为**动态函数**：
 * `ViewPlugin.define` 的 decorations spec 会自动 `decorations.of(view => …)`（view dist
 * :1471；本扩展 preview.ts:1982 即一例）——消费语义镜像 CM6 updateDeco（dist :3457）：
 * `typeof d == "function" ? d(view) : d`，缺一步就把函数读进审计。
 */
function facetSets(view: EditorView): readonly import('@codemirror/view').DecorationSet[] {
  const v = view.state.facet(EditorView.decorations) as unknown
  if (!Array.isArray(v)) return []
  return (v as unknown[]).map((d) =>
    typeof d === 'function'
      ? (d as (v: EditorView) => import('@codemirror/view').DecorationSet)(view)
      : (d as import('@codemirror/view').DecorationSet),
  )
}

/** 行内装饰收集：过滤块级（block:true）与跨出本行的 range，只审计行内面。 */
function lineDecos(
  sets: readonly import('@codemirror/view').DecorationSet[],
  from: number,
  to: number,
) {
  const out: { from: number; to: number; value: import('@codemirror/view').Decoration }[] = []
  for (const set of sets) {
    // RangeSet.iter 只收起始位置（无上界），越界过滤在循环里做。
    const cur = set.iter(from)
    while (cur.value) {
      const block = (cur.value as unknown as { block?: boolean }).block
      if (!block && cur.from >= from && cur.to <= to) {
        out.push({ from: cur.from, to: cur.to, value: cur.value })
      }
      cur.next()
    }
  }
  out.sort((a, b) => a.from - b.from || a.to - b.to)
  return out
}

function auditRow(
  sets: readonly import('@codemirror/view').DecorationSet[],
  lineFrom: number,
  lineTo: number,
) {
  const decos = lineDecos(sets, lineFrom, lineTo)
  return decos.map((d) => ({
    relFrom: d.from - lineFrom,
    relTo: d.to - lineFrom,
    deco: d.value,
  }))
}

/** 装饰一行摘要：构造名＋spec 的 class/tagName/widgetType——失败消息自解释用。 */
function decoTag(d: import('@codemirror/view').Decoration): string {
  const spec = (d.spec ?? {}) as Record<string, unknown>
  const cls = typeof spec.class === 'string' ? `.${spec.class}` : ''
  const tag = typeof spec.tagName === 'string' ? `<${spec.tagName}>` : ''
  const widget = spec.widget ? `# ${(spec.widget as object).constructor.name}` : ''
  return `${d.constructor.name}${cls}${tag}${widget}`
}

/** spec 紧凑展开（widget 只报构造名）——eq=false 时定位「哪块值在变」。 */
function specDump(d: import('@codemirror/view').Decoration): string {
  const spec = (d.spec ?? {}) as Record<string, unknown>
  const parts = Object.keys(spec)
    .sort()
    .map((k) => (k === 'widget' ? `widget=${(spec[k] as object).constructor.name}` : `${k}=${JSON.stringify(spec[k])}`))
  return `{${parts.join(',')}}`
}

/** 双方都带 widget 时补报 widget.compare 与 widget 内部状态（marker 等）——定位「哪个字段在变」。 */
function widgetNote(
  a: import('@codemirror/view').Decoration,
  b: import('@codemirror/view').Decoration,
): string {
  const wa = (a.spec as { widget?: object } | undefined)?.widget
  const wb = (b.spec as { widget?: object } | undefined)?.widget
  if (!wa || !wb) return ''
  const cmp = (wa as { compare(o: unknown): boolean }).compare(wb)
  const ma = (wa as { marker?: unknown }).marker
  const mb = (wb as { marker?: unknown }).marker
  const dump =
    ma !== undefined && mb !== undefined
      ? ` marker旧=${JSON.stringify(ma)} marker新=${JSON.stringify(mb)}`
      : ''
  return ` widget.compare=${cmp}${dump}`
}

/**
 * 场景执行（对照组与绊线两条测试共用同一场景、各自独立跑）：
 * 三连键入（第 5 行行中，行号不位移、结构不跨行），逐键与前一状态比。
 * 返回稳态失败清单（绊线断言用）、其中编辑点之前行的子集（对照组断言用）、
 * 与 facet 产出总数（产出非空装置门）。
 */
async function runAudit(): Promise<{
  sets0Total: number
  steadyFailures: string[]
  beforeEditRowFailures: string[]
}> {
  // 捕获真实事务（CM6 dispatch 配置法）：变更行从 tr.changes 现算，不写死行号。
  let captured: readonly import('@codemirror/state').Transaction[] = []
  const view = new EditorView({
    state: EditorState.create({
      doc: DOC,
      extensions: createPreviewExtension({ widgets: fakeRegistry([]) }),
    }),
    parent: document.createElement('div'),
    dispatch: (tr) => {
      // CM6 契约：dispatch 配置项收单条 Transaction（数组的是 dispatchTransactions）。
      captured = captured.concat(tr)
      view.update([tr])
    },
  })
  await settle()
  const sets0 = facetSets(view)
  // 产出非空硬断言（护栏不许空转绿）：facet 输入全并的总条数（断言在对照组测试里做——
  // 不能放进 test.fails 壳内，装置红会被「预期失败」吞掉）。
  const sets0Total = sets0.reduce((n, s) => n + s.size, 0)

  const editRowNumber = view.state.doc.line(5).number

  // 第 1 键＝首编辑轮：单独副报、不参与红绿（首编辑可能含初始化/门升级一次效应，
  // 首跑已实证第 1 行标题标记 0-0 LineDecoration → 追加 0-2 PointDecoration）。
  // 第 2 键起＝稳态护栏（红绿）：非变更行条数不变、按 CM6 eq 语义逐条相等。
  const keystrokes = ['x', 'y', 'z']
  const steadyFailures: string[] = []
  const steadyFailureRows: number[] = []
  const firstEditNotes: string[] = []
  let refEqual = 0
  let refTotal = 0
  for (let k = 0; k < keystrokes.length; k++) {
    const before = view.state
    const setsBefore = facetSets(view)
    const pos = before.doc.line(5).from + 8
    view.dispatch({
      changes: { from: pos, insert: keystrokes[k]! },
      selection: { anchor: pos + 1 },
    })
    const after = view.state
    const setsAfter = facetSets(view)

    // 变更行（新旧行号并集）＝真实事务的 iterChangedRanges。
    const tr = captured[k]!
    const changedRows = new Set<number>()
    tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      changedRows.add(before.doc.lineAt(fromA).number)
      changedRows.add(before.doc.lineAt(Math.max(fromA, toA - 1)).number)
      changedRows.add(after.doc.lineAt(fromB).number)
      changedRows.add(after.doc.lineAt(Math.max(fromB, toB - 1)).number)
    })

    // 逐非变更行审计（与前一状态比，镜像 CM6 逐 update 的新旧装饰对照）。
    const eqFailures: string[] = []
    const eqFailureRows: number[] = []
    const countMismatches: string[] = []
    const countMismatchRows: number[] = []
    for (let n = 1; n <= after.doc.lines; n++) {
      if (changedRows.has(n)) continue
      const l0 = before.doc.line(n)
      const l1 = after.doc.line(n)
      const a = auditRow(setsBefore, l0.from, l0.to)
      const b = auditRow(setsAfter, l1.from, l1.to)
      if (a.length !== b.length) {
        countMismatches.push(
          `第${n}行: 旧 ${a.length} 条 / 新 ${b.length} 条` +
            `（旧[${a.map((d) => `${d.relFrom}-${d.relTo} ${decoTag(d.deco)}`).join('；')}]` +
            ` 新[${b.map((d) => `${d.relFrom}-${d.relTo} ${decoTag(d.deco)}`).join('；')}]）`,
        )
        countMismatchRows.push(n)
        continue
      }
      for (let i = 0; i < a.length; i++) {
        const x = a[i]!
        const y = b[i]!
        refTotal++
        if (x.deco === y.deco) refEqual++
        if (x.relFrom !== y.relFrom || x.relTo !== y.relTo) {
          eqFailures.push(`第${n}行第${i}条: 相对区间漂移 (${x.relFrom},${x.relTo})→(${y.relFrom},${y.relTo})`)
          eqFailureRows.push(n)
          continue
        }
        // 主断言口径：CM6 重绘判据本身（widget 覆写 eq、其余字段值）。
        if (!x.deco.eq(y.deco)) {
          eqFailures.push(
            `第${n}行第${i}条: Decoration.eq=false（CM6 将重写该行 DOM）` +
              ` 旧=${decoTag(x.deco)}${specDump(x.deco)}` +
              ` 新=${decoTag(y.deco)}${specDump(y.deco)}${widgetNote(x.deco, y.deco)}`,
          )
          eqFailureRows.push(n)
        }
      }
    }

    const label = `键${k + 1}('${keystrokes[k]}')`
    if (k === 0) {
      firstEditNotes.push(
        `${label} 条数变化=${JSON.stringify(countMismatches)}；eq失败=${JSON.stringify(eqFailures)}`,
      )
    } else {
      steadyFailures.push(
        ...countMismatches.map((m) => `${label} ${m}`),
        ...eqFailures.map((m) => `${label} ${m}`),
      )
      steadyFailureRows.push(...countMismatchRows, ...eqFailureRows)
    }
  }

  // 副报（不参与红绿）：首编辑轮效应＋引用相等率（我方缓存层健康度）。
  console.info(`[m1-118 eq 审计] 首编辑轮：${firstEditNotes.join(' ／ ')}`)
  console.info(
    `[m1-118 eq 审计] 非变更行装饰引用相等率 ${refEqual}/${refTotal}` +
      `（引用不等而 eq 相等＝缓存层新建对象，CM6 不重写，不作红绿判据）`,
  )

  const beforeEditRowFailures = steadyFailures.filter(
    (_, i) => steadyFailureRows[i]! < editRowNumber,
  )
  return { sets0Total, steadyFailures, beforeEditRowFailures }
}

describe('M1-118 装饰 eq 审计：非变更行不被整批换新', () => {
  test('对照组（壳外，须绿）：facet 产出非空；编辑点之前行稳态判等零失败', async () => {
    const r = await runAudit()
    // 产出非空硬断言（护栏不许空转绿）：facet 输入全并的总条数。
    expect(r.sets0Total, 'facet 装饰产出非空（护栏不许空转绿）').toBeGreaterThan(0)
    expect(
      r.beforeEditRowFailures,
      '编辑点之前行（第 1 行标题标记、第 3 行行内标记等，稳态 eq=true 的行）判等失败应为空',
    ).toEqual([])
  })

  // M1-128 绊线已修（MarkerWidget.eq 放宽为视觉字段＋点击动态解析），壳已按门禁
  // 口径删掉转真断言：先确认了「expected to fail, but passed」（/tmp/m1-128-fix-check1.log
  // EXIT=1、1 failed 即此语义），断言一字未改。测试名保留票号。
  test('M1-128：稳态键入（第 2 键起）非变更行装饰条数不变、按 CM6 eq 语义逐条相等', async () => {
    const r = await runAudit()
    expect(
      r.steadyFailures,
      '稳态键入（第 2 键起）非变更行装饰条数不变、按 CM6 eq 语义逐条相等',
    ).toEqual([])
  })
})
