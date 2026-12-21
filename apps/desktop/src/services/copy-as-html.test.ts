import { describe, expect, it, vi } from 'vitest'
import type { RendererHost } from '@md-studio/host'
import { createCopyAsHtml } from './copy-as-html'

function baseHost(overrides: Partial<RendererHost> = {}): RendererHost {
  return {
    runtime: 'electron',
    openExternal: vi.fn(async () => {}),
    toAssetUrl: () => null,
    showMessage: vi.fn(),
    ...overrides,
  }
}

describe('createCopyAsHtml（M1-1 复制为 HTML 编排）', () => {
  it('Electron：渲染片段走主进程双 flavor 桥，选区原文进 text/plain', async () => {
    const writeClipboardHtml = vi.fn(async (_html: string, _text: string) => {})
    const render = vi.fn(async () => '<p><strong>粗体</strong></p>')
    const rendererHost = baseHost({ writeClipboardHtml })
    const copy = createCopyAsHtml({
      rendererHost,
      docPath: () => 'C:\\docs\\note.md',
      theme: () => 'light',
      render,
    })

    const outcome = await copy('# 标题\n\n**粗体**')

    expect(outcome).toEqual({ kind: 'copied' })
    expect(render).toHaveBeenCalledWith('# 标题\n\n**粗体**', 'C:\\docs\\note.md', 'light')
    expect(writeClipboardHtml).toHaveBeenCalledWith('<p><strong>粗体</strong></p>', '# 标题\n\n**粗体**')
  })

  it('未保存标签没有 docPath：渲染基准退回「未命名文档.md」', async () => {
    const render = vi.fn(async () => '<p>x</p>')
    const copy = createCopyAsHtml({
      rendererHost: baseHost({ writeClipboardHtml: vi.fn(async () => {}) }),
      docPath: () => null,
      theme: () => 'light',
      render,
    })

    await copy('正文')

    expect(render).toHaveBeenCalledWith('正文', '未命名文档.md', 'light')
  })

  it('theme 闭包在调用时取值：切到暗色后复制拿到 dark', async () => {
    const render = vi.fn(async () => '<p>x</p>')
    let mode: 'light' | 'dark' = 'light'
    const copy = createCopyAsHtml({
      rendererHost: baseHost({ writeClipboardHtml: vi.fn(async () => {}) }),
      docPath: () => null,
      theme: () => mode,
      render,
    })

    await copy('a')
    mode = 'dark'
    await copy('b')

    expect(render).toHaveBeenNthCalledWith(1, 'a', '未命名文档.md', 'light')
    expect(render).toHaveBeenNthCalledWith(2, 'b', '未命名文档.md', 'dark')
  })

  it('浏览器 runtime：ClipboardItem 双 flavor 写 navigator.clipboard', async () => {
    const written: Array<Record<string, Blob>> = []
    class FakeClipboardItem {
      constructor(readonly data: Record<string, Blob>) {}
    }
    vi.stubGlobal('ClipboardItem', FakeClipboardItem)
    vi.stubGlobal('navigator', {
      clipboard: {
        write: vi.fn(async (items: FakeClipboardItem[]) => {
          written.push(...items.map((item) => item.data))
        }),
      },
    })
    try {
      // 无 writeClipboardHtml = browser 语义
      const copy = createCopyAsHtml({
        rendererHost: baseHost(),
        docPath: () => null,
        theme: () => 'light',
        render: async () => '<p>x</p>',
      })

      const outcome = await copy('正文')

      expect(outcome).toEqual({ kind: 'copied' })
      const item = written[0]
      expect(item).toBeDefined()
      expect(Object.keys(item ?? {}).sort()).toEqual(['text/html', 'text/plain'])
      await expect(item?.['text/html']?.text()).resolves.toBe('<p>x</p>')
      await expect(item?.['text/plain']?.text()).resolves.toBe('正文')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('主进程桥拒绝：不抛，落 failed 并带上主进程的短句', async () => {
    const copy = createCopyAsHtml({
      rendererHost: baseHost({
        writeClipboardHtml: vi.fn(async () => {
          throw new Error('写剪贴板失败')
        }),
      }),
      docPath: () => null,
      theme: () => 'light',
      render: async () => '<p>x</p>',
    })

    const outcome = await copy('x')

    expect(outcome).toEqual({ kind: 'failed', message: '复制为 HTML 失败：写剪贴板失败' })
  })

  it('浏览器剪贴板被拒（窗口失焦等）：同样落 failed，不留 unhandled rejection', async () => {
    vi.stubGlobal('ClipboardItem', class {
      constructor(public data: Record<string, Blob>) {}
    })
    vi.stubGlobal('navigator', {
      clipboard: {
        write: vi.fn(async () => {
          throw new Error('Document is not focused.')
        }),
      },
    })
    try {
      const copy = createCopyAsHtml({
        rendererHost: baseHost(),
        docPath: () => null,
        theme: () => 'light',
        render: async () => '<p>x</p>',
      })

      const outcome = await copy('x')

      expect(outcome).toEqual({ kind: 'failed', message: '复制为 HTML 失败：Document is not focused.' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('render 抛非 Error 值：String() 进 failed message', async () => {
    const copy = createCopyAsHtml({
      rendererHost: baseHost({ writeClipboardHtml: vi.fn(async () => {}) }),
      docPath: () => null,
      theme: () => 'light',
      render: async () => {
        throw 'boom'
      },
    })

    const outcome = await copy('x')

    expect(outcome).toEqual({ kind: 'failed', message: '复制为 HTML 失败：boom' })
  })

  it('生产 render（动态 import export 包）：标题与段落渲染出语义 HTML', async () => {
    const writeClipboardHtml = vi.fn(async (_html: string, _text: string) => {})
    const copy = createCopyAsHtml({
      rendererHost: baseHost({ writeClipboardHtml }),
      docPath: () => 'C:\\docs\\note.md',
      theme: () => 'light',
    })

    const outcome = await copy('# 大标题\n\n正文一段。')

    expect(outcome).toEqual({ kind: 'copied' })
    const html = writeClipboardHtml.mock.calls[0]?.[0] ?? ''
    expect(html).toContain('<h1')
    expect(html).toContain('大标题')
    expect(html).toContain('正文一段。')
  })
})
