import { describe, expect, it } from 'vitest'
import { buildOutlineData, outlineKeyOf } from './outline'

/**
 * M1-64：引擎本体从渲染层 outline-model 搬入 host 后的驻点测试——钉住键规则与
 * 空态分档。全量行为（树形、flat 顺序、key 不串标签、跳转坐标）由渲染层
 * `outline-model.test.ts` 经薄壳 wrapper 原样覆盖（公开 API 不变，测试零改）。
 */
describe('buildOutlineData（host 引擎）', () => {
  it('空文本给 document-empty 且不解析', () => {
    expect(buildOutlineData('t1', '')).toEqual({ tabId: 't1', roots: [], flat: [], empty: 'document-empty' })
    expect(buildOutlineData('t1', '   \n \n')).toEqual({ tabId: 't1', roots: [], flat: [], empty: 'document-empty' })
  })

  it('有内容没标题给 no-headings；有标题给 ready', () => {
    expect(buildOutlineData('t1', '只有正文\n').empty).toBe('no-headings')
    const view = buildOutlineData('t1', '# 甲\n\n正文\n')
    expect(view.empty).toBe('ready')
    expect(view.flat.map((entry) => entry.key)).toEqual([outlineKeyOf('t1', '甲')])
  })

  it('永不产出 loading（该空态只归渲染层调度器）', () => {
    for (const text of ['', '# 甲\n', '正文\n']) {
      expect(buildOutlineData('t1', text).empty).not.toBe('loading')
    }
  })

  it('from/to 是相对输入文本的 UTF-16 offset（跳转只喂 from）', () => {
    const view = buildOutlineData('t1', '# 甲\n\n## 乙\n')
    expect(view.flat.map((entry) => entry.from)).toEqual([0, 5])
    // 期望写错订正（原 [3, 8]，非实现让步）：to 是行末 exclusive offset，与首条同口径——
    // 「# 甲」占 [0,3)，「## 乙」占 [5,9)；原值 8 是把「乙」的下标误当 exclusive 末，
    // 与本用例自己钉的 to=3（首条）自相矛盾。node.to 单源在 markdown-core，引擎照抄。
    expect(view.flat.map((entry) => entry.to)).toEqual([3, 9])
  })
})
