import { describe, expect, it } from 'vitest'
import {
  clearSaveFailure,
  describeSaveFailures,
  recordSaveFailure,
  retrySaveLabel,
  saveFailureEntries,
} from './save-failures'

const names: Record<string, string> = { t1: '一.md', t2: '二.md' }
const nameOf = (id: string): string | undefined => names[id]

describe('save-failures（M0-8 C1：失败不能按激活标签过滤）', () => {
  it('后台标签失败也记下来，不因它不是激活标签而丢', () => {
    let failures = recordSaveFailure({}, 't2', '磁盘只读')
    failures = recordSaveFailure(failures, 't1', '权限不足')

    const entries = saveFailureEntries(failures)
    expect(entries.map((entry) => entry.id)).toEqual(['t1', 't2'])
    expect(entries[1]?.message).toBe('磁盘只读')
  })

  it('同一标签同一原因重复上报不产生新对象（避免无谓重渲染）', () => {
    const first = recordSaveFailure({}, 't1', '磁盘只读')
    expect(recordSaveFailure(first, 't1', '磁盘只读')).toBe(first)
    expect(recordSaveFailure(first, 't1', '换了原因')).not.toBe(first)
  })

  it('成功了就清掉该标签的失败，不影响别的标签', () => {
    let failures = recordSaveFailure({}, 't1', '磁盘只读')
    failures = recordSaveFailure(failures, 't2', '权限不足')
    failures = clearSaveFailure(failures, 't1')

    expect(saveFailureEntries(failures).map((entry) => entry.id)).toEqual(['t2'])
    // 清不存在的 id 不改对象
    expect(clearSaveFailure(failures, 't9')).toBe(failures)
  })

  it('状态栏文案：单标签点名 + 原因，多标签给数量并逐个列原因', () => {
    let failures = recordSaveFailure({}, 't1', '磁盘只读')
    expect(describeSaveFailures(failures, nameOf)).toBe('「一.md」保存失败：磁盘只读')

    failures = recordSaveFailure(failures, 't2', '权限不足')
    expect(describeSaveFailures(failures, nameOf)).toBe(
      '2 个标签保存失败：「一.md」（磁盘只读）、「二.md」（权限不足）',
    )
    // 原因缺失也不留空括号
    expect(describeSaveFailures({ t9: '' }, nameOf)).toBe('「t9」保存失败：未知错误')
    expect(describeSaveFailures({}, nameOf)).toBe('')
  })

  it('重试按钮：单标签点名，多标签给数量；找不到名字时退回 id', () => {
    let failures = recordSaveFailure({}, 't1', '磁盘只读')
    expect(retrySaveLabel(failures, nameOf)).toBe('重试保存「一.md」')

    failures = recordSaveFailure(failures, 't2', '权限不足')
    expect(retrySaveLabel(failures, nameOf)).toBe('重试保存（2 个标签）')

    failures = recordSaveFailure({}, 'gone', '磁盘只读')
    expect(retrySaveLabel(failures, nameOf)).toBe('重试保存「未命名」')
  })
})
