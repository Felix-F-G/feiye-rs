// M1-144：键口径定案的单测面；M1-190：写通道（新建／改名／删除）的语义面。
// node 环境够用——虚拟表是纯内存装置，无 DOM 触点。
import { describe, expect, it } from 'vitest'
import {
  createVirtualWorkspaceStore,
  normalizeVirtualPath,
  VIRTUAL_WORKSPACE_ROOT,
  type VirtualWorkspaceStore,
} from './virtual-workspace'

describe('M1-144 键口径：归一口径（唯一键＝表项 path 的归一化串）', () => {
  it('反斜杠 → 正斜杠：Windows 风格 pathHint 与 `/` 分隔表项同键', () => {
    expect(normalizeVirtualPath('C:\\proj\\docs\\a.md')).toBe('proj/docs/a.md')
    expect(normalizeVirtualPath('docs\\sub\\b.md')).toBe('docs/sub/b.md')
  })

  it('去盘符（大小写都去）、去前导 `/` 与 `./`、折叠重复分隔符、去尾随分隔符', () => {
    expect(normalizeVirtualPath('c:/proj/docs/a.md')).toBe('proj/docs/a.md')
    expect(normalizeVirtualPath('/docs/既有.md')).toBe('docs/既有.md')
    expect(normalizeVirtualPath('./docs/a.md')).toBe('docs/a.md')
    expect(normalizeVirtualPath('././docs/a.md')).toBe('docs/a.md')
    expect(normalizeVirtualPath('docs//sub///a.md')).toBe('docs/sub/a.md')
    expect(normalizeVirtualPath('/docs/sub/')).toBe('docs/sub')
    expect(normalizeVirtualPath('')).toBe('')
  })

  it('大小写原样保留（虚拟表是逐字注入的测试装置，不做文件系统大小写折叠）', () => {
    expect(normalizeVirtualPath('Docs/A.md')).toBe('Docs/A.md')
    expect(normalizeVirtualPath('docs/a.md')).not.toBe(normalizeVirtualPath('docs/A.md'))
  })
})

describe('M1-144：`read` 两端同归一，Windows 风格 pathHint 能查到 `/` 分隔表项', () => {
  function storeWithFile(): ReturnType<typeof createVirtualWorkspaceStore> {
    const store = createVirtualWorkspaceStore()
    store.setFiles([{ path: 'docs/a.md', text: '表里的正文。' }])
    return store
  }

  it('同一串：原样命中，pathHint 仍是表项原串（不把归一化串写回标签）', async () => {
    const open = await storeWithFile().read('docs/a.md')
    expect(open?.text).toBe('表里的正文。')
    expect(open?.name).toBe('a.md')
    expect(open?.pathHint).toBe('docs/a.md')
  })

  it('Windows 绝对风格：`C:\\work\\docs\\a.md` 命中同一表项（M1-144 票面指出的静默 miss 面）', async () => {
    const open = await storeWithFile().read('C:\\work\\docs\\a.md')
    expect(open?.text).toBe('表里的正文。')
    expect(open?.pathHint).toBe('docs/a.md')
  })

  it('`/` 起头与 `./` 起头：`/docs/a.md`、`./docs/a.md` 都命中', async () => {
    const store = storeWithFile()
    expect((await store.read('/docs/a.md'))?.text).toBe('表里的正文。')
    expect((await store.read('./docs/a.md'))?.text).toBe('表里的正文。')
  })

  it('查不到仍返回 null（调用方回落真实实现的契约不变）', async () => {
    const store = storeWithFile()
    expect(await store.read('docs/missing.md')).toBeNull()
    expect(await store.read('C:\\work\\docs\\missing.md')).toBeNull()
  })

  it('根前缀段与表项尾段都不同名：唯一同名兜底能命中（`C:\\qa\\a.md` → 表项 `docs/a.md`）', async () => {
    const open = await storeWithFile().read('C:\\qa\\a.md')
    expect(open?.text).toBe('表里的正文。')
    expect(open?.pathHint).toBe('docs/a.md')
  })

  it('表项比查询更具体也算命中（`a.md` 查询 → 表项 `docs/a.md`，段边界同源）', async () => {
    const open = await storeWithFile().read('a.md')
    expect(open?.text).toBe('表里的正文。')
  })

  it('同名并列（不同目录同一个名字）：不猜，返回 null（宁可读不到，也不挑注入序第一个）', async () => {
    const store = createVirtualWorkspaceStore()
    store.setFiles([
      { path: 'docs/a.md', text: '甲的正文。' },
      { path: 'notes/a.md', text: '乙的正文。' },
    ])
    // 精确键仍然能定位到具体那个
    expect((await store.read('docs/a.md'))?.text).toBe('甲的正文。')
    expect((await store.read('notes/a.md'))?.text).toBe('乙的正文。')
    // 只给一个不带目录的名字：两个候选并列 → null
    expect(await store.read('C:\\qa\\a.md')).toBeNull()
  })

  it('归一化后为空串（空路径）不命中任何表项', async () => {
    const store = storeWithFile()
    expect(await store.read('')).toBeNull()
    expect(await store.read('C:')).toBeNull()
  })
})

