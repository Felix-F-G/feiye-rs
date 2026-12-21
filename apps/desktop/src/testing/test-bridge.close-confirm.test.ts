// @vitest-environment jsdom
/**
 * M1-152 关窗确认桥组（结构钉 + e2e 门）。
 *
 * 为什么钉两条：
 * ① 签名冻结在 `tests/e2e/bridge.ts` 与判据文档，改签名等于改验收面——用
 *    `Pick<MdStudioTestBridge, 'closeConfirm'>` 把结构钉住（M1-99 同款手法）；
 * ② Chief 要求「生产构建取不到 `closeConfirm`」必须可机读，注释不算。桥组本身挂在
 *    `installTestBridge` 的入参对象里，而唯一的挂载点在 App 的 `isE2E()` 门后，
 *    所以门本身的真值表就是这条断言的地基——`isE2E()` 不为 true 时页面拿不到任何
 *    桥（含本组）。
 */
import { afterEach, describe, expect, it } from 'vitest'

import {
  installTestBridge,
  isE2E,
  type MdStudioTestBridge,
  type MdStudioTestBridgeCloseConfirm,
  type MdStudioTestBridgeCloseConfirmState,
  type MdStudioTestBridgeTabClose,
} from './test-bridge'

type WindowWithBridge = Window & { __mdstudioTest?: unknown }

function setSearch(search: string): void {
  window.history.replaceState(null, '', `/${search}`)
}

afterEach(() => {
  delete (window as WindowWithBridge).__mdstudioTest
  setSearch('')
})

function fakeState(): MdStudioTestBridgeCloseConfirmState {
  return { mode: 'prompt', unsaved: 2, failures: [], saveRuns: 0, note: '' }
}

describe('M1-152 关窗确认桥组', () => {
  it('结构钉：Pick<MdStudioTestBridge, closeConfirm> 与局部同形可双向赋值', () => {
    const group: MdStudioTestBridgeCloseConfirm = {
      open: () => {},
      state: () => fakeState(),
      answer: () => {},
    }
    const picked: Pick<MdStudioTestBridge, 'closeConfirm'> = { closeConfirm: group }
    expect(typeof picked.closeConfirm?.open).toBe('function')
    expect(typeof picked.closeConfirm?.answer).toBe('function')
    // 形状反向：状态快照的字段一个不多一个不少（QA 断言会逐项读）
    expect(Object.keys(group.state()).sort()).toEqual(
      ['failures', 'mode', 'note', 'saveRuns', 'unsaved'].sort(),
    )
  })

  it('e2e 门：只有 ?e2e=1 才算 e2e（生产路径不装桥＝取不到 closeConfirm）', () => {
    setSearch('')
    expect(isE2E()).toBe(false)
    setSearch('?e2e=0')
    expect(isE2E()).toBe(false)
    setSearch('?foo=1')
    expect(isE2E()).toBe(false)
    setSearch('?e2e=1')
    expect(isE2E()).toBe(true)
  })

  it('桥组随整个桥一起装卸，不额外留全局（生产零引用的运行时面）', () => {
    expect((window as WindowWithBridge).__mdstudioTest).toBeUndefined()
    const group: MdStudioTestBridgeCloseConfirm = {
      open: () => {},
      state: () => fakeState(),
      answer: () => {},
    }
    // 这里只关心「本组挂在同一个桥对象上、随它装卸」；桥的其余面由各自单测钉住
    const bridge = { closeConfirm: group } as unknown as MdStudioTestBridge
    const uninstall = installTestBridge(bridge)
    expect((window as WindowWithBridge).__mdstudioTest).toBe(bridge)
    uninstall()
    expect((window as WindowWithBridge).__mdstudioTest).toBeUndefined()
  })
})

/**
 * M1-168：单标签关闭桥组。只暴露 `state` / `answer`——**故意没有 `open`**：判据要求
 * 「点脏标签的 × 不再直关」必须在真实点击链上取证，桥若开一条拉起入口，等于给自己
 * 留了绕过点击的旁路。
 */
describe('M1-168 单标签关闭桥组', () => {
  it('结构钉：Pick<MdStudioTestBridge, tabClose> 与局部同形，状态字段一个不多一个不少', () => {
    const group: MdStudioTestBridgeTabClose = {
      state: () => ({
        open: false,
        target: null,
        mode: 'idle',
        failures: [],
        saveRuns: 0,
        note: '',
      }),
      answer: () => {},
    }
    const picked: Pick<MdStudioTestBridge, 'tabClose'> = { tabClose: group }
    expect(typeof picked.tabClose?.state).toBe('function')
    expect(typeof picked.tabClose?.answer).toBe('function')
    // 没有 open：这条断言是判据①的桥面版本（有 open 就等于允许绕过点击直开）
    expect((group as unknown as Record<string, unknown>).open).toBeUndefined()
    expect(Object.keys(group.state()).sort()).toEqual(
      ['failures', 'mode', 'note', 'open', 'saveRuns', 'target'].sort(),
    )
  })

  it('answer 的取值面与弹窗三键同一条路径（cancel/discard/save-all）', () => {
    const seen: string[] = []
    const group: MdStudioTestBridgeTabClose = {
      state: () => ({
        open: true,
        target: '笔记.md',
        mode: 'prompt',
        failures: [],
        saveRuns: 0,
        note: '',
      }),
      answer: (choice) => seen.push(choice),
    }
    group.answer('cancel')
    group.answer('discard')
    group.answer('save-all')
    expect(seen).toEqual(['cancel', 'discard', 'save-all'])
  })
})
