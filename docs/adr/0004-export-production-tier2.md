# ADR-0004: export 生产路径与 Tier 2——R3-11 不切 export、不新增 command

- **状态**：**Accepted**（2026-12-22；Lead 2026-12-22 同意草案：**A 为 M3/M4 默认**——export 生产继续 TS `@md-studio/export`，`fye-export` Tier 1 作等价/对照与可选离线能力，Tier 2/生产切换归 M4 另裁；B/C/D 留 M4 评估，不预设）
- **日期**：2026-12-22
- **Deciders**：Architect 起草；Lead 2026-12-22 同意（R3-11 范围/契约 + M3/M4 默认）
- **关联旧仓 ADR**：0003（单一 HTML 渲染器）、0004（零脚本导出）、0011（白名单）
- **关联新仓 ADR**：0003（A 方案/编辑期 helper 留 TS）、0001（crate 边界）、0002（IPC 契约）
- **相关文档**：[crate-boundaries](../architecture/crate-boundaries.md) §5.5/§5.7/§5.8、[ipc-contract](../architecture/ipc-contract.md) §1/§2、[`crates/export/README.md`](../../crates/export/README.md) §1/§5、[`oracle-diff.md`](../../crates/md-core/docs/oracle-diff.md) §7.7、R2-4/R3-11/R4-6

## Context

- **R2-4 交付的是 Tier 1**：`fye-export` 的 `export_html(markdown, &ExportOptions)` 经注入 trait（`MathRenderer`/`CodeHighlighter`/`DiagramRenderer`/`Sanitizer`/`AssetLoader`）编排；oracle 用固定 profile 的 **fake 渲染器**（`crates/export/README.md` §1/§4；`oracle-diff.md` §7.7）。Tier 1 已 34/34 0 diff（R2-5）。
- **真实渲染器仍在 TS**：`packages/export/src/render-document.ts:27-29` 引入 `createKatexMathRenderer`/`createShikiHighlighter`；生产导出 `apps/desktop/src/services/export-html.ts:146` 动态 import `@md-studio/export`、`:151` 注入 `editorSanitize()`、`export-assets.ts` 注入 Mermaid 渲染器；`copy-as-html.ts:58` 同。R2-4 结论「Tier 2/生产路径留 TS 注入」。
- **Tauri IPC 不能传 TS 函数**：Rust `fye-export` 的 trait 注入在 Rust 侧；把 `export-html.ts`/`copy-as-html.ts` 切到 `host_export_render` 会让真实 KaTeX/Shiki/Mermaid/DOMPurify/资源读取全部缺席 → 数学/图表/代码高亮/净化/资源内联**降级**，违反「体验优先、不降级渲染」与 1.12.2 行为对齐（`AGENTS.md` 硬规则；旧 ADR-0003/0004/0011）。
- **R3-11 请求**：`copy-as-html.ts`/`export-html.ts` 需 Rust `fye-export` 产物 → 需新 command（`host_export_render` 或 `host_md_parse`），超出 52 条，需 ADR/契约修订 + `crates/ipc` 新常量。

## Decision（draft，Architect 2026-12-22 裁定）

1. **R3-11 不切 export 生产路径；不新增 `host_export_render`/`host_md_parse`；52 command 不变**（`crates/ipc` 不加常量）。`export-html.ts`/`copy-as-html.ts` 在 M3 继续走 TS `@md-studio/export`（真实渲染器）；`fye-export` 保持 Tier 1 等价能力（34/34 0 diff），不接生产。
2. **export 生产切换的前置 = Tier 2 定案**（真实 KaTeX/Shiki/Mermaid/DOMPurify/资源读取的归属与注入方式），归 **M4**；M4 前另立 ADR 修订/新票（建议 R4-x）并重评，**不在 R3-11**。
3. **候选（A 已定为 M3/M4 默认；B/C/D 留 M4 评估，不预设）**：
   - **A（已定为 M3/M4 默认，Lead 2026-12-22 同意）**：生产导出继续 TS `@md-studio/export`（真实渲染器）；`fye-export` 作等价/对照与可选离线能力；`packages/export` 保留（R4-6 不删 TS 渲染；browser/e2e 腿与生产共用）。代价：「导出无 TS core」在 Tier 2 前不成立，登记为已知例外。
   - **B（混合；留 M4 评估）**：Rust 做 parse/编排/compose，TS 预渲染 widget HTML 以数据注入（或 Rust 出占位、TS 回填）；需新设计/ADR 与性能验证（AST/HTML 跨 IPC 成本，R3-12 实测大文档 AST 序列化 ~64ms 已被 Rust 侧去掉）；M4 评估。
   - **C（Rust 自含；留 M4 评估）**：Rust 重实现 KaTeX/Shiki/Mermaid/DOMPurify/资源读取；与「widgets 留 TS」（crate-boundaries §5.5 / ADR-0003）冲突、工作量大、渲染对齐风险高；不推荐。
   - **D（`host_md_parse` 只切 parse；留 M4 评估）**：TS export 仍做渲染（真实渲染器），只把 `exportHtml` 内部的 `parseDocument` 换 Rust AST；不满足「生产不再引用 TS 导出」，且 AST JSON 跨 IPC 成本（大文档 ~64ms 量级，R3-12 记录）；不推荐。
