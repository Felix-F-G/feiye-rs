import { describe, expect, it } from 'vitest'
import { buildOutlineView, type OutlineView } from '@renderer/outline/outline-model'
import {
  createTauriHostBridge,
  type TauriHostBridgeDeps,
} from '@renderer/services/tauri-host-bridge'
import { anchorSlugOf, anchorTargetFrom } from './anchor-link'

const DOC = `# 甲

正文

## 中文小节：目标

正文

# 重复

# 重复
`

describe('anchorSlugOf（链接原文 → slug）', () => {
  it('`#slug` 全形与裸 slug 都认（两个入口共用一份解码）', () => {
    expect(anchorSlugOf('#sec')).toBe('sec')
    expect(anchorSlugOf('sec')).toBe('sec')
    expect(anchorSlugOf('  #sec  ')).toBe('sec')
  })

  it('百分号编码解一次：手写 `#%E4%B8%AD%E6%96%87` 命中中文标题', () => {
    expect(anchorSlugOf('#%E4%B8%AD%E6%96%87')).toBe('中文')
  })

  it('非法转义原样返回，不抛（`%` 裸用、`%E4` 截断）', () => {
    expect(anchorSlugOf('#100%')).toBe('100%')
    expect(anchorSlugOf('#%E4')).toBe('%E4')
  })

  it('空锚点得到空串（由上层判「没找到」，不在这里编文案）', () => {
    expect(anchorSlugOf('#')).toBe('')
    expect(anchorSlugOf('')).toBe('')
  })
})

describe('anchorTargetFrom（slug → offset）', () => {
  it('中文标题：slug 去标点后命中，offset 是标题块首', () => {
    const view = buildOutlineView('tab-1', DOC)
    expect(anchorTargetFrom('中文小节目标', 'tab-1', view, DOC)).toBe(
      DOC.indexOf('## 中文小节：目标'),
    )
  })

  it('重复标题：`-1` / `-2` 后缀各指自己那一处（slug 引擎单源，不另算）', () => {
    const view = buildOutlineView('tab-1', DOC)
    expect(view.flat.map((entry) => entry.id)).toEqual(['甲', '中文小节目标', '重复', '重复-1'])
    expect(anchorTargetFrom('重复', 'tab-1', view, DOC)).toBe(DOC.indexOf('# 重复'))
    expect(anchorTargetFrom('重复-1', 'tab-1', view, DOC)).toBe(DOC.lastIndexOf('# 重复'))
  })

  it('空标题兜底 `section`（与导出侧 `<h*> id` 同源，仍跳得到）', () => {
    const text = '#\n\n正文\n\n#\n'
    // 空标题按设计**不进**大纲扁平表（`buildOutline` 口径），只能由 `headingIds` 兜底解析：
    // 这一条同时钉住「兜底不能走 buildOutlineView」这个口径。
    expect(buildOutlineView('tab-1', text).flat).toEqual([])
    expect(anchorTargetFrom('section', 'tab-1', null, text)).toBe(0)
    expect(anchorTargetFrom('section-1', 'tab-1', null, text)).toBe(text.lastIndexOf('#'))
  })

  it('面板大纲 tabId 对得上时走快路径（text 传空也命中，不重算）', () => {
    const view = buildOutlineView('tab-1', DOC)
    expect(anchorTargetFrom('甲', 'tab-1', view, '')).toBe(0)
  })

  it('`outline.tabId` 与当前标签不符（worker 滞后一拍）→ 按当前文本同步兜底', () => {
    const stale = buildOutlineView('tab-old', '# 别的文档\n')
    expect(anchorTargetFrom('中文小节目标', 'tab-1', stale, DOC)).toBe(
      DOC.indexOf('## 中文小节：目标'),
    )
  })

  it('同一标签但快照里还没有这一节（刚敲进去）→ 同步兜底也能命中', () => {
    const stale = buildOutlineView('tab-1', '# 甲\n')
    expect(anchorTargetFrom('重复-1', 'tab-1', stale, DOC)).toBe(DOC.lastIndexOf('# 重复'))
  })

  it('未命中 / 空锚点 / 没有活动标签 → null（零静默交给上层状态栏）', () => {
    const view = buildOutlineView('tab-1', DOC)
    expect(anchorTargetFrom('不存在的节', 'tab-1', view, DOC)).toBeNull()
    expect(anchorTargetFrom('', 'tab-1', view, DOC)).toBeNull()
    expect(anchorTargetFrom('甲', null, null, DOC)).toBeNull()
  })

  it('没有面板大纲（首屏还没算出来）也能解析', () => {
    expect(anchorTargetFrom('甲', 'tab-1', null, DOC)).toBe(0)
  })
})

/**
 * R3-11：Tauri 生产分支的 anchor 快路径数据源。
 *
 * 链路：`host_outline_build`（Rust `fye_md_core` 解析 + `build_outline`）→ `tauri-host-bridge.outline.build`
 * → `App.tsx` 的 `readHostBridge()?.outline` → 本文件的 `anchorTargetFrom` 快路径。
 * 这里用注入 invoke 的 Tauri 桥直接产出一份 **Rust 形状** 的 `OutlineData`，再喂快路径：
 * `text` 传空仍命中 → 证明命中来自 `outline.flat`（Rust 数据）而不是 TS `parseDocument`/`headingIds`。
 */
describe('anchor 快路径 ← Rust host_outline_build（R3-11）', () => {
  const from = DOC.indexOf('## 中文小节：目标')
  const entry = {
    key: 'tab-1:中文小节目标',
    id: '中文小节目标',
    level: 2,
    text: '中文小节：目标',
    from,
    to: from + '## 中文小节：目标'.length,
    depth: 0,
    children: [],
  }
  const rustOutline: OutlineView = {
    tabId: 'tab-1',
    roots: [entry],
    flat: [entry],
    empty: 'ready',
  }

  it('host_outline_build 的 flat 直接喂快路径：text 空也命中（不触 TS parse）', async () => {
    const invoke = (async () => rustOutline) as unknown as TauriHostBridgeDeps['invoke']
    const bridge = createTauriHostBridge({ invoke })
    const data = await bridge.outline!.build({ tabId: 'tab-1', text: DOC })
    expect(data.flat.map((e) => e.id)).toEqual(['中文小节目标'])
    expect(anchorTargetFrom('中文小节目标', 'tab-1', data, '')).toBe(from)
  })

  it('Rust `OutlineData.flat` 不含空标题 `#section` id → 快路径未命中，由 TS `headingIds` 兜底命中', () => {
    const text = '#\n\n正文\n\n#\n'
    // Rust `build_outline` 按旧口径「空标题不进树」→ flat 为空（R3-2 oracle 34 例已钉）
    const rustEmpty: OutlineView = { tabId: 'tab-1', roots: [], flat: [], empty: 'no-headings' }
    expect(anchorTargetFrom('section', 'tab-1', rustEmpty, text)).toBe(0)
    expect(anchorTargetFrom('section-1', 'tab-1', rustEmpty, text)).toBe(text.lastIndexOf('#'))
  })

  it('Rust 大纲滞后（tabId 不符 / 新标题未进快照）→ 仍由 TS 兜底，行为与 R3-11 前一致', () => {
    const stale: OutlineView = { tabId: 'tab-old', roots: [], flat: [], empty: 'ready' }
    expect(anchorTargetFrom('中文小节目标', 'tab-1', stale, DOC)).toBe(from)
    expect(anchorTargetFrom('重复-1', 'tab-1', rustOutline, DOC)).toBe(DOC.lastIndexOf('# 重复'))
  })
})
