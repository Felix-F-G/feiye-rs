/**
 * M1-7：工作区监听纯逻辑（自写忽略 + 去抖 + 事件归一 + 组合层）。
 *
 * OneDrive 纪律的钉法在类型层：WatcherDeps 里**没有**任何 read 接口，
 * 监听路径不可能读到文件内容（票面验收「OneDrive 占位文件不得因监听触发下载」）；
 * 行为层再用 readText spy 零调用兜一条（下方 describe createWorkspaceWatcher 第一条）。
 */
import { describe, expect, it, vi } from 'vitest'
import {
  collectWatchDirs,
  createEventDebouncer,
  createSelfWriteGuard,
  createWatchSession,
  createWorkspaceWatcher,
  type RawWatchEvent,
  type WatcherHandle,
} from './watch'

/** 手动推进的假时钟 + 假定时器，去抖窗口完全确定。 */
function makeClock() {
  let now = 1_000
  const timers: Array<{ cb: () => void; at: number; cancelled: boolean }> = []
  return {
    now: () => now,
    advance(ms: number) {
      now += ms
      for (const t of [...timers].sort((a, b) => a.at - b.at)) {
        if (!t.cancelled && t.at <= now) {
          t.cancelled = true
          t.cb()
        }
      }
    },
    schedule(cb: () => void, ms: number) {
      const t = { cb, at: now + ms, cancelled: false }
      timers.push(t)
      return () => {
        t.cancelled = true
      }
    },
    pendingCount: () => timers.filter((t) => !t.cancelled).length,
  }
}

describe('createSelfWriteGuard', () => {
  it('mark 后窗口内忽略、窗口外放行', () => {
    const clock = makeClock()
    const guard = createSelfWriteGuard({ now: clock.now, windowMs: 500 })

    guard.mark('/docs/a.md')
    expect(guard.shouldIgnore('/docs/a.md')).toBe(true)

    clock.advance(501)
    expect(guard.shouldIgnore('/docs/a.md')).toBe(false)
  })

  it('重复 mark 刷新窗口（autosave 周期写多次也一样）', () => {
    const clock = makeClock()
    const guard = createSelfWriteGuard({ now: clock.now, windowMs: 500 })

    guard.mark('/docs/a.md')
    clock.advance(400)
    guard.mark('/docs/a.md')
    clock.advance(400) // 距第一次 800ms，但距第二次 400ms
    expect(guard.shouldIgnore('/docs/a.md')).toBe(true)

    clock.advance(101)
    expect(guard.shouldIgnore('/docs/a.md')).toBe(false)
  })

  it('.tmp 临时文件恒忽略（writeTextAtomic 的中间产物，与窗口无关）', () => {
    const clock = makeClock()
    const guard = createSelfWriteGuard({ now: clock.now, windowMs: 500 })

    // 没登记过 mark，也一样忽略——tmp 是自己管线里的名字形态
    expect(guard.shouldIgnore('/docs/a.md.1234.abcd.tmp')).toBe(true)
    expect(guard.shouldIgnore('/docs/.tmp')).toBe(false) // 恰好叫 .tmp 的真文件不误伤
  })
})

describe('createEventDebouncer', () => {
  it('窗口内同一文件连续事件只 flush 一次', () => {
    const clock = makeClock()
    const flushed: string[] = []
    const debouncer = createEventDebouncer({
      delayMs: 200,
      flush: (path) => flushed.push(path),
      deps: { schedule: clock.schedule },
    })

    debouncer.push('/docs/a.md')
    clock.advance(100)
    debouncer.push('/docs/a.md')
    clock.advance(100) // 距首次 200ms，应已 flush
    debouncer.push('/docs/a.md') // flush 后的新一轮，重新排定

    expect(flushed).toEqual(['/docs/a.md'])
    clock.advance(200)
    expect(flushed).toEqual(['/docs/a.md', '/docs/a.md'])
  })

  it('不同文件各自排定、互不吞并', () => {
    const clock = makeClock()
    const flushed: string[] = []
    const debouncer = createEventDebouncer({
      delayMs: 200,
      flush: (path) => flushed.push(path),
      deps: { schedule: clock.schedule },
    })

    debouncer.push('/docs/a.md')
    clock.advance(50)
    debouncer.push('/docs/b.md')
    clock.advance(200)

    expect(flushed).toEqual(['/docs/a.md', '/docs/b.md'])
  })

  it('挂起中的同一文件不重复排定计时器', () => {
    const clock = makeClock()
    const debouncer = createEventDebouncer({
      delayMs: 200,
      flush: () => undefined,
      deps: { schedule: clock.schedule },
    })

    debouncer.push('/docs/a.md')
    debouncer.push('/docs/a.md')
    debouncer.push('/docs/a.md')

    expect(clock.pendingCount()).toBe(1)
  })
})

