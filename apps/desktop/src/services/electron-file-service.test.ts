// node 环境：主进程文件桥用假实现注入，不加载 Electron 运行时。
import type { FileService } from '@md-studio/host'
import { describe, expect, it, vi } from 'vitest'
import type { HostApi, HostFileBridge, HostFileSaveInput } from '../shared/api'
import { createElectronFileService } from './electron-file-service'

/**
 * Electron 适配器的「另存为」契约（W0-10 补功能）：
 * - `save()` 有路径就原地写回；
 * - `saveFileAs()` **不带 path** 去 main，main 才弹对话框 —— 这就是「原文件不动」的机制：
 *   只要 path 不出现在 IPC 入参里，主进程那侧就不存在写旧文件的路径。
 * 取消一律返回 null（调用方据此不切路径、不改状态）。
 */

interface FakeWorld {
  /** 主进程「写盘」落点：path -> text。 */
  readonly written: Map<string, string>
  readonly calls: HostFileSaveInput[]
  /** 设了就模拟「用户在保存对话框里选了它」。 */
  dialogPath?: string
  /** 让下一次 save 抛错（模拟磁盘满/被占用）。 */
  failNext?: Error
  /** 让下一次 save 返回 conflict（模拟磁盘被外部改过，M1-7）。 */
  conflictNext?: boolean
}

const OLD_PATH = 'C:\\docs\\原稿.md'
const NEW_PATH = 'D:\\另存\\副本.md'

function nameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

function setup(world: FakeWorld = { written: new Map(), calls: [] }): {
  service: FileService
  world: FakeWorld
} {
  const save = vi.fn(async (input: HostFileSaveInput) => {
    world.calls.push(input)
    if (world.failNext) throw world.failNext
    // main 的行为：没有 path 就弹对话框；用户取消返回 canceled；
    // 带基线且磁盘被外部改过返回 conflict（M1-7），写成功带新 mtime 基线
    const target = input.path ?? world.dialogPath
    if (!target) return { kind: 'canceled' as const }
    if (world.conflictNext) return { kind: 'conflict' as const, diskMtimeMs: 999 }
    world.written.set(target, input.text)
    return { kind: 'saved' as const, file: { name: nameOf(target), path: target, mtimeMs: 1234 } }
  })

  const files: HostFileBridge = {
    open: async () => null,
    save,
    saveHtml: async () => null,
    // M1-4：本文件只测保存/另存为链路，PDF 两件给空实现占住形状
    exportPdf: async () => null,
    readText: async () => ({ name: 'x.md', path: 'C:\\x.md', text: '', mtimeMs: 5 }),
    initialFile: async () => null,
    onOpenRequested: () => () => {},
    onOpenDialogRequested: () => () => {},
    onSaveRequested: () => () => {},
    onSaveAsRequested: () => () => {},
    onExportRequested: () => () => {},
    onExportPdfRequested: () => () => {},
    // M1-5：本文件不测搜索意图，占住形状即可
    onSearchRequested: () => () => {},
    // M1-25：本文件不测关窗握手，占住形状即可
    setDirtyCount: () => {},
    onCloseDiscarded: () => () => {},
    // M1-86：本文件不测菜单的专注模式意图，占住形状即可
    onFocusModeRequested: () => () => {},
    // M1-87：打字机模式同一条通道（渲染层订阅，本文件不测）
    onTypewriterModeRequested: () => () => {},
    openExternal: async () => {},
  }
  const host: HostApi = {
    describe: async () => ({ name: '扉页', version: '0.2.0', platform: 'win32' }),
    files,
  }
  return { service: createElectronFileService(host), world }
}

