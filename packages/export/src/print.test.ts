/**
 * M1-4 PDF 导出——打印样式面（print seam 扩展，票面验收「print 片段断言」）。
 *
 * 三个公开 seam（与 Host 的接口，见群内对齐帖）：
 * - `composeHtml(doc, mode, { print: true })`：打印变体派生（body 类 + 片段内联）；
 * - `printPageDefaults`：printToPDF 纸张/边距参数单源；
 * - `composePrintHeaderFooter`：页眉页脚模板串（printToPDF 模板不继承文档 CSS，必须内联样式）。
 *
 * 真实分页/页码/不切断是 Electron 主进程能力，容器测不到（票面诚实边界）——
 * 这里钉的是结构：片段作用域、模板串形状、参数值与 themes token 的同步。
 */
import { tokensFor } from '@md-studio/themes'
import { parseDocument } from '@md-studio/markdown-core'
import { describe, expect, it } from 'vitest'
import { composeHtml, renderDocument } from './index'
import { PRINT_CSS, composePrintHeaderFooter, printPageDefaults } from './print'
import type { ResolvedTheme } from './index'

const lightTheme: ResolvedTheme = {
  id: 'light',
  mode: 'light',
  tokens: tokensFor('light'),
}

describe('print 片段（M1-4，md-export--print 变体）', () => {
  it('片段每条规则都锁在 .md-export--print 作用域下，不外溢屏幕态', () => {
    // 每个规则块恰好一个选择器（:is() 收敛逗号），块数必须等于带作用域前缀的块数——
    // 谁往片段里加一条裸选择器，这条就红。
    const blocks = PRINT_CSS.split('}').filter((part) => part.includes('{'))
    expect(blocks.length).toBeGreaterThan(0)
    for (const block of blocks) {
      const selector = block.slice(0, block.indexOf('{'))
      expect(selector, `片段规则越出 print 作用域：${selector.trim()}`).toContain(
        '.md-export--print',
      )
    }
  })

  it('色彩保真：printBackground 之外补 print-color-adjust，代码块/表头/公式底色进 PDF', () => {
    expect(PRINT_CSS).toContain('-webkit-print-color-adjust: exact')
    expect(PRINT_CSS).toContain('print-color-adjust: exact')
  })

  it('长文档分页质量：段落孤行/寡行下限', () => {
    expect(PRINT_CSS).toContain('orphans: 3')
    expect(PRINT_CSS).toContain('widows: 3')
  })

  it('宽代码换行不裁切：pre 压掉 Shiki 内联 overflow-x:auto，长行折行', () => {
    // Shiki 的 <pre style> 自带 overflow-x:auto（内联样式压过普通规则，必须 !important）；
    // 纸上没有横向滚动，宽行要么折行要么静默裁切。
    expect(PRINT_CSS).toContain('overflow-x: visible !important')
    expect(PRINT_CSS).toContain('white-space: pre-wrap')
  })

  it('composeHtml print: true 内联片段，print: false 屏幕产物零增量', async () => {
    const ast = parseDocument('# 打印\n\n正文\n').ast
    const doc = await renderDocument(ast, { theme: lightTheme, docPath: 'C:\\docs\\demo.md' })

    const printHtml = composeHtml(doc, 'light', { print: true })
    expect(printHtml).toContain('<body class="md-export md-export--print">')
    expect(printHtml).toContain('print-color-adjust: exact')

    const screenHtml = composeHtml(doc, 'light')
    expect(screenHtml).toContain('<body class="md-export">')
    expect(screenHtml).not.toContain('print-color-adjust')
    expect(screenHtml).not.toContain('md-export--print')
  })
})

describe('printPageDefaults（printToPDF 参数单源）', () => {
  it('A4 + 上下 20mm / 左右 18mm，inch 预换算供 printToPDF 直接用', () => {
    expect(printPageDefaults.paper).toBe('A4')
    expect(printPageDefaults.marginMm).toEqual({ top: 20, right: 18, bottom: 20, left: 18 })
    expect(printPageDefaults.marginsInches.marginTop).toBeCloseTo(20 / 25.4, 12)
    expect(printPageDefaults.marginsInches.marginBottom).toBeCloseTo(20 / 25.4, 12)
    expect(printPageDefaults.marginsInches.marginLeft).toBeCloseTo(18 / 25.4, 12)
    expect(printPageDefaults.marginsInches.marginRight).toBeCloseTo(18 / 25.4, 12)
  })

  it('与 themes 的 --md-print-margin token 同值（同步钉：token 改值这里必红）', () => {
    // token 口径 '20mm 18mm' = 上下 20 / 左右 18（margin: top right bottom left 的两值简写）。
    const tokenValue = tokensFor('light')['--md-print-margin']
    const parts = tokenValue.split(/\s+/)
    expect(parts).toHaveLength(2)
    expect(Number.parseFloat(parts[0] ?? '')).toBe(printPageDefaults.marginMm.top)
    expect(printPageDefaults.marginMm.bottom).toBe(printPageDefaults.marginMm.top)
    expect(Number.parseFloat(parts[1] ?? '')).toBe(printPageDefaults.marginMm.left)
    expect(printPageDefaults.marginMm.right).toBe(printPageDefaults.marginMm.left)
  })
})

describe('composePrintHeaderFooter（printToPDF 页眉页脚模板）', () => {
  it('header 带 title/date、footer 带页码/总页数，全部内联样式', () => {
    const { headerTemplate, footerTemplate } = composePrintHeaderFooter()
    // printToPDF 模板不继承文档 CSS，任何规则都必须内联（票面「模板串」断言口径）。
    expect(headerTemplate).toContain('class="title"')
    expect(headerTemplate).toContain('class="date"')
    expect(headerTemplate).toContain('style=')
    expect(headerTemplate).toContain('font-size')
    expect(footerTemplate).toContain('class="pageNumber"')
    expect(footerTemplate).toContain('class="totalPages"')
    expect(footerTemplate).toContain('style=')
    expect(footerTemplate).toContain('font-size')
  })

  it('注入类 span 保持空——内容由 Chromium 从打印页 <title> 注入，烤文本会被覆盖', () => {
    const { headerTemplate, footerTemplate } = composePrintHeaderFooter()
    expect(headerTemplate).toContain('<span class="title"></span>')
    expect(headerTemplate).toContain('<span class="date"')
    expect(footerTemplate).toContain('<span class="pageNumber"></span>')
    expect(footerTemplate).toContain('<span class="totalPages"></span>')
    expect(footerTemplate).not.toContain('1</span>') // 页码值不许预烤
  })

  it('文字色与字体随主题 token 走（单源，不硬编码灰）', () => {
    const light = composePrintHeaderFooter({ mode: 'light' })
    const dark = composePrintHeaderFooter({ mode: 'dark' })
    expect(light.footerTemplate).toContain(tokensFor('light')['--md-fg-muted'])
    expect(dark.footerTemplate).toContain(tokensFor('dark')['--md-fg-muted'])
    expect(light.footerTemplate).toContain(tokensFor('light')['--md-font-family'])
  })
})
