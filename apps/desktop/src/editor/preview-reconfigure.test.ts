/**
 * M1-108：切标签时 preview 扩展重配判定的单测（红先：修复前 `MarkdownEditor` 无条件重配，
 * 这里锁住「新建腿 + 同签名不重配」这一条；判定函数本身是新增面，行为由接线承担）。
 *
 * M1-125（Chief 2026-11-20 令）：切主题改走 editor-core 的 `setPreviewTheme`
 * StateEffect，不再重建扩展实例 —— 签名随之收窄为 `[mode, docPath]`，`theme`
 * 移出签名。本文件加一组用例钉住「theme 不进签名」，与 `MarkdownEditor` 侧
 * 「theme 变化只派发 effect、不碰 compartment」是同一条契约。
 */
import { describe, expect, it } from 'vitest'
import { previewOptionsSignature, shouldReconfigurePreview } from './preview-reconfigure'

describe('M1-108 previewOptionsSignature', () => {
  it('缺省值与 previewExtension() 的兜底一致（hybrid/null；theme 已移出签名）', () => {
    expect(previewOptionsSignature({})).toBe(JSON.stringify(['hybrid', null]))
  })

  it('两项各自变化都改变签名（模式、pathHint）', () => {
    const base = previewOptionsSignature({ mode: 'hybrid', docPath: null })
    expect(previewOptionsSignature({ mode: 'source', docPath: null })).not.toBe(base)
    expect(previewOptionsSignature({ mode: 'hybrid', docPath: '/a/x.md' })).not.toBe(base)
  })

  it('null 与空串不是同一个 pathHint（未命名文档 ≠ 根目录）', () => {
    expect(previewOptionsSignature({ docPath: null })).not.toBe(
      previewOptionsSignature({ docPath: '' }),
    )
  })
})

describe('M1-125 theme 不进签名（切主题走 setPreviewTheme，不重配）', () => {
  it('签名只有两位：调用方即使递了 theme，也不进签名', () => {
    // 用变量传（不是字面量）绕过「多余属性」检查：这里要钉的是**运行时**忽略，
    // 而不是靠类型把调用方拦住——`propsRef.current` 正是带 theme 的对象。
    const withTheme = { mode: 'hybrid' as const, docPath: null, theme: 'dark' as const }
    const sig = previewOptionsSignature(withTheme)
    expect(sig).toBe(JSON.stringify(['hybrid', null]))
    expect(JSON.parse(sig)).toHaveLength(2)
  })

  it('仅 theme 不同的两份 options → 签名相同 → 新建腿不因切主题重配', () => {
    const light = { mode: 'hybrid' as const, docPath: null, theme: 'light' as const }
    const dark = { mode: 'hybrid' as const, docPath: null, theme: 'dark' as const }
    const installed = previewOptionsSignature(light)
    expect(previewOptionsSignature(dark)).toBe(installed)
    expect(
      shouldReconfigurePreview({
        cached: false,
        installed,
        current: previewOptionsSignature(dark),
      }),
    ).toBe(false)
  })

  it('缓存命中腿不受影响：仍然一律重配（M1-108 契约本票不动）', () => {
    const sig = previewOptionsSignature({ mode: 'hybrid', docPath: null })
    expect(shouldReconfigurePreview({ cached: true, installed: sig, current: sig })).toBe(true)
  })
})

describe('M1-108 shouldReconfigurePreview：三条口径', () => {
  it('① 新建腿 + 签名一致 → 不重配（该趟已在 extensionsOf 里装过同一份 options）', () => {
    const sig = previewOptionsSignature({ docPath: null })
    expect(shouldReconfigurePreview({ cached: false, installed: sig, current: sig })).toBe(false)
  })

  it('② 缓存命中腿 → 一律重配（旧 state 带着建它时的 options）', () => {
    const sig = previewOptionsSignature({ docPath: null })
    // 签名一致也照旧重配：命中腿行为与修复前逐字节一致。
    expect(shouldReconfigurePreview({ cached: true, installed: sig, current: sig })).toBe(true)
    const other = previewOptionsSignature({ mode: 'source', docPath: null })
    expect(shouldReconfigurePreview({ cached: true, installed: other, current: sig })).toBe(true)
  })

  it('③ 签名不一致 → 重配（新建腿也不例外，不做「新建了一定一致」的推断）', () => {
    const installed = previewOptionsSignature({ mode: 'hybrid', docPath: null })
    const current = previewOptionsSignature({ mode: 'source', docPath: '/a/x.md' })
    expect(shouldReconfigurePreview({ cached: false, installed, current })).toBe(true)
  })

  it('没有签名记录（未知）→ 按需要重配处理', () => {
    const current = previewOptionsSignature({})
    expect(shouldReconfigurePreview({ cached: false, installed: null, current })).toBe(true)
  })
})
