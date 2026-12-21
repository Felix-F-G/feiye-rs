// @vitest-environment jsdom
/**
 * 脚注渲染（M0-26 导出侧）：编号、`fnref-*` 锚点、文末区结构与边界。
 *
 * 索引归 markdown-core（`buildFootnotes` 是唯一来源）；这里只把索引翻译成 HTML，
 * **不重新解析 Markdown、不自己编号**。编辑期上标是 editor-core 的事，本文件只做导出形态。
 */
import {
  buildFootnotes,
  buildFootnotesFromText,
  parseDocument,
  parseFragmentWithReferences,
  type FootnoteIndex,
} from '@md-studio/markdown-core'
import { describe, expect, it } from 'vitest'
import { footnoteRefTargets, renderFootnoteRef, renderFootnotes } from './footnotes'
import { renderInlineNodes } from './inline'
import { renderTable } from './table'
import type { RenderView } from './types'

function indexOf(markdown: string): FootnoteIndex {
  // 给原文：remark 会把「引用无定义」的 `[^x]` 降级成纯文本，只看 AST 会漏掉它，
  // 导出必须走文本扫描才能保证编号与编辑期一致。
  return buildFootnotes(parseDocument(markdown).ast, { text: markdown })
}

function viewOf(overrides: Partial<RenderView> = {}): RenderView {
  return {
    mode: 'export',
    env: {
      theme: { id: 'light', mode: 'light', tokens: {} },
      math: { renderToString: (tex) => tex },
      diagram: { render: async () => '' },
      sanitize: (html) => html,
      cache: { get: () => undefined, set: () => {}, clear: () => {} },
      settings: {},
      resolveAsset: (src) => src,
      baseUrl: null,
    },
    ...overrides,
  }
}

describe('footnoteRefTargets：引用 → 锚点', () => {
  it('按首次引用顺序编号，并给出 fnref / fn 两个 id', () => {
    const index = indexOf('甲[^b] 乙[^a]\n\n[^a]: A\n[^b]: B\n')
    const targets = footnoteRefTargets(index)

    expect(index.refs.map((ref) => ref.label)).toEqual(['B', 'A'])
    const first = targets.get(index.refs[0]!.from)
    const second = targets.get(index.refs[1]!.from)
    expect(first).toEqual({ index: 1, refId: 'fnref-1', defId: 'fn-1' })
    expect(second).toEqual({ index: 2, refId: 'fnref-2', defId: 'fn-2' })
  })

  it('同一脚注引用多次：第二个起加序号，仍指向同一个定义', () => {
    const index = indexOf('甲[^a] 乙[^a]\n\n[^a]: A\n')
    const targets = footnoteRefTargets(index)
    const ids = index.refs.map((ref) => targets.get(ref.from)?.refId)

    expect(ids).toEqual(['fnref-1', 'fnref-1-2'])
    expect(index.refs.map((ref) => targets.get(ref.from)?.defId)).toEqual(['fn-1', 'fn-1'])
  })

  it('引用无定义：编号照给，但没有可跳转的定义 id', () => {
    const index = indexOf('见[^nope]\n')
    const targets = footnoteRefTargets(index)

    expect(targets.get(index.refs[0]!.from)).toEqual({
      index: 1,
      refId: 'fnref-1',
      defId: null,
    })
  })
})

describe('renderFootnoteRef：上标形态', () => {
  it('有定义：编号套链接，id 指向定义', () => {
    expect(renderFootnoteRef({ index: 1, refId: 'fnref-1', defId: 'fn-1' })).toBe(
      '<sup class="md-footnote-ref" id="fnref-1"><a href="#fn-1">1</a></sup>',
    )
  })

  it('引用无定义：只出编号，不出死链', () => {
    expect(renderFootnoteRef({ index: 1, refId: 'fnref-1', defId: null })).toBe(
      '<sup class="md-footnote-ref" id="fnref-1">1</sup>',
    )
  })
})

describe('renderInlineNodes：导出期上标走索引', () => {
  it('给了 footnoteRef 回调就渲染成编号上标，不再是 `[label]` 占位', () => {
    const source = '甲[^a]\n\n[^a]: A\n'
    const ast = parseDocument(source).ast
    const targets = footnoteRefTargets(buildFootnotes(ast))
    const view = viewOf({
      footnoteRef: (offset) => (offset === null ? null : (targets.get(offset) ?? null)),
    })

    // 取 AST 里带 position 的真实引用节点：回调靠源码偏移定位编号
    const reference = JSON.parse(JSON.stringify(ast)) as {
      children: { children?: { type: string }[] }[]
    }
    const node = reference.children[0]?.children?.find(
      (child) => child.type === 'footnoteReference',
    ) as unknown as Parameters<typeof renderInlineNodes>[0][number]

    expect(renderInlineNodes([node], view)).toBe(
      '<sup class="md-footnote-ref" id="fnref-1"><a href="#fn-1">1</a></sup>',
    )
  })

  it('没有回调时保持旧占位（M0-39 ②后为缺省回落：无 data / 未定义引用）', () => {
    const html = renderInlineNodes([{ type: 'footnoteReference', identifier: 'a' }], viewOf())
    expect(html).toBe('<sup class="md-footnote-ref">[a]</sup>')
  })
})

