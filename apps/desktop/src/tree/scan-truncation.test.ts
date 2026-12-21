// @vitest-environment jsdom
/**
 * M1-194 ③④：截断态的**判定与文案**（纯函数腿）。
 *
 * 为什么单拎出来：票面要求两种触顶「文案互异＋各含上限语义词」，而两种触顶在宿主
 * 侧的形状不一样——文件数顶有 `truncated` 标志，深度顶**什么都不置**（`workspace-scan.ts`
 * 到 12 层就不再往下列），只能从树形状反推。这层判定写成纯函数，夹具就是扫描结果本身，
 * 不许拿 DOM 桩糊过去。
 */
import { describe, expect, it } from 'vitest'
import type { WorkspaceEntry } from '@md-studio/host'
import { WORKSPACE_SCAN_MAX_DEPTH, WORKSPACE_SCAN_MAX_ENTRIES } from '@md-studio/host'

import { countFiles, detectScanTruncation } from './scan-truncation'

function file(name: string): WorkspaceEntry {
  return { name, path: name, kind: 'file' }
}

function folder(name: string, children: readonly WorkspaceEntry[] = []): WorkspaceEntry {
  return { name, path: name, kind: 'directory', children }
}

/** 造嵌套目录：`levels` 层，最里层放一个文件。 */
function nested(levels: number): WorkspaceEntry[] {
  let entries: WorkspaceEntry[] = [file('深处的.md')]
  for (let level = levels; level >= 1; level -= 1) entries = [folder(`d${level}`, entries)]
  return entries
}

describe('m1-194 截断判定：两种触顶互异、可读', () => {
  it('超文件数夹具（>5,000）：文案带 5,000 与「文件」，且不提深度', () => {
    const entries = Array.from({ length: WORKSPACE_SCAN_MAX_ENTRIES + 1 }, (_, index) =>
      file(`f${index}.md`),
    )
    const truncation = detectScanTruncation(entries, true)
    expect(truncation).not.toBeNull()
    expect(truncation?.files).toBe(true)
    expect(truncation?.depth).toBe(false)
    const text = truncation?.lines.join('\n') ?? ''
    expect(text).toContain('5,000')
    expect(text).toContain('文件')
    expect(text).not.toContain(`${WORKSPACE_SCAN_MAX_DEPTH} 层`)
  })

  it('超深度夹具（>12 层）：文案带 12 层与「文件夹」，且不提 5,000', () => {
    const entries = nested(WORKSPACE_SCAN_MAX_DEPTH + 1)
    const truncation = detectScanTruncation(entries, false)
    expect(truncation).not.toBeNull()
    expect(truncation?.depth).toBe(true)
    expect(truncation?.files).toBe(false)
    const text = truncation?.lines.join('\n') ?? ''
    expect(text).toContain(`${WORKSPACE_SCAN_MAX_DEPTH} 层`)
    expect(text).toContain('文件夹')
    expect(text).not.toContain('5,000')
  })

  it('两种触顶的文案逐字互异（用户要能分清少了什么）', () => {
    const filesText =
      detectScanTruncation(
        Array.from({ length: WORKSPACE_SCAN_MAX_ENTRIES + 1 }, (_, index) => file(`f${index}.md`)),
        true,
      )?.lines.join('\n') ?? ''
    const depthText =
      detectScanTruncation(nested(WORKSPACE_SCAN_MAX_DEPTH + 1), false)?.lines.join('\n') ?? ''
    expect(filesText).not.toBe(depthText)
    expect(filesText.length).toBeGreaterThan(0)
    expect(depthText.length).toBeGreaterThan(0)
  })

  it('恰在 12 层、没越线的树不算深度顶（不误报）', () => {
    const truncation = detectScanTruncation(nested(WORKSPACE_SCAN_MAX_DEPTH), false)
    expect(truncation).toBeNull()
  })

  it('④ 不触顶（标志假、树浅、文件少）判定为 null——调用方据此不渲染提示', () => {
    expect(detectScanTruncation([folder('docs', [file('a.md')]), file('b.md')], false)).toBeNull()
  })

  it('① 宿主置 truncated 时，哪怕实收条目没到上限也判定为文件数顶', () => {
    const truncation = detectScanTruncation([file('a.md')], true)
    expect(truncation?.files).toBe(true)
  })

  it('countFiles 只数文件、不把目录当文件', () => {
    expect(countFiles([folder('docs', [file('a.md'), file('b.md')]), file('c.md')])).toBe(3)
  })
})
