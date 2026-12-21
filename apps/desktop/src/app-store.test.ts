import { captureLineEndings } from '@md-studio/host'
import { afterEach, describe, expect, it } from 'vitest'

import { setPlatformDefaultEol } from './services/line-endings'
import { autosaveGateOpen, createInitialStore, editorReducer, type EditorStore } from './app-store'

const FILE = { name: 'a.md', pathHint: 'C:\\docs\\a.md', text: 'disk v1' }

function storeWithFile(doc: typeof FILE = FILE): EditorStore {
  return editorReducer(createInitialStore(), { type: 'open', doc })
}

function activeIdOf(state: EditorStore): string {
  const id = state.tabs.activeId
  if (!id) throw new Error('测试前置失败：没有激活标签')
  return id
}

describe('editorReducer（M1-7 仲裁状态机）', () => {
  it('open 建档带上 mtime 基线', () => {
    const state = editorReducer(createInitialStore(), {
      type: 'open',
      doc: { ...FILE, mtimeMs: 100 },
    })
    expect(state.docs[activeIdOf(state)]?.mtimeMs).toBe(100)
  })

  it('disk-changed / disk-missing 标记过期，重复标记幂等', () => {
    let state = storeWithFile()
    const id = activeIdOf(state)
    state = editorReducer(state, { type: 'disk-changed', id })
    expect(state.docs[id]?.stale).toBe('disk-changed')
    const once = state
    state = editorReducer(state, { type: 'disk-changed', id })
    expect(state).toBe(once)
    state = editorReducer(state, { type: 'disk-missing', id })
    expect(state.docs[id]?.stale).toBe('disk-missing')
  })

  it('reloaded 以磁盘为准重建：换行重捕获、基线刷新、stale 清位、编辑器文本与 savedText 齐平', () => {
    let state = storeWithFile()
    const id = activeIdOf(state)
    state = editorReducer(state, { type: 'text', id, text: '编辑中' })
    state = editorReducer(state, { type: 'disk-changed', id })
    state = editorReducer(state, { type: 'reloaded', id, text: 'disk v2\r\nsecond', mtimeMs: 200 })
    const doc = state.docs[id]
    expect(doc?.text).toBe('disk v2\nsecond')
    expect(doc?.savedText).toBe(doc?.text)
    expect(doc?.mtimeMs).toBe(200)
    expect(doc?.stale).toBeUndefined()
    expect(doc?.overwriteConfirm).toBeUndefined()
  })

  it('kept-current：清 stale、丢 mtime 基线、置 overwriteConfirm，未保存编辑原样保留', () => {
    let state = storeWithFile()
    const id = activeIdOf(state)
    state = editorReducer(state, { type: 'text', id, text: '我的编辑' })
    state = editorReducer(state, { type: 'disk-changed', id })
    state = editorReducer(state, { type: 'kept-current', id })
    const doc = state.docs[id]
    expect(doc?.stale).toBeUndefined()
    expect(doc?.mtimeMs).toBeUndefined()
    expect(doc?.overwriteConfirm).toBe(true)
    expect(doc?.text).toBe('我的编辑')
    expect(doc?.savedText).toBe('disk v1')
  })

  it('saved 清 stale 与 overwriteConfirm，落写盘后的新基线', () => {
    let state = storeWithFile()
    const id = activeIdOf(state)
    state = editorReducer(state, { type: 'disk-changed', id })
    state = editorReducer(state, { type: 'kept-current', id })
    state = editorReducer(state, {
      type: 'saved',
      id,
      name: 'a.md',
      text: '编辑完',
      eol: captureLineEndings('编辑完'),
      mtimeMs: 300,
    })
    const doc = state.docs[id]
    expect(doc?.stale).toBeUndefined()
    expect(doc?.overwriteConfirm).toBeUndefined()
    expect(doc?.mtimeMs).toBe(300)
    expect(doc?.savedText).toBe('编辑完')
  })

  it('disk-synced 只刷基线：文本与脏标记不动；无变化时保持 state 身份', () => {
    let state = storeWithFile()
    const id = activeIdOf(state)
    state = editorReducer(state, { type: 'text', id, text: '脏了' })
    state = editorReducer(state, { type: 'disk-synced', id, mtimeMs: 150 })
    const doc = state.docs[id]
    expect(doc?.mtimeMs).toBe(150)
    expect(doc?.text).toBe('脏了')
    expect(doc?.savedText).toBe('disk v1')
    const once = state
    state = editorReducer(state, { type: 'disk-synced', id, mtimeMs: 150 })
    expect(state).toBe(once)
  })

  it('open 重开同一文件（验收6）：未脏整体重读刷新，已脏只激活不覆盖', () => {
    let state = editorReducer(createInitialStore(), {
      type: 'open',
      doc: { ...FILE, mtimeMs: 100 },
    })
    const id = activeIdOf(state)
    // 未脏：磁盘新内容 + 新基线整体刷新
    state = editorReducer(state, {
      type: 'open',
      doc: { name: 'a.md', pathHint: FILE.pathHint, text: 'disk v2', mtimeMs: 200 },
    })
    expect(state.docs[id]?.text).toBe('disk v2')
    expect(state.docs[id]?.mtimeMs).toBe(200)
    // 已脏：只激活，内容与基线都不动（磁盘是否也变了由调用方探测仲裁）
    state = editorReducer(state, { type: 'text', id, text: '我的编辑' })
    state = editorReducer(state, {
      type: 'open',
      doc: { name: 'a.md', pathHint: FILE.pathHint, text: 'disk v3', mtimeMs: 300 },
    })
    expect(state.tabs.activeId).toBe(id)
    expect(state.docs[id]?.text).toBe('我的编辑')
    expect(state.docs[id]?.mtimeMs).toBe(200)
  })

  it('open 带恢复 savedText 撞已有标签时只激活，不覆盖（journal 恢复路径）', () => {
    let state = editorReducer(createInitialStore(), {
      type: 'open',
      doc: { ...FILE, mtimeMs: 100 },
    })
    const id = activeIdOf(state)
    state = editorReducer(state, {
      type: 'open',
      doc: { ...FILE, text: 'recovered' },
      savedText: 'base',
    })
    expect(state.docs[id]?.text).toBe('disk v1')
  })
})

