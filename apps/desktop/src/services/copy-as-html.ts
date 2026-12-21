/**
 * 「复制为 HTML」编排（M1-1，票面钉死落 apps/desktop 层）：
 * 选区源码 → markdown-core 解析 → `@md-studio/export` 渲染片段 → 写剪贴板
 * text/html + text/plain。
 *
 * 两条硬约束：
 * - **editor-core 绝不 import `@md-studio/export`**（依赖方向，boundaries 会红）——
 *   editor-core 只回调 `MenuHost.copyAsHtml(from, to)`，本模块是那个回调的实现。
 * - **`@md-studio/export` 只动态 import**（W0-9 同款约束）：shiki/KaTeX 很重，
 *   不能因为右键菜单的存在进首屏 bundle。
 *
 * 图片口径：`imageMode: 'link'` 保留原 URL 不内联 data URI——剪贴板是临时通道，
 * 塞 base64 大图没有收益；HTML 片段与导出的 link 模式同形（票尾已记）。
 */
import { parseDocument } from '@md-studio/markdown-core'
import type { RendererHost } from '@md-studio/host'
import { exportTheme } from './export-html'

export type CopyAsHtmlOutcome =
  | { readonly kind: 'copied' }
  | { readonly kind: 'failed'; readonly message: string }

export interface CopyAsHtmlDeps {
  readonly rendererHost: RendererHost
  /** 相对图片的解析基准；与导出链路同口径（未保存标签传 null，renderDocument 兜底）。 */
  readonly docPath: () => string | null
  /** 跟编辑器当前亮暗（单主题烤色，ADR-0005）。 */
  readonly theme: () => 'light' | 'dark'
  /** 单测注入 fake；生产走动态 import（shiki/KaTeX 不进首屏）。 */
  readonly render?: (markdown: string, docPath: string, mode: 'light' | 'dark') => Promise<string>
}

/** 浏览器 runtime 的剪贴板写入：ClipboardItem 双 flavor（Electron 走主进程桥）。 */
async function writeClipboardInBrowser(html: string, text: string): Promise<void> {
  await navigator.clipboard.write([
    new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([text], { type: 'text/plain' }),
    }),
  ])
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message
  return String(error)
}

/**
 * 建「复制为 HTML」命令体。不抛：状态栏/提示要的是一条能显示的话，
 * 异常穿进菜单点击回调只会变成没人接的 unhandled rejection。
 */
export function createCopyAsHtml(
  deps: CopyAsHtmlDeps,
): (markdown: string) => Promise<CopyAsHtmlOutcome> {
  const render: NonNullable<CopyAsHtmlDeps['render']> =
    deps.render ??
    (async (markdown, docPath, mode) => {
      const { renderDocument } = await import('@md-studio/export')
      const { ast, frontMatter } = parseDocument(markdown)
      const rendered = await renderDocument(
        ast,
        {
          theme: exportTheme(mode),
          docPath: docPath,
          source: markdown,
          imageMode: 'link',
        },
        frontMatter,
      )
      return rendered.bodyHtml
    })

  return async function copyAsHtml(markdown: string): Promise<CopyAsHtmlOutcome> {
    try {
      const mode = deps.theme()
      const docPath = deps.docPath()
      const html = await render(markdown, docPath ?? '未命名文档.md', mode)
      if (deps.rendererHost.writeClipboardHtml !== undefined) {
        // Electron：主进程 clipboard 无焦点要求，菜单点击回调里也稳。
        await deps.rendererHost.writeClipboardHtml(html, markdown)
      } else {
        // 浏览器 runtime：ClipboardItem 双 flavor；焦点丢失会 reject，照实报失败。
        await writeClipboardInBrowser(html, markdown)
      }
      return { kind: 'copied' }
    } catch (error) {
      return { kind: 'failed', message: `复制为 HTML 失败：${messageOf(error)}` }
    }
  }
}
