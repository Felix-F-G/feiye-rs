import { describe, expect, test } from 'vitest'
import { mathBlockTex, parseDocument } from '@md-studio/markdown-core'
import type { BlockInfo } from '@md-studio/markdown-core'
import { parseMarkdownTree, scanBlocks } from './index'

const lezerBlocks = (md: string): BlockInfo[] => scanBlocks(parseMarkdownTree(md), md)
const remarkBlocks = (md: string): readonly BlockInfo[] => parseDocument(md).blocks

/** kind@from-to 三元组（不含 depth——depth 是两棵树各自的容器事实，见文件头说明）。 */
const shapeNoDepth = (blocks: readonly BlockInfo[]): string[] =>
  blocks.map((b) => `${b.kind}@${b.from}-${b.to}`)

/** 拆出面（paragraph + mathBlock）——与 remark 对应节点逐位对位的比较面（M0-36 锚）。 */
const splitSurface = (blocks: readonly BlockInfo[]): string[] =>
  shapeNoDepth(blocks.filter((b) => b.kind === 'paragraph' || b.kind === 'mathBlock'))

/** 容器块（list/listItem）——打断构造下两树结构差的记录面（见文件头分歧②）。 */
const containers = (blocks: readonly BlockInfo[]): string[] =>
  shapeNoDepth(blocks.filter((b) => b.kind === 'list' || b.kind === 'listItem'))

/**
 * M1-31：列表/段落后无空行紧跟块公式——remark 按 mathFlow 打断规则拆段（列表项
 * 段落被 `$$` 打断、math 成顶层节点），lezer 无数学扩展把 `$$` 行折进段落当惰性
 * 续行（M1-30 票面事实链的根因类）。修法 = scan 改判层消费 `splitMathSegments`
 * 的混合段形状：text 段维持 paragraph、math 段出 mathBlock，行内链路自然不再
 * 产生跨行 span（M1-30 守卫对该构造不再触发＝验收①预期）。
 *
 * 两处有意分歧（均 M1-31 票面报备；Chief 裁定 2026-11-15：不升级 helper）：
 * ① depth——拆出块沿用原段落 depth（lezer 容器深度）；remark 的打断构造把 math
 *   逃逸到顶层（如四行件 remark mathBlock#0 vs 编辑侧 #2）。depth 消费方仅
 *   [TOC] 判定与分窗归组，不受影响。
 * ② 容器范围——打断构造下 lezer 把 `$$` 行按惰性续行折进 list/listItem（范围
 *   到文档尾），remark 按 mathFlow 打断让容器结束在段落尾。断言口径＝「拆出面
 *   与 remark 逐位一致 + 容器范围两树各记各的」；渲染消费方（marker 隐藏、块
 *   widget 发射、loose/spread 判定）按 lezer 容器事实工作，构造族 jsdom 渲染腿
 *   实测正确。
 * 遗留注记：将来若出现以打断构造容器 to 为依据的渲染/交互消费方，回头升级
 * 容器逃逸语义（票面 Notes 在案）。
 */
