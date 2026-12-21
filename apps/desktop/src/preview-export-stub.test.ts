/**
 * M1-41：预览包导出 stub 的诚实失败话术（Chief 2026-11-15 附加要求 1）。
 *
 * 话术原文在这里**逐字**钉死——断言不引用 `PREVIEW_EXPORT_UNAVAILABLE_MESSAGE`
 * 常量当期望值，改话术必须连这里一起改，防止「常量与票面原文一起漂」。
 * 第三条把 stub 错误接进 copy-as-html 的真实 catch 链，钉状态栏最终话术的
 * 组合格式（`复制为 HTML 失败：<原文>`）。
 */
import { describe, expect, it, vi } from 'vitest'
import type { RendererHost } from '@md-studio/host'
import { createCopyAsHtml } from './services/copy-as-html'
import {
  PREVIEW_EXPORT_UNAVAILABLE_MESSAGE,
  exportHtml,
  renderDocument,
} from './preview-export-stub'

/** Chief 附加要求 1 的原文（票面「预览包 vs 便携包能力差异」节同文）。 */
const REQUIRED_MESSAGE = '预览包不含导出能力（单文件体积门槛），请用便携版'

function baseHost(): RendererHost {
  return {
    runtime: 'electron',
    openExternal: vi.fn(async () => {}),
    toAssetUrl: () => null,
    showMessage: vi.fn(),
  }
}

/** 把 rejection 取回来断言，而不是让 toThrow 做子串匹配——原文要全等。 */
async function rejectionOf(run: () => Promise<never>): Promise<unknown> {
  return run().then(
    () => null,
    (error: unknown) => error,
  )
}

describe('M1-41 预览包导出 stub：诚实失败话术', () => {
  it('renderDocument 拒绝，message 逐字等于规定原文', async () => {
    const error = await rejectionOf(() => renderDocument())

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe(REQUIRED_MESSAGE)
  })

  it('exportHtml 拒绝，同一句原文', async () => {
    const error = await rejectionOf(() => exportHtml())

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe(REQUIRED_MESSAGE)
  })

  it('copy-as-html 的 catch 把 stub 错误兜成状态栏完整话术（不抛、不崩）', async () => {
    const copy = createCopyAsHtml({
      rendererHost: baseHost(),
      docPath: () => null,
      theme: () => 'light',
      // 生产路径：预览构建里 createCopyAsHtml 的默认 render 动态 import 命中
      // stub，renderDocument 抛的就是下面这个错误对象。单测注入同款错误走
      // 同一条 catch（真包在 vitest 里不经过 alias，注入才等价）。
      render: async () => {
        throw new Error(PREVIEW_EXPORT_UNAVAILABLE_MESSAGE)
      },
    })

    const outcome = await copy('# 标题')

    expect(outcome).toEqual({
      kind: 'failed',
      message: `复制为 HTML 失败：${REQUIRED_MESSAGE}`,
    })
  })
})
