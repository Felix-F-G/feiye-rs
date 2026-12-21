// 本文件刻意在 node 环境跑：适配器的 DOM 触点（picker / input / 下载）全部通过 deps 注入，
// 不依赖 jsdom，也不要给根 vitest.config.ts 改全局 environment（perf 基准要干净的 node）。
import { describe, expect, it, vi } from 'vitest'
import {
  createBrowserFileService,
  type BrowserFileServiceDeps,
  type FileHandleLike,
  type FileInputLike,
  type FileLike,
} from './browser-file-service'
import { createVirtualWorkspaceStore } from './virtual-workspace'

function fileOf(name: string, text: string): FileLike {
  return { name, text: async () => text }
}

interface WritableHandle extends FileHandleLike {
  readonly written: string[]
}

function handleOf(name: string, text: string, writable = true): WritableHandle {
  const written: string[] = []
  const handle: WritableHandle = {
    name,
    written,
    getFile: async () => fileOf(name, text),
  }
  if (writable) {
    Object.assign(handle, {
      createWritable: async () => ({
        write: async (data: string) => {
          written.push(data)
        },
        close: async () => undefined,
      }),
    })
  }
  return handle
}

function fakeInput(
  files: readonly FileLike[] | null,
  event: 'change' | 'cancel' = 'change',
): FileInputLike {
  const listeners = new Map<string, () => void>()
  return {
    files,
    click(): void {
      queueMicrotask(() => listeners.get(event)?.())
    },
    addEventListener(type, listener): void {
      listeners.set(type, listener)
    },
    removeEventListener(type): void {
      listeners.delete(type)
    },
    remove: vi.fn(),
  }
}

function abortError(): Error {
  return Object.assign(new Error('用户取消'), { name: 'AbortError' })
}

function service(deps: BrowserFileServiceDeps): ReturnType<typeof createBrowserFileService> {
  return createBrowserFileService(deps)
}

describe('浏览器 FileService：打开', () => {
  it('优先用 showOpenFilePicker，并保留句柄用于写回', async () => {
    const handle = handleOf('note.md', '# hi')
    const open = vi.fn(async () => [handle])
    const result = await service({ picker: { open } }).openFile()

    expect(open).toHaveBeenCalledOnce()
    expect(result).toMatchObject({ name: 'note.md', text: '# hi', handle })
  })

  it('用户在 picker 里取消时返回 null', async () => {
    const open = vi.fn(async () => {
      throw abortError()
    })
    await expect(service({ picker: { open } }).openFile()).resolves.toBeNull()
  })

  it('没有 picker 时降级到 <input type=file>', async () => {
    const result = await service({
      createFileInput: () => fakeInput([fileOf('drop.md', '正文')]),
    }).openFile()

    expect(result).toEqual({ name: 'drop.md', text: '正文' })
  })

  it('input 取消选择时返回 null', async () => {
    const result = await service({
      createFileInput: () => fakeInput(null, 'cancel'),
    }).openFile()

    expect(result).toBeNull()
  })

  it('input 没有选中文件时返回 null', async () => {
    const result = await service({
      createFileInput: () => fakeInput(null),
    }).openFile()

    expect(result).toBeNull()
  })
})