describe('renderInlineNodes：投影路径上标编号（M0-39 ②）', () => {
  // 投影路径（编辑期整块 widget）：position 不可信（ADR-0007 修订（二）Decision 3），
  // 编号唯一来源是 markdown-core 在片段解析期写进节点的 `data.mdFootnoteIndex`；
  // 渲染层纯消费，不查表、不走回调。本组按 Chief 边界用构造节点喂渲染层（单元钉）；
  // 真投影端到端集成钉见下方「renderTable × 真投影」组（激活笔 `2caf536` 落地后补）。
  it('节点带 data.mdFootnoteIndex：上标数字，无 id 无锚点', () => {
    const html = renderInlineNodes(
      [{ type: 'footnoteReference', identifier: '1', label: '1', data: { mdFootnoteIndex: 1 } }],
      viewOf(),
    )
    expect(html).toBe('<sup class="md-footnote-ref">1</sup>')
  })

  it('具名引用 [^note]：显示编号，不显示 label', () => {
    const html = renderInlineNodes(
      [
        {
          type: 'footnoteReference',
          identifier: 'note',
          label: 'note',
          data: { mdFootnoteIndex: 3 },
        },
      ],
      viewOf(),
    )
    expect(html).toBe('<sup class="md-footnote-ref">3</sup>')
  })

  it('回调优先于 data：导出路径 position 可信，M0-26 形态（含锚点）不变', () => {
    const view = viewOf({ footnoteRef: () => ({ index: 2, refId: 'fnref-2', defId: 'fn-2' }) })
    const html = renderInlineNodes(
      [
        {
          type: 'footnoteReference',
          identifier: 'a',
          position: { start: { offset: 0 } },
          data: { mdFootnoteIndex: 1 },
        },
      ],
      view,
    )
    expect(html).toBe('<sup class="md-footnote-ref" id="fnref-2"><a href="#fn-2">2</a></sup>')
  })

  it('data 不是数字（畸形）：回落 [label] 旧占位，不渲染 NaN', () => {
    const html = renderInlineNodes(
      [
        {
          type: 'footnoteReference',
          identifier: 'a',
          data: { mdFootnoteIndex: 'x' as unknown as number },
        },
      ],
      viewOf(),
    )
    expect(html).toBe('<sup class="md-footnote-ref">[a]</sup>')
  })
})

