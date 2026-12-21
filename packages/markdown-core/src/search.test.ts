import { describe, expect, test } from 'vitest'
import { collectSearchTargets, searchTargets } from './search'
import type { SearchHit } from './search'

/** 取命中对应的源码切片，断言更直观 */
const slices = (hits: readonly SearchHit[], doc: string): string[] =>
  hits.map((h) => doc.slice(h.sourceFrom, h.sourceTo))

describe('collectSearchTargets：渲染文本抽取与源码映射', () => {
  test('纯段落 identity：渲染文本 === 源码，命中 offset 一致', () => {
    const doc = 'hello world'
    const targets = collectSearchTargets(doc)
    expect(targets).toHaveLength(1)
    expect(targets[0]!.kind).toBe('inline')
    expect(targets[0]!.text).toBe('hello world')
    const { hits } = searchTargets(targets, 'world')
    expect(hits).toHaveLength(1)
    expect(hits[0]!.sourceFrom).toBe(6)
    expect(hits[0]!.sourceTo).toBe(11)
    expect(hits[0]!.renderedFrom).toBe(6)
  })

  test('强调取内层：bold 命中不含 ** 记号', () => {
    const doc = '**bold** ok'
    const targets = collectSearchTargets(doc)
    expect(targets[0]!.text).toBe('bold ok')
    const { hits } = searchTargets(targets, 'bold')
    expect(slices(hits, doc)).toEqual(['bold'])
    expect(hits[0]!.renderedFrom).toBe(0)
  })

  test('渲染面搜不到源码记号：**bold** 0 命中', () => {
    const doc = '**bold** ok'
    const { hits } = searchTargets(collectSearchTargets(doc), '**bold**')
    expect(hits).toHaveLength(0)
  })

  test('命中不跨 segment 边界：bold ok 0 命中（替换写回不吞记号）', () => {
    const doc = '**bold** ok'
    const { hits } = searchTargets(collectSearchTargets(doc), 'bold ok')
    expect(hits).toHaveLength(0)
  })

  test('inlineCode 取值：反引号不可搜，值可搜', () => {
    const doc = 'run `npm i` now'
    const targets = collectSearchTargets(doc)
    expect(targets[0]!.text).toBe('run npm i now')
    const { hits } = searchTargets(targets, 'npm i')
    expect(slices(hits, doc)).toEqual(['npm i'])
  })

  test('link 只搜链接文本，URL 不可搜', () => {
    const doc = 'see [docs](https://x.io) here'
    const targets = collectSearchTargets(doc)
    expect(targets[0]!.text).toBe('see docs here')
    expect(searchTargets(targets, 'docs').hits).toHaveLength(1)
    expect(searchTargets(targets, 'https').hits).toHaveLength(0)
  })

  test('表格 cell 可搜、分隔行不可搜，source 落 cell 内部', () => {
    const doc = '| a | b |\n| - | - |\n| 1 | 2 |'
    const targets = collectSearchTargets(doc)
    expect(targets).toHaveLength(1)
    expect(targets[0]!.kind).toBe('table')
    expect(targets[0]!.text).toBe('a\nb\n1\n2')
    const { hits } = searchTargets(targets, '1')
    expect(slices(hits, doc)).toEqual(['1'])
    expect(searchTargets(targets, '-').hits).toHaveLength(0)
  })

  test('含行内记号的 cell 标记 lossy（DOM 文本与模型文本不一致）', () => {
    const doc = '| x | y |\n| - | - |\n| **b** | c |'
    const targets = collectSearchTargets(doc)
    expect(targets[0]!.lossy).toBe(true)
  })

  test('代码块：内容行可搜、围栏不可搜', () => {
    const doc = '前段\n\n```js\nx=1\ny=2\n```'
    const targets = collectSearchTargets(doc)
    const code = targets.find((t) => t.kind === 'code')!
    expect(code.text).toBe('x=1\ny=2')
    const { hits } = searchTargets(targets, 'x=1')
    expect(slices(hits, doc)).toEqual(['x=1'])
    expect(searchTargets(targets, '```').hits).toHaveLength(0)
  })

  test('mermaid 代码块渲染成 widget：dom-only，模型不产文本', () => {
    const doc = '```mermaid\ngraph TD\nA-->B\n```'
    const targets = collectSearchTargets(doc)
    expect(targets).toHaveLength(1)
    expect(targets[0]!.kind).toBe('dom-only')
    expect(targets[0]!.text).toBe('')
  })

  // M1-11：缩进代码块此前按「首行匹配围栏正则」处理，tab 伪围栏被误剥、
  // 缩进块整体不可搜。Chief 裁定（2026-11-14）：target 文本 = node.position
  // 原始切片全行原样、含前导缩进——piece 逐行 = 源码切片，mapToSource 线性、
  // 替换按源码精确 splice，缩进在匹配段外不动。
  describe('缩进代码块（M1-11）', () => {
    test('顶层 4 空格：内容可搜，target 文本含前导缩进', () => {
      const doc = 'para\n\n    const foo = 1\n    bar(foo)'
      const targets = collectSearchTargets(doc)
      const code = targets.find((t) => t.kind === 'code')!
      expect(code.text).toBe('    const foo = 1\n    bar(foo)')
      const { hits } = searchTargets(targets, 'foo')
      expect(slices(hits, doc)).toEqual(['foo', 'foo'])
      expect(hits[0]!.sourceFrom).toBe(16)
      expect(hits[1]!.sourceFrom).toBe(32)
    })

    test('顶层 1 tab：内容可搜，坐标含 tab 基准', () => {
      const doc = '\tconst foo = 1'
      const { hits } = searchTargets(collectSearchTargets(doc), 'foo')
      expect(slices(hits, doc)).toEqual(['foo'])
      expect(hits[0]!.sourceFrom).toBe(7)
    })

    test('引用内缩进代码块：可搜，target 取源码切片', () => {
      const doc = '>     foo bar'
      const targets = collectSearchTargets(doc)
      const code = targets.find((t) => t.kind === 'code')!
      expect(code.text).toBe('    foo bar')
      expect(slices(searchTargets(targets, 'foo').hits, doc)).toEqual(['foo'])
    })

    test('列表内缩进代码块：可搜（容器嵌套零特判）', () => {
      const doc = '- x\n\n      foo'
      const { hits } = searchTargets(collectSearchTargets(doc), 'foo')
      expect(slices(hits, doc)).toEqual(['foo'])
      expect(hits[0]!.sourceFrom).toBe(11)
    })

    test('tab 开头的伪围栏行：按缩进代码块原样可搜（不再误剥围栏）', () => {
      const doc = '\t```js\nfoo'
      const { hits } = searchTargets(collectSearchTargets(doc), '```js')
      expect(slices(hits, doc)).toEqual(['```js'])
      expect(hits[0]!.sourceFrom).toBe(1)
    })

    test('尾随空行不进 target：边界止于最后内容字符', () => {
      const doc = 'para\n\n    foo\n\n\nafter'
      const targets = collectSearchTargets(doc)
      const code = targets.find((t) => t.kind === 'code')!
      expect(code.text).toBe('    foo')
      const after = searchTargets(targets, 'after')
      expect(slices(after.hits, doc)).toEqual(['after'])
      expect(after.hits[0]!.sourceFrom).toBe(16)
    })

    test('模型层替换保结构：splice 后 re-parse 仍是缩进代码块', () => {
      const doc = '    alpha beta'
      const { hits } = searchTargets(collectSearchTargets(doc), 'beta')
      expect(hits).toHaveLength(1)
      expect(hits[0]!.sourceFrom).toBe(10)
      const next = doc.slice(0, hits[0]!.sourceFrom) + 'gamma' + doc.slice(hits[0]!.sourceTo)
      expect(next).toBe('    alpha gamma')
      const targets = collectSearchTargets(next)
      expect(targets).toHaveLength(1)
      expect(targets[0]!.kind).toBe('code')
      expect(targets[0]!.text).toBe('    alpha gamma')
    })
  })

  test('数学块 dom-only：tex 源码不可搜', () => {
    const doc = '前段\n\n$$\nmc^2\n$$'
    const targets = collectSearchTargets(doc)
    const math = targets.find((t) => t.kind === 'dom-only')
    expect(math).toBeTruthy()
    expect(searchTargets(targets, 'mc').hits).toHaveLength(0)
  })

  test('段落内 inline math 跳过并标 lossy：tex 不可搜、其余可搜', () => {
    const doc = 'a $x^2$ b'
    const targets = collectSearchTargets(doc)
    expect(targets[0]!.lossy).toBe(true)
    expect(targets[0]!.text).toBe('a  b')
    expect(searchTargets(targets, 'x^2').hits).toHaveLength(0)
    expect(slices(searchTargets(targets, 'b').hits, doc)).toEqual(['b'])
  })

  test('front matter 不产搜索目标', () => {
    const doc = '---\ntoken: x\n---\n\n正文'
    const targets = collectSearchTargets(doc)
    expect(targets).toHaveLength(1)
    expect(targets[0]!.text).toBe('正文')
  })
})