// Lead 2026-11-14 补令：autosave 挂起两向钉死；判据与 App.tsx gate 同源（autosaveGateOpen）
describe('autosave 仲裁门判据（autosaveGateOpen，Lead 补令两向）', () => {
  it('方向一：「保留当前」后磁盘再变，门全程关着（autosave 不发写请求）', () => {
    let state = storeWithFile()
    const id = activeIdOf(state)
    state = editorReducer(state, { type: 'text', id, text: '我的编辑' })
    state = editorReducer(state, { type: 'disk-changed', id })
    state = editorReducer(state, { type: 'kept-current', id })
    // 知情覆盖确认期：门关
    expect(autosaveGateOpen(state.docs[id])).toBe(false)
    // 磁盘又变了一次（外部进程再写）：门仍然关
    state = editorReducer(state, { type: 'disk-changed', id })
    expect(autosaveGateOpen(state.docs[id])).toBe(false)
  })

  it('方向二：「保留当前」后确认保存成功，门开（autosave 恢复）', () => {
    let state = storeWithFile()
    const id = activeIdOf(state)
    state = editorReducer(state, { type: 'text', id, text: '我的编辑' })
    state = editorReducer(state, { type: 'disk-changed', id })
    state = editorReducer(state, { type: 'kept-current', id })
    expect(autosaveGateOpen(state.docs[id])).toBe(false)
    state = editorReducer(state, {
      type: 'saved',
      id,
      name: 'a.md',
      text: '我的编辑',
      eol: captureLineEndings('我的编辑'),
      mtimeMs: 400,
    })
    expect(autosaveGateOpen(state.docs[id])).toBe(true)
  })
})

