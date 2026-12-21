/**
 * M0-34 seam / 缓存测试共用的语料（`decorations.block.test.ts` 与 `decorations.cached.test.ts`）。
 * 只被测试文件 import，产品路径不引用。
 */
import type { WidgetDescriptor, WidgetKind, WidgetRegistry } from './widget-api'

export interface CorpusEntry {
  readonly name: string
  readonly doc: string
  /** 注册这些 widget 后再跑（缺省空注册表 = 全部走降级路径）。 */
  readonly widgets?: readonly WidgetKind[]
  /** 命中该子串的位置加一档光标，让中间块处于活动态。 */
  readonly probe?: string
}

export const CORPUS: readonly CorpusEntry[] = [
  { name: '标题与行内标记', doc: '# 标题\n\n段落 *强调* **加粗** `code` [链接](https://a.example/x)\n' },
  {
    name: '嵌套引用、引用内标题、嵌套列表与表格',
    doc: '> 引用\n> > 嵌套\n> # 引用里的标题\n\n- 一\n  - 二\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n',
    probe: '> > 嵌套',
  },
  {
    name: '脚注（含未定义）与引用式链接定义',
    doc: '正文[^a] 与未定义[^x]\n\n[^a]: 定义 A\n\n[r]: https://ref.example\n\n[see https://x.example][r]\n',
  },
  {
    name: '行内公式、行内 HTML、注释与围栏内 #',
    doc: '段落 $x^2$ 与 <b>粗</b> 与 <!-- 注释 -->\n\n```js\nconst a = 1\n# 不是标题\n```\n',
    probe: 'const a = 1',
  },
  { name: 'Setext、图片、TOC、任务列表', doc: 'Setext 标题\n===\n\n![图](a.png)\n\n[TOC]\n\n- [ ] 待办\n' },
  { name: 'front matter', doc: '---\ntitle: "x"\n---\n\n# 后文\n', probe: 'title' },
  { name: '空 front matter', doc: '---\n---\n\n正文\n' },
  { name: '数学块有 widget', doc: '$$\n\\frac{1}{2}\n$$\n', widgets: ['math-block'] },
  { name: '数学块无 widget（样式壳）', doc: '$$\n\\frac{1}{2}\n$$\n' },
  { name: '表格有 widget', doc: '| a | b |\n| --- | --- |\n| 1 | 2 |\n', widgets: ['table'] },
  {
    // 块级 widget 扩到整行后，引用前缀 marker 必须被剔除（否则插件跨行 replace 抛错）。
    name: '引用里的表格 widget 压 marker',
    doc: '> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n',
    widgets: ['table'],
  },
  { name: 'mermaid 有 widget', doc: '```mermaid\ngraph TD\nA-->B\n```\n', widgets: ['mermaid'] },
  { name: 'mermaid 无 widget（代码壳）', doc: '```mermaid\ngraph TD\nA-->B\n```\n' },
  {
    name: 'details 含空行（一个块只出一个 widget）',
    doc: '<details>\n<summary>s</summary>\n\n内容\n\n</details>\n',
    widgets: ['html'],
  },
  { name: '纯注释块', doc: '<!-- 注释 -->\n', widgets: ['html'] },
  { name: '空行分隔的两段 HTML', doc: '<div>a</div>\n\n<div>b</div>\n', widgets: ['html'] },
  { name: '行内元素投影', doc: '段 <kbd>x</kbd> 与 <b>y</b>\n', widgets: ['html'] },
  { name: '欠闭合 HTML', doc: '<div>\n内容没有闭合\n', widgets: ['html'] },
  { name: '三层嵌套引用', doc: '> 1\n> > 2\n> > > 3\n' },
  { name: '有序、宽松与任务混排', doc: '1. 一\n\n2. 二\n\n- [x] 完\n- [ ] 待\n' },
  { name: '紧嵌套列表三层', doc: '- 一\n  - 二\n    - 三\n' },
  { name: '分隔线独行与引用内', doc: '---\n\n> ---\n' },
  { name: '缩进代码块', doc: '段前\n\n    const a = 1\n' },
  { name: '波浪线围栏与 info string', doc: '~~~ts\ncode\n~~~\n' },
  { name: '空围栏块', doc: '```\n```\n' },
  { name: '字符实体与未知实体', doc: '&amp; &copy; &#128; &notareal; &lt;\n' },
  {
    name: '自动链接、裸 URL 与转义',
    doc: '<https://a.example> 裸 https://b.example \\*not em\\*\n',
    probe: 'https://b.example',
  },
  { name: '硬转行', doc: '上一行\\\n下一行\n' },
  { name: '两个 TOC 共用一份目录', doc: '# A\n\n[TOC]\n\n## B\n\n[TOC]\n' },
  { name: '引用内列表内引用', doc: '> - > x\n> - y\n' },
  { name: 'CRLF 行尾', doc: '# T\r\n\r\n正文 *em*\r\n' },
  { name: '空文档', doc: '' },
  { name: '只有空行', doc: '\n\n\n' },
  {
    // 表格不是叶块：cell 内行内标记今天就不装饰（assemble 的 ownerOf 无叶块可归属）。
    // （十八）行内 span 并入块层后必须保持这个行为（等价，不是修复；修复另立票）。
    name: '表格 cell 行内标记',
    doc: '| *a* | `b` |\n| --- | --- |\n| **1** | [x](https://e.example) |\n',
    probe: '*a*',
  },
  {
    // 列表项文本是独立叶块（paragraph），行内装饰必须照常生效且不越块界。
    name: '嵌套列表行内标记',
    doc: '- 一 *em*\n  - 二 `code` [l](https://e.example)\n    - 三 **b**\n',
    probe: '二 `code`',
  },
  {
    // 标题里的引用式链接是「未解析 span」：TOC 文本必须用**解析后**的隐藏区间
    //（LinkMark/LinkLabel 藏掉、链接文本留下），否则目录会吐出 `[see][r]` 原文。
    name: '标题内引用式链接与 TOC',
    doc: '# [see][r] 标题\n\n[TOC]\n\n[r]: https://ref.example/x\n',
  },
]

export function fakeRegistry(kinds: readonly WidgetKind[]): WidgetRegistry {
  const map = new Map<string, WidgetDescriptor>()
  for (const kind of kinds) {
    map.set(kind, {
      kind,
      placement: kind === 'image' || kind === 'math-inline' ? 'inline' : 'block',
      create: () => ({ dom: {} as HTMLElement, destroy: () => {} }),
    })
  }
  return map
}
