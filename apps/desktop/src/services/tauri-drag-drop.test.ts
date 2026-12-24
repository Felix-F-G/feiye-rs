// @vitest-environment node
/**
 * R4-7：Tauri 拖放接线单测（fake onDragDropEvent；不启真壳）。
 * 钉：只在 drop 且 paths 非空时回调；enter/over/leave 忽略；退订（含订阅落定前退订）补调 unlisten；
 * 三桶分类（文档 → 图片 → 附件；basename 判据）。
 */
import { describe, expect, it, vi } from 'vitest'
import {
  classifyDropPaths,
  dropBasename,
  installTauriDragDrop,
  type TauriDragDropEvent,
  type TauriDragDropSubscribe,
} from './tauri-drag-drop'

function fakeSubscribe(): {
  subscribe: TauriDragDropSubscribe
  emit: (payload: TauriDragDropEvent['payload']) => void
  unlisten: ReturnType<typeof vi.fn>
  handler: () => ((event: TauriDragDropEvent) => void) | null
} {
  let registered: ((event: TauriDragDropEvent) => void) | null = null
  const unlisten = vi.fn()
  const subscribe: TauriDragDropSubscribe = async (handler) => {
    registered = handler
    return unlisten
  }
  return {
    subscribe,
    emit: (payload) => registered?.({ payload }),
    unlisten,
    handler: () => registered,
  }
}

describe('R4-7：classifyDropPaths（图片/附件/文档三桶，basename 判据）', () => {
  const isImage = (name: string): boolean => /\.(png|jpg|jpeg|webp|gif)$/i.test(name)
  const isDoc = (name: string): boolean => /\.(md|markdown|mdown|mdx)$/i.test(name)

  it('按 basename 分流：图片 / md 文档 / 其余附件；Windows 反斜杠与正斜杠都认', () => {
    expect(
      classifyDropPaths(
        [
          'C:\\docs\\图.png',
          'C:\\docs\\说明.md',
          'C:\\docs\\data.zip',
          '/tmp/notes.markdown',
          '/tmp/pic.JPG',
        ],
        isImage,
        isDoc,
      ),
    ).toEqual({
      images: ['C:\\docs\\图.png', '/tmp/pic.JPG'],
      attachments: ['C:\\docs\\data.zip'],
      documents: ['C:\\docs\\说明.md', '/tmp/notes.markdown'],
    })
    expect(dropBasename('C:\\a\\b.md')).toBe('b.md')
    expect(dropBasename('/a/b.png')).toBe('b.png')
    expect(dropBasename('c.md')).toBe('c.md')
  })
})

describe('R4-7：installTauriDragDrop（onDragDropEvent → 仅 drop 且 paths 非空回调）', () => {
  it('drop 且 paths 非空才回调；enter/over/leave/空 paths 忽略', async () => {
    const fake = fakeSubscribe()
    const onPaths = vi.fn()
    const off = installTauriDragDrop(onPaths, { onDragDropEvent: fake.subscribe })
    await Promise.resolve()
    await Promise.resolve()

    fake.emit({ type: 'enter', paths: ['C:\\docs\\图.png'] })
    fake.emit({ type: 'over', paths: ['C:\\docs\\图.png'] })
    fake.emit({ type: 'leave', paths: [] })
    fake.emit({ type: 'drop', paths: [] })
    expect(onPaths).not.toHaveBeenCalled()

    fake.emit({ type: 'drop', paths: ['C:\\docs\\图.png', 'C:\\docs\\说明.md'] })
    expect(onPaths).toHaveBeenCalledTimes(1)
    expect(onPaths).toHaveBeenCalledWith(['C:\\docs\\图.png', 'C:\\docs\\说明.md'])
    off()
  })

  it('退订：订阅落定后调用 unlisten；落定前退订则补调 unlisten（不泄漏）', async () => {
    const fake = fakeSubscribe()
    const onPaths = vi.fn()
    const off = installTauriDragDrop(onPaths, { onDragDropEvent: fake.subscribe })
    await Promise.resolve()
    await Promise.resolve()
    off()
    expect(fake.unlisten).toHaveBeenCalledTimes(1)
    // 退订后事件不再回调
    fake.emit({ type: 'drop', paths: ['C:\\a.md'] })
    expect(onPaths).not.toHaveBeenCalled()

    // 订阅落定前退订：then 里补调 unlisten
    let resolveSubscribe!: (off: () => void) => void
    const lateUnlisten = vi.fn()
    const late: TauriDragDropSubscribe = () =>
      new Promise((resolve) => {
        resolveSubscribe = resolve
      })
    const offLate = installTauriDragDrop(onPaths, { onDragDropEvent: late })
    offLate()
    resolveSubscribe(lateUnlisten)
    await Promise.resolve()
    await Promise.resolve()
    expect(lateUnlisten).toHaveBeenCalledTimes(1)
  })

  it('订阅失败（onDragDropEvent reject）：静默不炸，退订安全', async () => {
    const failing: TauriDragDropSubscribe = () => Promise.reject(new Error('无拖放能力'))
    const off = installTauriDragDrop(() => undefined, { onDragDropEvent: failing })
    await Promise.resolve()
    expect(() => off()).not.toThrow()
  })
})

