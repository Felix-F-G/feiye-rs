// @vitest-environment jsdom
/**
 * M1-270 自检面板：spec §5 四条机检 + §1 入口腿。
 *
 * 装置要点：真 `<MarkdownEditor>` ＋真 `<SelfCheckPanel>`，时间面用 vitest 假时钟
 * （`requestAnimationFrame`／`setTimeout`／`performance` 一起假）——真时钟跑一轮要
 * 13 秒，且高负载下帧间隔抖一下就把「绿/红」变成随机；假时钟里帧间隔确定是 16ms，
 * 判据面才可复现。假时钟只在组件级 describe 里开，入口腿用真时钟（App 里别的
 * 计时器不能一起假）。
 *
 * §5.3 的「不合成输入」在这里是**源码静态扫描**（模块内不出现合成输入类 API 字面）
 * 加**行为面**（运行中派发 beforeinput 不被拦截、文档照常可改）。
 */
import type { EditorView } from '@codemirror/view'
import { act, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from '../App'
import {
  activeSelfCheckProbes,
  MarkdownEditor,
  readSelfCheckProbeCounters,
  type MarkdownEditorHandle,
} from '../editor/MarkdownEditor'
import { SelfCheckPanel } from './SelfCheckPanel'
import { readHostBridge } from '../services/electron-file-service'
import type { HostApi } from '../shared/api'
import type { MdStudioTestBridge } from '../testing/test-bridge'

// jsdom 无布局：CM6 measure 走 `Range.getClientRects`（同 ctrl-slash 那份头注）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

vi.mock('../services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

const DOC = '第一段\n\n第二段\n'

type WindowWithBridge = Window & { __mdstudioTest?: MdStudioTestBridge }

let root: Root | null = null
let container: HTMLDivElement | null = null

function testid(id: string): HTMLElement | null {
  return container?.querySelector<HTMLElement>(`[data-testid="${id}"]`) ?? null
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 24; tick += 1) await Promise.resolve()
  })
}

/** 推进假时钟（组件级用）。 */
async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/**
 * 假时钟下把一轮自检推到底：判据是「运行中」这个**面板状态**（按钮 disabled），
 * 不是观测腿条数——hb／raf 两腿根本不用观测腿，拿它当条件会一秒都不推进。
 */
async function runToEnd(): Promise<void> {
  for (let step = 0; step < 500 && runButton().disabled; step += 1) await advance(100)
  if (runButton().disabled) throw new Error('自检没在虚时上限内跑完')
  await advance(100)
}

function viewOf(handle: MarkdownEditorHandle): EditorView {
  const view = handle.getView()
  if (!view) throw new Error('编辑器 view 未就绪')
  return view
}

function runButton(): HTMLButtonElement {
  const found = testid('self-check-run')
  if (!found) throw new Error('运行按钮不在场')
  return found as HTMLButtonElement
}

