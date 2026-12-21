import { dirName } from '@md-studio/host'
import type { ClipboardImage, HostMenuSpec, RendererHost } from '@md-studio/host'

/**
 * 通用宿主能力（ADR-0006）。这里只有 DOM API，没有 Electron / Node 依赖，
 * 所以 Electron 与浏览器预览共用同一份实现；差异靠 runtime 字段表达。
 */

export interface RendererHostOptions {
  readonly showMessage?: (message: string) => void
  readonly openExternal?: (url: string) => Promise<void>
  readonly onBeforeClose?: (hasUnsaved: boolean) => Promise<boolean>
  /**
   * 覆盖资源解析（M0-16）：Electron 下换成 `md-asset://` 版本（`resolveLocalAssetUrl`，
   * 自己取 dirname），因为那里没有「相对根 URL」，`docPath` 是 Windows 绝对路径。
   * 不传时走本文件的 `resolveAssetUrl`（浏览器腿）：docPath 必须是合法 URL。
   */
  readonly toAssetUrl?: RendererHost['toAssetUrl']
  // —— M1-1 右键菜单能力组（browser runtime 不传，字段不挂 = MenuHost 侧 `?` 可缺）——
  readonly popupMenu?: (items: readonly HostMenuSpec[]) => Promise<string | null>
  readonly copyText?: (text: string) => Promise<void>
  readonly openPath?: (path: string) => Promise<void>
  readonly showItemInFolder?: (path: string) => Promise<void>
  readonly copyImageToClipboard?: (path: string) => Promise<void>
  readonly writeClipboardHtml?: (html: string, text: string) => Promise<void>
  /**
   * M1-82 剪贴板取图兜底：Electron 下接主进程（`clipboard.read()` → nativeImage → PNG）；
   * 浏览器 runtime 不传（paste 事件本身带图片文件，没有额外兜底通道）。
   */
  readonly readClipboardImage?: () => Promise<ClipboardImage | null>
}

/** 任何带 scheme 或 `//` 开头的地址（远程 / data: / file: 等）。 */
const ABSOLUTE_SRC = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i

/**
 * Windows 盘符路径（`C:\x`、`C:/x`、裸 `C:`）。
 *
 * 单字母盘符会被 URL 解析当成 scheme（`C:/docs/a.md` → scheme `c:`、opaque path），
 * 所以这条路必须自己先拦：既不能当图片地址透传，也不能当 URL base 用（M1-90）。
 */
const DRIVE_PATH = /^[a-zA-Z]:(?:[\\/]|$)/

/** 能当 base 的 docPath：带 scheme 且是层级形态（`file:///…`、`md-asset:///…`、`https://…`）。 */
const HIERARCHICAL_DOC = /^[a-z][a-z\d+.-]*:\/\//i

/**
 * 把 Markdown 里的图片地址解析成可加载 URL（M1-90 契约，Chief 裁定 2026-11-17 四条）。
 *
 * - 语义固定：**相对资产 + 文档文件路径 → 可加载 URL 或 null**，永不返回带盘符反斜杠的伪 URL；
 * - 远程 / data: / 协议地址原样返回；盘符绝对路径不当协议透传（浏览器读不到本地文件）；
 * - base 取 `docPath` 的 **dirname**，不许拿文件名当目录（旧写法 `a.md/img/x.png` 在 POSIX
 *   上也是错的，只因 Chromium 对 `C:\…` 形态 base 不抛错才一直没暴露——Node 会抛、Chromium
 *   不抛，跨运行时解析行为不许外推）；
 * - docPath 不是合法 URL（盘符路径 / 无 scheme 相对路径）时返回 null，由 widget 落
 *   `.md-image--unresolved` 占位——这是期望行为，不是缺陷；
 * - 不做 `file://` 探测（ADR-0006：不偷偷读本地文件）。
 */
export function resolveAssetUrl(src: string, docPath: string | null): string | null {
  const trimmed = src.trim()
  if (trimmed === '') return null
  // 先拦盘符路径：`C:\x.png` 会被 ABSOLUTE_SRC 当成 `C:` 协议原样透传出去（坏 src）
  if (DRIVE_PATH.test(trimmed)) return null
  if (ABSOLUTE_SRC.test(trimmed)) return trimmed
  if (!docPath) return null

  const doc = docPath.trim()
  if (doc === '' || DRIVE_PATH.test(doc) || !HIERARCHICAL_DOC.test(doc)) return null
  try {
    // base 必须是能解析的完整 URL：`http://` 这类残形态按「拿不到 base」处理
    new URL(doc)
  } catch {
    return null
  }

  const dir = dirName(doc)
  const base = dir.endsWith('/') ? dir : `${dir}/`
  try {
    const resolved = new URL(trimmed.replace(/\\/g, '/'), base)
    // 契约①：反斜杠 opaque path 一律当解析失败（Chromium 对畸形 base 不抛错）
    if (resolved.href.includes('\\')) return null
    return resolved.href
  } catch {
    return null
  }
}

function defaultShowMessage(message: string): void {
  if (typeof window === 'undefined') return
  window.alert(message)
}

export function createRendererHost(
  runtime: RendererHost['runtime'],
  options: RendererHostOptions = {},
): RendererHost {
  const host: RendererHost = {
    runtime,

    async openExternal(url: string): Promise<void> {
      if (options.openExternal) {
        await options.openExternal(url)
        return
      }
      // Electron 下 W0-5 会换成 shell.openExternal IPC；浏览器预览就是新标签
      if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer')
    },

    toAssetUrl: options.toAssetUrl ?? resolveAssetUrl,

    showMessage(message: string): void {
      ;(options.showMessage ?? defaultShowMessage)(message)
    },

    async onBeforeClose(hasUnsaved: boolean): Promise<boolean> {
      if (options.onBeforeClose) return options.onBeforeClose(hasUnsaved)
      return !hasUnsaved
    },
  }
  // M1-82：剪贴板取图是可选能力，只按存在性挂（`RendererHost` 上 `?` 可缺语义）
  const withClipboard: RendererHost = options.readClipboardImage
    ? { ...host, readClipboardImage: options.readClipboardImage }
    : host
  return attachMenuCapabilities(withClipboard, options)
}

/**
 * M1-1：右键菜单能力组按存在性挂载（browser 不传 → 字段缺失 → MenuHost `?` 语义）。
 * 结构钉：editor-core `MenuSpec[]` 在此赋给 `readonly HostMenuSpec[]`，两侧结构漂移
 * 编译即红（contracts.ts 保持零 editor-core 依赖，靠 TS 结构类型互认）。
 */
export function attachMenuCapabilities(
  host: RendererHost,
  options: RendererHostOptions,
): RendererHost {
  if (
    options.popupMenu === undefined &&
    options.copyText === undefined &&
    options.openPath === undefined &&
    options.showItemInFolder === undefined &&
    options.copyImageToClipboard === undefined &&
    options.writeClipboardHtml === undefined
  ) {
    return host
  }
  return {
    ...host,
    popupMenu: options.popupMenu,
    copyText: options.copyText,
    openPath: options.openPath,
    showItemInFolder: options.showItemInFolder,
    copyImageToClipboard: options.copyImageToClipboard,
    writeClipboardHtml: options.writeClipboardHtml,
  }
}
