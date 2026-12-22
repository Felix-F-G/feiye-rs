# M3 范围与出口：UI/交互对齐、前端生产切 Rust core、e2e 等价覆盖

| 项 | 值 |
|---|---|
| 版本 | v1.0（2026-12-22 立） |
| 状态 | 进行中（M2 已收口：R2-1..R2-6 全 done，alpha.1 已发；锋哥「直接进入 M3」） |
| 唯一真相 | 本文；判据引用 `../HEHY/rust-refactor/总体设计.md` §7 M3 |
| 前置 | M2 出口（`docs/status/m2-exit.md`）；ADR-0003 Accepted（`de50bf9`）；Architect 裁定 `328f34e`（TS 基线裁剪延后 M3/M4） |

## 1. 目标（一句话）

在 Tauri 2 真壳上把 1.12.2 的**窗口外壳、菜单/快捷键、编辑/预览交互、大纲/搜索、widget/主题、导出/打印、自动保存、文件关联/安装**逐项对齐，并把前端生产路径从 TS 基线切到 Rust core（R3-11），以 122 e2e 等价覆盖与视觉差异清单关闭为收口；出 `2.0.0-beta.1`（内部 beta，真机 3–5 格）。

## 2. 必须做到（出口判据）

1. **R3-1 外壳/菜单/快捷键**：窗口/标题栏/Mica 对齐；菜单/快捷键单表逐字（旧 `menu-template.ts`）；命令栏/右键菜单入口不增减。
2. **R3-2 混合预览 + Rust 解析接线**：混合预览装饰行为不变（当前行源码/其余行渲染）；可切换；IME/撤销/选区回归。
3. **R3-3 43 条语法与装饰**：逐条对齐（CB-3 软换行偏差保留）；`all-syntax` 夹具回归。
4. **R3-4 表格编辑 + 查找替换**：表格编辑/格内格式（1.12.2 格内命令栏）、查找替换回归。
5. **R3-5 大纲/TOC/锚点 + 全局搜索/快速打开**：回归；性能不退化（R2-6 读数）。
6. **R3-6 图片/远程图片 + Shiki + KaTeX + Mermaid + HTML 沙箱**：widget 渲染与主题对齐；安全边界；导出同源。
7. **R3-7 主题/设置/排版 + 导出/打印 + 自动保存/崩溃恢复**：token 单源不变；导出 HTML/PDF/DOCX 对齐；自动保存/崩溃恢复回归。
8. **R3-8 文件关联/安装/macOS 外壳**：Win 文件关联/右键/打开方式；mac 标题栏/菜单/文件关联；安装/卸载/升级真机格。
9. **R3-9 视觉差异清单与 122 e2e 等价覆盖**：122 e2e 等价覆盖或登记绊线清零；视觉差异清单关闭；0 failed/0 skipped。
10. **R3-10 2.0.0-beta.1 出包与验收**：beta.1 出包；真机 3–5 格（锋哥 Windows）；release notes 与读数一致。
11. **R3-11 前端生产切 Rust core（Tauri 生产分支，2026-12-22 裁定）**：可切点 = `outline`（R3-2 `host_outline_build`）与 `anchor-link.ts` 快路径（用 outline 数据）；**不判/延后**：`anchor-link.ts` 兜底 `headingIds`/`parseDocument`（留 TS，ADR-0003 D2/D3）、`frontmatter-warning.ts`（helper 留 TS）、`search-engine.ts`（归 R4-2）、`export-html.ts`/`copy-as-html.ts`（ADR-0004：Tier 1 不降级，Tier 2/生产切换归 M4）、browser/e2e 腿（保留 TS，不计入）；**不新增 command、52 条不变**；TS 整篇不删（R4-6 口径重定）。「生产 import 不再引用 TS 整篇解析/导出」限定为 **Tauri 真壳生产分支**，逐项有结论。
12. **R3-12 性能热点收尾**：export 大文档 ≤1.00×（或明显降低 1.09×）；search 34 例 238 查询 ≤2ms 或明显下降；oracle 34/34 0 diff。
13. **门禁**：fmt/clippy/test -j 2（Pod 内存上限）；`pnpm check` 单 worker；CI 全绿；oracle 不可改；TS 基线在 R3-11/R4-6 之前不裁剪。

## 3. 明确不做（M3 不做）

