/**
 * 图片渲染（DESIGN §1.8、§2.3）。
 *
 * 纯字符串输出：不读文件、不碰 DOM、不发网络请求——URL 只经 `env.resolveAsset` 解析。
 * 解析不到（浏览器没有 `baseUrl`、跨目录、`file://` 受限）→ `unresolved` 占位，
 * 绝不抛、不出破图、不阻塞输入（ADR-0006）。
 */
import { imageWidthOf } from '@md-studio/markdown-core'
import { escapeHtml, REMOTE_URL, UNSAFE_SCHEME } from './escape'
import type { RenderView } from './types'

interface ImageNode {
  url: string
  alt?: string | null
  title?: string | null
  /** mdast `data` 原样透传；宽度注记的形状与合法性只经 `imageWidthOf` 判（单一读法）。 */
  data?: unknown
}

/** 解析出可加载的 URL；`null` 表示走占位降级。 */
export function resolveImageSrc(url: string, view: RenderView): string | null {
  if (url.length === 0 || UNSAFE_SCHEME.test(url)) return null
  // 外链：设置可关掉（关掉即占位）。有 resolver 时先问 resolver——导出侧把 loader
  // 读到的 data URI（含远程图内联，M1-52 ②）经 resolveAsset 送进来，null 即落占位；
  // 编辑期适配器对远程 URL 恒等返回（asset-url.ts / renderer-host.ts），行为不变。
  if (REMOTE_URL.test(url)) {
    if (view.env.settings.remoteImages === false) return null
    const resolver = view.env.resolveAsset
    if (resolver === undefined) return url
    return resolver(url, view.env.baseUrl ?? null)
  }
  // data:image/* 原样使用
  if (url.startsWith('data:image/')) return url
  return view.env.resolveAsset?.(url, view.env.baseUrl ?? null) ?? null
}

function renderPlaceholder(node: ImageNode, withLink: boolean): string {
  const alt = node.alt ?? ''
  const label = alt.length > 0 ? alt : node.url
  const link = withLink
    ? `<a class="md-image-src" href="${escapeHtml(node.url)}" data-md-action="open-link">${escapeHtml(label)}</a>`
    : ''
  return [
    '<span class="md-image md-image--unresolved" data-md-state="unresolved">',
    `<span class="md-image-alt">${escapeHtml(alt)}</span>`,
    link,
    '</span>',
  ].join('')
}

/**
 * 宽度注记 → 内联 style（M1-239 渲染面）：`min(Wpx, 100%)` 把「按 W 渲染」与
 * 「不破容器」收进同一条声明——W 大于容器可用宽时被 100% 夹住，引用块、列表、
 * 表格单元格同规则（容器钳制走 CSS，不做容器排除，Chief 2026-11-29 裁定）。
 * 高度不设：`.md-image` 的 `height: auto` 保等比，宽高比走图片固有比例。
 *
 * 兜底（回归红线＝无注记时一个像素不变）：`imageWidthOf` 已挡非数字与非有限数；
 * 这里再挡 0、负数与非纯十进制表示（`String` 产科学计数的巨型值拼进 CSS 是非法
 * 声明）——一律返回空串，输出与无宽度注记完全一致。
 */
function imageWidthStyle(image: ImageNode): string {
  const attr = imageWidthOf(image)
  // `!(w > 0)` 一并挡 0、负数与 NaN（NaN > 0 为假），不依赖 imageWidthOf 的有限数前置过滤。
  if (attr === null || !(attr.width > 0)) return ''
  const px = String(attr.width)
  if (!/^[0-9]+(?:\.[0-9]+)?$/.test(px)) return ''
  return ` style="width:min(${px}px, 100%)"`
}

export function renderImage(image: ImageNode, view: RenderView): string {
  // 不安全协议：不解析、不出链接（`href="javascript:…"` 本身就是注入面）
  if (image.url.length === 0 || UNSAFE_SCHEME.test(image.url))
    return renderPlaceholder(image, false)

  const src = resolveImageSrc(image.url, view)
  if (src === null) return renderPlaceholder(image, true)

  const alt = escapeHtml(image.alt ?? '')
  const title = image.title ? ` title="${escapeHtml(image.title)}"` : ''
  const width = imageWidthStyle(image)
  return `<img class="md-image" src="${escapeHtml(src)}" alt="${alt}"${title}${width} loading="lazy" referrerpolicy="no-referrer">`
}

/**
 * M1-92：img 挂载后加载失败（CSP 拦截、文件被移走）的降级占位——与同步解析失败
 * 同形（含 `open-link`，保住「点开看源」路径），调用方是 instance 的 error 监听，
 * 只在 DOM 层替换，不进导出字符串面（导出走不到 error 事件）。
 */
export function imageErrorFallbackHtml(image: ImageNode): string {
  return renderPlaceholder(image, true)
}