// ─────────────────────── M1-190：写通道（内存盘语义） ───────────────────────

function storeWith(files: ReadonlyArray<{ readonly path: string; readonly text: string }>): VirtualWorkspaceStore {
  const store = createVirtualWorkspaceStore()
  store.setFiles(files)
  return store
}

function paths(store: VirtualWorkspaceStore): string[] {
  return store.getTable().files.map((file) => file.path)
}

describe('M1-190 表在场谓词与写调用计数', () => {
  it('canMutate：注入前 false，有表 true，setFiles(null) 退回 false', () => {
    const store = createVirtualWorkspaceStore()
    expect(store.canMutate()).toBe(false)
    store.setFiles([])
    expect(store.canMutate()).toBe(true)
    store.setFiles(null)
    expect(store.canMutate()).toBe(false)
  })

  it('setFiles 先归一化 path（反斜杠／盘符），正文原样', () => {
    const store = createVirtualWorkspaceStore()
    store.setFiles([{ path: 'C:\\proj\\docs\\a.md', text: '正文。' }])
    expect(store.getTable().files).toEqual([{ path: 'proj/docs/a.md', text: '正文。' }])
  })

  it('setFiles 重置计数与显式目录（上一轮的表不外溢）', async () => {
    const store = storeWith([])
    await store.createFolder({ dir: VIRTUAL_WORKSPACE_ROOT, name: '旧草稿' })
    expect(store.getMutationCount()).toBe(1)
    store.setFiles([{ path: 'a.md', text: '' }])
    expect(store.getMutationCount()).toBe(0)
    expect(store.getTable().directories).toEqual([])
  })

  it('五条通道在没有表时都回 outside-root，且都记一次调用', async () => {
    const store = createVirtualWorkspaceStore()
    expect(await store.createFile({ dir: '', name: 'a.md' })).toEqual({ kind: 'outside-root' })
    expect(await store.createFolder({ dir: '', name: 'a' })).toEqual({ kind: 'outside-root' })
    expect(await store.rename('a.md', 'b.md')).toEqual({ kind: 'outside-root' })
    expect(await store.trash('a.md')).toEqual({ kind: 'outside-root' })
    expect(await store.deleteHard('a.md')).toEqual({ kind: 'outside-root' })
    expect(store.getMutationCount()).toBe(5)
  })

  it('getTable 每次给新数组（快照不可反过来改表）', () => {
    const store = storeWith([{ path: 'a.md', text: '' }])
    expect(store.getTable().files).not.toBe(store.getTable().files)
  })

  it('写成功会通知订阅者（App 靠它重扫文件树）', async () => {
    const store = storeWith([])
    let calls = 0
    const off = store.subscribe(() => {
      calls += 1
    })
    await store.createFile({ dir: '', name: 'a.md' })
    expect(calls).toBe(1)
    off()
    await store.createFile({ dir: '', name: 'b.md' })
    expect(calls).toBe(1)
  })
})

describe('M1-190 createFile：根折成空串、unique 递增、非法名与撞名各回各的 kind', () => {
  it('dir 给显示名（虚拟工作区根）时落在顶层', async () => {
    const store = storeWith([])
    expect(await store.createFile({ dir: VIRTUAL_WORKSPACE_ROOT, name: '未命名.md' })).toEqual({
      kind: 'ok',
      path: '未命名.md',
    })
    expect(store.getTable().files).toEqual([{ path: '未命名.md', text: '' }])
    expect(store.buildEntries().map((entry) => entry.path)).toEqual(['未命名.md'])
  })

  it('unique：撞名递增到 2、3，序号在扩展名前', async () => {
    const store = storeWith([{ path: '未命名.md', text: '' }])
    expect(await store.createFile({ dir: '', name: '未命名.md', unique: true })).toEqual({
      kind: 'ok',
      path: '未命名 2.md',
    })
    expect(await store.createFile({ dir: '', name: '未命名.md', unique: true })).toEqual({
      kind: 'ok',
      path: '未命名 3.md',
    })
    expect(paths(store)).toEqual(['未命名.md', '未命名 2.md', '未命名 3.md'])
  })

  it('不带 unique 撞名 → conflict（同目录大小写折叠也算撞）', async () => {
    const store = storeWith([{ path: 'docs/Readme.md', text: '' }])
    expect(await store.createFile({ dir: 'docs', name: 'README.md' })).toEqual({ kind: 'conflict' })
    expect(paths(store)).toEqual(['docs/Readme.md'])
  })

  it('目录不存在 → not-found（不替用户建中间层）', async () => {
    const store = storeWith([])
    expect(await store.createFile({ dir: 'nope', name: 'a.md' })).toEqual({ kind: 'not-found' })
    expect(paths(store)).toEqual([])
  })

  it('非法名：空名／带非法字符／保留设备名都回 invalid-name 带中文 reason', async () => {
    const store = storeWith([])
    const empty = await store.createFile({ dir: '', name: '' })
    expect(empty.kind).toBe('invalid-name')
    expect(empty.kind === 'invalid-name' && empty.reason).toBe('名字不能为空')

    const slash = await store.createFile({ dir: '', name: 'a/b.md' })
    expect(slash.kind).toBe('invalid-name')
    expect(slash.kind === 'invalid-name' && slash.reason).toContain('名字不能包含')

    const device = await store.createFile({ dir: '', name: 'con.md' })
    expect(device.kind).toBe('invalid-name')
    expect(device.kind === 'invalid-name' && device.reason).toContain('保留设备名')
  })

  it('新建的文件内容为空串（不是「文件不存在」）', async () => {
    const store = storeWith([])
    await store.createFile({ dir: '', name: '新文档.md' })
    await expect(store.read('新文档.md')).resolves.toMatchObject({ text: '' })
  })
})

