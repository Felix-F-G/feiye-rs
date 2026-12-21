# tests/fixtures — 基线夹具（QA 写区）

> 来源：旧仓 `Felix-F-G/HEHY` `master` @ `ff6d0453e04800c3ba73828532af242c2541c66e`（1.12.2）的 `tests/fixtures/**` 原样复制（`cmp` 一致，sha256 见 `docs/baseline/README.md`）。
> 用途：Rust core（`crates/md-core`、`crates/export`）与前端渲染的**渲染/回归样本**；旧 TS core 作 oracle，差分到 0 diff（R2-5）。

## 1. 夹具清单

| 文件 | 用途（旧仓口径） |
|---|---|
| `markdown/all-syntax.md`（5,249 B） | 全语法样本（CB/CI/GF/TY 43 条的代表构造；`all-syntax.spec.ts` 等） |
| `markdown/all-syntax.min.md`（996 B） | 每组一个代表构造（精简全语法） |
| `markdown/block-markers.md` | 块级标记投影（Setext 下划线、硬换行、项目符号替换、`.cm-md-hr` 等） |
| `markdown/core-basic.md` | 基础块/行内解析样本 |
| `markdown/find-replace.md` | 查找/替换样本 |
| `markdown/footnotes.md` | 脚注（TY-6）样本 |
| `markdown/html-blocks.md` | 块级/行内 HTML 与沙箱（CB-13/CI-6/TY-15）样本 |
| `markdown/indented-code-find.md` | 缩进代码块查找样本（m1-11） |
| `markdown/math-widget.md` | KaTeX 行内/块级公式样本（TY-1/TY-2） |
| `markdown/mermaid-widget.md` | Mermaid 图表样本（TY-3） |
| `basic.md` | 旧仓基础夹具（`tests/fixtures/basic.md` 原样） |

## 2. 口径

- **夹具不改写**：旧仓样本原样保留；新增夹具（Rust 侧）在 R2-5 追加，并在文件名/README 标来源与用途。
- **编号一致**：夹具断言引 parity/syntax id（`docs/parity/typora-parity.md`、`syntax-coverage.md`）；不引用旧仓行号。
- **差分**：R2-1/R2-2/R2-4 用本目录夹具跑旧 TS core（oracle）与 Rust 实现的差分，目标 0 diff；差异逐条登记（已知偏差/未支持见基线 §6）。
- **CRLF/BOM/编码**：I11 相关样本不在本目录（旧仓 `tests/unit/encoding.test.ts` 等单测覆盖）；Rust 侧需补 CRLF/BOM/混合换行夹具（R2-5）。
- **来源可核**：任一夹具的 SHA-256 在 `docs/baseline/README.md` §3；来源 commit `ff6d0453`。
