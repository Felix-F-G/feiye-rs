// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { ExportArtifact, ExportResult } from '@md-studio/export'

/**
 * M1-52 装配面：`createHtmlExporter` 默认 render（动态 import 真包）必须把
 * `createAssetLoader` / `createDiagram` 工厂产物传进 `ExportHtmlOptions`。
 * 这里拦住 `@md-studio/export`，capture 传给 `exportHtml` 的 options 断言；
 * 资源读取器本体的行为在 export-assets.test.ts。
 *
 * jsdom 环境（m1-286 起）：默认 render 还要注入编辑期净化器（`editorSanitize()` 拿
 * `window` 建 DOMPurify 适配器），node 环境没有 `window` 会直接抛——被测的就是**生产装配**，
 * 用浏览器环境才是它的真实运行条件；`@md-studio/export` 仍被 mock 掉，不跑真渲染。
 */

const exportHtmlMock = vi.hoisted(() => vi.fn())
vi.mock('@md-studio/export', () => ({ exportHtml: exportHtmlMock }))

// vi.mock 由 vitest 提升到文件顶，下面这条 import 的位置不影响拦截。
import { createHtmlExporter, mergeAssetAssembly } from './export-html'

const ARTIFACT: ExportResult<ExportArtifact> = {
  ok: true,
  value: { html: '<main></main>', title: '笔记', warnings: [] },
}

const REQUEST = {
  markdown: '# 笔记',
  docName: '笔记.md',
  docPath: 'C:\\docs\\笔记.md',
  theme: 'light' as const,
}

describe('createHtmlExporter 资源/图表装配（M1-52）', () => {
  it('每次导出按该次 docPath 现造 assetLoader，连同 diagram 一起传进渲染选项', async () => {
    exportHtmlMock.mockResolvedValue(ARTIFACT)
    const fakeLoader = { load: async () => null }
    const fakeDiagram = { render: async () => '' }
    const createAssetLoader = vi.fn(() => fakeLoader)
    const createDiagram = vi.fn(() => fakeDiagram)
    const exporter = createHtmlExporter({
      sink: async (name) => ({ name, mode: 'saved' }),
      createAssetLoader,
      createDiagram,
    })

    await exporter(REQUEST)

    // 现取：工厂收到的就是本次请求的 docPath，不是建 exporter 时的旧值
    expect(createAssetLoader).toHaveBeenCalledTimes(1)
    expect(createAssetLoader).toHaveBeenCalledWith('C:\\docs\\笔记.md')
    expect(createDiagram).toHaveBeenCalledTimes(1)
    const options = exportHtmlMock.mock.calls[0]?.[0] as Record<string, unknown>
    expect(options.assetLoader).toBe(fakeLoader)
    expect(options.diagram).toBe(fakeDiagram)
  })

  it('没接工厂时（浏览器腿）不注：assetLoader/diagram 保持 undefined，现状不变', async () => {
    exportHtmlMock.mockResolvedValue(ARTIFACT)
    const exporter = createHtmlExporter({ sink: async (name) => ({ name, mode: 'saved' }) })

    await exporter(REQUEST)

    const options = exportHtmlMock.mock.calls[0]?.[0] as Record<string, unknown>
    expect(options.assetLoader).toBeUndefined()
    expect(options.diagram).toBeUndefined()
  })

  it('未保存文档：工厂收到标签名（既有 docPath ?? docName 语义），由 loader 对无基准返回 null', async () => {
    exportHtmlMock.mockResolvedValue(ARTIFACT)
    const createAssetLoader = vi.fn(() => ({ load: async () => null }))
    const exporter = createHtmlExporter({
      sink: async (name) => ({ name, mode: 'saved' }),
      createAssetLoader,
    })

    await exporter({ markdown: '# 笔记', docName: '笔记.md', theme: 'light' })

    expect(createAssetLoader).toHaveBeenCalledWith('笔记.md')
  })
})

describe('mergeAssetAssembly（M1-52 防呆：显式注入不被丢弃）', () => {
  it('工厂只提供一个时，缺的那个回退 options 显式注入，不静默降级成 undefined', () => {
    const explicitDiagram = { render: async () => '' }
    const fakeLoader = { load: async () => null }
    const merged = mergeAssetAssembly(
      { assetLoader: undefined, diagram: explicitDiagram },
      { createAssetLoader: () => fakeLoader },
      'C:\\docs\\笔记.md',
    )

    expect(merged.assetLoader).toBe(fakeLoader)
    expect(merged.diagram).toBe(explicitDiagram)
  })

  it('工厂都缺席：显式注入原样透传，一个字不丢', () => {
    const explicitLoader = { load: async () => null }
    const explicitDiagram = { render: async () => '' }
    const merged = mergeAssetAssembly(
      { assetLoader: explicitLoader, diagram: explicitDiagram },
      {},
      null,
    )

    expect(merged.assetLoader).toBe(explicitLoader)
    expect(merged.diagram).toBe(explicitDiagram)
  })

  it('工厂在场：工厂产物赢（loader 现造口径不变）', () => {
    const explicitLoader = { load: async () => null }
    const fakeLoader = { load: async () => null }
    const merged = mergeAssetAssembly(
      { assetLoader: explicitLoader, diagram: undefined },
      { createAssetLoader: () => fakeLoader },
      'C:\\docs\\a.md',
    )

    expect(merged.assetLoader).toBe(fakeLoader)
  })
})