describe('createWorkspaceWatcher', () => {
  interface FakeWatcher {
    handle: WatcherHandle
    emit(raw: RawWatchEvent): void
    fail(error: unknown): void
    closeCount: number
  }

  /** 可编程的假 watchDir：按目录记录 emitter，close 计数可断言。 */
  function makeDeps() {
    const watchers = new Map<string, FakeWatcher>()
    const readText = vi.fn()
    const deps = {
      readText, // 故意放进 deps：断言监听路径全程零调用（OneDrive 钉）
      watchDir(dir: string, handlers: { onEvent(raw: RawWatchEvent): void; onError(error: unknown): void }): WatcherHandle {
        const w: FakeWatcher = {
          closeCount: 0,
          emit: (raw) => handlers.onEvent(raw),
          fail: (error) => handlers.onError(error),
          handle: {
            close: () => {
              w.closeCount += 1
            },
          },
        }
        watchers.set(dir, w)
        return w.handle
      },
    }
    return { deps, watchers, readText }
  }

  const clock = makeClock()
  const baseOptions = () => ({
    debounceMs: 200,
    selfWriteWindowMs: 500,
    // deps 不放这里：每个用例自带 fake.deps（mock 计数归属各自的 fake），
    // 放进来会被调用点整体覆盖，只会每次多造一个丢弃的 makeDeps()
  })

  it('change 事件归一为全路径并冒泡；监听全程零 readText（OneDrive 钉）', () => {
    const fake = makeDeps()
    const watcher = createWorkspaceWatcher(['/docs'], {
      ...baseOptions(),
      deps: { ...fake.deps, now: clock.now, schedule: clock.schedule },
    })
    const events: Array<{ path: string; kind: string }> = []
    watcher.onEvent((event) => events.push({ path: event.path, kind: event.kind }))

    fake.watchers.get('/docs')?.emit({ kind: 'change', filename: 'a.md' })
    clock.advance(200)

    expect(events).toEqual([{ path: '/docs/a.md', kind: 'change' }])
    expect(fake.readText).not.toHaveBeenCalled()
    watcher.close()
  })

  it('filename 为空退化为 kind unknown、path = 监听目录本身（Linux 极端情况）', () => {
    const fake = makeDeps()
    const watcher = createWorkspaceWatcher(['/docs'], {
      ...baseOptions(),
      deps: { ...fake.deps, now: clock.now, schedule: clock.schedule },
    })
    const events: Array<{ path: string; kind: string }> = []
    watcher.onEvent((event) => events.push({ path: event.path, kind: event.kind }))

    fake.watchers.get('/docs')?.emit({ kind: 'rename', filename: null })
    clock.advance(200)

    expect(events).toEqual([{ path: '/docs', kind: 'unknown' }])
    watcher.close()
  })

  it('自写窗口内的事件被吞：markSelfWrite 后同路径 change 不冒泡', () => {
    const fake = makeDeps()
    const watcher = createWorkspaceWatcher(['/docs'], {
      ...baseOptions(),
      deps: { ...fake.deps, now: clock.now, schedule: clock.schedule },
    })
    const events: unknown[] = []
    watcher.onEvent((event) => events.push(event))

    watcher.markSelfWrite('/docs/a.md')
    fake.watchers.get('/docs')?.emit({ kind: 'rename', filename: 'a.md' }) // 原子写是 rename 形态
    clock.advance(200)
    expect(events).toEqual([])

    clock.advance(301) // 过了 500ms 窗口
    fake.watchers.get('/docs')?.emit({ kind: 'change', filename: 'a.md' })
    clock.advance(200)
    expect(events).toEqual([{ path: '/docs/a.md', kind: 'change' }])
    watcher.close()
  })

  it('.tmp 事件恒吞：原子写的中间产物不冒泡', () => {
    const fake = makeDeps()
    const watcher = createWorkspaceWatcher(['/docs'], {
      ...baseOptions(),
      deps: { ...fake.deps, now: clock.now, schedule: clock.schedule },
    })
    const events: unknown[] = []
    watcher.onEvent((event) => events.push(event))

    fake.watchers.get('/docs')?.emit({ kind: 'rename', filename: 'a.md.1234.abcd.tmp' })
    clock.advance(200)

    expect(events).toEqual([])
    watcher.close()
  })

  it('注册失败走 onError、不抛、其余目录照常监听（降级口）', () => {
    const fake = makeDeps()
    const brokenDir = '/broken'
    const depsWithBroken = {
      ...fake.deps,
      now: clock.now,
      schedule: clock.schedule,
      watchDir(dir: string, handlers: { onEvent(raw: RawWatchEvent): void; onError(error: unknown): void }): WatcherHandle {
        if (dir === brokenDir) throw new Error('EPERM: 监听被拒')
        return fake.deps.watchDir(dir, handlers)
      },
    }
    const errors: unknown[] = []
    const events: unknown[] = []
    const watcher = createWorkspaceWatcher([brokenDir, '/docs'], {
      ...baseOptions(),
      deps: depsWithBroken,
    })
    watcher.onError((error) => errors.push(error))
    watcher.onEvent((event) => events.push(event))

    fake.watchers.get('/docs')?.emit({ kind: 'change', filename: 'a.md' })
    clock.advance(200)

    expect(errors).toHaveLength(1)
    expect(events).toEqual([{ path: '/docs/a.md', kind: 'change' }])
    watcher.close()
  })

  it('运行中 watcher 报错走 onError、不炸事件流', () => {
    const fake = makeDeps()
    const watcher = createWorkspaceWatcher(['/docs'], {
      ...baseOptions(),
      deps: { ...fake.deps, now: clock.now, schedule: clock.schedule },
    })
    const errors: unknown[] = []
    watcher.onError((error) => errors.push(error))

    fake.watchers.get('/docs')?.fail(new Error('EMFILE: too many watchers'))
    expect(errors).toHaveLength(1)
    watcher.close()
  })

  it('close() 释放全部句柄、幂等、close 后事件不再冒泡', () => {
    const fake = makeDeps()
    const watcher = createWorkspaceWatcher(['/a', '/b'], {
      ...baseOptions(),
      deps: { ...fake.deps, now: clock.now, schedule: clock.schedule },
    })
    const events: unknown[] = []
    watcher.onEvent((event) => events.push(event))

    watcher.close()
    watcher.close() // 幂等

    expect(fake.watchers.get('/a')?.closeCount).toBe(1)
    expect(fake.watchers.get('/b')?.closeCount).toBe(1)

    fake.watchers.get('/a')?.emit({ kind: 'change', filename: 'x.md' })
    clock.advance(500)
    expect(events).toEqual([])

    watcher.markSelfWrite('/a/x.md') // close 后调用安全（no-op）
  })
})

