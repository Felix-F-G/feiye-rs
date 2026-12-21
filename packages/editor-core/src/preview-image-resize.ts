/**
 * M1-239：预览态图片拖角等比缩放。
 *
 * 装配：MarkdownWidget.toDOM 对 kind==='image' 追加（widget-adapter.ts）——把手是
 * editor-core 自有 DOM，不是 widgets 实例的产出；非活动块才有 tile，活动块整块露
 * 源码、无 tile，天然无把手（票面「拖角只在非活动块」）。事件面三重设防：①
 * mousedown preventDefault+stopPropagation（native 选区与 CM 内建都不动）；②
 * ignoreEvent 三张放行分支前置排除（widget-adapter.ts isResizeHandleTarget）——放
 * 给内建会动光标、放给块级/打开映射会翻源码或开图，全违反票面自查「拖角开始光标
 * 不跳位」；③ 拖拽全程 window 级 mousemove/mouseup/keydown，不经 CM 事件链。
 *
 * 写回：松手单事务把 W 写进源码——区间用 posAtDOM(tile) 反查并按 spec.source 逐字
 * 校验（构建后 doc 可能漂移，对不上即放弃），切片交 markdown-core parseFragment ＋
 * serializeImage（语法唯一真相，不手拼字符串）；isolateHistory 'full'（任务框先例
 * preview.ts:741 同款）保证 undo 一步回原宽。引用式图片（`![a][ref]`）parse 产
 * imageReference、写回通道不成立（serializeImage 吃 Image 节点）——无操作回原宽，
 * 形态改写与否待 Chief 裁定（2026-11-29 令面第 4 条报备项）。
 *
 * 取消：ESC 或写回失败一律清掉 img 内联 width，恢复 widget 自身渲染，无事务。
 * 容器边界（Chief 2026-11-29 更正令）：引用块/列表/表格不额外禁止——有 tile 即有
 * 把手；渲染容器的宽度兜底归 Widgets（CSS min(W, 容器可用宽)），拖拽上限取
 * contentDOM 可视宽。
 */
import { isolateHistory } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'
import { imageWidthOf, parseFragment, serializeImage } from '@md-studio/markdown-core'
import { firstImageNodeOf, imageAltUrlOf } from './decorations'

/** 拖角最小宽（px）；下限防拖没。 */
const MIN_WIDTH = 16

