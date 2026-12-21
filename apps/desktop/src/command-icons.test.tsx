/**
 * M1-170：命令栏图标契约（几何出处＝`design-lab/look-dev-v1/CMD-ICONS-1.6.md` §2）。
 *
 * 钉的是**不变量**，不是像素美术：栏上 10 颗（M1-271 加「格式」、M1-272 加「查找」后的终态）
 * 16px 档图标的 viewBox 就是尺寸本身
 * （不做运行时缩放）、描边 1.6px（M1-170 票面订正 2026-11-27：原「2px 像素对齐
 * 硬下限」被观感拍板覆盖为 1.6，订正节为唯一权威指路）、颜色一律
 * `currentColor`（hover/active 改 color 时图标跟着变）、装饰性图形不进可访问树。
 * 美术细节（齿轮辐条等）不在断言面里——那属于设计规格，改图应改规格并落订正。
 *
 * 用 react-dom/server 渲染成静态 SVG 字符串（node 环境，无需 jsdom）：
 * 这里没有布局，只有「产出的是什么元素、带什么属性」。
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import {
  ExportHtmlIcon,
  ExportPdfIcon,
  FolderIcon,
  FindIcon,
  FormatIcon,
  MoreIcon,
  OpenIcon,
  SaveIcon,
  SettingsIcon,
  SidebarIcon,
  ViewCaretIcon,
  ViewIcon,
  type CommandIcon,
} from './command-icons'

/** 设计稿「图形 ↔ 按钮位」：终态 9 项（M1-227 第③步：托盘 `export` 已删，
 *  导出照稿拆两颗 `export-html`／`export-pdf` 常驻本表吃共用检查；
 *  M1-271 加 `format`，位置照栏上顺序在 `save` 之后）。
 *  M1-192 §4.6：侧栏钮从命令栏撤除，`SidebarIcon` 移出「栏上集合」但导出保留
 *  （设计资产，将来视图下拉要加「侧栏」项时直接复用）。 */
const ALL_ICONS: readonly [string, CommandIcon][] = [
  ['open', OpenIcon],
  ['folder', FolderIcon],
  ['save', SaveIcon],
  ['format', FormatIcon],
  ['find', FindIcon],
  ['export-html', ExportHtmlIcon],
  ['export-pdf', ExportPdfIcon],
  ['view', ViewIcon],
  ['settings', SettingsIcon],
  ['more', MoreIcon],
]

function markupOf(icon: CommandIcon): string {
  return renderToStaticMarkup(icon())
}

