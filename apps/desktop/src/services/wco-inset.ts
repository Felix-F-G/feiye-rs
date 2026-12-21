/**
 * WCO 安全区量测（M1-50，ued.md §8.3）：env(titlebar-area-right) 退役，JS 量测接管。
 *
 * 病根（bug4 取证，Host 2026-11-16 群报）：真机 125% 缩放下 env 疑按物理像素解析，
 * `calc(100% - env(...))` 得负 → max 兜底 16px → `.app__meta` 提示语伸进原生 WCO
 * 按钮区约八成。量测链：`getTitlebarAreaRect()` ＋ `geometrychange` ＋ `resize` →
 * `insetRight = innerWidth - rect.right` → 根元素 CSS 变量 `--shell-wco-inset-right`
 * （与 `--shell-titlebar-height` 同类的运行时注入变量，非主题 token）。
 *
 * styles.css 消费 `max(16px, var(--shell-wco-inset-right, 0px))`：
 * - 浏览器腿（API 缺 → 变量恒缺省；API 在但 titlebar-area 满宽 → 0px）→ 16px，
 *   与旧 env fallback 可观察行为等价（m1-6 e2e 钉不动）。
 * - win32 真机由量测给真实值；env 在 125% 缩放下不可信（取证实测走 16px 兜底）。
 */

/**
 * 量测算式（纯函数，可单测）。
 * 非法帧（rect 缺、right≤0、right>innerWidth、非有限数、innerWidth≤0）返回 null
 * ＝当帧不采用、保留上一帧——真机异常帧宁可沿旧值，不许把变量写坏。
 */
export function computeWcoInsetRight(
  innerWidth: number,
  titlebarRight: number | null | undefined,
): number | null {
  if (!(innerWidth > 0)) return null
  if (titlebarRight === null || titlebarRight === undefined || !Number.isFinite(titlebarRight)) {
    return null
  }
  if (titlebarRight <= 0 || titlebarRight > innerWidth) return null
  return innerWidth - titlebarRight
}

/** 标题行内的一段可拖区域（左闭右开，单位 px，相对标题行左边缘）。 */
export interface TitlebarDragSpan {
  readonly left: number
  readonly width: number
}

/**
 * 标题行拖动区几何（M1-157，纯函数，可单测）。
 *
 * 病根：`.app__bar` 整条是 `-webkit-app-region: drag`，而 drag 区**不把 click
 * 交给子元素**——顶栏左上角那颗单入口按钮若不从拖动区里扣掉，点它没反应。
 * 两个动作要配套：按钮自己声明 `no-drag`（styles.css `.appmenu` 段），
 * 且把「可拖区域」算成按钮左右两段——按钮矩形一个像素都不进拖动区测试
 * （Chief #25126 ①：`wco-inset.ts` 计算避让坐标时不得把它算进拖动区）。
 *
 * 非法入参（宽度非正／非有限）按「整条可拖」防御：宁可整条可拖，也不给出
 * 一个把按钮误算进去的负数区间。
 */
export function computeTitlebarDragSpans(
  barWidth: number,
  triggerLeft: number,
  triggerWidth: number,
): readonly TitlebarDragSpan[] {
  if (!Number.isFinite(barWidth) || barWidth <= 0) return []
  const whole: readonly TitlebarDragSpan[] = [{ left: 0, width: barWidth }]
  if (!Number.isFinite(triggerLeft) || !Number.isFinite(triggerWidth) || triggerWidth <= 0) {
    return whole
  }
  const left = Math.min(Math.max(0, triggerLeft), barWidth)
  // 右边缘按**未裁剪**的左坐标＋宽度算，再夹进标题行：按钮左半截滑出窗时，
  // 可拖区域从它真实的可见右边缘开始，不多占（也不负宽）。
  const right = Math.min(Math.max(triggerLeft + triggerWidth, 0), barWidth)
  const spans: TitlebarDragSpan[] = []
  if (left > 0) spans.push({ left: 0, width: left })
  if (right < barWidth) spans.push({ left: right, width: barWidth - right })
  return spans
}

/**
 * 最小契约面：不直接引用 DOM lib 的 WindowControlsOverlay 类型（lib 版本差异大，
 * 探测存在性 ＋ 方法形状，缺了当浏览器腿走）。
 */
interface WcoOverlay {
  getTitlebarAreaRect(): DOMRect | undefined | null
  addEventListener(type: 'geometrychange', listener: () => void): void
  removeEventListener(type: 'geometrychange', listener: () => void): void
}

function getOverlay(nav: Navigator): WcoOverlay | null {
  const wco = (nav as { windowControlsOverlay?: WcoOverlay }).windowControlsOverlay
  return wco && typeof wco.getTitlebarAreaRect === 'function' ? wco : null
}

/**
 * 安装量测（main.tsx 首渲染前调一次）：立即测一帧（首帧即生效，不闪遮），
 * geometrychange ＋ resize 都接；返回卸载函数（产品入口不调，测试用）。
 */
export function installWcoInsetMeter(target: Window = window): () => void {
  const docEl = target.document.documentElement
  const measure = (): void => {
    const overlay = getOverlay(target.navigator)
    if (!overlay) return // 浏览器腿：API 缺 → 变量恒缺省 → CSS fallback 16px
    const rect = overlay.getTitlebarAreaRect()
    const inset = computeWcoInsetRight(target.innerWidth, rect ? rect.right : null)
    if (inset === null) return // 非法帧：不采用、保留上一帧
    docEl.style.setProperty('--shell-wco-inset-right', `${inset}px`)
  }
  measure()
  const overlay = getOverlay(target.navigator)
  overlay?.addEventListener('geometrychange', measure)
  target.addEventListener('resize', measure)
  return () => {
    overlay?.removeEventListener('geometrychange', measure)
    target.removeEventListener('resize', measure)
  }
}
