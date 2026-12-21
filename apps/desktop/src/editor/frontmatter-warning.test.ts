import { describe, expect, it } from 'vitest'
import { frontMatterWarning } from './frontmatter-warning'

describe('frontMatterWarning（M0-19 状态栏提示）', () => {
  it('没有 front matter：`---` 不在第 0 偏移时只是 hr，不报 YAML 错', () => {
    expect(frontMatterWarning('# 标题\n\n正文\n\n---\n\n尾段')).toBeNull()
  })

  it('第 0 偏移的 `---` 没有闭合行：回退 hr / Setext，不算坏 YAML', () => {
    expect(frontMatterWarning('---\n\n正文')).toBeNull()
  })

  it('合法 YAML 与空 front matter 都不出提示', () => {
    expect(frontMatterWarning('---\ntitle: x\n---\n\n正文')).toBeNull()
    expect(frontMatterWarning('---\n---\n\n正文')).toBeNull()
  })

  it('非法 YAML：label 点名 1 基文件行号（开头 `---` 是第 1 行），detail 带库原话', () => {
    const warning = frontMatterWarning('---\ntitle: [unclosed\n---\n\n正文')
    expect(warning).not.toBeNull()
    expect(warning?.label).toBe('front matter YAML 第 2 行有误')
    expect(warning?.detail).toContain('front matter YAML 非法')
  })

  it('CRLF 文档里同样带行号，且不抛错', () => {
    const warning = frontMatterWarning('---\r\ntitle: [unclosed\r\n---\r\n\r\n正文')
    expect(warning?.label).toBe('front matter YAML 第 2 行有误')
  })

  it('重复键也算非法，但正文照常（函数只返回提示，不触碰文本）', () => {
    expect(frontMatterWarning('---\na: 1\na: 2\n---\n\n正文')?.label).toContain('front matter')
  })
})