describe('renderTable × 真投影：cell 内上标端到端（M0-39 ② 集成钉，激活笔 `2caf536` 后补）', () => {
  // 边界事实（决定钉的形状）：本包运行时禁引 editor-core / CM6——boundaries
  // `widgets-no-editor-core-runtime`（from ^packages/widgets/，含测试文件）与
  // `widgets-no-codemirror` 双向封死，CM6 → ctx.node 一段无法在本包起视图；
  // 那一段由 Core 激活笔四钉锁死（editor-core footnotes.test.ts「真投影端到端」组，
  // 自造 table descriptor 抓 ctx.node 断言 data 编号层）。
  //
  // 本组钉余下一段，全部生产函数、无构造 AST 节点：
  //   真索引 buildFootnotesFromText（编辑期唯一索引来源）
  //   → 组装镜像（editor-core assembleFootnoteDefs preview.ts:454 的两行；其行为由
  //     Core 三条单测锁死。本包不能运行时引 editor-core，只能镜像、不自创组装）
  //   → 真解析 parseFragmentWithReferences（生产投影入口，projection.ts:100 同一函数）
  //   → 真渲染 renderTable → renderInlineNodes → cell 内上标 DOM 形态。
  // blockSource 只切表块：生产里块级 widget 拿到的 spec.source 就是块切片，
  // 编号来自全文档索引——「cell 编号与正文一致」正是靠这个机制成立。

  /** 镜像 assembleFootnoteDefs（editor-core preview.ts:454-458）的最小组装面。 */
  function projectionDefsOf(doc: string) {
    const footnotes = buildFootnotesFromText(doc)
    const defsText = [...footnotes.defs.values()]
      .map((def) => doc.slice(def.from, def.to))
      .join('\n\n')
    const numbers = new Map<string, number>()
    footnotes.order.forEach((label, i) => numbers.set(label, i + 1))
    return { footnotes: { defsText, numbers } }
  }

  function renderProjectionTable(doc: string, blockSource: string): string {
    const fragment = parseFragmentWithReferences(blockSource, projectionDefsOf(doc))
    const table = fragment.children.find((child) => child.type === 'table')
    if (!table) throw new Error('fixture 没解析出 table')
    return renderTable(table as unknown as Parameters<typeof renderTable>[0], viewOf())
  }

  it('cell 内已定义引用：td 内上标数字、无 id 无锚点（② 形态过真解析）', () => {
    const doc = ['| 表头 |', '| --- |', '| 见文末[^1] |', '', '[^1]: 文本', ''].join('\n')
    const html = renderProjectionTable(doc, ['| 表头 |', '| --- |', '| 见文末[^1] |'].join('\n'))
    expect(html).toContain(
      '<td class="md-table__cell">见文末<sup class="md-footnote-ref">1</sup></td>',
    )
    // 无锚点：投影形态不走导出侧的 fnref/fn 链
    expect(html).not.toContain('href=')
  })

  it('编号非 label：[^note] 显示序位数字 1，不显示方括号 label', () => {
    const doc = ['| 表头 |', '| --- |', '| 见文末[^note] |', '', '[^note]: 文本', ''].join('\n')
    const html = renderProjectionTable(
      doc,
      ['| 表头 |', '| --- |', '| 见文末[^note] |'].join('\n'),
    )
    expect(html).toContain('<sup class="md-footnote-ref">1</sup>')
    expect(html).not.toContain('[note]')
  })

  it('cell 编号与正文一致：正文 [^a] 在前 → cell 里 [^b] 上标 2（块切片 + 全文档索引）', () => {
    const doc = [
      'lead[^a]',
      '',
      '| 表头 |',
      '| --- |',
      '| 见[^b] |',
      '',
      '[^a]: A',
      '[^b]: B',
      '',
    ].join('\n')
    const html = renderProjectionTable(doc, ['| 表头 |', '| --- |', '| 见[^b] |'].join('\n'))
    expect(html).toContain('<sup class="md-footnote-ref">2</sup>')
  })

  it('未定义引用降级字面量：无引用节点，cell 保留 [^nope] 原文，不出上标', () => {
    const doc = ['| 表头 |', '| --- |', '| 见文末[^nope] |', '', '[^1]: 文本', ''].join('\n')
    const html = renderProjectionTable(
      doc,
      ['| 表头 |', '| --- |', '| 见文末[^nope] |'].join('\n'),
    )
    expect(html).not.toContain('md-footnote-ref')
    expect(html).toContain('<td class="md-table__cell">见文末[^nope]</td>')
  })
})

describe('renderFootnotes：文末定义区', () => {
  it('按首次引用顺序排列，不按定义顺序', () => {
    const index = indexOf('先引 b[^b]，再引 a[^a]。\n\n[^a]: A 的内容\n[^b]: B 的内容\n')
    const section = renderFootnotes(index, (label) => `<p>${label}</p>`)

    expect(section.indexOf('fn-1')).toBeLessThan(section.indexOf('fn-2'))
    expect(section).toContain('<li id="fn-1"><p>B</p>')
    expect(section).toContain('<li id="fn-2"><p>A</p>')
  })

  it('完整的区结构：section / hr / ol / 返回链接指向第一个引用', () => {
    const index = indexOf('甲[^a]\n\n[^a]: A\n')
    expect(renderFootnotes(index, () => 'A')).toBe(
      '<section class="md-footnotes"><hr><ol>' +
        '<li id="fn-1">A<a class="md-footnote-back" href="#fnref-1">↩</a></li>' +
        '</ol></section>',
    )
  })

  it('多引用同一脚注：返回链接落在第一个引用处（规则固定）', () => {
    const index = indexOf('甲[^a] 乙[^a]\n\n[^a]: A\n')
    const section = renderFootnotes(index, () => 'A')
    expect(section.match(/md-footnote-back/g)).toHaveLength(1)
    expect(section).toContain('href="#fnref-1"')
  })

  it('未被引用的定义不进区', () => {
    const index = indexOf('只有这一句。\n\n[^unused]: 没人引用我\n[^a]: 也没人\n')
    expect(renderFootnotes(index, () => 'x')).toBe('')
  })

  it('引用无定义：不产生空条目，正文不吞文本', () => {
    const index = indexOf('见[^nope]\n')
    expect(renderFootnotes(index, () => null)).toBe('')
  })

  it('空索引不渲染空区', () => {
    const index = indexOf('没有脚注的文档。\n')
    expect(renderFootnotes(index, () => 'x')).toBe('')
  })
})
