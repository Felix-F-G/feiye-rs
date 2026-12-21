// scanFenceRanges 的直接约定测试（M0-37，Lead 条件）：抽出的纯函数此前只经上层
// scanHtmlBlockRegions 间接覆盖（html.test.ts 的 M0-31 describe），三条边界契约——
// 未闭合吞到参数 `end`、输出按 row.start 锚定在原文坐标、闭合于末行与未闭合吞到尾
// 的可区分性（closed + contentFrom/contentTo）——有自己的测试盯。
import { describe, expect, test } from 'vitest'
import { lines, scanFenceRanges } from './regions'

describe('scanFenceRanges 直接约定（M0-37）', () => {
  test('未闭合围栏吞到参数 end——end 是调用方给的界，不从 rows 推导', () => {
    const text = '段落。\n\n```js\nconst a = 1\n'
    const rows = lines(text)
    const openFrom = text.indexOf('```')
    // 文档级口径：end = 文档长度，吞到尾；内容含到 end。
    expect(scanFenceRanges(rows, text.length)).toEqual([
      { from: openFrom, to: text.length, closed: false, contentFrom: 11, contentTo: text.length },
    ])
    // 块内扫描形态：rows 只盖到块尾，end 由调用方给定——未闭合按 end 收，
    // 不许偷换成「最后一行的行尾」（那会让块内扫描吞出块界）。
    expect(scanFenceRanges(rows, text.length + 9)).toEqual([
      { from: openFrom, to: text.length + 9, closed: false, contentFrom: 11, contentTo: text.length + 9 },
    ])
  })

  test('行基偏移换算：输出按 row.start 锚定原文坐标，块内切片重基后与全篇一趟一致', () => {
    const doc = '引言。\n\n<div class="x">\n\n```js\nconst a = 1\n```\n\n</div>\n\n尾段。\n'
    const blockFrom = doc.indexOf('<div')
    const blockTo = doc.indexOf('</div>') + '</div>'.length
    // 调用方形态（widgets 挑 HTML 块内 fence）：对块切片建行视图时把每行 start
    // 加上块 from 重基——函数自己不加偏移，输出必须已经落在原文坐标上。
    const rebased = lines(doc.slice(blockFrom, blockTo)).map((row) => ({
      start: row.start + blockFrom,
      text: row.text,
    }))
    const expectedFrom = doc.indexOf('```')
    const expectedTo = doc.lastIndexOf('```') + 3
    expect(scanFenceRanges(rebased, blockTo)).toEqual([
      { from: expectedFrom, to: expectedTo, closed: true, contentFrom: 28, contentTo: 40 },
    ])
    // 对拍：全篇一趟与块内重基同一结果；闭合行收在行尾（不含换行）。
    expect(scanFenceRanges(lines(doc), doc.length)).toEqual([
      { from: expectedFrom, to: expectedTo, closed: true, contentFrom: 28, contentTo: 40 },
    ])
    // 切回原文：区间是围栏三行，内容区间正好是代码行（不含闭合标记行）。
    expect(doc.slice(expectedFrom, expectedTo)).toBe('```js\nconst a = 1\n```')
    expect(doc.slice(28, 40)).toBe('const a = 1\n')
  })

  test('闭合于文本末行 vs 未闭合吞到尾：to 同为文本长度，closed/contentTo 可区分', () => {
    // 闭合于末行：to === 文本长度，但 closed=true、内容不含闭合标记行。
    const closedText = '```js\nx\n```'
    expect(scanFenceRanges(lines(closedText), closedText.length)).toEqual([
      { from: 0, to: 11, closed: true, contentFrom: 6, contentTo: 8 },
    ])
    // 未闭合吞到尾：to 同样 === 文本长度，closed=false、内容含到 end。
    const unclosedText = '```js\nx\n```xyz'
    expect(scanFenceRanges(lines(unclosedText), unclosedText.length)).toEqual([
      { from: 0, to: 14, closed: false, contentFrom: 6, contentTo: 14 },
    ])
  })
})
