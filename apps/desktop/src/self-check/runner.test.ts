// @vitest-environment node
/**
 * M1-270 自检运行器：先红后绿的单测面（判据数值与文案逐条钉住）。
 *
 * 时间与帧全部走虚拟时钟（下面 `createHarness`）——真 rAF 在 CI 高负载下抖一下就把
 * 「长帧 1 次不红／2 次红」测成随机，判据面必须确定性。
 *
 * 三条不是断言而是纪律：本文件不碰 `EditorView`、不造按键事件、不写文档——运行器
 * 只经 `SelfCheckTarget` 拿读数，测它就只给替身。
 */
import { describe, expect, it, vi } from 'vitest'

import {
  HB_FREEZE_MS,
  HB_LONG_FRAME_MS,
  HB_WINDOW_MS,
  formatSelfCheckLine,
  RAF_HOLD_SOURCE_MS,
  RAF_TAIL_MS,
  RECV_WINDOW_MS,
} from './format'
import { runSelfCheck } from './runner'
import type { EditorSelfCheckProbe, SelfCheckRuntime, SelfCheckTarget } from './types'

const FRAME_MS = 16

interface Scheduled {
  readonly due: number
  readonly fire: () => void
}

interface Harness {
  readonly runtime: SelfCheckRuntime
  /** 推进虚拟时钟直到 promise 落定；没事件了直接判失败（防止跑不完的测试挂死）。 */
  drive<T>(promise: Promise<T>): Promise<T>
  /** 改帧间隔（模拟长帧／卡死窗）。 */
  setFrameDelay(delay: number | (() => number)): void
  setVisible(visible: boolean): void
  /** 当前还挂着的帧回调数（跑完应回到 0）。 */
  pendingFrames(): number
  /** 当前还挂着的计时器数。 */
  pendingTimers(): number
  now(): number
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 12; index += 1) await Promise.resolve()
}

function createHarness(options: { visible?: boolean; frameDelay?: number } = {}): Harness {
  let time = 0
  let visible = options.visible ?? true
  let frameDelay: () => number = () => options.frameDelay ?? FRAME_MS
  let frameSeq = 0
  let timerSeq = 0
  const frames = new Map<number, { due: number; cb: (at: number) => void }>()
  const timers = new Map<number, { due: number; cb: () => void }>()

  const runtime: SelfCheckRuntime = {
    now: () => time,
    raf: (callback) => {
      frameSeq += 1
      const id = frameSeq
      frames.set(id, { due: time + frameDelay(), cb: callback })
      return id
    },
    cancelRaf: (id) => {
      frames.delete(id)
    },
    setTimeout: (callback, ms) => {
      timerSeq += 1
      const id = timerSeq
      timers.set(id, { due: time + ms, cb: callback })
      return id
    },
    clearTimeout: (id) => {
      timers.delete(id)
    },
    isVisible: () => visible,
  }

  const earliest = (): Scheduled | null => {
    let best: { due: number; fire: () => void } | null = null
    for (const [id, entry] of frames) {
      if (best === null || entry.due < best.due) {
        best = {
          due: entry.due,
          fire: () => {
            frames.delete(id)
            entry.cb(entry.due)
          },
          // 同刻多事件的稳定序：帧先于计时器（浏览器里 rAF 也先于到期 timer 批）。
        }
      }
    }
    for (const [id, entry] of timers) {
      if (best === null || entry.due < best.due) {
        best = {
          due: entry.due,
          fire: () => {
            timers.delete(id)
            entry.cb()
          },
        }
      }
    }
    return best
  }

  return {
    runtime,
    setFrameDelay: (delay) => {
      frameDelay = typeof delay === 'function' ? delay : () => delay
    },
    setVisible: (next) => {
      visible = next
    },
    pendingFrames: () => frames.size,
    pendingTimers: () => timers.size,
    now: () => time,
    async drive<T>(promise: Promise<T>): Promise<T> {
      let settled = false
      let value: T | undefined
      let failure: unknown
      void promise.then(
        (result) => {
          settled = true
          value = result
        },
        (error: unknown) => {
          settled = true
          failure = error
        },
      )
      await flushMicrotasks()
      for (let guard = 0; guard < 200_000 && !settled; guard += 1) {
        const next = earliest()
        if (next === null) {
          await flushMicrotasks()
          if (settled) break
          throw new Error('自检没有跑完，且已无到期事件（测试替身问题，不是产品问题）')
        }
        time = Math.max(time, next.due)
        next.fire()
        await flushMicrotasks()
      }
      if (!settled) throw new Error('自检未在步数上限内结束')
      if (failure !== undefined) throw failure
      return value as T
    },
  }
}