describe('浏览器 FileService：保存', () => {
  it('有句柄时写回原文件', async () => {
    const handle = handleOf('note.md', '')
    const result = await service({}).saveFile({ name: 'note.md', text: '', handle }, '# 新内容')

    expect(result).toEqual({ mode: 'handle', name: 'note.md' })
    expect(handle.written).toEqual(['# 新内容'])
  })

  it('没有句柄时降级为下载，不假装写回', async () => {
    const download = vi.fn()
    const result = await service({ download }).saveFile({ name: 'note.md', text: '' }, '正文')

    expect(result).toEqual({ mode: 'download', name: 'note.md' })
    expect(download).toHaveBeenCalledWith('note.md', '正文')
  })

  it('另存为优先用 showSaveFilePicker', async () => {
    const handle = handleOf('另存.md', '')
    const save = vi.fn(async () => handle)
    const result = await service({ picker: { save } }).saveFileAs('内容', '未命名.md')

    expect(save).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: '未命名.md' }))
    expect(result).toEqual({ mode: 'handle', name: '另存.md' })
    expect(handle.written).toEqual(['内容'])
  })

  it('另存为取消返回 null', async () => {
    const save = vi.fn(async () => {
      throw abortError()
    })
    await expect(service({ picker: { save } }).saveFileAs('内容', 'a.md')).resolves.toBeNull()
  })

  it('没有 save picker 时另存为走下载', async () => {
    const download = vi.fn()
    const result = await service({ download }).saveFileAs('内容', '未命名.md')

    expect(result).toEqual({ mode: 'download', name: '未命名.md' })
    expect(download).toHaveBeenCalledWith('未命名.md', '内容')
  })

  it('没有用户激活时不调 save picker（会抛 SecurityError），降级为下载', async () => {
    const save = vi.fn(async () => handleOf('另存.md', ''))
    const download = vi.fn()
    const result = await service({
      picker: { save },
      hasUserActivation: () => false,
      download,
    }).saveFileAs('内容', '未命名.md')

    expect(save).not.toHaveBeenCalled()
    expect(download).toHaveBeenCalledWith('未命名.md', '内容')
    expect(result).toEqual({ mode: 'download', name: '未命名.md' })
  })

  it('写入失败时抛出，交给 UI 提示', async () => {
    const handle: FileHandleLike = {
      name: 'locked.md',
      createWritable: async () => ({
        write: async () => {
          throw new Error('磁盘只读')
        },
        close: async () => undefined,
      }),
    }
    await expect(
      service({}).saveFile({ name: 'locked.md', text: '', handle }, '内容'),
    ).rejects.toThrow('磁盘只读')
  })

  it('句柄缺少 createWritable 时报可读错误', async () => {
    await expect(
      service({}).saveFile(
        { name: 'old.md', text: '', handle: handleOf('old.md', '', false) },
        '内容',
      ),
    ).rejects.toThrow('无法写入文件：old.md')
  })
})

describe('浏览器 FileService：保存失败注入（M1-21，接口裁定节）', () => {
  it('saveFile 入口先问：注入非 null 即以该错误原物 reject，不触下载', async () => {
    const fault = new Error('磁盘只读（注入）')
    const download = vi.fn()

    await expect(
      service({ download, saveFault: () => fault }).saveFile({ name: 'a.md', text: '旧' }, '新'),
    ).rejects.toBe(fault)
    expect(download, '不触真实写盘/下载').not.toHaveBeenCalled()
  })

  it('saveFileAs 入口先问：注入非 null 即以该错误原物 reject，不触 picker 与下载', async () => {
    const fault = new Error('权限不足（注入）')
    const download = vi.fn()
    const save = vi.fn(async () => handleOf('a.md', ''))

    await expect(
      service({ download, picker: { save }, saveFault: () => fault }).saveFileAs('内容', 'a.md'),
    ).rejects.toBe(fault)
    expect(save).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
  })

  it('注入返回 null：保存路径零行为变化（下载降级照常）', async () => {
    const download = vi.fn()
    const result = await service({ download, saveFault: () => null }).saveFile(
      { name: 'a.md', text: '旧' },
      '新',
    )

    expect(result).toEqual({ mode: 'download', name: 'a.md' })
    expect(download).toHaveBeenCalledWith('a.md', '新')
  })
})

/**
 * M1-84 浏览器腿：带 `fileName` 的非图片附件走「保留原名 + 重名递增」，与 Electron 腿
 * 同一个策略函数（`planNamedAttachment`）。本文件在 node 下跑：这里只钉**规划结果**
 * （虚拟盘路径与插入用的相对路径），真落盘归真机腿，容器里造不出来。
 */
