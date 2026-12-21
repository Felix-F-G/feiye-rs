/**
 * M1-103 产品真实开档腿桥工厂（`createOpenDocumentBridge`）单测。
 *
 * 只钉**桥这一层**的边界（Chief 2026-11-20 令）：
 * ① 原样转发 `{ name, text }` 给组合根的开档动作（`dispatch({type:'open'})` 那条腿）；
 * ② 桥不持有编辑器句柄——返回对象只有 `openDocument` 一个键，物理上不可能 `setText`；
 * ③ 桥不建 `EditorState`（构建链在 `document-sessions` 的产品路径上），同步返回。
 *
 * 「转发之后产品链路真的建了 state 并装进 view」不在这里造假：那由 QA 的 B 腿装置以
 * `stateCreate.count > 0` ＋ 标签数 +1 ＋ 文档长度对上三条件机读，本节不重复造第二份。
 */
import { describe, expect, it, vi } from 'vitest'

import { createOpenDocumentBridge, type MdStudioTestBridge } from './test-bridge'

type OneWayAssignable<A, B> = [A] extends [B] ? true : false

describe('createOpenDocumentBridge（M1-103 产品真实开档腿桥面）', () => {
  it('原样转发 { name, text } 给开档动作，且只调一次', () => {
    const dispatchOpen = vi.fn()
    const bridge = createOpenDocumentBridge({ dispatchOpen })

    bridge.openDocument({ name: 'bdoc-1200-blocks-r1.md', text: '## 第 1 块\n' })

    expect(dispatchOpen).toHaveBeenCalledTimes(1)
    expect(dispatchOpen).toHaveBeenCalledWith({ name: 'bdoc-1200-blocks-r1.md', text: '## 第 1 块\n' })
  })

  it('同步返回（void）：不替探针等帧，装载完成由 getMarkdown().length 判', () => {
    const dispatchOpen = vi.fn()
    const bridge = createOpenDocumentBridge({ dispatchOpen })

    const returned = bridge.openDocument({ name: 'a.md', text: 'x' })

    expect(returned).toBeUndefined()
    expect(dispatchOpen).toHaveBeenCalledTimes(1)
  })

  it('桥不持有编辑器句柄：对象只有 openDocument 一个键（不可能 setText 冒充）', () => {
    const bridge = createOpenDocumentBridge({ dispatchOpen: vi.fn() })
    expect(Object.keys(bridge)).toEqual(['openDocument'])
    expect('setText' in bridge).toBe(false)
    expect('getText' in bridge).toBe(false)
  })

  it('结构钉：Pick<MdStudioTestBridge, "openDocument">，签名双向可赋值', () => {
    const bridge: Pick<MdStudioTestBridge, 'openDocument'> = createOpenDocumentBridge({
      dispatchOpen: () => {},
    })
    expect(bridge.openDocument).toBeTypeOf('function')

    const bridgeToIface: OneWayAssignable<typeof bridge, Pick<MdStudioTestBridge, 'openDocument'>> =
      true
    const ifaceToBridge: OneWayAssignable<Pick<MdStudioTestBridge, 'openDocument'>, typeof bridge> =
      true
    expect(bridgeToIface && ifaceToBridge).toBe(true)
  })
})
