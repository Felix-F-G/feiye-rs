/**
 * 真 registry descriptor placement 的测试侧 fixture 表（M1-71）。
 * 只被测试文件 import，产品路径不引用。
 *
 * 依赖墙：ADR-0001 包图 / dependency-cruiser `editor-core-boundaries` 明令 editor-core
 * 不依赖 widgets 包源码，editor-core 测试不能直接读真 registry descriptor。
 * 落法（Chief 2026-11-16 群令认可）：本表逐 kind 引真声明位
 * `packages/widgets/src/registry/index.ts:104-112`（M1-71 探针笔核读）：
 *   `image` / `math-inline` / `html` = `'inline'`；`math-block` / `table` / `mermaid` = `'block'`
 * 真 descriptor 漂移由 registry 侧钉测对账（`packages/widgets/**`，@Widgets 维护）锁死：
 * 钉测先红，本表随钉测同步订正。测试 fake 一律从本表取 placement，禁止硬编字面量
 * （M1-34 教训：mock 与真 registry 漂移制造假绿，掩盖真机缺口——M1-71 病根本案）。
 * 注意两级契约：placement 是 kind 能力位，块级实布局看 `spec.block`（`ctx.block`）；
 * html 能力位 'inline' 但块级 spec 实发 block=true，两值都对，改戳判据是 ∪ 不是替换。
 */
import type { WidgetKind } from './widget-api'

export const REAL_PLACEMENT: Record<WidgetKind, 'inline' | 'block'> = {
  image: 'inline',
  'math-inline': 'inline',
  html: 'inline',
  'math-block': 'block',
  table: 'block',
  mermaid: 'block',
}
