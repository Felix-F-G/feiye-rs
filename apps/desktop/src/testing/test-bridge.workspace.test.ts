/**
 * M1-191 桥面 `workspace` 组单测（契约形状由 QA 2026-11-24 定稿在
 * `tests/e2e/bridge.ts`，本文件只钉「桥是直通、不是第二套语义」）。
 *
 * 这一层不证「文件树 CRUD 的 UI 链通不通」——那是 QA 的 `i7-file-tree-crud.spec.ts`
 * e2e 终证。这里只钉四件事，任何一条走了样，e2e 的读数就会离开产品真实语义：
 * 1. `getTable()` 直读 `buildEntries()`：零派生、零排序、零缓存（两次调用各自新快照，
 *    注入序就是断言序）；
 * 2. `canMutate()` 跟表在场走（与 `WorkspaceService.available` 同一条谓词）；
 * 3. `setTrashFailure()` 只影响 `trash()`：`trash-failed` 时文件仍在，`deleteHard()`
 *    不受影响（M1-190 契约：硬删是 trash-failed 之后的唯一合法入口），`null` 恢复；
 * 4. `getMutationCount()` 含失败、单调不减——反向断言（双 Enter 只发一次、取消零调用）
 *    全靠它。
 */
import { describe, expect, it } from 'vitest'

import { createVirtualWorkspaceStore } from '../services/virtual-workspace'
import {
  createWorkspaceBridge,
  type MdStudioTestBridgeWorkspace,
  type MdStudioTestBridgeWorkspaceEntry,
} from './test-bridge'

type Store = ReturnType<typeof createVirtualWorkspaceStore>

function makeBridge(): { store: Store; workspace: MdStudioTestBridgeWorkspace } {
  const store = createVirtualWorkspaceStore()
  const bridge = createWorkspaceBridge({
    getTable: () => store.buildEntries(),
    canMutate: () => store.canMutate(),
    setTrashFailure: (reason) => store.setTrashFailure(reason),
    getMutationCount: () => store.getMutationCount(),
  })
  const workspace = bridge.workspace
  if (!workspace) throw new Error('工厂必须返回 workspace 组')
  return { store, workspace }
}

/** 摊平（测试自己展开，不复用 e2e 侧 helper：两边独立才互为对照）。 */
function paths(entries: ReadonlyArray<MdStudioTestBridgeWorkspaceEntry>): string[] {
  const flat: string[] = []
  const walk = (nodes: ReadonlyArray<MdStudioTestBridgeWorkspaceEntry>): void => {
    for (const node of nodes) {
      flat.push(`${node.kind}:${node.path}`)
      if (node.children) walk(node.children)
    }
  }
  walk(entries)
  return flat
}

const FILES = [
  { path: 'qa/b.md', text: '# b' },
  { path: 'qa/a.md', text: '# a' },
  { path: 'readme.md', text: '# readme' },
] as const

describe('M1-191 workspace 桥组', () => {
  it('没有虚拟表时：空表、不可变更、计数 0（都是契约值，不是装置缺口）', () => {
    const { workspace } = makeBridge()
    expect(workspace.getTable()).toEqual([])
    expect(workspace.canMutate()).toBe(false)
    expect(workspace.getMutationCount()).toBe(0)
  })

  it('getTable() 直读派生树：注入序即断言序，目录自动补', () => {
    const { store, workspace } = makeBridge()
    store.setFiles([...FILES])
    expect(paths(workspace.getTable())).toEqual([
      'directory:qa',
      'file:qa/b.md',
      'file:qa/a.md',
      'file:readme.md',
    ])
  })

  it('getTable() 零缓存：两次调用各回一份新快照，注入后立即变', () => {
    const { store, workspace } = makeBridge()
    store.setFiles([{ path: 'a.md', text: '' }])
    const first = workspace.getTable()
    const second = workspace.getTable()
    expect(first).toEqual(second)
    expect(first).not.toBe(second)
    store.setFiles([
      { path: 'a.md', text: '' },
      { path: 'b.md', text: '' },
    ])
    expect(paths(workspace.getTable())).toEqual(['file:a.md', 'file:b.md'])
  })

  it('canMutate() 跟表在场走：注入后 true、setFiles(null) 回 false', () => {
    const { store, workspace } = makeBridge()
    expect(workspace.canMutate()).toBe(false)
    store.setFiles([...FILES])
    expect(workspace.canMutate()).toBe(true)
    store.setFiles(null)
    expect(workspace.canMutate()).toBe(false)
  })

  it('setTrashFailure(reason) 只影响 trash()：文件仍在盘上，null 恢复', async () => {
    const { store, workspace } = makeBridge()
    store.setFiles([...FILES])
    workspace.setTrashFailure('回收站写入失败（e2e 注入）')
    await expect(store.trash('qa/a.md')).resolves.toEqual({
      kind: 'trash-failed',
      reason: '回收站写入失败（e2e 注入）',
    })
    expect(paths(workspace.getTable())).toContain('file:qa/a.md')
    workspace.setTrashFailure(null)
    await expect(store.trash('qa/a.md')).resolves.toEqual({ kind: 'ok', path: 'qa/a.md' })
    expect(paths(workspace.getTable())).not.toContain('file:qa/a.md')
  })

  it('trash 失败注入不影响 deleteHard（硬删是唯一合法入口）', async () => {
    const { store, workspace } = makeBridge()
    store.setFiles([...FILES])
    workspace.setTrashFailure('注入失败')
    await expect(store.deleteHard('qa/a.md')).resolves.toEqual({ kind: 'ok', path: 'qa/a.md' })
    expect(paths(workspace.getTable())).not.toContain('file:qa/a.md')
  })

  it('getMutationCount() 含失败且单调不减（差分口径）', async () => {
    const { store, workspace } = makeBridge()
    store.setFiles([...FILES])
    const base = workspace.getMutationCount()
    await store.createFile({ dir: 'qa', name: 'c.md' })
    expect(workspace.getMutationCount()).toBe(base + 1)
    workspace.setTrashFailure('注入失败')
    await store.trash('qa/a.md')
    expect(workspace.getMutationCount()).toBe(base + 2)
    await store.rename('qa/b.md', 'd.md')
    expect(workspace.getMutationCount()).toBe(base + 3)
  })
})
