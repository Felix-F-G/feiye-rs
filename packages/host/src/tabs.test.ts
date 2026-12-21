import { describe, expect, it } from 'vitest'
import { activateTab, closeTab, createTabsState, openDocument, tabOf } from './tabs'

const A = { name: 'a.md', pathHint: 'C:\\docs\\a.md' }
const B = { name: 'b.md', pathHint: 'C:\\docs\\b.md' }

describe('openDocument', () => {
  it('打开第二个文件时新建标签并激活它', () => {
    const first = openDocument(createTabsState(), A)
    const second = openDocument(first.state, B)

    expect(second.created).toBe(true)
    expect(second.state.tabs).toHaveLength(2)
    expect(second.state.activeId).toBe(second.tab.id)
    expect(first.state.activeId).toBe(first.tab.id)
  })

  it('大小写与分隔符不同视为同一文件，复用标签不新建', () => {
    const first = openDocument(createTabsState(), A)
    const again = openDocument(first.state, {
      name: 'A.md',
      pathHint: 'c:/DOCS/A.MD',
    })

    expect(again.created).toBe(false)
    expect(again.tab.id).toBe(first.tab.id)
    expect(again.state.tabs).toHaveLength(1)
  })

  it('长路径前缀不影响去重', () => {
    const first = openDocument(createTabsState(), A)
    const again = openDocument(first.state, {
      name: 'a.md',
      pathHint: '\\\\?\\C:\\docs\\a.md',
    })

    expect(again.created).toBe(false)
    expect(again.state.tabs).toHaveLength(1)
  })

  it('复用标签时把新名字写回去（文件被重命名的情况）', () => {
    const first = openDocument(createTabsState(), A)
    const renamed = openDocument(first.state, { name: 'a2.md', pathHint: 'C:\\docs\\a.md' })

    expect(renamed.state.tabs[0]?.name).toBe('a2.md')
    expect(tabOf(renamed.state, first.tab.id)?.name).toBe('a2.md')
  })

  it('未命名文档没有路径，每次都是新标签', () => {
    const first = openDocument(createTabsState(), { name: '未命名.md' })
    const second = openDocument(first.state, { name: '未命名.md' })

    expect(second.created).toBe(true)
    expect(second.state.tabs).toHaveLength(2)
  })

  it('磁盘改名后 id 与 pathHint 不同源，仍按 pathHint 复用同一标签（M1-190）', () => {
    const first = openDocument(createTabsState(), A)
    const retargeted = {
      ...first.state,
      tabs: first.state.tabs.map((tab) => ({
        ...tab,
        name: 'a2.md',
        pathHint: 'C:\\docs\\a2.md',
      })),
    }

    const again = openDocument(retargeted, { name: 'a2.md', pathHint: 'c:/DOCS/A2.MD' })

    expect(again.created).toBe(false)
    expect(again.tab.id).toBe(first.tab.id)
    expect(again.state.tabs).toHaveLength(1)
    expect(again.state.activeId).toBe(first.tab.id)
  })

  it('pathHint 命中的复用只更新名字，不动 id（保住 CM6 session）', () => {
    const first = openDocument(createTabsState(), A)
    const retargeted = {
      ...first.state,
      tabs: first.state.tabs.map((tab) => ({ ...tab, pathHint: 'C:\\docs\\b.md' })),
    }

    const again = openDocument(retargeted, { name: 'b.md', pathHint: 'C:\\docs\\b.md' })

    expect(again.tab.id).toBe('c:\\docs\\a.md')
    expect(again.state.tabs[0]?.pathHint).toBe('C:\\docs\\b.md')
  })

  it('没有路径的未命名标签不会被 pathHint 比对误命中', () => {
    const untitled = openDocument(createTabsState(), { name: '未命名.md' })
    const again = openDocument(untitled.state, A)

    expect(again.created).toBe(true)
    expect(again.state.tabs).toHaveLength(2)
  })

  it('标签 id 稳定且互不相同', () => {
    const first = openDocument(createTabsState(), A)
    const second = openDocument(first.state, B)

    expect(first.tab.id).not.toBe(second.tab.id)
    expect(openDocument(first.state, A).tab.id).toBe(first.tab.id)
  })
})

describe('activateTab', () => {
  it('切换激活标签，未知 id 保持原状', () => {
    const first = openDocument(createTabsState(), A)
    const second = openDocument(first.state, B)

    expect(activateTab(second.state, first.tab.id).activeId).toBe(first.tab.id)
    expect(activateTab(second.state, 'nope').activeId).toBe(second.state.activeId)
  })
})

describe('closeTab', () => {
  it('关闭激活标签后落到右邻居', () => {
    const first = openDocument(createTabsState(), A)
    const second = openDocument(first.state, B)
    const third = openDocument(second.state, { name: 'c.md', pathHint: 'C:\\docs\\c.md' })

    const closed = closeTab(third.state, second.tab.id, { dirty: false })

    expect(closed.requiresConfirmation).toBe(false)
    expect(closed.state.tabs.map((tab) => tab.name)).toEqual(['a.md', 'c.md'])
    expect(closed.state.activeId).toBe(third.tab.id)
  })

  it('关闭最右的激活标签后落到左邻居', () => {
    const first = openDocument(createTabsState(), A)
    const second = openDocument(first.state, B)

    const closed = closeTab(second.state, second.tab.id, { dirty: false })

    expect(closed.state.activeId).toBe(first.tab.id)
  })

  it('关闭非激活标签不改变激活项', () => {
    const first = openDocument(createTabsState(), A)
    const second = openDocument(first.state, B)

    const closed = closeTab(second.state, first.tab.id, { dirty: false })

    expect(closed.state.activeId).toBe(second.tab.id)
    expect(closed.state.tabs).toHaveLength(1)
  })

  it('有未保存修改时要求确认，且状态不变', () => {
    const first = openDocument(createTabsState(), A)

    const closed = closeTab(first.state, first.tab.id, { dirty: true })

    expect(closed.requiresConfirmation).toBe(true)
    expect(closed.state).toBe(first.state)
  })

  it('关掉最后一个标签后没有激活项', () => {
    const first = openDocument(createTabsState(), A)

    expect(closeTab(first.state, first.tab.id, { dirty: false }).state.activeId).toBeNull()
  })

  it('未知 id 是安全的空操作', () => {
    const first = openDocument(createTabsState(), A)

    expect(closeTab(first.state, 'nope', { dirty: false }).state).toBe(first.state)
  })
})
