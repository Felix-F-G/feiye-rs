import { describe, expect, it } from 'vitest'
import { describeRecovery, projectJournal, recoveryHeadline, type JournalDocView } from './journal-sync'

const doc = (overrides: Partial<JournalDocView> = {}): JournalDocView => ({
  id: 'untitled:1',
  name: '未命名.md',
  text: '# 改动',
  savedText: '# 原文',
  ...overrides,
})

describe('projectJournal', () => {
  it('只收真脏的文档：已保存的标签不进 journal（否则下次启动弹假恢复提示）', () => {
    const entries = projectJournal(
      [
        doc({ id: 'dirty', text: 'a', savedText: 'b' }),
        doc({ id: 'clean', text: 'same', savedText: 'same' }),
      ],
      1000,
    )
    expect(entries.map((entry) => entry.id)).toEqual(['dirty'])
  })

  it('没有改动 → 空数组', () => {
    expect(projectJournal([doc({ text: 'x', savedText: 'x' })], 1)).toEqual([])
  })

  it('有路径记 pathHint，没有就不带这个字段（未命名标签）', () => {
    const [withPath, withoutPath] = projectJournal(
      [
        doc({ id: 'a', pathHint: 'C:\\notes\\a.md' }),
        doc({ id: 'b', pathHint: undefined }),
      ],
      42,
    )
    expect(withPath).toEqual({
      id: 'a',
      name: '未命名.md',
      pathHint: 'C:\\notes\\a.md',
      text: '# 改动',
      savedText: '# 原文',
      updatedAt: 42,
    })
    expect(withoutPath && 'pathHint' in withoutPath).toBe(false)
  })

  it('updatedAt 用传入的时钟（不在这里读 Date.now，方便测）', () => {
    expect(projectJournal([doc()], 1234)[0]?.updatedAt).toBe(1234)
  })

  it('空白草稿不落条（M1-40）：从未输入（text=基线=\'\'）与输入过又清空两态同判——无差异可丢', () => {
    expect(projectJournal([doc({ id: 'never-typed', text: '', savedText: '' })], 1000)).toEqual([])
    expect(
      projectJournal([doc({ id: 'typed-then-cleared', text: '', savedText: '' })], 1000),
    ).toEqual([])
  })

  it('对照：未命名草稿打过字且有内容仍要落条（M1-40 钉「空白不记」不许扩大成「空基线全不记」）', () => {
    const entries = projectJournal([doc({ id: 'with-content', text: '# 有内容', savedText: '' })], 1000)
    expect(entries.map((entry) => entry.id)).toEqual(['with-content'])
  })
})

describe('describeRecovery', () => {
  it('单篇具名贴同款：点名 + Chief 定稿开头句（M1-24 收尾，票尾 a91e860 记死）', () => {
    const text = describeRecovery([{ ...doc(), name: '方案.md', updatedAt: 1 }])
    expect(text).toContain('方案.md')
    expect(
      text.startsWith('上次退出时「方案.md」没保存修改 —— 内容已自动留底，点『恢复』即可找回。'),
    ).toBe(true)
  })

  it('N 篇＝原句本身：只给数量，横幅不再点名（点名职责在状态栏短句）', () => {
    const text = describeRecovery([{ ...doc(), updatedAt: 1 }, { ...doc({ id: 'b' }), updatedAt: 2 }])
    expect(
      text.startsWith('上次退出时有 2 篇文档没保存修改 —— 内容已自动留底，点『恢复』即可找回。'),
    ).toBe(true)
    expect(text).not.toContain('未命名.md')
  })

  it('×N 计数在状态栏短句（M1-24：多草稿都叫未命名.md 时至少分得清数量；状态栏不跟扩后果）', () => {
    const entries = [{ ...doc(), updatedAt: 1 }, { ...doc({ id: 'b' }), updatedAt: 2 }]
    expect(recoveryHeadline(entries)).toContain('未命名.md ×2')
    expect(recoveryHeadline(entries)).not.toContain('——')
  })

  it('名单超长退数量口径＝原句（单篇名字超长也退数量）', () => {
    const longName = 'x'.repeat(41)
    const text = describeRecovery([{ ...doc(), name: longName, updatedAt: 1 }])
    expect(
      text.startsWith('上次退出时有 1 篇文档没保存修改 —— 内容已自动留底，点『恢复』即可找回。'),
    ).toBe(true)
    expect(text).not.toContain(longName)
  })

  it('不写「不会丢」：journal 写失败是已登记边界，兜不住的承诺不写（Chief 原话）', () => {
    const text = describeRecovery([{ ...doc(), name: '方案.md', updatedAt: 1 }])
    expect(text).not.toContain('不会丢')
  })

  it('横幅全文把两个按钮的后果说死（M1-24：丢弃不动磁盘已保存的版本，恢复按退出时的样子打开）', () => {
    const text = describeRecovery([{ ...doc(), name: '方案.md', updatedAt: 1 }])
    expect(text).toContain('恢复会按退出时的样子打开')
    expect(text).toContain('磁盘上已保存的版本不受影响')
  })

  it('recoveryHeadline 是状态栏短句：点名但不带后果句（M1-24 收尾维持职责，不跟扩）', () => {
    expect(recoveryHeadline([{ ...doc(), name: '方案.md', updatedAt: 1 }])).toBe(
      '上次退出时「方案.md」没保存就退出了',
    )
    expect(recoveryHeadline([])).toBe('')
  })

  it('空 → 空串（不弹提示）', () => {
    expect(describeRecovery([])).toBe('')
  })
})
