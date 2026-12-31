/**
 * M1-1：editor-core `MenuHost` 的 app 侧组装（票面钉死落在 apps/desktop 层）。
 *
 * editor-core 只依赖 `MenuHost` 窄接口；这里把它适配到 `RendererHost`——组合根
 * （services/index.ts）已把主进程右键菜单桥挂进 RendererHost 的六个可选方法，
 * 本模块不直接碰 `window.host`。菜单模型 `MenuSpec` 与 `HostMenuSpec` 靠 TS
 * 结构类型互认（renderer-host.test.ts 有双向 assignability 钉），不逐字段搬运。
 *
 * 图片地址口径（票尾记）：Core 传进来的 `hit.url` 是**源码原文**——
 * - `md-asset://`（已解析图片的渲染态 src）先经 `assetUrlToPath` 反解成 Windows
 *   绝对路径（M1-53 机制A：反斜杠、盘符大写、编码段解码、查询串剔除）；反解不出
 *   再走下面两条。没有这步，已解析图片四条动作全废（`shell.openPath('md-asset://…')` 必败）。
 * - 远程/协议地址与 Windows 绝对路径原样交给主进程；
 * - 相对地址按「文档所在目录」解析成 Windows 绝对路径（`..` 爬到盘根就停；
 *   未保存文档没有基准，原样上交，由主进程侧报错）；
 * - 不做 URL 解码、不改写大小写、不碰 OneDrive 语义。
 */
import type { MenuHost, MenuSpec } from '@md-studio/editor-core'
import {
  assetUrlToPath,
  dirName,
  isWindowsAbsolutePath,
  joinWindows,
  type RendererHost,
} from '@md-studio/host'
import { createCopyAsHtml, type CopyAsHtmlDeps } from './copy-as-html'

export interface MenuHostOptions {
  readonly rendererHost: RendererHost
  /** R7-1（A 方案）：tauri 走渲染层自绘菜单；缺省 electron。 */
  readonly runtime?: 'electron' | 'tauri' | 'browser'
  /**
   * R7-1：自绘菜单弹层（tauri 传入；返回被点项 id / Esc 失焦 null）。
   * 缺省回落 rendererHost.popupMenu（electron 原生 Menu.popup）。
   */
  readonly popupMenu?: (
    items: readonly MenuSpec[],
    position?: { readonly x: number; readonly y: number },
  ) => Promise<string | null>
  /** 激活标签路径；未保存标签 null。每次动作现取，不缓存。 */
  readonly docPath: () => string | null
  /** 编辑器当前亮暗（导出同款单主题烤色，ADR-0005）。 */
  readonly theme: () => 'light' | 'dark'
  /** 选区源码切片（MarkdownEditorHandle.sliceText，同一 offset 坐标系）。 */
  readonly sliceText: (from: number, to: number) => string
  /** 单测注入 fake；生产走 createCopyAsHtml 的动态 import（shiki/KaTeX 不进首屏）。 */
  readonly render?: CopyAsHtmlDeps['render']
  /**
   * 相对 .md 链接的宿主打开通道（M1-54 病根二，Typora 语义：进编辑器）。
   * 实现接「打开文件」既有通道（App 侧 workspace.readFile → openWithReread）；
   * 读不到就抛，由 through() 转状态栏显式提示。未注入＝状态栏显式提示，不静默。
   * `meta.anchorStripped`：链接带 `#fragment`（如 `./a.md#sec`），路径已剥锚点——
   * 保留给旧调用与旧断言面（形状不变），新代码请读 `meta.fragment`。
   * `meta.fragment`：剥下来的 fragment 原样串（不含 `#`、未解码；`a.md#` 是空串）。
   * 有它时渲染侧等首屏就绪后按 M1-208 同一套口径滚到该节（只滚不改光标）。
   */
  readonly openDocument?: (
    absolutePath: string,
    meta?: { readonly anchorStripped?: boolean; readonly fragment?: string },
  ) => Promise<void> | void
  /**
   * 文档内锚点（M1-208）：纯 `#slug` 链接由渲染侧就地跳转——这里只把判定层剥好的
   * slug 原样交出去（不解码、不解析 slug 规则），滚动与「没找到」的可见提示都在
   * 渲染侧（同一份 `headingIds()` 口径 + 同一条状态栏）。
   * 未注入＝状态栏显式提示，不静默（浏览器腿不装配 menuHost）。
   */
  readonly openAnchor?: (anchor: string) => void
  /** R7-6 2.1.1：右键「格式 → 字体 → 自定义…」输入框通道；未注入＝菜单项静默不动。 */
  readonly promptFontFamily?: () => Promise<string | null>
}

const ABSOLUTE_URL = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i
const MD_DOCUMENT = /\.(?:md|markdown)$/i