interface FakeProbeState {
  inputEvents: number
  insertedChars: number
  transactions: number
  sawDeletion: boolean
  /** 观测窗结束时的文档长度；起始长度固定 0，净字＝它。 */
  docLength: number
}

function fakeProbe(state: Partial<FakeProbeState> = {}): EditorSelfCheckProbe {
  const initial: FakeProbeState = {
    inputEvents: 0,
    insertedChars: 0,
    transactions: 0,
    sawDeletion: false,
    docLength: 0,
    ...state,
  }
  let stopped = false
  // 起始长度固定 0；净字＝观测窗结束时的长度（腿 B 对账用）。
  let reads = 0
  return {
    inputEvents: () => initial.inputEvents,
    insertedChars: () => initial.insertedChars,
    transactions: () => initial.transactions,
    sawDeletion: () => initial.sawDeletion,
    docLength: () => {
      reads += 1
      return reads === 1 ? 0 : initial.docLength
    },
    get stopped() {
      return stopped
    },
    stop: () => {
      stopped = true
    },
  }
}

interface FakeTarget extends SelfCheckTarget {
  readonly toggles: number
  readonly probeCalls: number
}

function fakeTarget(
  options: {
    probe?: EditorSelfCheckProbe | null
    hybrid?: () => boolean
  } = {},
): FakeTarget {
  let hybrid = true
  let toggles = 0
  let probeCalls = 0
  return {
    get toggles() {
      return toggles
    },
    get probeCalls() {
      return probeCalls
    },
    toggleMode: () => {
      hybrid = !hybrid
      toggles += 1
    },
    isHybrid: options.hybrid ?? (() => hybrid),
    beginProbe: () => {
      probeCalls += 1
      return options.probe === undefined ? fakeProbe() : options.probe
    },
  }
}

const VERSION = '1.6.0'

describe('M1-270 自检 · hb 主线程心跳', () => {
  it('整窗 16ms 帧流 → 绿，读数含帧数/最长/长帧', async () => {
    const harness = createHarness()
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe: null }), { runtime: harness.runtime, version: VERSION }),
    )
    const hb = report.items[0]!
    expect(hb.name).toBe('hb')
    expect(hb.status).toBe('green')
    expect(hb.failure).toBeNull()
    const expectedFrames = Math.floor(HB_WINDOW_MS / FRAME_MS)
    expect(hb.reading).toBe(`帧${expectedFrames}/最长16ms/长帧0`)
  })

  it('长帧 1 次（>250ms）不判红——偶发 GC 吸收口径', async () => {
    const harness = createHarness()
    let fired = 0
    harness.setFrameDelay(() => {
      fired += 1
      return fired === 40 ? HB_LONG_FRAME_MS + 50 : FRAME_MS
    })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe: null }), { runtime: harness.runtime, version: VERSION }),
    )
    const hb = report.items[0]!
    expect(hb.status).toBe('green')
    expect(hb.reading).toContain('长帧1')
  })

  it('长帧 2 次即红，描述照模板一句', async () => {
    const harness = createHarness()
    let fired = 0
    harness.setFrameDelay(() => {
      fired += 1
      return fired === 30 || fired === 60 ? HB_LONG_FRAME_MS + 50 : FRAME_MS
    })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe: null }), { runtime: harness.runtime, version: VERSION }),
    )
    const hb = report.items[0]!
    expect(hb.status).toBe('red')
    expect(hb.reading).toContain('长帧2')
    expect(hb.failure).toBe(
      `hb:观测窗2秒内出现2次超过250ms的长帧（最长${HB_LONG_FRAME_MS + 50}ms），主线程疑似被阻塞`,
    )
  })

  it('单帧 ≥1000ms 即红（可感知卡死线，压过长帧计数）', async () => {
    const harness = createHarness()
    let fired = 0
    harness.setFrameDelay(() => {
      fired += 1
      return fired === 30 ? HB_FREEZE_MS + 200 : FRAME_MS
    })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe: null }), { runtime: harness.runtime, version: VERSION }),
    )
    const hb = report.items[0]!
    expect(hb.status).toBe('red')
    expect(hb.failure).toBe(`hb:观测窗内单帧达到${HB_FREEZE_MS + 200}ms，主线程疑似被阻塞`)
  })

  it('窗口不在前台 → 灰（后台节流是环境假红，不出红）', async () => {
    const harness = createHarness({ visible: false })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe: null }), { runtime: harness.runtime, version: VERSION }),
    )
    const hb = report.items[0]!
    expect(hb.status).toBe('grey')
    expect(hb.failure).toBeNull()
    expect(hb.reading).toBe('帧0/最长0ms/长帧0')
  })
})