describe('M1-31：混合段拆分——text 段维持 paragraph、math 段出 mathBlock', () => {
  test('四行最小复现件：拆出面与 remark 对应节点逐位一致，容器范围两树各记各的', () => {
    const md = '- 项 7\n$$\nx=8\n$$\n'
    const lezer = lezerBlocks(md)
    const remark = remarkBlocks(md)
    // 拆出面（paragraph + mathBlock）kind/from/to 与 remark 对应节点逐位一致。
    expect(splitSurface(lezer)).toEqual(splitSurface(remark))
    expect(lezer.map((b) => b.kind)).toEqual(['list', 'listItem', 'paragraph', 'mathBlock'])
    const math = lezer.find((b) => b.kind === 'mathBlock')
    expect(math).toMatchObject({ from: 6, to: 15 })
    expect(mathBlockTex(md.slice(math!.from, math!.to))).toBe('x=8')
    // 容器范围两树结构差（文件头分歧②）：lezer 惰性续行折进 list/listItem，
    // remark 按 mathFlow 打断在段落尾结束。如实钉住，不做容器钳制（Chief 裁定）。
    expect(containers(lezer)).toEqual(['list@0-15', 'listItem@0-15'])
    expect(containers(remark)).toEqual(['list@0-5', 'listItem@0-5'])
  })

  test('depth 报备钉：拆出的块沿用原段落 depth（lezer 容器深度），与 remark 的顶层逃逸有意分歧', () => {
    const md = '- 项 7\n$$\nx=8\n$$\n'
    const lezer = lezerBlocks(md)
    expect(lezer.map((b) => `${b.kind}#${b.depth ?? 0}`)).toEqual([
      'list#0',
      'listItem#1',
      'paragraph#2',
      'mathBlock#2',
    ])
    // remark 同构造：math 是 Document 子节点（depth 0）——分歧已报备（票面）。
    expect(remarkBlocks(md).map((b) => `${b.kind}#${b.depth ?? 0}`)).toEqual([
      'list#0',
      'listItem#1',
      'paragraph#2',
      'mathBlock#0',
    ])
  })

  test('顶层段落混合段：text 段维持 paragraph、math 段出 mathBlock（前后夹正文）', () => {
    const md = '前文\n$$\na^2\n$$\n后文'
    const lezer = lezerBlocks(md)
    expect(shapeNoDepth(lezer)).toEqual(shapeNoDepth(remarkBlocks(md)))
    expect(lezer.map((b) => b.kind)).toEqual(['paragraph', 'mathBlock', 'paragraph'])
    expect(lezer.map((b) => md.slice(b.from, b.to))).toEqual(['前文', '$$\na^2\n$$', '后文'])
  })

  test('验收②构造族：有序列表后跟块公式', () => {
    const md = '1. 第一项\n$$\nx=1\n$$\n'
    const lezer = lezerBlocks(md)
    const remark = remarkBlocks(md)
    expect(splitSurface(lezer)).toEqual(splitSurface(remark))
    expect(lezer.filter((b) => b.kind === 'mathBlock')).toHaveLength(1)
    // 容器范围两树各记各的（文件头分歧②）。
    expect(containers(lezer)).toEqual(['list@0-16', 'listItem@0-16'])
    expect(containers(remark)).toEqual(['list@0-6', 'listItem@0-6'])
  })

  test('验收②构造族：多层嵌套列表内块公式拆分', () => {
    const md = '- 外层\n  - 内层\n$$\nx=1\n$$\n'
    const lezer = lezerBlocks(md)
    const remark = remarkBlocks(md)
    expect(splitSurface(lezer)).toEqual(splitSurface(remark))
    expect(lezer.filter((b) => b.kind === 'mathBlock')).toHaveLength(1)
    // 两层容器范围都随惰性续行到文档尾；remark 外层 list 在内层段落尾打断。
    expect(containers(lezer)).toEqual(['list@0-21', 'listItem@0-21', 'list@7-21', 'listItem@7-21'])
    expect(containers(remark)).toEqual(['list@0-11', 'listItem@0-11', 'list@7-11', 'listItem@7-11'])
  })

  test('验收②构造族：块公式前后接代码块与表格不误伤', () => {
    const md = '```js\nconst a = 1\n```\n$$\ny=2\n$$\n| a | b |\n| - | - |\n| 1 | 2 |'
    const lezer = lezerBlocks(md)
    expect(shapeNoDepth(lezer)).toEqual(shapeNoDepth(remarkBlocks(md)))
    expect(lezer.map((b) => b.kind)).toEqual(['code', 'mathBlock', 'table'])
  })

  test('对照组：普通段内 `$x$` 行内公式与单行 `$$x$$` 不受拆段影响（维持 paragraph）', () => {
    expect(lezerBlocks('设 $x$ 为实数\n').map((b) => b.kind)).toEqual(['paragraph'])
    expect(lezerBlocks('值是 $$x$$ 哦\n').map((b) => b.kind)).toEqual(['paragraph'])
  })

  test('对照组：段落中非顶格 `$$`（行中/缩进 4+）不误拆', () => {
    expect(lezerBlocks('行中 $$ 出现不拆\n').map((b) => b.kind)).toEqual(['paragraph'])
    // 4+ 空格缩进的 `$$` 行在 lezer 里是缩进代码块（非段落），不进改判面；
    // 段落内层面它不满足 OPEN_FENCE 的 {0,3} 空格判据，拆段不认。
    expect(lezerBlocks('正文\n     $$\n', ).map((b) => b.kind)).toEqual(['paragraph'])
  })
})
