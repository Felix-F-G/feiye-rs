import { describe, expect, test, vi } from 'vitest'

/**
 * m1-264 卡死面包屑（Chief 2026-12-01 令）：只钉三件事——
 * ① 动作进的是哪条诊断出口、event 名对不对；
 * ② extra 里的字数／行数算得对（卡死时要能看出「当时那份文档多大」）；
 * ③ **正文一个字符都不进日志**（shared/diag 的红线）。
 */
const report = vi.fn()
vi.mock('./diagnostics', () => ({
  reportRendererDiagnostic: (entry: unknown) => report(entry),
}))

const { traceAppearance, traceDocument } = await import('./action-trace')

describe('m1-264 动作面包屑', () => {
  test('切文档：event=doc-activate，message 是文件名，extra 记字数与行数', () => {
    report.mockClear()
    traceDocument('doc-activate', '1.4.3-samples.md', '标题\n正文一行\n尾巴')
    expect(report).toHaveBeenCalledTimes(1)
    expect(report.mock.calls[0]![0]).toEqual({
      level: 'info',
      event: 'doc-activate',
      message: '1.4.3-samples.md',
      extra: { chars: 10, lines: 3 },
    })
  })

  test('打开文档：event=doc-open，空文档记 0 行', () => {
    report.mockClear()
    traceDocument('doc-open', '新建.md', '')
    expect(report.mock.calls[0]![0]).toMatchObject({
      event: 'doc-open',
      message: '新建.md',
      extra: { chars: 0, lines: 0 },
    })
  })

  test('正文不进日志：整条条目里搜不到文档内容', () => {
    report.mockClear()
    traceDocument('doc-open', 'secret.md', '# 机密内容\n不该出现在日志里')
    const entry = report.mock.calls[0]![0] as Record<string, unknown>
    expect(JSON.stringify(entry)).not.toContain('机密内容')
    expect(JSON.stringify(entry)).not.toContain('不该出现')
  })

  test('切外观：event=theme-switch，message=亮暗/皮，extra 带 dark 布尔', () => {
    report.mockClear()
    traceAppearance('dark', 'card')
    expect(report.mock.calls[0]![0]).toEqual({
      level: 'info',
      event: 'theme-switch',
      message: 'dark/card',
      extra: { dark: true },
    })
  })

  test('行数按换行数 + 1（不因结尾换行多算一行空行）', () => {
    report.mockClear()
    traceDocument('doc-activate', 'a.md', 'a\nb\n')
    expect((report.mock.calls[0]![0] as { extra: { lines: number } }).extra.lines).toBe(3)
  })
})