describe('M1-270 自检 · raf-alive 切换往返', () => {
  it('往返 800ms、帧流连续 → 绿，读数含往返时长', async () => {
    const harness = createHarness()
    const target = fakeTarget({ probe: null })
    const report = await harness.drive(
      runSelfCheck(target, { runtime: harness.runtime, version: VERSION }),
    )
    const raf = report.items[1]!
    expect(raf.status).toBe('green')
    expect(raf.reading).toBe(`往返${RAF_HOLD_SOURCE_MS + RAF_TAIL_MS}ms/最长16ms/松弛0`)
    expect(target.toggles).toBe(2)
  })

  it('单帧 >250ms → 红（切换中静止），描述含间隙数', async () => {
    const harness = createHarness()
    let fired = 0
    // hb 先跑 2000ms：帧 40 起落在 raf 窗内（hb 约 125 帧后进入 raf 腿）。
    harness.setFrameDelay(() => {
      fired += 1
      return fired === 140 ? 300 : FRAME_MS
    })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe: null }), { runtime: harness.runtime, version: VERSION }),
    )
    const raf = report.items[1]!
    expect(raf.status).toBe('red')
    expect(raf.failure).toContain('raf:切换往返中帧流出现1个超过100ms的间隙（最长300ms）')
  })

  it('三个 120ms 顿挫帧 → 红（≥3 次口径）', async () => {
    const harness = createHarness()
    let fired = 0
    const stalled = new Set([140, 145, 150])
    harness.setFrameDelay(() => {
      fired += 1
      return stalled.has(fired) ? 120 : FRAME_MS
    })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe: null }), { runtime: harness.runtime, version: VERSION }),
    )
    const raf = report.items[1]!
    expect(raf.status).toBe('red')
    expect(raf.failure).toContain('3个超过100ms的间隙')
  })

  it('松弛帧 >2 个但无一帧超 100ms → 按判绿反面判红（规格缝隙，已申报）', async () => {
    const harness = createHarness()
    let fired = 0
    const loose = new Set([140, 145, 150])
    harness.setFrameDelay(() => {
      fired += 1
      return loose.has(fired) ? 50 : FRAME_MS
    })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe: null }), { runtime: harness.runtime, version: VERSION }),
    )
    const raf = report.items[1]!
    expect(raf.status).toBe('red')
    expect(raf.failure).toBe('raf:切换往返中帧流出现3个超过33ms的间隙（最长50ms），切换疑似卡顿')
  })

  it('窗内完全无帧 → 红（静止），描述给静止时长', async () => {
    const harness = createHarness({ frameDelay: 100_000 })
    // hb 腿先要取样：让 hb 也走「1 帧」路径会拖长，这里直接把 hb 判灰（不可见）
    harness.setVisible(false)
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe: null }), { runtime: harness.runtime, version: VERSION }),
    )
    const raf = report.items[1]!
    expect(raf.status).toBe('red')
    expect(raf.failure).toBe(
      `raf:切换往返中帧流完全中断（静止${RAF_HOLD_SOURCE_MS + RAF_TAIL_MS}ms），切换疑似卡死`,
    )
  })

  it('往返结束未回到混合模式 → 自恢复并判红', async () => {
    const harness = createHarness()
    const target = fakeTarget({ probe: null, hybrid: () => false })
    const report = await harness.drive(
      runSelfCheck(target, { runtime: harness.runtime, version: VERSION }),
    )
    const raf = report.items[1]!
    expect(raf.status).toBe('red')
    expect(raf.failure).toBe('raf:切换往返结束后未回到混合模式，已自动恢复并判红')
    expect(target.toggles).toBe(3)
  })
})