describe('Electron 文件适配器：保存与另存为', () => {
  it('保存已知路径：原地写回，IPC 带上原路径', async () => {
    const { service, world } = setup()
    const result = await service.saveFile({ name: '原稿.md', pathHint: OLD_PATH, text: '' }, '# 原稿')

    expect(world.calls).toHaveLength(1)
    expect(world.calls[0]).toEqual({ path: OLD_PATH, suggestedName: '原稿.md', text: '# 原稿' })
    expect(world.written.get(OLD_PATH)).toBe('# 原稿')
    expect(result).toEqual({
      mode: 'handle',
      name: '原稿.md',
      pathHint: OLD_PATH,
      mtimeMs: 1234,
    })
  })

  it('保存带 mtime 基线下传 IPC（M1-7）：main 拿它做保存前比对', async () => {
    const { service, world } = setup()
    await service.saveFile({ name: '原稿.md', pathHint: OLD_PATH, text: '', mtimeMs: 42 }, '# 原稿')

    expect(world.calls[0].expectedMtimeMs).toBe(42)
  })

  it('冲突透传（M1-7）：main 拦下返回 conflict，适配器原样映射、盘面不动', async () => {
    const world: FakeWorld = { written: new Map(), calls: [], conflictNext: true }
    const { service } = setup(world)

    const result = await service.saveFile(
      { name: '原稿.md', pathHint: OLD_PATH, text: '', mtimeMs: 10 },
      '新内容',
    )

    expect(result).toEqual({ mode: 'conflict', diskMtimeMs: 999 })
    expect(world.written.has(OLD_PATH)).toBe(false)
  })

  it('另存为：IPC 入参里没有 path（main 才会弹框），写新路径，原文件一个字节都不动', async () => {
    const world: FakeWorld = { written: new Map(), calls: [], dialogPath: NEW_PATH }
    world.written.set(OLD_PATH, '原稿内容')
    const { service } = setup(world)

    const result = await service.saveFileAs('副本内容', '原稿.md')

    expect(world.calls).toHaveLength(1)
    expect(world.calls[0]).toEqual({ suggestedName: '原稿.md', text: '副本内容' })
    expect(result).toEqual({
      mode: 'handle',
      name: '副本.md',
      pathHint: NEW_PATH,
      mtimeMs: 1234,
    })
    expect(world.written.get(NEW_PATH)).toBe('副本内容')
    expect(world.written.get(OLD_PATH)).toBe('原稿内容')
  })

  it('对话框取消：返回 null，不写任何文件、不换路径', async () => {
    const world: FakeWorld = { written: new Map(), calls: [] }
    world.written.set(OLD_PATH, '原稿内容')
    const { service } = setup(world)

    expect(await service.saveFileAs('内容', '原稿.md')).toBeNull()
    expect(world.written.get(OLD_PATH)).toBe('原稿内容')
    expect(world.written.has(NEW_PATH)).toBe(false)
    expect(world.written.size).toBe(1)
  })

  it('原地保存对话框取消：报「保存已取消」，不写盘（W0-5 语义保持）', async () => {
    const { service, world } = setup()

    await expect(service.saveFile({ name: '原稿.md', text: '' }, '内容')).rejects.toThrow(
      '保存已取消',
    )
    expect(world.written.size).toBe(0)
  })

  it('readText 透传 text 与 mtime 基线（M1-7 重开重读）', async () => {
    const { service } = setup()

    // readText 在契约上是可选能力（浏览器不实现），Electron 适配器恒有
    expect(await service.readText?.(OLD_PATH)).toEqual({ text: '', mtimeMs: 5 })
  })

  it('IPC 包装错误剥成宿主中文原因（另存为失败也要能照实提示）', async () => {
    const world: FakeWorld = { written: new Map(), calls: [], dialogPath: NEW_PATH }
    world.failNext = new Error(
      "Error invoking remote method 'host:files:save': Error: 目标文件被占用，无法写入",
    )
    const { service } = setup(world)

    await expect(service.saveFileAs('内容', '原稿.md')).rejects.toThrow('目标文件被占用，无法写入')
    expect(world.written.has(NEW_PATH)).toBe(false)
  })
})