/**
 * 图片「打开/复制/在文件夹中显示」的地址解析。
 * 与渲染层的 resolveAssetUrl 是两码事：那条产 URL（md-asset://），这条产文件系统路径。
 */
export function resolveImageSrc(src: string, docPath: string | null): string {
  const value = src.trim()
  // M1-53 机制A：已解析图片的 src 是 `md-asset://`，先反解（asset-url.ts 白名单口径，
  // 编码穿越一律 null）；反解不出的走原有分支。反解输出是幂等的 Windows 绝对路径，
  // 与适配层内三处既有 `resolveImageSrc` 双保险叠加不冲突。
  const fromAssetUrl = assetUrlToPath(value)
  if (fromAssetUrl !== null) return fromAssetUrl
  if (value === '' || ABSOLUTE_URL.test(value) || isWindowsAbsolutePath(value)) return value
  if (docPath === null) return value
  let current = dirName(docPath)
  for (const segment of value.split(/[\\/]/)) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      const parent = dirName(current)
      if (parent !== current) current = parent // 顶到盘根就停，不越界
      continue
    }
    current = joinWindows(current, segment)
  }
  return current
}

/** 桥调用失败 → 状态栏一句话：右键动作不许静默失败，也不留 unhandled rejection。 */
async function through(
  run: () => Promise<void> | void,
  failLabel: string,
  rendererHost: RendererHost,
): Promise<void> {
  try {
    await run()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    rendererHost.showMessage(`${failLabel}：${message}`)
  }
}

/**
 * 「打开链接」分派（M1-54 病根二，票面机制节）：editor-core 不懂文件系统与协议白名单，
 * 语义分派全在这层——
 * - 文档内锚点 `#sec`（M1-208）：本文档的标题锚点，交渲染侧就地跳，本层只剥 `#`；
 *   判定层不做 slug 解析，真相源是 markdown-core `headingIds()`；
 * - `file:` / 相对非 md 资源：显式「暂不支持」提示，零静默（范围裁定：资源打开留后续票）；
 * - 网页链接（http/https/mailto 等绝对 URL）：照旧交主进程白名单 openExternal，白名单
 *   拒绝经 through() 上状态栏；URL 自带 `#fragment` 是网页语义，原样保留不剥；
 * - 相对/绝对磁盘路径的 `.md`/`.markdown`：按 Typora 语义走宿主文档通道进编辑器
 *   （未保存文档没有基准 → 显式提示）。磁盘路径尾部的 `#fragment` 不是路径的一部分
 *   （双轴评审订正：`[跳转](./a.md#sec)` 是文档链接——剥锚点后判 .md、开剥后路径）。
 *   M1-234 起 fragment 不再丢：跟着文档一起透传给渲染侧，由渲染侧等首屏就绪再滚；
 *   本层只切串，不解析、不解码。
 */
type OpenLinkPlan =
  | { readonly kind: 'external'; readonly url: string }
  | { readonly kind: 'in-page'; readonly anchor: string }
  | {
      readonly kind: 'document'
      readonly path: string
      readonly anchorStripped: boolean
      /**
       * M1-234：磁盘路径尾部的 fragment **原样**透传（不带 `#`、不解码）——本层不做
       * slug 解析，真相源仍是 markdown-core `headingIds()`（解码与归一在渲染侧
       * `anchorSlugOf` 一处）。没有 fragment 时为 null。
       */
      readonly fragment: string | null
    }
  | { readonly kind: 'unsupported'; readonly message: string }

function planOpenLink(url: string, docPath: string | null): OpenLinkPlan {
  const value = url.trim()
  if (value === '') return { kind: 'unsupported', message: '链接为空，无法打开' }
  // M1-208：纯 `#slug` 是**本文档内**的标题锚点（不是跨文档 fragment）——交给渲染侧
  // 就地跳，判定层只剥 `#`；空锚点（`#`）同样出口，由渲染侧报「没找到」。
  if (value.startsWith('#')) return { kind: 'in-page', anchor: value.slice(1) }
  if (/^file:/i.test(value)) return { kind: 'unsupported', message: '暂不支持打开 file: 链接' }
  // Windows 磁盘路径（盘符/UNC）先于通用 scheme 判断：`C:` 会被 ABSOLUTE_URL 当协议吃掉
  if (!isWindowsAbsolutePath(value) && ABSOLUTE_URL.test(value)) {
    return { kind: 'external', url: value }
  }
  // 本地路径语义：第一个 `#` 起是 fragment（URL 语义，同 asset-url.ts 口径），不属路径
  const hash = value.indexOf('#')
  const base = hash === -1 ? value : value.slice(0, hash)
  // M1-234：fragment 原样切下来（不含 `#`、不解码）随路径透传，`a.md#` 是空 fragment
  const fragment = hash === -1 ? null : value.slice(hash + 1)
  const resolved = resolveImageSrc(base, docPath)
  if (!MD_DOCUMENT.test(resolved)) {
    return { kind: 'unsupported', message: '暂不支持打开该链接（仅支持网页链接与 Markdown 文档）' }
  }
  if (!isWindowsAbsolutePath(resolved)) {
    return { kind: 'unsupported', message: '未保存文档的相对链接没有基准路径，无法打开' }
  }
  return { kind: 'document', path: resolved, anchorStripped: hash !== -1, fragment }
}