describe('M1-270 自检 · recv 输入接收对账', () => {
  it('输入事件＝事务、净字＝插入字符 → 绿', async () => {
    const harness = createHarness()
    const probe = fakeProbe({
      inputEvents: 5,
      transactions: 5,
      insertedChars: 5,
      docLength: 5,
    })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe }), { runtime: harness.runtime, version: VERSION }),
    )
    const recv = report.items[2]!
    expect(recv.status).toBe('green')
    expect(recv.reading).toBe('输入事件5/事务5/净字+5')
    expect(recv.failure).toBeNull()
    expect(probe.stopped).toBe(true)
  })

  it('输入事件 5 个但只进 3 个事务 → 红（按键只落中间层）', async () => {
    const harness = createHarness()
    const probe = fakeProbe({ inputEvents: 5, transactions: 3, insertedChars: 5, docLength: 3 })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe }), { runtime: harness.runtime, version: VERSION }),
    )
    const recv = report.items[2]!
    expect(recv.status).toBe('red')
    expect(recv.failure).toBe('recv:输入事件5个、文档事务3个，差2个——按键疑似只落中间层未进文档')
  })

  it('无删除操作但净字少于插入字符 → 红（吞字）', async () => {
    const harness = createHarness()
    const probe = fakeProbe({ inputEvents: 5, transactions: 5, insertedChars: 8, docLength: 5 })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe }), { runtime: harness.runtime, version: VERSION }),
    )
    const recv = report.items[2]!
    expect(recv.status).toBe('red')
    expect(recv.failure).toBe('recv:无删除操作下净字数5不等于插入字符数8，文档疑似吞字')
  })

  it('剥除操作出现时腿 B 跳过，只对账腿 A', async () => {
    const harness = createHarness()
    const probe = fakeProbe({
      inputEvents: 5,
      transactions: 5,
      insertedChars: 9,
      docLength: 4,
      sawDeletion: true,
    })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe }), { runtime: harness.runtime, version: VERSION }),
    )
    const recv = report.items[2]!
    expect(recv.status).toBe('green')
    expect(recv.reading).toBe('输入事件5/事务5/净字+4')
  })

  it('窗内 0 个输入事件 → 灰（未取样，不出红）', async () => {
    const harness = createHarness()
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe: fakeProbe() }), {
        runtime: harness.runtime,
        version: VERSION,
      }),
    )
    const recv = report.items[2]!
    expect(recv.status).toBe('grey')
    expect(recv.failure).toBeNull()
    expect(recv.reading).toBe('输入事件0/事务0/净字±0')
    // 观测窗上限就是 10s（窗口内没打字也不许提前收）
    expect(harness.now()).toBeGreaterThanOrEqual(RECV_WINDOW_MS)
  })

  it('编辑器未挂载（beginProbe 返回 null）→ 灰', async () => {
    const harness = createHarness()
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe: null }), { runtime: harness.runtime, version: VERSION }),
    )
    const recv = report.items[2]!
    expect(recv.status).toBe('grey')
  })
})

