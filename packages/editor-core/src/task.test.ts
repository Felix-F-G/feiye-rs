import { describe, expect, test } from 'vitest'
import { toggleTaskBox } from './task'

describe('toggleTaskBox：任务框源码切换（纯函数，M0-22）', () => {
  test('未勾选 → 勾选：写小写 `x`，区间就是那三个字符', () => {
    const doc = '- [ ] 待办\n'
    const from = doc.indexOf('[ ]')
    const toggle = toggleTaskBox(doc, from, from + 3)
    expect(toggle).toEqual({ from, to: from + 3, insert: '[x]', checked: true, char: 'x' })
    // 替换不进反：写回去正好是期望文档。
    const next = doc.slice(0, from) + toggle!.insert + doc.slice(from + 3)
    expect(next).toBe('- [x] 待办\n')
  })

  test('已勾选（小写）→ 未勾选：写回 `[ ]`，并记住用户写的小写', () => {
    const doc = '[x] done'
    const toggle = toggleTaskBox(doc, 0, 3)
    expect(toggle).toEqual({ from: 0, to: 3, insert: '[ ]', checked: false, char: 'x' })
  })

  test('大写 `[X]`：取消时记住大写，再勾选回来仍是 `[X]`', () => {
    const doc = '[X] done'
    const off = toggleTaskBox(doc, 0, 3)
    expect(off?.insert).toBe('[ ]')
    expect(off?.char).toBe('X')
    // 第二步：源码已是 `[ ]`，case 记忆来自上一步。
    const space = '[ ] done'
    const on = toggleTaskBox(space, 0, 3, off!.char)
    expect(on?.insert).toBe('[X]')
    expect(on?.checked).toBe(true)
  })

  test('没有记忆时勾选一律写小写 `x`（不猜用户大小写）', () => {
    expect(toggleTaskBox('[ ] a', 0, 3)?.insert).toBe('[x]')
    expect(toggleTaskBox('[ ] a', 0, 3, undefined)?.insert).toBe('[x]')
    expect(toggleTaskBox('[ ] a', 0, 3, 'x')?.insert).toBe('[x]')
    expect(toggleTaskBox('[ ] a', 0, 3, 'X')?.insert).toBe('[X]')
  })

  test('区间不对就返回 null：不写坏源码', () => {
    const doc = '- [ ] a\n- [a] b\n- [xy] c\n'
    // `[a]` 不是任务框
    expect(toggleTaskBox(doc, doc.indexOf('[a]'), doc.indexOf('[a]') + 3)).toBeNull()
    // 长度不是 3
    expect(toggleTaskBox(doc, doc.indexOf('[xy]'), doc.indexOf('[xy]') + 4)).toBeNull()
    // 越界 / 反向区间
    expect(toggleTaskBox('[ ]', 0, 99)).toBeNull()
    expect(toggleTaskBox('[ ]', 2, 0)).toBeNull()
    expect(toggleTaskBox('', 0, 0)).toBeNull()
  })
})
