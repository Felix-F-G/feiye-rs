#!/usr/bin/env node
/**
 * R2-6 性能基线大文档生成器（确定性；无时间戳/随机数）。
 *
 * 生成 `tests/perf/large-doc.md`：300 节（标题/段落/列表/引用/代码/表格/公式/图表/HTML 块/
 * 图片/脚注/任务列表），供 Rust perf 与 TS vitest 基线读同一份文档。
 *
 * 运行（工作区根）：
 *   node tests/perf/gen-large-doc.mjs > tests/perf/large-doc.md
 */
const SECTIONS = 300

const out = []
out.push('---')
out.push('title: 性能基线大文档（300 节）')
out.push('---')
out.push('')
out.push('[TOC]')
out.push('')
out.push('# 性能基线大文档')
out.push('')
out.push('用于 R2-6 Rust core 与旧 TS 基线对照（parse/outline/heading_ids/toc/footnotes/search/export）。')
out.push('')

for (let i = 1; i <= SECTIONS; i += 1) {
  out.push(`## 第 ${i} 节：章节标题 ${i}`)
  out.push('')
  out.push(`段落 ${i}：**粗体**、*斜体*、\`code-${i}\`、[链接](https://example.com/${i})。`)
  out.push('')
  out.push(`- 项 A ${i}`)
  out.push(`- 项 B ${i}`)
  out.push('')
  out.push(`> 引用 ${i}`)
  out.push('')
  out.push('```js')
  out.push(`const v${i} = ${i}`)
  out.push('```')
  out.push('')
  out.push('| A | B |')
  out.push('| --- | --- |')
  out.push(`| a${i} | b${i} |`)
  out.push('')
  out.push(`公式 $x_${i}^2$ 脚注[^n${i}]。`)
  out.push('')
  if (i % 10 === 0) {
    out.push('```mermaid')
    out.push('graph TD')
    out.push(`  A${i} --> B${i}`)
    out.push('```')
    out.push('')
  }
  if (i % 15 === 0) {
    out.push(`<div>raw ${i}</div>`)
    out.push('')
  }
  if (i % 20 === 0) {
    out.push(`![图 ${i}](assets/p${i}.png)`)
    out.push('')
  }
  if (i % 25 === 0) {
    out.push(`- [x] 任务 ${i}`)
    out.push(`- [ ] 待办 ${i}`)
    out.push('')
  }
  out.push(`[^n${i}]: 脚注 ${i}。`)
  out.push('')
}

process.stdout.write(out.join('\n'))
