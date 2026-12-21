// @vitest-environment jsdom
/**
 * M1-108 产品接线回归：**新建 state 的那趟 switchTo 不再冷建第二份 preview 扩展**。
 *
 * 背景（M1-103 归因）：B 腿 `tabSwitchReconfigure` 161.6ms，是已计阶段里最大的一段。
 * 根因是新建标签腿白重建——`extensionsOf` 刚按当前 options 装过一份冷实例（parse 与
 * blockCache 一起建好），`switchTo` 返回后又换一个新实例，前一份直接丢掉。缓存命中
 * 腿不能省：旧 state 带着建它那一刻的 options。
 *
 * 观测面：M1-103 的 `tabSwitchReconfigure` 段计数（该段在 `MarkdownEditor` 里只包
 * `compartmentOf(key).reconfigure(...)` 一处，count 即「这一帧重配了几次」）。这里只
 * 借它当计数器，断言的行为面是「重配发生/不发生」。判定逻辑的单测在
 * `preview-reconfigure.test.ts`（三条口径各一例，含「新建腿 options 变也调」那条——
 * 它在集成层构造不出来：同一同步块内 propsRef 不会变，只能函数级锁）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Compartment, StateEffect } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  enableBuildPhaseStats,
  getBuildPhaseStats,
  resetBuildPhaseStats,
  setPreviewTheme,
  type SetPreviewThemePayload,
} from '@md-studio/editor-core'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

/**
 * ⑥ 的效果观测面（Chief 2026-11-20 令）：只数「派发了几次」分不清「派发的是新的还是旧的」。
 * 这里把 `createPreviewExtension` 包一层，记下**每次**建扩展时传进去的 options——
 * 只记录不改变返回值，产品行为零改动。⑥ 那一帧没有 state 重建，因此这一帧里
 * `createPreviewExtension` 的入参就是 `reconfigure(...)` 收到的那个扩展的 base 路径。
 */
const previewOptionsLog = vi.hoisted(() => [] as Array<{ docPath: string | null }>)

vi.mock('@md-studio/editor-core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@md-studio/editor-core')>()
  return {
    ...actual,
    createPreviewExtension: (options: Parameters<typeof actual.createPreviewExtension>[0]) => {
      previewOptionsLog.push({ docPath: options.docPath ?? null })
      return actual.createPreviewExtension(options)
    },
  }
})

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（同 focus-mode 测试）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = '# 标题\n\n第一段。\n'

/** 当前观测窗里 `tabSwitchReconfigure` 记了几次。 */
function reconfigureCount(): number {
  return getBuildPhaseStats()?.phases.tabSwitchReconfigure.count ?? 0
}

/**
 * M1-125：从 `view.dispatch` 的事务 spec 里拣出 `setPreviewTheme` 的载荷。
 *
 * 只认 `effect.is(setPreviewTheme)`——`Compartment.reconfigure` 也走 `effects`，但它是
 * 另一种 effect，两者不会互相当成对方。载荷按派发顺序返回，用于断言「派发的是新主题」。
 */
function previewThemePayloads(spy: MockInstance<EditorView['dispatch']>): SetPreviewThemePayload[] {
  const payloads: SetPreviewThemePayload[] = []
  for (const call of spy.mock.calls) {
    for (const spec of call as unknown as Array<{ effects?: unknown }>) {
      const effects = spec?.effects
      const list = Array.isArray(effects) ? effects : effects ? [effects] : []
      for (const effect of list) {
        if (effect instanceof StateEffect && effect.is(setPreviewTheme)) {
          payloads.push(effect.value as SetPreviewThemePayload)
        }
      }
    }
  }
  return payloads
}