// M1-190：磁盘改名后标签换 pathHint，但 id 不能换（换 id 等于换 CM6 session，撤销栈与滚动位全丢）
describe('retarget（M1-190 改名换路径保缓冲）', () => {
  it('只换 name 与 pathHint：id、docs 键、脏标记全原样', () => {
    let state = storeWithFile()
    const id = activeIdOf(state)
    state = editorReducer(state, { type: 'text', id, text: '我的编辑' })

    const next = editorReducer(state, {
      type: 'retarget',
      id,
      name: 'a2.md',
      pathHint: 'C:\\docs\\a2.md',
    })

    expect(next.tabs.activeId).toBe(id)
    const tab = next.tabs.tabs.find((item) => item.id === id)
    expect(tab?.name).toBe('a2.md')
    expect(tab?.pathHint).toBe('C:\\docs\\a2.md')
    expect(next.docs).toBe(state.docs)
    expect(next.docs[id]?.text).toBe('我的编辑')
    expect(next.docs[id]?.savedText).toBe('disk v1')
  })

  it('未保存过的干净标签同样只换路径', () => {
    const state = storeWithFile()
    const id = activeIdOf(state)

    const next = editorReducer(state, {
      type: 'retarget',
      id,
      name: 'a.md',
      pathHint: 'C:\\docs\\moved\\a.md',
    })

    expect(next.tabs.tabs.find((item) => item.id === id)?.pathHint).toBe('C:\\docs\\moved\\a.md')
    expect(next.docs[id]?.savedText).toBe('disk v1')
  })

  it('多标签时只动目标标签', () => {
    let state = storeWithFile()
    const firstId = activeIdOf(state)
    state = editorReducer(state, {
      type: 'open',
      doc: { name: 'b.md', pathHint: 'C:\\docs\\b.md', text: 'b v1' },
    })
    const secondId = activeIdOf(state)

    const next = editorReducer(state, {
      type: 'retarget',
      id: secondId,
      name: 'b2.md',
      pathHint: 'C:\\docs\\b2.md',
    })

    const first = next.tabs.tabs.find((tab) => tab.id === firstId)
    expect(first?.name).toBe('a.md')
    expect(first?.pathHint).toBe('C:\\docs\\a.md')
    expect(next.tabs.tabs.find((tab) => tab.id === secondId)?.pathHint).toBe('C:\\docs\\b2.md')
  })

  it('未知 id 是空操作', () => {
    const state = storeWithFile()

    expect(
      editorReducer(state, { type: 'retarget', id: 'nope', name: 'x.md', pathHint: 'C:\\x.md' }),
    ).toBe(state)
  })
})

/**
 * m1-296：新文档的换行按平台缺省。
 *
 * 只钉两处捕获点（启动空文档、打开单行文件）；`replace`／`reloaded` 等「已有内容」
 * 的捕获保持 m1-296 之前的缺省，不在本票范围。
 */
describe('新文档换行：平台缺省（m1-296）', () => {
  afterEach(() => {
    setPlatformDefaultEol('\r\n')
  })

  it('mac 缺省：启动空文档的主导换行是 LF，Windows 仍是 CRLF', () => {
    setPlatformDefaultEol('\n')
    const mac = createInitialStore()
    expect(mac.docs[activeIdOf(mac)]?.eol?.dominant).toBe('\n')

    setPlatformDefaultEol('\r\n')
    const win = createInitialStore()
    expect(win.docs[activeIdOf(win)]?.eol?.dominant).toBe('\r\n')
  })

  it('mac 缺省：打开单行文件（无换行）后新行落 LF；CRLF 文件仍按文件自己', () => {
    setPlatformDefaultEol('\n')
    const single = storeWithFile({ ...FILE, text: '一行' })
    expect(single.docs[activeIdOf(single)]?.eol?.dominant).toBe('\n')

    const crlf = storeWithFile({ ...FILE, text: 'a\r\nb' })
    expect(crlf.docs[activeIdOf(crlf)]?.eol?.dominant).toBe('\r\n')
  })
})