describe('M1-190 createFolder：空目录也进树', () => {
  it('顶层新建：进显式目录表，并成为树上一行（children 为空）', async () => {
    const store = storeWith([])
    expect(await store.createFolder({ dir: VIRTUAL_WORKSPACE_ROOT, name: '草稿' })).toEqual({
      kind: 'ok',
      path: '草稿',
    })
    expect(store.getTable().directories).toEqual(['草稿'])
    expect(store.buildEntries()).toMatchObject([
      { name: '草稿', path: '草稿', kind: 'directory', children: [] },
    ])
  })

  it('子目录：挂在已存在的目录下', async () => {
    const store = storeWith([{ path: 'docs/a.md', text: '' }])
    expect(await store.createFolder({ dir: 'docs', name: 'sub' })).toEqual({
      kind: 'ok',
      path: 'docs/sub',
    })
    const docs = store.buildEntries().find((entry) => entry.path === 'docs')
    expect(docs?.children?.map((entry) => entry.path)).toEqual(['docs/a.md', 'docs/sub'])
  })

  it('目录名同样走 unique 与非法名判定', async () => {
    const store = storeWith([])
    await store.createFolder({ dir: '', name: 'notes' })
    expect(await store.createFolder({ dir: '', name: 'notes', unique: true })).toEqual({
      kind: 'ok',
      path: 'notes 2',
    })
    const bad = await store.createFolder({ dir: '', name: 'a:b' })
    expect(bad.kind).toBe('invalid-name')
  })
})

describe('M1-190 rename：文件换名、目录改前缀、case-only 允许', () => {
  it('文件换名：path 改了、正文与顺序不动', async () => {
    const store = storeWith([
      { path: 'docs/a.md', text: '甲的正文。' },
      { path: 'docs/b.md', text: '乙的正文。' },
    ])
    expect(await store.rename('docs/a.md', 'c.md')).toEqual({ kind: 'ok', path: 'docs/c.md' })
    expect(paths(store)).toEqual(['docs/c.md', 'docs/b.md'])
    await expect(store.read('docs/c.md')).resolves.toMatchObject({ text: '甲的正文。' })
  })

  it('同名改大小写（Win32 同一文件）允许', async () => {
    const store = storeWith([{ path: 'docs/a.md', text: '' }])
    expect(await store.rename('docs/a.md', 'A.md')).toEqual({ kind: 'ok', path: 'docs/A.md' })
    expect(paths(store)).toEqual(['docs/A.md'])
  })

  it('改成同目录已有的名字 → conflict，表不动', async () => {
    const store = storeWith([
      { path: 'docs/a.md', text: '' },
      { path: 'docs/b.md', text: '' },
    ])
    expect(await store.rename('docs/a.md', 'b.md')).toEqual({ kind: 'conflict' })
    expect(paths(store)).toEqual(['docs/a.md', 'docs/b.md'])
  })

  it('名字没变（逐字相同）→ ok 原路径，不发多余改动', async () => {
    const store = storeWith([{ path: 'docs/a.md', text: '' }])
    expect(await store.rename('docs/a.md', 'a.md')).toEqual({ kind: 'ok', path: 'docs/a.md' })
  })

  it('目录改名：所有后代文件按前缀换、显式目录一起换', async () => {
    const store = storeWith([
      { path: 'docs/a.md', text: '' },
      { path: 'docs/deep/b.md', text: '' },
    ])
    await store.createFolder({ dir: 'docs', name: 'empty' })
    expect(await store.rename('docs', 'notes')).toEqual({ kind: 'ok', path: 'notes' })
    expect(paths(store)).toEqual(['notes/a.md', 'notes/deep/b.md'])
    expect(store.getTable().directories).toEqual(['notes/empty'])
  })

  it('目录改名不被「docs2 前缀」误伤', async () => {
    const store = storeWith([
      { path: 'docs/a.md', text: '' },
      { path: 'docs2/b.md', text: '' },
    ])
    await store.rename('docs', 'notes')
    expect(paths(store)).toEqual(['notes/a.md', 'docs2/b.md'])
  })

  it('不存在 → not-found；空路径 → outside-root', async () => {
    const store = storeWith([{ path: 'a.md', text: '' }])
    expect(await store.rename('docs/zzz.md', 'x.md')).toEqual({ kind: 'not-found' })
    expect(await store.rename('', 'x.md')).toEqual({ kind: 'outside-root' })
  })

  it('非法名先于存在性判定（改名框里的坏名字一律 invalid-name）', async () => {
    const store = storeWith([{ path: 'a.md', text: '' }])
    const result = await store.rename('a.md', 'a<b.md')
    expect(result.kind).toBe('invalid-name')
    expect(paths(store)).toEqual(['a.md'])
  })
})