async function clickRun(): Promise<void> {
  await act(async () => {
    runButton().dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  await flush()
}

/**
 * 组件级装置：真编辑器＋真面板，模式真往返（Ctrl+/ 同一处理器的替身）。
 *
 * `isHybrid` 读 ref 而不是 state：真 App 用 `sourceModeRef`，切换处理器跑完真值已翻；
 * state 在 React 提交后才变，用 state 会在往返净零校验上读出过期值（那是装置问题）。
 */
function Harness(props: {
  readonly onText?: (text: string) => void
  readonly viewRef: { current: MarkdownEditorHandle | null }
}): React.JSX.Element {
  const [text, setText] = useState(DOC)
  const [mode, setMode] = useState<'hybrid' | 'source'>('hybrid')
  const modeRef = useRef<'hybrid' | 'source'>('hybrid')
  return (
    <>
      <MarkdownEditor
        ref={(handle) => {
          props.viewRef.current = handle
        }}
        docKey="self-check"
        value={text}
        onChange={(next) => {
          setText(next)
          props.onText?.(next)
        }}
        mode={mode}
        theme="light"
      />
      <SelfCheckPanel
        getHandle={() => props.viewRef.current}
        toggleMode={() => {
          const next = modeRef.current === 'hybrid' ? 'source' : 'hybrid'
          modeRef.current = next
          setMode(next)
        }}
        isHybrid={() => modeRef.current === 'hybrid'}
        copyText={async () => undefined}
        resolveVersion={async () => '1.6.0'}
      />
      <pre data-testid="doc-text">{text}</pre>
    </>
  )
}

async function mountHarness(options: { onText?: (text: string) => void } = {}): Promise<{
  readonly handle: () => MarkdownEditorHandle
}> {
  const viewRef: { current: MarkdownEditorHandle | null } = { current: null }
  await act(async () => {
    root?.render(<Harness viewRef={viewRef} onText={options.onText} />)
  })
  await flush()
  const handle = (): MarkdownEditorHandle => {
    if (!viewRef.current) throw new Error('编辑器未挂载')
    return viewRef.current
  }
  return { handle }
}

beforeEach(() => {
  window.history.replaceState(null, '', '/?e2e=1')
  vi.mocked(readHostBridge).mockReturnValue({
    describe: vi.fn(async () => ({ name: '扉页', version: '1.6.0', electron: '45.0.0', chrome: '0' })),
    journal: {
      read: vi.fn(() => Promise.resolve([])),
      write: vi.fn(() => Promise.resolve()),
      clear: vi.fn(() => Promise.resolve()),
      flush: vi.fn((): void => undefined),
    },
  } as unknown as HostApi)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  const current = root
  root = null
  if (current) {
    await act(async () => {
      current.unmount()
    })
  }
  container?.remove()
  container = null
  delete (window as WindowWithBridge).__mdstudioTest
  localStorage.clear()
  window.history.replaceState(null, '/')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('M1-270 自检面板 · §5.1 不点不跑', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
    })
  })

  it('未点运行：三条观测腿挂载点为 0、无在跑自检、结果区空', async () => {
    await mountHarness()
    await advance(200)
    expect(readSelfCheckProbeCounters()).toEqual({
      active: 0,
      inputListeners: 0,
      keydownListeners: 0,
      updateListeners: 0,
    })
    expect(testid('self-check-output')?.textContent).toBe('')
    for (const name of ['hb', 'raf', 'recv']) {
      expect(testid(`self-check-${name}`)?.dataset.status).toBe('waiting')
      expect(testid(`self-check-${name}`)?.textContent).toContain('等待')
    }
  })

  it('点下去：三条挂载点各 1；跑完回 0（无监听、无 updateListener 残留）', async () => {
    await mountHarness()
    await advance(200)
    await clickRun()
    // 观测腿只属于 recv 腿（hb／raf 用 rAF 与计时器）：hb 2s＋raf 0.8s 之后才挂。
    await advance(3000)
    expect(readSelfCheckProbeCounters()).toEqual({
      active: 1,
      inputListeners: 1,
      keydownListeners: 1,
      updateListeners: 1,
    })
    await runToEnd()
    await flush()
    expect(readSelfCheckProbeCounters()).toEqual({
      active: 0,
      inputListeners: 0,
      keydownListeners: 0,
      updateListeners: 0,
    })
    expect(activeSelfCheckProbes()).toBe(0)
    expect(runButton().disabled).toBe(false)
  })
})

describe('M1-270 自检面板 · §5.2 跑完零残留、连跑独立', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
    })
  })

  it('跑完计时器/帧回到点上基线，连跑两次读数一致', async () => {
    await mountHarness()
    await advance(200)
    const baselineTimers = vi.getTimerCount()
    await clickRun()
    expect(vi.getTimerCount()).toBeGreaterThan(baselineTimers)
    await runToEnd()
    // 跑完再放两拍：CM6 的 measure rAF 会在模式往返后补一拍，属编辑器自身的收尾。
    await advance(200)
    await flush()
    expect(vi.getTimerCount()).toBe(baselineTimers)
    const first = testid('self-check-output')?.textContent ?? ''
    // 帧数按相位差 ±1（首帧落在 16ms 网格的第几拍，取决于点击相对假时钟的相位）。
    expect(first).toMatch(
      /^扉页自检 1\.6\.0 hb=绿\(帧12[0-9]\/最长16ms\/长帧0\) raf=绿\(往返800ms\/最长16ms\/松弛0\) recv=灰\(输入事件0\/事务0\/净字±0\) fail=无$/,
    )

    await clickRun()
    await runToEnd()
    await flush()
    expect(readSelfCheckProbeCounters()).toEqual({
      active: 0,
      inputListeners: 0,
      keydownListeners: 0,
      updateListeners: 0,
    })
    expect(testid('self-check-output')?.textContent).toBe(first)
  })

  it('复制读数走既有通道，按钮回显「已复制」', async () => {
    await mountHarness()
    await advance(200)
    await clickRun()
    await runToEnd()
    await flush()
    const copy = testid('self-check-copy')
    expect(copy?.textContent).toBe('复制读数')
    await act(async () => {
      copy?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(testid('self-check-copy')?.textContent).toBe('已复制')
  })
})

