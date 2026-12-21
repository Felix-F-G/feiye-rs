/**
 * 包入口冒烟：只断言「公开 API 真的从 `.` 导出了」。
 *
 * 存在理由（M0-26 教训）：`footnotes.ts` 与它的用例都在，用例直接
 * `import from './footnotes'`，于是 24 条测试全绿、typecheck 也绿，
 * 而包入口根本没导出 —— 编辑期的 `index.ts` 改动没落盘，
 * 下游（`editor-core`、`export`）拿到的 API 是缺的。
 * 所以这里只测出口，不重复测行为。
 */
import { describe, expect, it } from 'vitest'

import * as core from './index'

describe('包入口导出', () => {
  it('脚注索引 API 从 `.` 可导入', () => {
    expect(typeof core.buildFootnotes).toBe('function')
    expect(typeof core.buildFootnotesFromText).toBe('function')
    expect(typeof core.scanFootnoteRefs).toBe('function')
  })

  it('引用定义索引 API 从 `.` 可导入', () => {
    expect(typeof core.buildLinkReferences).toBe('function')
    expect(typeof core.collectLinkDefinitions).toBe('function')
    expect(typeof core.unescapeMarkdownText).toBe('function')
  })

  it('图片宽度 API 从 `.` 可导入（M1-239）', () => {
    expect(typeof core.imageWidthOf).toBe('function')
    expect(typeof core.serializeImage).toBe('function')
  })

  it('入口导出的是同一份实现，不是包装副本', async () => {
    const footnotes = await import('./footnotes')
    expect(core.buildFootnotes).toBe(footnotes.buildFootnotes)
    expect(core.scanFootnoteRefs).toBe(footnotes.scanFootnoteRefs)
  })
})