describe('collectWatchDirs', () => {
  it('root 一层 + 每个打开文件所在目录，去重', () => {
    // /ws/sub/c.md 的目录必须单独在面里：一层监听收不到子目录里文件的事件
    expect(
      collectWatchDirs('/ws', ['/ws/a.md', '/other/b.md', '/ws/sub/c.md']),
    ).toEqual(['/ws', '/other', '/ws/sub'])
  })

  it('同目录多文件只留一份；root 与文件目录重合只留一份', () => {
    expect(collectWatchDirs('/ws', ['/ws/a.md', '/ws/b.md'])).toEqual(['/ws'])
  })

  it('root 为 null 且无文件 → 空面（未保存标签不产生监听）', () => {
    expect(collectWatchDirs(null, [])).toEqual([])
  })
})

describe('createWatchSession', () => {
  function makeSessionDeps() {
    const clock = makeClock()
    const watchers = new Map<string, FakeWatcherLike>()
    let seq = 0
    const deps = {
      now: clock.now,
      schedule: clock.schedule,
      watchDir(dir: string, handlers: { onEvent(raw: RawWatchEvent): void; onError(error: unknown): void }): WatcherHandle {
        const id = ++seq
        const w: FakeWatcherLike = {
          closeCount: 0,
          emit: (raw) => handlers.onEvent(raw),
          handle: {
            close: () => {
              w.closeCount += 1
            },
          },
        }
        watchers.set(`${dir}#${id}`, w)
        return w.handle
      },
    }
    return { deps, watchers, clock }
  }

  interface FakeWatcherLike {
    handle: WatcherHandle
    emit(raw: RawWatchEvent): void
    closeCount: number
  }

  it('sync 后事件冒泡；换面时旧句柄全关（泄漏钉：close 次数）', () => {
    const fake = makeSessionDeps()
    const session = createWatchSession(fake.deps, { debounceMs: 200, selfWriteWindowMs: 500 })
    const events: Array<{ path: string; kind: string }> = []
    session.onEvent((event) => events.push({ path: event.path, kind: event.kind }))

    session.sync('/ws', ['/ws/a.md'])
    // /ws 一层与 /ws 目录（a.md 所在）是同一目录：只建了一个 watcher
    const firstKeys = [...fake.watchers.keys()]
    expect(firstKeys).toHaveLength(1)
    fake.watchers.get(firstKeys[0])?.emit({ kind: 'change', filename: 'a.md' })
    fake.clock.advance(200)
    expect(events).toEqual([{ path: '/ws/a.md', kind: 'change' }])

    // 换工作区：旧句柄关闭，新面生效
    session.sync('/ws2', [])
    expect(fake.watchers.get(firstKeys[0])?.closeCount).toBe(1)
    const secondKeys = [...fake.watchers.keys()].filter((k) => !firstKeys.includes(k))
    expect(secondKeys).toHaveLength(1)
    fake.watchers.get(secondKeys[0])?.emit({ kind: 'rename', filename: 'b.md' })
    fake.clock.advance(200)
    expect(events).toEqual([
      { path: '/ws/a.md', kind: 'change' },
      { path: '/ws2/b.md', kind: 'rename' },
    ])
    session.close()
  })

  it('sync 相同面 no-op：不重建句柄（标签频繁开关不至于反复拆监听）', () => {
    const fake = makeSessionDeps()
    const session = createWatchSession(fake.deps, { debounceMs: 200, selfWriteWindowMs: 500 })

    session.sync('/ws', ['/ws/a.md'])
    const keys = [...fake.watchers.keys()]
    session.sync('/ws', ['/ws/a.md', '/ws/b.md']) // 面没变（目录集合相同）

    expect([...fake.watchers.keys()]).toEqual(keys)
    session.close()
  })

  it('关标签后缩面：多余目录的句柄被释放', () => {
    const fake = makeSessionDeps()
    const session = createWatchSession(fake.deps, { debounceMs: 200, selfWriteWindowMs: 500 })

    session.sync('/ws', ['/ws/a.md', '/other/b.md'])
    const keys = [...fake.watchers.keys()]
    expect(keys).toHaveLength(2)

    session.sync('/ws', ['/ws/a.md']) // /other 的标签关了
    const otherHandle = fake.watchers.get(keys.find((k) => k.startsWith('/other')) ?? '')
    expect(otherHandle?.closeCount).toBe(1)
    session.close()
  })

  it('markSelfWrite 吞自写窗口；close 后事件不再冒泡、sync 失效', () => {
    const fake = makeSessionDeps()
    const session = createWatchSession(fake.deps, { debounceMs: 200, selfWriteWindowMs: 500 })
    const events: unknown[] = []
    session.onEvent((event) => events.push(event))

    session.sync('/ws', [])
    const key = [...fake.watchers.keys()][0]
    session.markSelfWrite('/ws/a.md')
    fake.watchers.get(key)?.emit({ kind: 'rename', filename: 'a.md' })
    fake.clock.advance(200)
    expect(events).toEqual([])

    session.close()
    session.sync('/ws2', []) // close 后 sync 失效，不再建新句柄
    expect(fake.watchers.size).toBe(1)
    fake.watchers.get(key)?.emit({ kind: 'change', filename: 'x.md' })
    fake.clock.advance(500)
    expect(events).toEqual([])
  })
})