describe('M1-108 产品接线：新建腿不重配、命中腿照旧重配', () => {
  let root: Root
  let container: HTMLDivElement
  let view: EditorView
  let handle: { current: MarkdownEditorHandle | null }
  /**
   * `Compartment.prototype.reconfigure` 的调用数＝这一帧真的派发了几次重配。
   * **为什么不只用阶段计数**：阶段计数只包在切标签 effect 那一条腿上；产品开档时
   * `docPath` 与 `docKey` 同时变，后面的「预览选项变化」effect 也会派发一次，而它
   * 不带阶段计时——只看阶段计数会把「读数归零、冷建照旧」看成修好了。这里数的是
   * 全部派发点，**两条 effect 都逃不掉**。
   */
  let reconfigureSpy: MockInstance<Compartment['reconfigure']>
  /**
   * M1-125 观测面：`theme` 移出重建签名后，「切主题」的正确性**不再表现为重配次数**，
   * 而是「派发了一次 `setPreviewTheme` StateEffect 且载荷是新主题」。数 dispatch 的
   * 事务 spec 而不数重配，才能把「0 次重配」与「根本没上色」分开——只断 0 次重配，
   * 一个把主题 effect 接线删掉的实现照样全绿。
   */
  let dispatchSpy: MockInstance<EditorView['dispatch']>

  beforeEach(() => {
    document.body.innerHTML = ''
    root = undefined as unknown as Root
    container = undefined as unknown as HTMLDivElement
    handle = undefined as unknown as { current: MarkdownEditorHandle | null }
    enableBuildPhaseStats()
    reconfigureSpy = vi.spyOn(Compartment.prototype, 'reconfigure')
    dispatchSpy = vi.spyOn(EditorView.prototype, 'dispatch')
  })

  afterEach(async () => {
    await act(async () => {
      root?.unmount()
    })
    container?.remove()
    resetBuildPhaseStats()
    vi.restoreAllMocks()
  })

  async function render(
    docKey: string,
    value = DOC,
    options: { docPath?: string | null; theme?: 'light' | 'dark' } = {},
  ): Promise<void> {
    container ??= document.createElement('div')
    if (!container.isConnected) document.body.appendChild(container)
    root ??= createRoot(container)
    handle ??= { current: null }
    await act(async () => {
      root.render(
        <MarkdownEditor
          ref={handle}
          docKey={docKey}
          value={value}
          onChange={() => {}}
          {...options}
        />,
      )
    })
    const current = handle.current?.getView()
    if (!current) throw new Error('产品 view 未挂载（getView() 为 null）')
    view = current
  }

  it('① 切到新标签（新建 state 腿）：不重配，count 保持 0', async () => {
    await render('m1-107-a')
    expect(view.state.doc.toString()).toBe(DOC)
    expect(reconfigureCount()).toBe(0)
    // 再切一个新 key：同样是新建腿，一次都不该重配。
    await render('m1-107-b')
    expect(reconfigureCount()).toBe(0)
  })

  it('② 切回已缓存标签（命中腿）：照旧重配一次', async () => {
    await render('m1-107-a')
    await render('m1-107-b')
    expect(reconfigureCount()).toBe(0)
    // a 的 state 已在缓存里，带着建它时的 options——必须重配，行为与修复前一致。
    await render('m1-107-a')
    expect(reconfigureCount()).toBe(1)
    // 再切回 b：同样是命中腿，再记一次。
    await render('m1-107-b')
    expect(reconfigureCount()).toBe(2)
  })

  it('③ 命中腿 + 主题变了：命中腿照旧重配一次（M1-108 口径不动，与主题无关）', async () => {
    await render('m1-107-a')
    await render('m1-107-b')
    const before = reconfigureCount()
    await render('m1-107-a', DOC, { theme: 'dark' })
    expect(reconfigureCount()).toBe(before + 1)
  })

  it('④ 新建腿带 pathHint：与建 state 时一致 → 不重配（产品真开档的形态）', async () => {
    await render('m1-107-file', DOC, { docPath: '/notes/big.md' })
    expect(reconfigureCount()).toBe(0)
    await render('m1-107-other', DOC, { docPath: '/notes/other.md' })
    expect(reconfigureCount()).toBe(0)
  })

  it('⑤ 只有 docKey 变（docPath 不变）：新建腿照样 0 次派发', async () => {
    await render('m1-108-keyonly-a', DOC, { docPath: '/notes/one.md' })
    reconfigureSpy.mockClear()
    await render('m1-108-keyonly-b', DOC, { docPath: '/notes/one.md' })
    // 本帧预览选项 effect 不会跑（docPath 未变），只有切标签腿——它必须跳过。
    expect(reconfigureCount()).toBe(0)
    expect(reconfigureSpy.mock.calls.length).toBe(0)
  })

  it('⑥ 只有 docPath 变（docKey 不变）：真变化必须派发 1 次，且派发进去的扩展已带新目录', async () => {
    await render('m1-108-pathonly', DOC, { docPath: '/notes/one.md' })
    reconfigureSpy.mockClear()
    previewOptionsLog.length = 0
    await render('m1-108-pathonly', DOC, { docPath: '/notes/two.md' })
    // 没有新建 state：预览扩展里带的是 docPath，路径变了就得换，断言 0 等于把
    // 「资源仍按旧目录解析」锁成正确行为——这条与另两条入口的期望**不同**。
    expect(reconfigureCount()).toBe(0)
    expect(reconfigureSpy.mock.calls.length).toBe(1)
    // 派发次数对了还要证明派发的是**新的**：这一帧唯一的建扩展入参必须带新目录。
    // 少了这条，「1 次」与「派发了个旧的」在测试上分不开（Chief 2026-11-20 令）。
    expect(previewOptionsLog).toEqual([{ docPath: '/notes/two.md' }])
  })

  it('⑦ 产品真开档形态（docKey＋docPath 同帧都变）：0 次派发，且装进去的扩展已是新目录', async () => {
    await render('m1-108-open-a', DOC, { docPath: '/notes/one.md' })
    // 挂载帧的「预览选项变化」effect 首次 deps 必跑一次（属修复面外），从开门后计数。
    reconfigureSpy.mockClear()
    previewOptionsLog.length = 0
    await render('m1-108-open-b', DOC, { docPath: '/notes/two.md' })
    // 切标签腿跳过之后，后面的预览选项 effect 也会因 docPath 变化再派发一次；
    // 那一笔不带阶段计时，只数阶段计数会漏掉它（读数归零、冷建照旧的假绿）。
    expect(reconfigureCount()).toBe(0)
    expect(reconfigureSpy.mock.calls.length).toBe(0)
    // 只数 0 次派发还分不清「省对了」和「省错了」：若 extensionsOf 拿的是旧 props
    // （或复用了旧扩展），0 次派发同样成立、却把资源基准锁死在 `/notes/one.md`。
    // 这一帧唯一的冷建入参必须带新目录——0 次派发＋新目录才算省对。
    expect(previewOptionsLog).toEqual([{ docPath: '/notes/two.md' }])
  })

  it('⑧ 凭据残留：新建腿那帧没触发预览选项 effect，凭据不许吃后续真变化', async () => {
    await render('m1-108-residue-a', DOC, { docPath: '/notes/one.md' })
    reconfigureSpy.mockClear()
    // docKey 变、docPath 不变 → 新建腿跳过并留下凭据，本帧预览选项 effect 不跑。
    await render('m1-108-residue-b', DOC, { docPath: '/notes/one.md' })
    expect(reconfigureSpy.mock.calls.length).toBe(0)
    // 凭据（one.md）不得吃掉换成 two.md 的真变化。
    await render('m1-108-residue-b', DOC, { docPath: '/notes/two.md' })
    expect(reconfigureSpy.mock.calls.length).toBe(1)
    // 再换回 one.md：凭据若残留（签名恰与建 state 时相同）会误跳过，这里必须再派发。
    await render('m1-108-residue-b', DOC, { docPath: '/notes/one.md' })
    expect(reconfigureSpy.mock.calls.length).toBe(2)
  })

  it('⑨ 凭据在、主题变化：不重配（theme 已出签名）＋恰好 1 次 setPreviewTheme（载荷＝新主题）', async () => {
    await render('m1-108-cred-theme-a', DOC, { docPath: '/notes/one.md', theme: 'light' })
    reconfigureSpy.mockClear()
    await render('m1-108-cred-theme-b', DOC, { docPath: '/notes/one.md', theme: 'light' })
    expect(reconfigureSpy.mock.calls.length).toBe(0)
    reconfigureSpy.mockClear()
    dispatchSpy.mockClear()
    // 凭据（light）留着，主题变了：**不重配**——M1-125 把 theme 移出签名后，这条腿
    // 走 `setPreviewTheme`；载荷必须是新主题，否则「0 次重配」可能只是没上色。
    await render('m1-108-cred-theme-b', DOC, { docPath: '/notes/one.md', theme: 'dark' })
    expect(reconfigureSpy.mock.calls.length).toBe(0)
    expect(previewThemePayloads(dispatchSpy)).toEqual([{ theme: 'dark' }])
  })

  it('⑩ 同一标签切主题：0 次重配、不冷建预览扩展，只派发一次 setPreviewTheme', async () => {
    await render('m1-108-theme', DOC, { docPath: '/notes/one.md', theme: 'light' })
    reconfigureSpy.mockClear()
    dispatchSpy.mockClear()
    previewOptionsLog.length = 0
    await render('m1-108-theme', DOC, { docPath: '/notes/one.md', theme: 'dark' })
    expect(reconfigureSpy.mock.calls.length).toBe(0)
    // 切主题不许冷建扩展实例（这正是本票要消灭的成本形态）。
    expect(previewOptionsLog).toEqual([])
    expect(previewThemePayloads(dispatchSpy)).toEqual([{ theme: 'dark' }])
  })

  it('⑫ 休眠标签 restore：切回来补发一次 setPreviewTheme（载荷＝当前主题）', async () => {
    // M1-125 的接线承诺（ADR-0017）：主题不在签名里 ⇒ 休眠标签的 state 不会被主题
    // 变化碰到，回来必须显式补发一次。命中腿的重配照旧（它带的是旧 docPath/mode）。
    // 两个标签共用同一个 docPath：这条只测「主题」这一面，避免 docPath 变化带来的
    // 第二笔重配（预览选项 effect 腿）混进计数。
    await render('m1-125-restore-a', DOC, { docPath: '/notes/one.md', theme: 'light' })
    await render('m1-125-restore-a', DOC, { docPath: '/notes/one.md', theme: 'dark' })
    await render('m1-125-restore-b', DOC, { docPath: '/notes/one.md', theme: 'dark' })
    reconfigureSpy.mockClear()
    dispatchSpy.mockClear()
    await render('m1-125-restore-a', DOC, { docPath: '/notes/one.md', theme: 'dark' })
    // 命中腿照旧重配一次（M1-108 明写本票不动）
    expect(reconfigureSpy.mock.calls.length).toBe(1)
    // 且必须补发主题 effect：a 的 state 是 light 那一刻建的，光靠重配不保证落在 env 上
    expect(previewThemePayloads(dispatchSpy)).toEqual([{ theme: 'dark' }])
  })

  it('⑪ 幂等：同一标签、同一 docPath 重复 render 不派发，也不冷建预览扩展', async () => {
    // ⑥ 的反面：⑥ 锁「path 变了必须换新扩展」，这条锁「path 没变不许再建再换」。
    // 两条一起才排除「每帧都重配」——只数变化时派发、不锁不变时静默，等于允许
    // 每次都冷建一遍（这正是 M1-108 要消灭的成本形态）。
    await render('m1-108-idem', DOC, { docPath: '/notes/one.md', theme: 'light' })
    reconfigureSpy.mockClear()
    previewOptionsLog.length = 0
    // 同一 docKey、同一 docPath、同一主题、同一文本：props 一项没变。
    await render('m1-108-idem', DOC, { docPath: '/notes/one.md', theme: 'light' })
    expect(reconfigureSpy.mock.calls.length).toBe(0)
    // 连「建了但没派发」也不许：没有冷建才是真幂等（createPreviewExtension 入参记录为空）。
    expect(previewOptionsLog).toEqual([])
  })
})