4. **R3-11 的 export 两项（`export-html.ts`/`copy-as-html.ts`）记「不判/延后（Tier 2 ADR 后另票）」**，不阻塞 R3-11 其他可切点；M3-scope §2.11/§5 与 R3-11 票面由 Lead 按此调整（「生产 import 不再引用 TS 整篇解析/导出」的**导出**部分在 M3 不判，留 TS 并登记）。
5. 若 Lead 要求 M3 切 export：必须先定 Tier 2（至少定 B 的接口与性能预算）并出 ADR；**不以降级渲染换「无 TS core」**。

## Consequences

- **R3-11 可切点与不切点**（2026-12-22 口径，详见 ADR-0003）：outline → `host_outline_build`（R3-2）；`anchor-link.ts` 快路径用 outline 数据、**兜底 `headingIds`/`parseDocument` 留 TS**（`OutlineData.flat` 不含空标题的 `#section` id）；`frontmatter-warning.ts` 的 `parseFrontMatter` 留 TS helper；`search-engine.ts` 归 R4-2；**export 按本 ADR 不切**。
- 「生产 import 不再引用 TS 整篇解析/导出」按 ADR-0003 D2 口径 = **Tauri 真壳生产分支**；browser/e2e 腿（内部测试）与编辑期同步 helper 保留 TS，不计入；export 的 TS 引用在 Tier 2 前为**登记例外**。
- 不新增 command → 无 ADR-0002 修订；若 M4 定 B/C 需新 command（如 `host_export_render`），届时走 ADR-0002 修订：52→N、`crates/ipc` 新常量、`crates/ipc` 计数测试、ipc-contract 全表同步，本 ADR 同步。
- `packages/export` 不删（A 默认下保留；B/C 若 M4 改选再议）；**R4-6 已重定**（ADR-0003 Decision 13）：browser/e2e 腿去留裁定 + 按裁定的 TS 基线裁剪/改名，不预设裁剪量；在 browser 腿保留 + A 默认下，`parseDocument`/TS 导出仍被消费，**不删整篇解析/导出**，R4-6 只做测试/渲染支撑边界标注、死代码审计、改名（`md-edit-helpers` 名不副实，见 ADR-0003 Decision 13）。
- **未验证**：Tier 2 真实渲染与 Rust 对齐未做；混合方案性能未测；若 M4 选 B/C，须重新出 oracle/差分方案。

## Alternatives considered

- **R3-11 直接加 `host_export_render`（Rust 生产导出）**：Tier 2 未做，数学/图表/代码高亮/净化/资源内联降级 → 否（本 ADR 直接否掉）。
- **R3-11 加 `host_md_parse` 只切 parse**：不满足「不再引用 TS 导出」，增加 AST IPC 成本 → 否（留 M4 候选 D）。
- **把真实渲染器注入改成跨 IPC 传函数**：Tauri IPC 不支持函数序列化 → 否（B 的「数据注入」是另一条待评估路）。

## 修订记录

- **2026-12-22 初版 draft**：Architect 起草（Lead 提请 R3-11 契约裁定）；R3-11 不切 export、不新增 `host_export_render`/`host_md_parse`（52 条不变）；Tier 2/生产切换归 M4 另裁。
- **2026-12-22 Accepted（Lead 同意草案）**：**A 为 M3/M4 默认**（export 生产继续 TS `@md-studio/export`；`fye-export` Tier 1 作等价/对照与可选离线能力；Tier 2/生产切换归 M4 另裁）；B/C/D 留 M4 评估，不预设。R4-6 重定（browser/e2e 腿去留裁定 + 按裁定裁剪/改名，不预设裁剪量）见 ADR-0003 Decision 13；M3-scope/R3-11/R3-5/R3-10/R4-2/R4-6 票面由 Lead 同步（2026-12-22）。
