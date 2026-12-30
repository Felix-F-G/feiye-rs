import { describe, expect, it, vi } from 'vitest'
import type { ExportArtifact, ExportHtmlOptions, ExportResult } from '@md-studio/export'
import type { HostFileBridge } from '../shared/api'
import {
  createHostPdfSink,
  createPdfExporter,
  createPrintPdfSink,
  pdfFileName,
} from './export-pdf'

/**
 * PDF 导出的渲染层链路锁（M1-4）。与 export-html.test.ts 同一套形状，锁三件事：
 * ① 产物名 `笔记.pdf`；② render 确实拿 `print: true`（打印版式由 composeHtml 走
 * `md-export--print`，渲染层不许手拼 HTML——票面纪律）；③ 交主进程的是
 * `files.exportPdf`（隐窗 printToPDF），不是 `files.saveHtml`。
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

function fakeFiles(exportPdf: HostFileBridge['exportPdf']): HostFileBridge {
  return {
    open: vi.fn(),
    save: vi.fn(),
    saveHtml: vi.fn(),
    exportPdf,
    readText: vi.fn(),
    initialFile: vi.fn(),
    onOpenRequested: vi.fn(() => () => undefined),
    onOpenDialogRequested: vi.fn(() => () => undefined),
    onSaveRequested: vi.fn(() => () => undefined),
    onSaveAsRequested: vi.fn(() => () => undefined),
    onExportRequested: vi.fn(() => () => undefined),
    onExportPdfRequested: vi.fn(() => () => undefined),
    setDirtyCount: vi.fn(),
    onCloseDiscarded: vi.fn(() => () => undefined),
    openExternal: vi.fn(),
  } as unknown as HostFileBridge
}

function setup(
  render: (options: ExportHtmlOptions) => Promise<ExportResult<ExportArtifact>> = async () =>
    okArtifact(),
  exportPdf: HostFileBridge['exportPdf'] = async (input) => ({
    name: input.suggestedName,
    path: `C:\\docs\\${input.suggestedName}`,
  }),
) {
  const renderSpy = vi.fn(render)
  const exportPdfSpy = vi.fn(exportPdf)
  const exporter = createPdfExporter({ files: fakeFiles(exportPdfSpy), render: renderSpy })
  return { exporter, renderSpy, exportPdfSpy }
}

describe('pdfFileName', () => {
  it('把 Markdown 扩展名换成 .pdf', () => {
    expect(pdfFileName('笔记.md')).toBe('笔记.pdf')
    expect(pdfFileName('a.markdown')).toBe('a.pdf')
    expect(pdfFileName('b.txt')).toBe('b.pdf')
  })

  it('没有扩展名也补 .pdf；空名退回「未命名」', () => {
    expect(pdfFileName('草稿')).toBe('草稿.pdf')
    expect(pdfFileName('   ')).toBe('未命名.pdf')
  })
})

describe('createHostPdfSink', () => {
  it('成功：suggestedName 带着产物名交主进程，mode 与导出同源', async () => {
    const sink = vi.fn(
      async (input: { suggestedName: string; mode?: string }) => ({
        name: input.suggestedName,
        path: `C:\\docs\\${input.suggestedName}`,
      }),
    )
    const files = fakeFiles(sink as unknown as HostFileBridge['exportPdf'])

    const written = await createHostPdfSink(files)('笔记.pdf', '<html></html>', {
      theme: 'dark',
    })

    expect(sink).toHaveBeenCalledWith({
      suggestedName: '笔记.pdf',
      html: '<html></html>',
      mode: 'dark',
    })
    expect(written).toEqual({ name: '笔记.pdf', mode: 'saved' })
  })

  it('没有 context 就不带 mode（主进程侧由 composePrintHeaderFooter 兜底）', async () => {
    const sink = vi.fn(async (input: { suggestedName: string }) => ({
      name: input.suggestedName,
      path: `C:\\docs\\${input.suggestedName}`,
    }))
    const files = fakeFiles(sink as unknown as HostFileBridge['exportPdf'])

    await createHostPdfSink(files)('笔记.pdf', '<html></html>')

    expect(sink).toHaveBeenCalledWith({ suggestedName: '笔记.pdf', html: '<html></html>' })
  })

  it('主进程返回 null（用户取消对话框）→ null，不算错误', async () => {
    const files = fakeFiles(vi.fn(async () => null))
    await expect(createHostPdfSink(files)('笔记.pdf', '<html></html>')).resolves.toBeNull()
  })
})

describe('createPdfExporter', () => {
  it('render 拿到 print: true（打印版式走既有管线，不另拼 HTML）', async () => {
    const { exporter, renderSpy } = setup()

    await exporter(REQUEST)

    expect(renderSpy).toHaveBeenCalledTimes(1)
    expect(renderSpy.mock.calls[0]?.[0].print).toBe(true)
  })

  it('成功：打印版 HTML 交给 files.exportPdf，名字是 <标签名>.pdf，mode 与导出同源', async () => {
    const { exporter, exportPdfSpy } = setup()

    const outcome = await exporter(REQUEST)

    expect(exportPdfSpy).toHaveBeenCalledWith({
      suggestedName: '笔记.pdf',
      html: ARTIFACT.html,
      mode: 'light',
    })
    expect(outcome).toEqual({
      kind: 'saved',
      write: { name: '笔记.pdf', mode: 'saved' },
      warnings: [],
    })
  })

  it('用户在保存对话框点取消：exportPdf 返回 null → cancelled', async () => {
    const { exporter } = setup(async () => okArtifact(), async () => null)

    await expect(exporter(REQUEST)).resolves.toEqual({ kind: 'cancelled' })
  })

  it('渲染报错：不抛，转成可显示的一句「导出失败：…」', async () => {
    const { exporter } = setup(async () => {
      throw new Error('渲染器炸了')
    })

    await expect(exporter(REQUEST)).resolves.toEqual({
      kind: 'failed',
      message: '导出失败：渲染器炸了',
    })
  })

  it('写盘失败：剥掉 Electron 的 IPC 包装，只留宿主的中文原因', async () => {
    const { exporter } = setup(async () => okArtifact(), async () => {
      throw new Error(
        "Error invoking remote method 'host:files:export-pdf': Error: 磁盘空间不足：C:\\x.pdf",
      )
    })

    await expect(exporter(REQUEST)).resolves.toEqual({
      kind: 'failed',
      message: '导出失败：磁盘空间不足：C:\\x.pdf',
    })
  })

  it('导出侧的降级提示原样带出', async () => {
    const { exporter } = setup(async () => ({
      ok: true,
      value: {
        ...ARTIFACT,
        warnings: [{ code: 'IMAGE_NOT_EMBEDDED', message: '图片没内联：a.png' }],
      },
    }))

    const outcome = await exporter(REQUEST)
    expect(outcome.kind).toBe('saved')
    expect(outcome.kind === 'saved' ? outcome.warnings : []).toEqual(['图片没内联：a.png'])
  })
})

describe('createPrintPdfSink（R7-1 2.0.8 Tauri 打印/PDF，A 路线）', () => {
  it('打印版 HTML 交给打印对话框（print），名字是 <标签名>.pdf，返回 saved', async () => {
    const print = vi.fn(async (_html: string) => {})
    const sink = createPrintPdfSink({ print })

    const written = await sink('笔记.pdf', '<html>print</html>', { theme: 'light' })

    expect(print).toHaveBeenCalledWith('<html>print</html>')
    expect(written).toEqual({ name: '笔记.pdf', mode: 'saved' })
  })

  it('打印失败 → 抛出可显示错误（exporter 转成 failed「导出失败：…」）', async () => {
    const print = vi.fn(async () => {
      throw new Error('打印失败：打印视图没有就绪')
    })
    const exporter = createPdfExporter({
      sink: createPrintPdfSink({ print }),
      render: async () => okArtifact(),
    })

    await expect(exporter(REQUEST)).resolves.toEqual({
      kind: 'failed',
      message: '导出失败：打印失败：打印视图没有就绪',
    })
  })

  it('Tauri 装配：不传 files、传 sink 也能建 exporter（render 拿 print: true）', async () => {
    const print = vi.fn(async (_html: string) => {})
    const renderSpy = vi.fn(async (_options: ExportHtmlOptions) => okArtifact())
    const exporter = createPdfExporter({
      sink: createPrintPdfSink({ print }),
      render: renderSpy,
    })

    const outcome = await exporter(REQUEST)

    expect(renderSpy.mock.calls[0]?.[0].print).toBe(true)
    expect(outcome).toEqual({
      kind: 'saved',
      write: { name: '笔记.pdf', mode: 'saved' },
      warnings: [],
    })
  })
})