describe('M1-270 自检面板 · §5.3 不写文档、不合成输入', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
    })
  })

  it('一轮跑完：文档逐字节与选区不变', async () => {
    const mounted = await mountHarness()
    await advance(200)
    const view = viewOf(mounted.handle())
    const before = view.state.doc.toString()
    const beforeSelection = view.state.selection.main.head
    await clickRun()
    await runToEnd()
    await flush()
    expect(view.state.doc.toString()).toBe(before)
    expect(view.state.selection.main.head).toBe(beforeSelection)
  })

  it('源码静态扫描：self-check 模块内无合成输入／写文档字样', () => {
    // 用 `?raw` 取源码文本，不碰 `node:fs`——渲染层不许引 Node 内置（`pnpm boundaries`
    // 的 `no-node-builtins-outside-host` 就在管这条），而这条腿要的只是「模块里没写这些
    // 字」，没必要为它破边界。
    const sources = import.meta.glob('./*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })
    const modules = Object.entries(sources as Record<string, string>)
      .filter(([file]) => !file.includes('.test.'))
      .sort(([a], [b]) => a.localeCompare(b))
    expect(modules.length).toBeGreaterThanOrEqual(4)
    const forbidden: Array<[string, RegExp]> = [
      ['sendInputEvent', /sendInputEvent/],
      ['insertText', /insertText/],
      ['changes 事务字段', /changes\s*:/],
      ['execCommand', /execCommand/],
    ]
    for (const [file, source] of modules) {
      for (const [label, pattern] of forbidden) {
        expect({ file, label, hit: pattern.test(source) }).toEqual({ file, label, hit: false })
      }
    }
  })
})

describe('M1-270 自检面板 · §5.4 不抢焦点、运行中编辑照常', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
    })
  })

  it('运行中不夺焦点，输入事件不被拦截，文档照常改并回推上层', async () => {
    const seen: string[] = []
    const mounted = await mountHarness({ onText: (text) => seen.push(text) })
    await advance(200)
    const view = viewOf(mounted.handle())
    const focusBefore = document.activeElement
    await clickRun()
    await advance(100)
    expect(document.activeElement).toBe(focusBefore)
    expect(document.activeElement).not.toBe(view.contentDOM)

    // 真实输入路径的第一跳：beforeinput 到 contentDOM 不许被 preventDefault／拦冒泡。
    let reachedDocument = 0
    const onDocument = (): void => {
      reachedDocument += 1
    }
    document.addEventListener('beforeinput', onDocument)
    const beforeInput = new Event('beforeinput', { bubbles: true, cancelable: true })
    await act(async () => {
      view.contentDOM.dispatchEvent(beforeInput)
    })
    document.removeEventListener('beforeinput', onDocument)
    expect(beforeInput.defaultPrevented).toBe(false)
    expect(reachedDocument).toBe(1)

    // 真事务路径（打字落文档的那一段）：照常进 updateListener 与 onChange。
    await act(async () => {
      view.dispatch({ changes: { from: 0, insert: 'X' }, selection: { anchor: 1 } })
    })
    await flush()
    expect(view.state.doc.toString().startsWith('X')).toBe(true)
    expect(seen.at(-1)?.startsWith('X')).toBe(true)
    expect(testid('doc-text')?.textContent?.startsWith('X')).toBe(true)
  })
})

describe('M1-270 自检面板 · §1 入口腿（App 级）', () => {
  it('设置面板第 6 组就是自检组：在版本行之前，四件齐全、文案照 spec', async () => {
    await act(async () => {
      root?.render(<App />)
    })
    await flush()
    const openSettings = testid('open-settings')
    expect(openSettings).not.toBeNull()
    await act(async () => {
      openSettings?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()

    const panel = testid('settings-panel')
    expect(panel).not.toBeNull()
    const groups = [...(panel?.querySelectorAll<HTMLElement>('.settings__group') ?? [])]
    // ①主题 ②护眼 ③外观 ④编辑器 ⑤恢复默认 ⑥自检（R7-6 2.1.0 追加护眼模式组）
    expect(groups).toHaveLength(7)
    // 自检组仍是倒数第二组（版本行前）；按内容找而不是硬编码索引。
    const selfCheckGroup = groups.find((g) => g.contains(testid('self-check-run')))!
    expect(selfCheckGroup.contains(testid('self-check-run'))).toBe(true)
    expect(selfCheckGroup.contains(testid('self-check-result'))).toBe(true)
    // 版本行紧跟其后（同一父节点、下一兄弟）
    expect(selfCheckGroup.nextElementSibling).toBe(testid('app-version'))

    expect(testid('self-check-run')?.textContent).toBe('运行自检')
    expect(selfCheckGroup.textContent).toContain('只读检查，不改文档；输入检查需要你在正文里打几个字')
    for (const name of ['hb', 'raf', 'recv']) {
      expect(testid(`self-check-${name}`)?.dataset.status).toBe('waiting')
    }
    expect(testid('self-check-copy')).toBeNull()
  })
})