export function attachImageResizeHandle(
  root: HTMLElement,
  view: EditorView,
  spec: { readonly source: string },
  signal: AbortSignal,
): void {
  const handle = document.createElement('span')
  handle.className = 'cm-md-image-resize-handle'
  handle.setAttribute('data-md-resize-handle', '')
  handle.setAttribute('aria-label', '拖拽调整图片宽度')
  // 几何样式内联（样式面归 Designer/Host 走类名接管时再挪 styles.css）；root 只加
  // position:relative（无偏移、视觉零变化），给把手当定位基准。
  // 颜色走主题 token（ADR-0005：裸引用、禁字面色、禁兜底）；半透明由 opacity
  // 承载——opacity 不是颜色属性，元素无子内容，观感与原 rgba alpha .55 等值。
  handle.style.cssText =
    'position:absolute;right:-5px;bottom:-5px;width:12px;height:12px;' +
    'border-radius:3px;cursor:nwse-resize;background:var(--md-accent);opacity:.55;'
  root.style.position = 'relative'
  root.appendChild(handle)
  handle.addEventListener(
    'mousedown',
    (event) => {
      if (!(event instanceof MouseEvent) || event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      startDrag(event, root, view, spec, signal)
    },
    { signal },
  )
}

interface DragSession {
  view: EditorView
  root: HTMLElement
  spec: { readonly source: string }
  img: HTMLImageElement
  signal: AbortSignal
  startX: number
  startWidth: number
  maxWidth: number
  width: number
  move: (event: Event) => void
  up: () => void
  key: (event: Event) => void
}

function startDrag(
  event: MouseEvent,
  root: HTMLElement,
  view: EditorView,
  spec: { readonly source: string },
  signal: AbortSignal,
): void {
  const img = root.querySelector('img')
  if (!(img instanceof HTMLImageElement)) return
  // 起始宽：布局宽优先（真机）；取不到（jsdom/未布局）回退源码已写宽度；两者都
  // 拿不到不拖。等比只存宽这一个量，高度交给渲染端按图比例自理。
  const laidOut = img.getBoundingClientRect().width
  const written = writtenWidthOf(spec.source)
  const startWidth = laidOut > 0 ? laidOut : (written ?? 0)
  if (startWidth <= 0) return
  const session: DragSession = {
    view,
    root,
    spec,
    img,
    signal,
    startX: event.clientX,
    startWidth,
    // 拖拽上限＝编辑区可视宽（渲染容器的兜底在 Widgets 的 CSS，不在这里压源码值）。
    maxWidth: view.contentDOM.clientWidth > 0 ? view.contentDOM.clientWidth : Number.POSITIVE_INFINITY,
    width: startWidth,
    move: () => {},
    up: () => {},
    key: () => {},
  }
  session.move = (event) => {
    if (!(event instanceof MouseEvent)) return
    const width = Math.round(
      Math.min(
        session.maxWidth,
        Math.max(MIN_WIDTH, session.startWidth + (event.clientX - session.startX)),
      ),
    )
    if (width === session.width) return
    session.width = width
    img.style.width = `${width}px`
  }
  session.up = () => {
    detach(session)
    // widget 已重建/摘除（doc 变过或滚出视口）：当成取消，不写回。
    if (!session.root.isConnected) return
    if (session.width === session.startWidth) return
    if (!commitResize(session)) restoreImg(session.img)
  }
  session.key = (event) => {
    if (!(event instanceof KeyboardEvent) || event.key !== 'Escape') return
    detach(session)
    restoreImg(session.img)
  }
  // 拖拽监听挂 window 并同时受 widget 生命周期约束：destroy 时 signal abort 自动
  // 摘除，正常收尾由 detach 摘除（两者并存，removeEventListener 对已摘的幂等）。
  const options: AddEventListenerOptions = { signal }
  window.addEventListener('mousemove', session.move, options)
  window.addEventListener('mouseup', session.up, options)
  window.addEventListener('keydown', session.key, options)
}

function detach(session: DragSession): void {
  window.removeEventListener('mousemove', session.move)
  window.removeEventListener('mouseup', session.up)
  window.removeEventListener('keydown', session.key)
}

function restoreImg(img: HTMLImageElement): void {
  img.style.width = ''
}

/** 源码里已写的宽度（等比只存这一个量）；无宽度语法返回 null。 */
function writtenWidthOf(source: string): number | null {
  const image = firstImageNodeOf(parseFragment(source))
  if (image == null) return null
  return imageWidthOf(image as { data?: unknown })?.width ?? null
}

/**
 * 写回：区间反查＋逐字校验，切片走 markdown-core 单点序列化，单事务＋isolate
 * history。返回 false＝区间对不上 / 形态写不回（引用式等）：无事务，调用方恢复
 * img 样式（视觉回到 widget 自身渲染）。
 */
function commitResize(session: {
  view: EditorView
  root: HTMLElement
  spec: { readonly source: string }
  width: number
}): boolean {
  const { view, root, spec } = session
  let pos: number
  try {
    pos = view.posAtDOM(root)
  } catch {
    return false
  }
  const doc = view.state.doc
  const source = spec.source
  const len = source.length
  // posAtDOM 对 replace 区间的反查两端都可能落（CM6 内建），两端各验一次原文。
  // 取字必须 sliceString：Text.slice 返回 Text 片段不是 string，=== 永假（实测踩过）。
  let from = -1
  if (doc.sliceString(pos, pos + len) === source) from = pos
  else if (pos - len >= 0 && doc.sliceString(pos - len, pos) === source) from = pos - len
  if (from < 0) return false
  const to = from + len
  const image = firstImageNodeOf(parseFragment(doc.sliceString(from, to)))
  const altUrl = imageAltUrlOf(image)
  if (!altUrl) return false
  const insert = serializeImage(altUrl, session.width)
  if (insert === source) return false
  view.dispatch({
    changes: { from, to, insert },
    annotations: isolateHistory.of('full'),
    scrollIntoView: false,
  })
  return true
}