- 不裁剪/删除 TS 基线（R3-11 之后由 R4-6 做；改名 `md-edit-helpers` 归 R4-6）。
- 不做 host 全面迁 Rust（R4-1/R4-2；M3 只到前端消费点与真壳外壳）；**search Rust 接线归 R4-2**（R3-5 U18 先回归浏览器/worker 腿；beta.1 不要求 Tauri 搜索）；**export 生产切换不归 M3**（ADR-0004：Tier 1 不降级；Tier 2 归 M4）。
- 不做 mac 真机验证（留正式版）；不做签名/公证/自动更新（M4/out of scope）。
- 不新增功能/新语法；不改 UI 设计（除非「更好」且经锋哥评审）；不改旧仓 `HEHY`。

## 4. 票与分工

| 票 | 主题 | Owner | 写区 |
|---|---|---|---|
| R3-1 | 外壳/菜单/快捷键 | Frontend | `apps/desktop/src-tauri/src/**`、README |
| R3-2 | 混合预览 + Rust 解析接线 | Frontend/Editor-UI | `packages/editor-core/**`、`apps/desktop/src/**` |
| R3-3 | 43 条语法与装饰 | Frontend/Editor-UI | `packages/editor-core/**`、`crates/md-core/**` |
| R3-4 | 表格编辑 + 查找替换 | Frontend/Editor-UI | `packages/editor-core/**`、`apps/desktop/src/**` |
| R3-5 | 大纲/TOC/锚点 + 全局搜索/快速打开 | Frontend/Editor-UI | `apps/desktop/src/**`、`packages/editor-core/**` |
| R3-6 | 图片/Shiki/KaTeX/Mermaid/HTML 沙箱 | Widgets/Themes | `packages/widgets/**`、`themes/**`、`packages/export/**` |
| R3-7 | 主题/设置/排版 + 导出/打印 + 自动保存 | Frontend + Rust Host/Platform | `apps/desktop/src/**`、`crates/host/**` |
| R3-8 | 文件关联/安装/macOS 外壳 | Rust Host/Platform | `apps/desktop/src-tauri/**`、`scripts/**` |
| R3-9 | 视觉差异清单与 122 e2e 等价覆盖 | QA | `tests/e2e/**`、`docs/parity/**` |
| R3-10 | beta.1 出包与验收 | Rust Host/Platform + QA | `scripts/**`、`tests/manual/**`、`docs/status/**` |
| R3-11 | 前端生产切 Rust core | Frontend + Rust Core | `apps/desktop/src/**`、`packages/editor-core/**`、`packages/host/src/**` |
| R3-12 | 性能热点收尾 | Rust Core | `crates/export/src/**`、`crates/md-core/src/search.rs`、`tests/perf/**` |

## 5. 出口清单

| # | 出口项 | 证据 |
|---|---|---|
| 1 | R3-1..R3-8 逐票验收 | 各票尾读数（CI/单测/e2e 抽样/真机格） |
| 2 | R3-11 前端 Tauri 生产分支切 Rust core | outline + anchor 快路径切 Rust；不判/延后项逐条登记（export/search-engine/frontmatter/helper/browser 腿）；不新增 command；build/typecheck/单测绿 |
| 3 | R3-9 视觉差异清单 + 122 e2e 等价覆盖 | `docs/parity/` + e2e 报告（0 failed/0 skipped 或逐条登记绊线） |
| 4 | R3-10 beta.1 出包 + 真机 3–5 格 | Release + 锋哥回填 |
| 5 | R3-12 性能读数 | `docs/status/m3-perf.md` |
| 6 | M3 复盘/关票 | `docs/status/m3-exit.md`（Lead） |

## 6. 执行顺序（Lead 排期）

1. **第一波（并行）**：R3-1（Frontend：真壳外壳+菜单）、R3-12（Rust Core 2：性能热点）；QA 准备 R3-9 视觉差异清单/122 e2e 映射。
2. **第二波**：R3-2（混合预览 + Rust 解析接线）→ R3-3/R3-4（语法/表格/查找）→ R3-5/R3-6/R3-7（大纲搜索/widget/导出打印).
3. **第三波**：R3-8（文件关联/安装）→ R3-11（前端生产切 Rust core）→ R3-9（全量 e2e）→ R3-10（beta.1 出包 + 真机）。
4. 每波：commit 显式路径 → Lead 推（API 脚本）→ dispatch CI → 读数落票；真机格由锋哥验。