describe('M1-270 自检 · 输出行与残留', () => {
  it('全绿 → fail=无，三个字段顺序固定', async () => {
    const harness = createHarness()
    const probe = fakeProbe({ inputEvents: 5, transactions: 5, insertedChars: 3, docLength: 3 })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe }), { runtime: harness.runtime, version: VERSION }),
    )
    expect(report.line).toBe(
      '扉页自检 1.6.0 hb=绿(帧125/最长16ms/长帧0) raf=绿(往返800ms/最长16ms/松弛0) recv=绿(输入事件5/事务5/净字+3) fail=无',
    )
  })

  it('判红项描述按 `;` 连接进 fail=，灰项不写描述', async () => {
    const harness = createHarness({ visible: false })
    const probe = fakeProbe({ inputEvents: 5, transactions: 3, insertedChars: 5, docLength: 3 })
    const report = await harness.drive(
      runSelfCheck(fakeTarget({ probe }), { runtime: harness.runtime, version: VERSION }),
    )
    expect(report.line).toContain('hb=灰(')
    expect(report.line).toContain('recv=红(输入事件5/事务3/净字+3)')
    expect(report.line).toContain('fail=recv:输入事件5个、文档事务3个，差2个——按键疑似只落中间层未进文档')
  })

  it('跑完零残留：帧回调与计时器都归零', async () => {
    const harness = createHarness()
    const probe = fakeProbe({ inputEvents: 5, transactions: 5, insertedChars: 2, docLength: 2 })
    await harness.drive(
      runSelfCheck(fakeTarget({ probe }), { runtime: harness.runtime, version: VERSION }),
    )
    expect(harness.pendingFrames()).toBe(0)
    expect(harness.pendingTimers()).toBe(0)
  })

  it('中止探针：isAborted 为真即时收窗，仍返回报告', async () => {
    const harness = createHarness()
    let aborted = false
    const promise = runSelfCheck(fakeTarget({ probe: fakeProbe() }), {
      runtime: harness.runtime,
      version: VERSION,
      isAborted: () => aborted,
    })
    const report = await (async () => {
      const running = promise
      // 推进到 recv 窗口内再中止
      await harness.drive(
        (async () => {
          aborted = true
          return running
        })(),
      )
      return running
    })()
    expect(report.items).toHaveLength(3)
    expect(harness.pendingFrames()).toBe(0)
  })

  it('formatSelfCheckLine 对等待态按灰兜底（面板未跑时的空行）', () => {
    const line = formatSelfCheckLine('1.6.0', [
      { name: 'hb', status: 'waiting', reading: '', failure: null },
      { name: 'raf', status: 'waiting', reading: '', failure: null },
      { name: 'recv', status: 'waiting', reading: '', failure: null },
    ])
    expect(line).toBe('扉页自检 1.6.0 hb=灰() raf=灰() recv=灰() fail=无')
  })
})

describe('M1-270 自检 · 观测腿隔离', () => {
  it('整轮只经 target 三接口：probe 挂 1 次、模式往返 2 次，无其它输入面', async () => {
    // §5.3「不合成输入」的源码面由 SelfCheckPanel 的静态扫描兜；这里补行为侧：
    // 运行器全程只调 beginProbe / toggleMode / isHybrid，没有键盘事件面可用。
    const harness = createHarness()
    const probe = fakeProbe({ inputEvents: 5, transactions: 5, insertedChars: 2, docLength: 2 })
    const target = fakeTarget({ probe })
    const toggleSpy = vi.spyOn(target, 'toggleMode')
    const hybridSpy = vi.spyOn(target, 'isHybrid')
    const probeSpy = vi.spyOn(target, 'beginProbe')
    await harness.drive(
      runSelfCheck(target, { runtime: harness.runtime, version: VERSION }),
    )
    expect(probeSpy).toHaveBeenCalledTimes(1)
    expect(toggleSpy).toHaveBeenCalledTimes(2)
    expect(hybridSpy).toHaveBeenCalledTimes(1)
    expect(probe.stopped).toBe(true)
  })
})