async function runOpenLink(
  url: string,
  options: MenuHostOptions,
  rendererHost: RendererHost,
): Promise<void> {
  const plan = planOpenLink(url, options.docPath())
  if (plan.kind === 'external') {
    await rendererHost.openExternal(plan.url)
    return
  }
  if (plan.kind === 'in-page') {
    if (!options.openAnchor) {
      // 装配缺件也不许静默（浏览器腿不装配 menuHost，真到这儿是接错线）
      rendererHost.showMessage(`暂时跳不到这一节：「${plan.anchor}」`)
      return
    }
    options.openAnchor(plan.anchor)
    return
  }
  if (plan.kind === 'document') {
    if (!options.openDocument) {
      // 双轴评审订正：用户可见文案不出现内部说法（「宿主」「通道」）
      rendererHost.showMessage(`暂时打不开这个本地文档：${plan.path}`)
      return
    }
    // 无锚点不传第二参：普通打开的调用形状与旧宿主/断言面零变化
    // M1-234：带 fragment 时把 fragment 一起交渲染侧（`anchorStripped` 保留不变，
    // 两字段同时在场；空 fragment `a.md#` 也原样给，滚不滚由渲染侧判）
    if (plan.fragment !== null) {
      await options.openDocument(plan.path, { anchorStripped: true, fragment: plan.fragment })
    } else {
      await options.openDocument(plan.path)
    }
    return
  }
  rendererHost.showMessage(plan.message)
}

export function createMenuHost(options: MenuHostOptions): MenuHost {
  const { rendererHost } = options
  const copyAsHtmlCommand = createCopyAsHtml({
    rendererHost,
    docPath: options.docPath,
    theme: options.theme,
    ...(options.render ? { render: options.render } : {}),
  })
  return {
    runtime: options.runtime ?? 'electron',
    ...(options.promptFontFamily === undefined ? {} : { promptFontFamily: options.promptFontFamily }),
    popupMenu: (items, position) =>
      options.popupMenu
        ? options.popupMenu(items, position)
        : (rendererHost.popupMenu?.(items) ?? Promise.resolve(null)),
    // M1-54 病根二：分派＋through() 包装（原先是唯一未接 through 的桥调用——白名单
    // throw 被 void 吞成静默无反应）。预览 Ctrl+点击入口（App.openLink）共用本通道。
    openExternal: (url) => through(() => runOpenLink(url, options, rendererHost), '打开链接失败', rendererHost),
    // R7-1 修（2.0.2 C-6）：Windows 组策略可禁用 PowerShell（os error 786）→ 宿主写剪贴板失败；
    // 回落 WebView 的 navigator.clipboard.writeText（菜单点击是用户手势；localhost/tauri 安全上下文）。
    copyText: (text) =>
      through(
        async () => {
          try {
            if (rendererHost.copyText) {
              await rendererHost.copyText(text)
              return
            }
          } catch (error) {
            const fallback = navigator.clipboard?.writeText
            if (typeof fallback === 'function') {
              await fallback.call(navigator.clipboard, text)
              return
            }
            throw error
          }
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text)
            return
          }
          throw new Error('当前环境不支持写剪贴板')
        },
        '复制失败',
        rendererHost,
      ),
    // M1-53 机制B（editor-core 唯一新 seam）：「复制图片路径」等图片动作交 host 前的
    // 宿主解析器；docPath 每次调用现取，不缓存（切标签/未保存即时生效）。
    resolveImagePath: (src) => resolveImageSrc(src, options.docPath()),
    openPath: (raw) =>
      through(
        () => rendererHost.openPath?.(resolveImageSrc(raw, options.docPath())),
        '打开失败',
        rendererHost,
      ),
    showItemInFolder: (raw) =>
      through(
        () => rendererHost.showItemInFolder?.(resolveImageSrc(raw, options.docPath())),
        '打开所在文件夹失败',
        rendererHost,
      ),
    copyImageToClipboard: (raw) =>
      through(
        () => rendererHost.copyImageToClipboard?.(resolveImageSrc(raw, options.docPath())),
        '复制图片失败',
        rendererHost,
      ),
    copyAsHtml: (from, to) =>
      copyAsHtmlCommand(options.sliceText(from, to)).then((outcome) => {
        if (outcome.kind === 'failed') rendererHost.showMessage(outcome.message)
      }),
  }
}