describe('命令栏图标 10 颗（M1-170／M1-192；M1-227 终态；M1-271 加「格式」；M1-272 加「查找」）', () => {
  it('恰好 10 颗＝8+2（M1-271「格式」、M1-272「查找」入表），名字与设计稿的图形一一对应（sidebar 已随钮撤出栏上集合）', () => {
    expect(ALL_ICONS).toHaveLength(10)
    expect(ALL_ICONS.map(([name]) => name)).toEqual([
      'open',
      'folder',
      'save',
      'format',
      'find',
      'export-html',
      'export-pdf',
      'view',
      'settings',
      'more',
    ])
  })

  it.each(ALL_ICONS)('%s：16px 档 = viewBox 0 0 16 16、width/height 16、不缩放', (_name, icon) => {
    const markup = markupOf(icon)
    expect(markup).toContain('viewBox="0 0 16 16"')
    expect(markup).toContain('width="16"')
    expect(markup).toContain('height="16"')
    // 不许出现 transform/scale 之类的运行时缩放（每档独立 viewBox 是设计稿口径）。
    expect(markup).not.toContain('transform')
  })

  it.each(ALL_ICONS)('%s：描边 1.6px（M1-170 订正：观感拍板覆盖 2px 硬下限）且颜色走 currentColor（不许写死颜色）', (_name, icon) => {
    const markup = markupOf(icon)
    expect(markup).toContain('stroke="currentColor"')
    expect(markup).toContain('stroke-width="1.6"')
    expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    expect(markup).not.toMatch(/rgb\(|rgba\(/)
  })

  it.each(ALL_ICONS)('%s：装饰性——aria-hidden 且 focusable=false（可访问名归按钮文字）', (_name, icon) => {
    const markup = markupOf(icon)
    expect(markup).toContain('aria-hidden="true"')
    expect(markup).toContain('focusable="false"')
    expect(markup).not.toContain('role="img"')
  })

  it.each(ALL_ICONS.filter(([name]) => name !== 'folder'))('%s：有几何内容（不是空壳 svg）', (_name, icon) => {
    const markup = markupOf(icon)
    const shapes = (markup.match(/<(path|rect|circle|line|polyline|polygon)\b/g) ?? []).length
    expect(shapes).toBeGreaterThanOrEqual(2)
  })

  it('folder：单轮廓是设计决定（照稿仅一条闭合 path），相等断言钉住防退化', () => {
    const markup = markupOf(FolderIcon)
    const shapes = (markup.match(/<(path|rect|circle|line|polyline|polygon)\b/g) ?? []).length
    expect(shapes).toBe(1)
  })

  it('SidebarIcon 导出保留且仍是合格图标（撤钮不撤设计资产）', () => {
    expect(typeof SidebarIcon).toBe('function')
    const markup = markupOf(SidebarIcon)
    expect(markup).toContain('viewBox="0 0 16 16"')
    expect(markup).toContain('stroke="currentColor"')
    expect(markup).toContain('aria-hidden="true"')
  })

  it('「更多」＝三点实心圆（设计稿 more- 的全部几何）', () => {
    const markup = markupOf(MoreIcon)
    expect((markup.match(/<circle\b/g) ?? []).length).toBe(3)
    expect((markup.match(/fill="currentColor"/g) ?? []).length).toBe(3)
  })
})

/**
 * M1-274：设置图标＝H3 八齿锥形深齿齿轮（`design-lab/commandbar-1.7/CMD-BAR-PLAN.md` §8.1）。
 *
 * 这道门对的是**「稿错照错」回归**：前身是「圆环＋8 根辐条」的小太阳，且注释写着
 * 「照稿 index.html:200 逐字」——所以只断言「有几何内容」拦不住它回来。这里反向钉
 * 辐条 path 串必须查无，正向钉齿轮的两组弧（齿顶 r6.45×8、齿根 r4.65×8）与孔 r2。
 */
describe('M1-274 设置图标＝八齿锥形深齿齿轮', () => {
  it('辐条串查无：小太阳的 8 根辐条 path 不许再出现（回归即红）', () => {
    const markup = markupOf(SettingsIcon)
    expect(markup).not.toContain('M8 2.2v1.4')
    expect(markup).not.toContain('M4 4l1 1')
    expect(markup).not.toContain('M12 4l-1 1')
  })

  it('齿轮形：齿顶弧 r6.45×8 ＋ 齿根弧 r4.65×8 ＝ 16 段弧、8 齿', () => {
    const markup = markupOf(SettingsIcon)
    expect((markup.match(/A6\.45 6\.45/g) ?? []).length).toBe(8)
    expect((markup.match(/A4\.65 4\.65/g) ?? []).length).toBe(8)
    expect((markup.match(/A/g) ?? []).length).toBe(16)
    // 齿顶窄于齿根（锥形深齿）：齿顶弧端点 x 7.14..8.86（宽 1.72），齿根弧端点更开。
    expect(markup).toContain('d="M7.14 1.61A6.45 6.45')
  })

  it('中心孔 r2.0：一颗 circle、无辐条 path（只有齿轮那一条 path）', () => {
    const markup = markupOf(SettingsIcon)
    expect((markup.match(/<circle\b/g) ?? []).length).toBe(1)
    expect(markup).toContain('r="2"')
    expect((markup.match(/<path\b/g) ?? []).length).toBe(1)
  })
})

/**
 * M1-272：查找图标＝放大镜（`CMD-BAR-PLAN.md` §8.2：circle r4.2 ＋ 柄）。
 *
 * 只钉形状签名：一颗 circle（r4.2）＋ 一条 45° 柄。它在栏上排第 5 位（格式之后），
 * 与「导出」「打开」那种文档形彻底不同类——这两条正是 16px 下可辨识的机读面。
 */
describe('M1-272 查找图标＝放大镜', () => {
  it('镜圈 r4.2 一颗 ＋ 45° 柄一条，无其它几何', () => {
    const markup = markupOf(FindIcon)
    expect((markup.match(/<circle\b/g) ?? []).length).toBe(1)
    expect(markup).toContain('r="4.2"')
    expect((markup.match(/<path\b/g) ?? []).length).toBe(1)
    expect(markup).toContain('M10.15 10.15 13.2 13.2')
    expect((markup.match(/<(rect|line|polyline|polygon)\b/g) ?? []).length).toBe(0)
  })
})

/**
 * M1-226：视图按钮后挂的 caret。它是稿里唯一一颗**非 16px 档**（`viewBox 0 0 12 12`），
 * 所以**不进 `ALL_ICONS`**——那 9 条断言一字不改（上一条 describe 照旧），几何在这里单列。
 * 渲染尺寸 10px 与 `opacity .65` 在 `styles.css` 的 `.app__cmd-caret`（稿 `.caret` 规则），
 * 这一层是样式、node 环境量不到，不在这里自证。
 */
describe('M1-226 视图 caret（M1-170 规格 §D：稿有、实现缺的那颗）', () => {
  it('几何照稿逐字：viewBox 0 0 12 12、描边 1.4、round、`M3 4.5 6 7.5 9 4.5` 一条折线', () => {
    const markup = markupOf(ViewCaretIcon)
    expect(markup).toContain('viewBox="0 0 12 12"')
    expect(markup).toContain('width="12"')
    expect(markup).toContain('height="12"')
    expect(markup).toContain('stroke-width="1.4"')
    expect(markup).toContain('stroke-linecap="round"')
    expect(markup).toContain('stroke="currentColor"')
    expect(markup).toContain('d="M3 4.5 6 7.5 9 4.5"')
    // 一条折线，不是两段拼出来的（稿是一句 `M…L…L…`）
    expect((markup.match(/<path\b/g) ?? []).length).toBe(1)
  })

  it('装饰性：aria-hidden ＋ focusable=false（按钮可访问名仍只有「视图」二字）', () => {
    const markup = markupOf(ViewCaretIcon)
    expect(markup).toContain('aria-hidden="true"')
    expect(markup).toContain('focusable="false"')
    expect(markup).not.toContain('role="img"')
  })

  it('不进 ALL_ICONS：10 顆 16px 档的断言面不受这颗影响（集合仍是 10 项）', () => {
    expect(ALL_ICONS.map(([, icon]) => icon)).not.toContain(ViewCaretIcon)
    expect(ALL_ICONS).toHaveLength(10)
  })
})

describe('导出两颗（M1-170 订正：照稿拆分；已入 ALL_ICONS，托盘 export 已随 M1-227 第③步退场）', () => {
  it.each([
    ['export-html', ExportHtmlIcon],
    ['export-pdf', ExportPdfIcon],
  ] as const)('%s：16px 档契约同全集（viewBox／尺寸／不缩放／currentColor／1.6／装饰性）', (_name, icon) => {
    const markup = markupOf(icon)
    expect(markup).toContain('viewBox="0 0 16 16"')
    expect(markup).toContain('width="16"')
    expect(markup).toContain('height="16"')
    expect(markup).not.toContain('transform')
    expect(markup).toContain('stroke="currentColor"')
    expect(markup).toContain('stroke-width="1.6"')
    expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    expect(markup).not.toMatch(/rgb\(|rgba\(/)
    expect(markup).toContain('aria-hidden="true"')
    expect(markup).toContain('focusable="false"')
  })

  it('文档形与折角逐字同稿，唯一差别＝横线（HTML h4／PDF h2.5）', () => {
    const html = markupOf(ExportHtmlIcon)
    const pdf = markupOf(ExportPdfIcon)
    for (const markup of [html, pdf]) {
      expect(markup).toContain('M4 2.5h5l3 3v8H4Z')
      expect(markup).toContain('M9 2.5v3h3')
      expect((markup.match(/<path\b/g) ?? []).length).toBe(3)
    }
    expect(html).toContain('M6 9.5h4')
    expect(pdf).toContain('M6 9.5h2.5')
    expect(html).not.toContain('M6 9.5h2.5')
    expect(pdf).not.toContain('"M6 9.5h4"')
  })
})
