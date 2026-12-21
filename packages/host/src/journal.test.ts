import { describe, expect, it } from 'vitest'
import {
  emptyJournal,
  parseJournal,
  pendingRecoveries,
  removeJournalEntry,
  serializeJournal,
  upsertJournalEntry,
  type JournalEntry,
} from './journal'

const entry = (id: string, text: string, savedText = ''): JournalEntry => ({
  id,
  name: `${id}.md`,
  text,
  savedText,
  updatedAt: 1_700_000_000_000,
})

describe('parseJournal', () => {
  it('空/坏 JSON/非对象/版本不认识一律当空 journal，不抛', () => {
    expect(parseJournal(null)).toEqual(emptyJournal())
    expect(parseJournal('')).toEqual(emptyJournal())
    expect(parseJournal('{')).toEqual(emptyJournal())
    expect(parseJournal('[]')).toEqual(emptyJournal())
    expect(parseJournal(JSON.stringify({ version: 9, entries: [entry('a', 'x')] }))).toEqual(
      emptyJournal(),
    )
  })

  it('单条坏只丢那一条：缺 id、text 不是字符串的条目被剔除', () => {
    const raw = JSON.stringify({
      version: 1,
      entries: [
        { id: 'ok', name: 'a.md', text: 'x', savedText: '', updatedAt: 1 },
        { name: '没有 id', text: 'y', savedText: '', updatedAt: 1 },
        { id: 'no-text', text: 42, savedText: '', updatedAt: 1 },
      ],
    })
    const parsed = parseJournal(raw)
    expect(parsed.entries.map((item) => item.id)).toEqual(['ok'])
  })

  it('缺省字段有兜底：name 空串 → 未命名.md，updatedAt 非数字 → 0', () => {
    const parsed = parseJournal(
      JSON.stringify({ version: 1, entries: [{ id: 'a', name: '', text: 'x', updatedAt: 'now' }] }),
    )
    expect(parsed.entries[0]).toEqual({
      id: 'a',
      name: '未命名.md',
      text: 'x',
      savedText: '',
      updatedAt: 0,
    })
  })

  it('serialize → parse 往返相等', () => {
    const state = { version: 1 as const, entries: [entry('a', 'hello')] }
    expect(parseJournal(serializeJournal(state))).toEqual(state)
  })
})

describe('增删与「真丢了内容」判定', () => {
  it('upsert 同 id 覆盖、新 id 追加', () => {
    let state = emptyJournal()
    state = upsertJournalEntry(state, entry('a', 'v1'))
    state = upsertJournalEntry(state, entry('b', 'x'))
    state = upsertJournalEntry(state, entry('a', 'v2'))
    expect(state.entries.map((item) => item.text)).toEqual(['v2', 'x'])
  })

  it('remove 掉不存在的 id 返回原对象（不制造新的引用，免得白通知）', () => {
    const state = upsertJournalEntry(emptyJournal(), entry('a', 'v1'))
    expect(removeJournalEntry(state, 'missing')).toBe(state)
    expect(removeJournalEntry(state, 'a').entries).toEqual([])
  })

  it('pendingRecoveries 只留 text ≠ savedText 的条目', () => {
    let state = emptyJournal()
    state = upsertJournalEntry(state, entry('dirty', '改动没保存', '原始内容'))
    state = upsertJournalEntry(state, entry('clean', '已保存的内容', '已保存的内容'))
    expect(pendingRecoveries(state).map((item) => item.id)).toEqual(['dirty'])
  })

  it('空白条目（text 与 savedText 同为空串）不进恢复名单——M1-40：重启计数不含它、不弹提示', () => {
    const state = upsertJournalEntry(emptyJournal(), entry('blank', '', ''))
    expect(pendingRecoveries(state)).toEqual([])
  })
})