describe('浏览器 FileService：非图片附件（M1-84）', () => {
  const DOC = 'D:\\docs\\a.md'
  const NOW = new Date(2026, 10, 17, 17, 30, 12).getTime()
  const BYTES = new Uint8Array([1, 2, 3])

  it('带 fileName：保留原文件名，不套图片时间戳命名', async () => {
    const fileService = service({ now: () => NOW })
    const result = await fileService.saveAttachment?.({
      docPath: DOC,
      bytes: BYTES,
      mime: 'text/plain',
      fileName: 'notes.txt',
    })
    expect(result).toEqual({
      kind: 'written',
      path: 'D:\\docs\\assets\\notes.txt',
      src: 'assets/notes.txt',
      byteLength: 3,
    })
  })

  it('同目录重名：后缀递增，绝不覆盖（虚拟盘也记着已占用）', async () => {
    const fileService = service({ now: () => NOW })
    const input = { docPath: DOC, bytes: BYTES, mime: 'text/plain', fileName: 'notes.txt' }
    const first = await fileService.saveAttachment?.(input)
    const second = await fileService.saveAttachment?.(input)
    const third = await fileService.saveAttachment?.(input)
    expect(first?.kind === 'written' ? first.src : '').toBe('assets/notes.txt')
    expect(second?.kind === 'written' ? second.src : '').toBe('assets/notes-2.txt')
    expect(third?.kind === 'written' ? third.src : '').toBe('assets/notes-3.txt')
  })

  it('中文名带空格：链接目标按 URL 语义转义，链接文字不受影响', async () => {
    const fileService = service({ now: () => NOW })
    const result = await fileService.saveAttachment?.({
      docPath: DOC,
      bytes: BYTES,
      mime: 'application/pdf',
      fileName: '季度 报告.pdf',
    })
    expect(result?.kind === 'written' ? result.src : '').toBe('assets/季度%20报告.pdf')
  })

  it('不带 fileName：仍是图片腿（时间戳命名），M1-82 口径不回归', async () => {
    const fileService = service({ now: () => NOW })
    const result = await fileService.saveAttachment?.({
      docPath: DOC,
      bytes: BYTES,
      mime: 'image/png',
    })
    expect(result?.kind === 'written' ? result.src : '').toBe('assets/image-20261117-173012-1.png')
  })

  it('未保存文档：unsaved，虚拟盘一个路径都不记', async () => {
    const fileService = service({ now: () => NOW })
    const result = await fileService.saveAttachment?.({
      docPath: null,
      bytes: BYTES,
      mime: 'text/plain',
      fileName: 'notes.txt',
    })
    expect(result).toEqual({ kind: 'unsaved' })
  })
})

/**
 * M1-144：`fileService.readText(path)` 的浏览器腿实现——数据源是虚拟工作区表，
 * 键口径由 `virtual-workspace.ts` 的 `normalizeVirtualPath` 单点定义（适配器不另造口径）。
 * 这是 `App.reloadActive` 早退链（`if (!readText) return`）在浏览器腿可通行的前提。
 */
describe('M1-144：浏览器腿 `readText(path)` 从虚拟表读', () => {
  function storeWithFiles(): ReturnType<typeof createVirtualWorkspaceStore> {
    const store = createVirtualWorkspaceStore()
    store.setFiles([{ path: 'docs/a.md', text: '磁盘上的正文。' }])
    return store
  }

  it('没接虚拟表：不暴露 `readText`（无读盘能力＝早退语义原样）', () => {
    expect(createBrowserFileService().readText).toBeUndefined()
  })

  it('接了表：Windows 风格 pathHint 能读到同一表项，返回契约的 `{ text }`', async () => {
    const readText = createBrowserFileService({ virtualWorkspace: storeWithFiles() }).readText
    expect(readText).toBeTruthy()
    const content = await readText?.('C:\\work\\docs\\a.md')
    expect(content?.text).toBe('磁盘上的正文。')
  })

  it('查不到：reject（App 转 `disk-missing`，与 Electron 读不到同语义，不许静默空串）', async () => {
    const readText = createBrowserFileService({ virtualWorkspace: storeWithFiles() }).readText
    await expect(readText?.('C:\\work\\docs\\missing.md')).rejects.toThrow('docs/missing.md')
  })

  it('换文后可再读：读的是当前表，不是注入时刻快照（stale 链「换文 → 读回新文」的前提）', async () => {
    const store = storeWithFiles()
    const fileService = createBrowserFileService({ virtualWorkspace: store })
    expect((await fileService.readText?.('docs/a.md'))?.text).toBe('磁盘上的正文。')
    store.setFiles([{ path: 'docs/a.md', text: '外部改过的正文。' }])
    expect((await fileService.readText?.('docs/a.md'))?.text).toBe('外部改过的正文。')
  })
})
