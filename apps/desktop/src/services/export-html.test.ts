import { describe, expect, it, vi } from 'vitest'
import type { ExportArtifact, ExportHtmlOptions, ExportResult } from '@md-studio/export'
import {
  createHtmlExporter,
  exportTheme,
  htmlFileName,
  type ExportSink,
} from './export-html'

/**
 * 导出链路（M0-28）。这里锁三件事：
 * ① 产物名与主题从哪来；② 成功/取消/失败三条出口各说什么话，谁都不许抛；
 * ③ 导出渲染确实发生在渲染层这一侧（本模块不 import electron / node，靠测试保证）。
 */

const ARTIFACT: ExportArtifact = {
  html: '<!doctype html><title>笔记</title>',
  title: '笔记',
  warnings: [],
}

function okArtifact(html = ARTIFACT.html): ExportResult<ExportArtifact> {
  return { ok: true, value: { ...ARTIFACT, html } }
}

const REQUEST = { markdown: '# 笔记', docName: '笔记.md', theme: 'light' as const }

function setup(
  render: (options: ExportHtmlOptions) => Promise<ExportResult<ExportArtifact>> = async () =>
    okArtifact(),
  sink: ExportSink = async (name) => ({ name, mode: 'saved' }),
) {
  const renderSpy = vi.fn(render)
  const sinkSpy = vi.fn(sink)
  const exporter = createHtmlExporter({ render: renderSpy, sink: sinkSpy })
  return { exporter, renderSpy, sinkSpy }
}

describe('htmlFileName', () => {
  it('把 Markdown 扩展名换成 .html', () => {
    expect(htmlFileName('笔记.md')).toBe('笔记.html')
    expect(htmlFileName('a.markdown')).toBe('a.html')
    expect(htmlFileName('b.txt')).toBe('b.html')
  })

  it('没有扩展名也补 .html；空名退回「未命名」', () => {
    expect(htmlFileName('草稿')).toBe('草稿.html')
    expect(htmlFileName('   ')).toBe('未命名.html')
  })
})

describe('exportTheme', () => {
  it('亮暗两套都带同名 token，供导出侧烤成单主题 CSS', () => {
    const light = exportTheme('light')
    const dark = exportTheme('dark')
    expect(light.mode).toBe('light')
    expect(dark.mode).toBe('dark')
    expect(Object.keys(light.tokens ?? {})).toEqual(Object.keys(dark.tokens ?? {}))
    expect(light.tokens?.['--md-fg']).not.toBe(dark.tokens?.['--md-fg'])
  })
})

describe('createHtmlExporter', () => {
  it('成功：产物交给 sink，名字是 <标签名>.html，状态栏拿得到文件名', async () => {
    const { exporter, renderSpy, sinkSpy } = setup()

    const outcome = await exporter(REQUEST)

    expect(renderSpy).toHaveBeenCalledTimes(1)
    expect(renderSpy.mock.calls[0]?.[0]).toMatchObject({
      markdown: '# 笔记',
      docPath: '笔记.md',
      theme: { mode: 'light' },
    })
    expect(sinkSpy).toHaveBeenCalledWith('笔记.html', ARTIFACT.html, { theme: 'light' })
    expect(outcome).toEqual({
      kind: 'saved',
      write: { name: '笔记.html', mode: 'saved' },
      warnings: [],
    })
  })

  it('有文档路径时 docPath 用它（相对图片要按真实目录解析）', async () => {
    const { exporter, renderSpy } = setup()

    await exporter({ ...REQUEST, docPath: 'C:\\docs\\笔记.md' })

    expect(renderSpy.mock.calls[0]?.[0].docPath).toBe('C:\\docs\\笔记.md')
  })

  it('渲染报错：不抛，转成可显示的一句「导出失败：…」', async () => {
    const { exporter, sinkSpy } = setup(async () => {
      throw new Error('渲染器炸了')
    })

    await expect(exporter(REQUEST)).resolves.toEqual({
      kind: 'failed',
      message: '导出失败：渲染器炸了',
    })
    expect(sinkSpy).not.toHaveBeenCalled()
  })

  it('导出返回 !ok：用导出侧的中文 message，不自己编', async () => {
    const { exporter, sinkSpy } = setup(async () => ({
      ok: false,
      code: 'EXPORT_RENDER_FAILED',
      message: '正文渲染失败',
    }))

    await expect(exporter(REQUEST)).resolves.toEqual({
      kind: 'failed',
      message: '导出失败：正文渲染失败',
    })
    expect(sinkSpy).not.toHaveBeenCalled()
  })

  it('用户在保存对话框点取消：sink 返回 null → cancelled，不算失败', async () => {
    const { exporter } = setup(async () => okArtifact(), async () => null)

    await expect(exporter(REQUEST)).resolves.toEqual({ kind: 'cancelled' })
  })

  it('写盘失败：剥掉 Electron 的 IPC 包装，只留宿主的中文原因', async () => {
    const { exporter } = setup(async () => okArtifact(), async () => {
      throw new Error(
        "Error invoking remote method 'host:files:save-html': Error: 没有权限读写：C:\\x.html",
      )
    })

    await expect(exporter(REQUEST)).resolves.toEqual({
      kind: 'failed',
      message: '导出失败：没有权限读写：C:\\x.html',
    })
  })

  it('导出侧的降级提示原样带出，状态栏才能说清「几处降级」', async () => {
    const { exporter } = setup(async () => ({
      ok: true,
      value: {
        ...ARTIFACT,
        warnings: [
          { code: 'IMAGE_NOT_EMBEDDED', message: '图片没内联：a.png' },
          { code: 'CODE_HIGHLIGHT_FAILED', message: '代码块高亮失败' },
        ],
      },
    }))

    const outcome = await exporter(REQUEST)

    expect(outcome.kind).toBe('saved')
    expect(outcome.kind === 'saved' ? outcome.warnings : []).toEqual([
      '图片没内联：a.png',
      '代码块高亮失败',
    ])
  })
})