describe('M1-190 trash：注入的失败先于删除生效', () => {
  it('setTrashFailure 时回 trash-failed，文件仍在盘上', async () => {
    const store = storeWith([{ path: 'docs/a.md', text: '别丢' }])
    store.setTrashFailure('文件正被占用')
    expect(await store.trash('docs/a.md')).toEqual({
      kind: 'trash-failed',
      reason: '文件正被占用',
    })
    expect(paths(store)).toEqual(['docs/a.md'])
    await expect(store.read('docs/a.md')).resolves.toMatchObject({ text: '别丢' })
  })

  it('清掉注入后同一路径能删掉，删的是文件也连带目录行', async () => {
    const store = storeWith([{ path: 'docs/a.md', text: '' }])
    store.setTrashFailure('一次失败')
    await store.trash('docs/a.md')
    store.setTrashFailure(null)
    expect(await store.trash('docs/a.md')).toEqual({ kind: 'ok', path: 'docs/a.md' })
    expect(store.getTable().files).toEqual([])
    expect(store.buildEntries()).toEqual([])
  })

  it('删目录连带整棵子树（含显式空目录）', async () => {
    const store = storeWith([
      { path: 'docs/a.md', text: '' },
      { path: 'docs/deep/b.md', text: '' },
    ])
    await store.createFolder({ dir: 'docs', name: 'empty' })
    expect(await store.trash('docs')).toEqual({ kind: 'ok', path: 'docs' })
    expect(store.getTable().files).toEqual([])
    expect(store.getTable().directories).toEqual([])
    expect(store.buildEntries()).toEqual([])
  })

  it('不存在 → not-found（失败注入不参与这个判定）', async () => {
    const store = storeWith([])
    store.setTrashFailure('x')
    expect(await store.trash('docs/zzz.md')).toEqual({ kind: 'not-found' })
  })
})

describe('M1-190 deleteHard：永久删除，绕过回收站失败注入', () => {
  it('失败注入在场也能硬删（硬删不走回收站）', async () => {
    const store = storeWith([{ path: 'docs/a.md', text: '' }])
    store.setTrashFailure('回收站满了')
    expect(await store.deleteHard('docs/a.md')).toEqual({ kind: 'ok', path: 'docs/a.md' })
    expect(store.getTable().files).toEqual([])
  })

  it('不存在 → not-found', async () => {
    const store = storeWith([{ path: 'a.md', text: '' }])
    expect(await store.deleteHard('docs/zzz.md')).toEqual({ kind: 'not-found' })
    expect(await store.deleteHard('docs')).toEqual({ kind: 'not-found' })
  })
})

describe('M1-190 buildEntries：显式目录补齐与注入序', () => {
  it('文件推不出的空目录（含多层）也会成行', async () => {
    const store = storeWith([])
    await store.createFolder({ dir: '', name: '甲' })
    await store.createFolder({ dir: '甲', name: '乙' })
    expect(store.buildEntries()).toMatchObject([
      { path: '甲', kind: 'directory', children: [{ path: '甲/乙', kind: 'directory', children: [] }] },
    ])
  })

  it('顶层保持注入序（不排序，e2e 可复现）', () => {
    const store = storeWith([
      { path: 'b.md', text: '' },
      { path: 'a.md', text: '' },
    ])
    expect(store.buildEntries().map((entry) => entry.name)).toEqual(['b.md', 'a.md'])
  })
})