describe('searchTargets：匹配选项', () => {
  test('正则模式：b.ld 命中 bold', () => {
    const doc = 'bold bald'
    const { hits } = searchTargets(collectSearchTargets(doc), 'b.ld', { regex: true })
    expect(hits).toHaveLength(2)
    expect(slices(hits, doc)).toEqual(['bold', 'bald'])
  })

  test('非法正则：invalid=true、hits 恒空（面板 0/0 + 红字）', () => {
    const { hits, invalid } = searchTargets(collectSearchTargets('bold'), '(', { regex: true })
    expect(invalid).toBe(true)
    expect(hits).toHaveLength(0)
  })

  test('全词：bold 不命中 boldish 内部', () => {
    const doc = 'bold boldish'
    expect(searchTargets(collectSearchTargets(doc), 'bold', { word: true }).hits).toHaveLength(1)
    expect(searchTargets(collectSearchTargets(doc), 'bold').hits).toHaveLength(2)
  })

  test('默认大小写不敏感（Typora 语义），caseSensitive 可收紧', () => {
    const doc = 'bold BOLD'
    expect(searchTargets(collectSearchTargets(doc), 'BOLD').hits).toHaveLength(2)
    expect(searchTargets(collectSearchTargets(doc), 'BOLD', { caseSensitive: true }).hits).toHaveLength(1)
  })

  test('命中按源码位置升序，长度即计数', () => {
    const doc = '甲 target 乙 target 丙'
    const { hits } = searchTargets(collectSearchTargets(doc), 'target')
    expect(hits).toHaveLength(2)
    expect(hits[0]!.sourceFrom).toBeLessThan(hits[1]!.sourceFrom)
  })

  test('空查询：0 命中不崩', () => {
    const { hits, invalid } = searchTargets(collectSearchTargets('bold'), '')
    expect(hits).toHaveLength(0)
    expect(invalid).toBe(false)
  })
})
