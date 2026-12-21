# `fye-md-core`（旧仓 `packages/markdown-core` 的 Rust 对应物）

> 里程碑：M0 骨架（R0-3）→ M2 等价（R2-1/R2-2/R2-3）
> 写区：`crates/md-core/**`（Rust Core）
> 对齐基准：旧仓 1.12.2 `packages/markdown-core` 的实际行为（`docs/baseline/`、`HEHY/src/packages/markdown-core`）

## 1. 定位与边界

- **是什么**：文档模型与查询的 Rust 侧对应物——文本 → AST/块模型、大纲/锚点、TOC、
  链接/脚注/表格/frontmatter、单文件搜索。纯函数、不碰 IO/DOM/全局状态。
- **不是什么**：编辑期语法树与装饰（CM6/Lezer，留 TS）；渲染与 widget（`widgets` 留 TS）；
  文件 IO/设置/监听（`host` 系列 crate）。
- **偏移口径（全 crate 统一）**：`Offset = u32`，**UTF-16 code unit**，0 基，半开区间 `[from, to)`；
  行号/列号 1 基，列按 UTF-16 code unit 计。与旧仓 `position.offset` / CodeMirror 6 一致，
  前端拿到后可 `text.slice(from, to)`。换行 `\r\n`/`\n`/`\r` 三种识别、原文不归一化；
  BOM 由 Host 打开时剥离（与旧仓 DESIGN §0.1 一致）。
- **公共入口**：`fye_md_core::{parse_document, parse_fragment, build_outline, heading_ids,
  build_toc, collect_toc_blocks, ...}`，类型全部 re-export 在 crate 根（见 `src/lib.rs`）。

## 2. 模块 ↔ 旧仓文件映射

| Rust 模块 | 旧仓 `packages/markdown-core/src/` | M0 已交付 | 归 M2（R2-x）的差距 |
|---|---|---|---|
| `text.rs` | （新增）`position.offset` 口径 | UTF-16 ↔ 字节转换、行列、`\r\n`/`\n`/`\r` 切行、围栏识别 | — |
| `ast.rs` | `parse.ts` 的 mdast 形状 | 文档/块/行内子集：`Document`、`Heading`、`Paragraph`、`CodeBlock`、`ThematicBreak`、`FrontMatter`、`Text/Code/InlineMath/Emphasis/Strong/Link/Image/SoftBreak/HardBreak/Html`；serde camelCase；`strip_html`/`inline_text` | 列表/引用/表格/HTML 块/公式块/脚注节点/引用式链接节点；mdast JSON 逐字段契约（R2-1） |
| `blocks.rs` | `blocks.ts` | `BlockKind` 11 值、`BlockAttrs`、`BlockInfo`（camelCase JSON） | 嵌套 `depth`、容器块（M0 仅顶层 `depth=0`） |
| `parse.rs` | `parse.ts` | `parse_document`、`parse_fragment`：front matter、ATX/setext 标题、围栏代码块、分隔线、段落与行内（代码/公式/强调/加粗/链接/图片/HTML/软硬换行/转义） | **换 pulldown-cmark（已实测 0.13.6）+ 旧 TS oracle 逐夹具差分**；列表/引用/表格/缩进代码/HTML 块；`parseFragmentWithReferences`（R2-1） |
| `outline.rs` | `outline.ts` | `heading_ids`（`from` → id）、`build_outline`（层级归一化、空标题占位、纯标点兜底 `section`、重复 `-1/-2`） | 容器内标题；github-slugger 完整 Unicode 口径差分（R2-2） |
| `slug.rs`（私有） | `github-slugger@2.0.0` | 小写/空格→`-`/仅保留字母数字 `- _`/去重 | 与 github-slugger 逐例差分（R2-2） |
| `toc.rs` | 导出 `[TOC]` 的数据半边（旧仓在 `export` + `index.test.ts`） | `build_toc`、`collect_toc_blocks`（顶层段落 trim 后大小写不敏感 `[TOC]`；转义不算） | 无标题空态由调用方按 `has_nav()` 处理；nav HTML 归 `crates/export`（R2-4） |
| `search.rs` | `search.ts` | `search`（字面量/正则子集、大小写折叠、整词、`max_results`、invalid）、`escape_regex`、`FindOptions`/`SearchHit`/`SearchResult`、`SearchResult::to_json` | 渲染文本↔源码映射（`collectSearchTargets`/`searchTargets`）；换 `regex` crate（已实测 1.13.2）（R2-3） |
| `table.rs` | `table.ts` | `split_table_row`、`is_table_delimiter_row`、`parse_table_source`（旧仓 M1-2 10 条切分用例部分覆盖） | `locateTableCell`、`performTableSurgery`、`performTableSurgery` 归属（R2-2） |
| `footnotes.rs` | `footnotes.ts` | `build_footnotes_from_text`、`scan_footnote_refs`：首次引用编号、重复首个胜、missing/unreferenced 告警（收进 `warnings`，旧仓是 `onWarning` 回调）、围栏/行内代码/注释/front matter/转义遮蔽 | AST 路线 `buildFootnotes(ast)`；行内 HTML 元素遮蔽；Unicode 空白 label（R2-2） |
| `frontmatter.rs` | `frontmatter.ts` | `parse_front_matter`（`from/to/value/close`，BOM 归块内，`---`/`...` 闭合）、`mask_front_matter`（等长遮蔽，保留换行） | YAML 合法性校验与 `data`（旧仓用 `yaml` 库；Rust 侧需新增依赖，**未实测**）→ R2-2 |
| `links.rs` | `links.ts` | `normalize_link_label`（去空白/折叠/大写；**不做 NFC**）、`collect_link_definitions`（顶层 + 跳过围栏）、`build_link_references`/`create_link_reference_index`（重复首个胜 + `duplicates`） | AST 路线、NFC、字符引用反转义、容器内定义（R2-2） |

旧仓里 M0 **未建**的模块（归后续票，不在此处伪造）：`math.ts`、`html.ts`、`regions.ts`、
`char-ref.ts`、`image-width.ts`、`highlight.ts`、`html-to-markdown.ts`、`supersub.ts`、`micromark-shim.ts`。

## 3. M0 骨架的边界（不做什么）

- **不是** 1.12.2 行为等价实现：解析器只覆盖文档骨架，行内规则是子集；所有模块文档头都写了
  「M0 范围」与「已知限制」。
- 不新增 crates 依赖：只用 workspace 已有的 `serde`/`serde_json`（`serde_json` 只用于
  `SearchResult::to_json`）；pulldown-cmark/regex 在 M2 接入（已实测可达，见 §6）。
- 不做性能承诺：旧仓「10k 行 <150ms」之类性能测试不属 M0；M2 换解析器后另立基线。

## 4. 测试

`cargo test -p fye-md-core` 当前 **87 passed / 0 failed**（0 ignored；0 个 doc-test）。
测试直接沿用旧仓用例的口径，逐模块存在：`text`（UTF-16/换行）、`blocks`（JSON 契约）、
`parse`（块偏移/围栏/setext vs hr/front matter/CRLF/行内/转义）、`outline`（旧仓
`outline.test.ts` 的标题/层级/空标题/重复/setext/代码块伪标题/中文 slug 用例）、
`toc`、`search`、`table`（旧仓 M1-2 切分器用例）、`footnotes`（旧仓 `footnotes.test.ts` 文本路线用例）、
`frontmatter`（旧仓 `frontmatter.test.ts` 块界/遮蔽/BOM/CRLF 用例）、`links`（旧仓 `links.test.ts`
归一化/重复/围栏用例）。

## 5. M2 计划（R2-1/R2-2/R2-3）

1. **R2-1 解析/AST 对齐**：引入 `pulldown-cmark`（0.13.6，已实测可拉取）作为解析器；建
   mdast 形状的完整 AST 与 `BlockInfo[]`（含 `depth`）；用旧仓 `parse.test.ts`/`all-syntax.md`
   夹具做 oracle 差分（0 diff 才关票）；CRLF/BOM/编码边界用例。
2. **R2-2 块模型/链接/脚注/表格/frontmatter**：`blockquote`/`list`/`listItem`/`table`/`html`/
   `mathBlock` 块；`locateTableCell`/`performTableSurgery`；AST 路线脚注与链接；frontmatter
   YAML 校验（需评估 `serde_yaml`/`saphyr` 等依赖与旧 `yaml` 库行为差异）；github-slugger 差分。
3. **R2-3 outline/TOC/搜索索引**：`regex` crate（1.13.2，已实测）替换手写正则子集；
   渲染文本↔源码映射（`SearchSegment`）；大纲/TOC 与旧仓 `outline.test.ts`/`toc.test.ts` 对齐；
   跨文件索引接口移交 `crates/search`（Host）。
4. **性能**：解析器切换后按旧仓口径建 10k 行基线；P0 门由真锋哥真机判定，容器读数只做不退化对照。

## 6. 工具链验证（R0-3 实测，2026-12-21，dsh Pod）

环境：Linux x86_64 容器，无 DISPLAY/GTK/webkit2gtk；`source scripts/rust-env.sh`
（`CARGO_HOME=../.cargo`、`RUSTUP_HOME=../.rustup`）。

### 6.1 工具链版本

| 项 | 读数 |
|---|---|
| `rustc --version` | `rustc 1.100.1 (20ddd0171 2026-11-25)` |
| `cargo --version` | `cargo 1.100.1 (3acc79c0c 2026-11-05)` |
| `rustfmt --version` | `rustfmt 1.11.0-stable (20ddd01716 2026-11-25)` |
| `cargo clippy --version` | `clippy 0.1.100 (20ddd01716 2026-11-25)` |
| `rustup --version` | `rustup 1.29.4 (373310ae7 2026-12-15)` |

### 6.2 crates 拉取实测

方法：在 `/tmp/r0-3-probe/<name>` 建**独立临时 crate**（`[workspace]` 隔离，不动 `feiye-rs`
的 `Cargo.toml`/`Cargo.lock`），`cargo add` → `cargo fetch` → `cargo metadata`；计时为
`date +%s%3N` 差值（含网络波动）。直连 = `index.crates.io`；镜像 = `sparse+https://mirrors.tuna.tsinghua.edu.cn/crates.io-index/`
（通过临时 `--config` 文件，未改仓库配置）。

| crate | 版本（实测解析） | 路径 | 结果 | 耗时 / 备注 |
|---|---|---|---|---|
| `pulldown-cmark` | 0.13.6 | 直连 | add=0 / fetch=0 / metadata=0 | add 7.1s；fetch 28.6s；8 包（含 getopts/unicase/bitflags/unicode-width/escape） |
| `regex` | 1.13.2 | 直连 | add=0 / fetch=0 / metadata=0 | add 26.1s；fetch 39.8s；6 包 |
| `notify` | 9.0.1 | 直连 | add=0 / fetch=0 / metadata=0 | add 83.9s；fetch **586.7s**（期间 SSL eof/502 重试多次，最终成功）；22 包（含 windows-sys/objc2 跨平台包）；定向 `--target x86_64-unknown-linux-gnu` 可减包，**未测** |
| `ureq` | 3.6.0 | 直连 | add 成功；**默认 features fetch 未完成** | 默认 features 含 `_aws-lc-rs`，fetch 卡在慢网；`cargo metadata --offline` 解析出 51 包，随后报 `failed to download aws-lc-rs v1.20.0` |
| `ureq`（`default-features = false`，无 TLS） | 3.6.0 | 清华镜像 | metadata=0 / fetch=0 | metadata 43.9s（11 包）；`cargo fetch --target x86_64-unknown-linux-gnu` 13.7s；**HTTPS/TLS 特性未验证**（产品远程图需 HTTPS，R2-4 前需补测带 TLS 的特性组合） |
| `reqwest` | 0.12.28（`"0.12"`）/ 0.13.5（`"*"`） | 直连超时；镜像 | 镜像 metadata 解析成功；**fetch 未完成** | 直连 `cargo metadata` 超时（离线解析报 `no matching package named language-tags`，索引未拉全）；合并探针（ureq+reqwest+tauri+tauri-build）在镜像下 150s 超时前已落 `Cargo.lock`（437 包，含 reqwest 0.12.28/0.13.5），下载未跑完 |
| `tauri` | **2.13.1**（镜像最新）；工作区 `Cargo.lock` 为 2.11.6（rust-host 落） | 直连超时；镜像 | 镜像 metadata 解析成功；**全量 fetch 未完成** | 直连 `cargo metadata --offline` 报 `no matching package named unic-ucd-ident`（索引未拉全）；合并探针 437 包 lock 已落（含 tauri 2.13.1）；**全量 `cargo fetch` 未完成**（Pod 代理约 25–50 KB/s，全树抓不完）；**GUI 编译验证：待 Windows/macOS runner** |
| `tauri-build` | **2.8.1**（镜像最新） | 镜像 | 镜像 metadata 解析成功 | 同上合并探针（含 tauri-build 2.8.1）；直连离线解析报 `redox_users` 缺失 |

> 说明：`tauri` 单独探针（`tauri = "2"`，镜像 metadata，240s 上限）在收尾时仍未返回，已停止；
> 本探针的 tauri 2 解析证据来自**合并探针**（ureq + reqwest 0.12 + tauri + tauri-build，437 包
> `Cargo.lock` 已落、含 tauri 2.13.1 / tauri-build 2.8.1 / reqwest 0.12.28、0.13.5，150s 超时前仍在下载）。
> **交叉引用（rust-host R0-4 独立实测，USTC 镜像）**：`cargo metadata` 解析成功 —— tauri **2.11.6** /
> tauri-build **2.6.3** / wry 0.55.1 / tao 0.35.3，工作区 `Cargo.lock` **425 包**（source 保持 canonical
> crates.io）；全量 `cargo fetch` 按 lead 令停止（停时镜像 cache 248/425），未拉完、不声称完成。
> 两处版本差异来自镜像索引快照/时间不同（本探针 05:1x 取到 2.13.1，rust-host 早先取到 2.11.6 并落工作区 lock）；
> 以工作区 `Cargo.lock` 的 2.11.6 为当前锁定版本。`cargo fetch --offline` 在 index cache 不全时仍会报缺包，
> 需加同样的 mirror `--config`（或在线）。

要点：

- **可达**：`pulldown-cmark`、`regex`、`notify` 直连 `crates.io` fetch 成功；`ureq`/`reqwest`/
  `tauri`/`tauri-build` 通过**清华 sparse 镜像** `cargo metadata` 解析成功并生成 `Cargo.lock`。
- **直连慢**：Pod 代理对 `index.crates.io`/crate 下载约 25–50 KB/s，大依赖树（合并探针 437 包）
  在 150s 内只能消化约 100 个 crate；`cargo metadata --offline` 在索引未全时失败属预期，不代表 crate 不可达。
- **镜像可用**：`https://mirrors.tuna.tsinghua.edu.cn/crates.io-index/`、`https://mirrors.ustc.edu.cn/crates.io-index/`、
  `https://rsproxy.cn/index/`、`https://index.crates.io/` 的 `config.json` 均 200（curl 0.1–1.1s）。
- **tauri 2**：最短路径证明 = `cargo metadata`（解析依赖图 + 生成 lock）；全量 `cargo fetch`
  与 GUI 编译**不在此 Pod 已验证**（无 webkit2gtk/GTK/root）。工作区 `src-tauri` 用
  `cfg(windows/macos)` 门控 tauri 依赖（Rust Host/Platform 落），Linux 只编占位。
- 探针脚本与原始日志：`/tmp/r0-3-probe/results.log`、`/tmp/r0-3-probe4.log`（Pod 临时目录，不随仓库提交）。

### 6.3 门禁读数（本次实测）

| 命令 | EXIT | 读数 |
|---|---|---|
| `cargo fmt --all -- --check` | 0 | 全 workspace 通过（2026-12-21 05:15 UTC 读数） |
| `cargo test -p fye-md-core -p fye-export`（清华镜像 config，`CARGO_TARGET_DIR=/tmp/r0-3-target`） | 0 | md-core 87 passed / 0 failed；export 5 passed / 0 failed；doc-test 0 |
| `cargo clippy -p fye-md-core -p fye-export --all-targets -- -D warnings`（同上） | 0 | 无 warning |
| `cargo test --workspace`（清华镜像 config，`CARGO_TARGET_DIR=/tmp/r0-3-target-ws`） | 0 | **155 passed / 0 failed**：feiye-app 2、export 5、host 23、ipc 38、md-core 87；doc-test 0；136.5s |
| `cargo clippy --workspace --all-targets -- -D warnings`（同上） | 0 | 无 warning；30.5s |

> 注：以上 workspace 读数在 2026-12-21 05:2x UTC、根 `Cargo.lock` 已由 rust-host 更新为含
> tauri 2.11.6 全树之后测得；**使用清华镜像 config**（直连 `crates.io` 在本 Pod 慢/超时）。
> `cargo test --workspace` 在 Pod 里只编 Linux 侧（tauri 依赖被 `cfg(windows/macos)` 门控）。

### 6.4 Pod 环境说明（如实记录）

- 根 `Cargo.lock` 更新前（rust-host 加 tauri 依赖、尚未落 lock），`cargo test -p fye-md-core`
  曾长时间等 `Cargo.lock`/index 锁；本 Pod 改用独立 `CARGO_TARGET_DIR` + 独立临时副本
  先拿读数（86/87 与 5 个测试），lock 落定后补跑 workspace 门禁（见 §6.3）。
- 共享 `target/` 被多个成员并发写入，曾出现旧产物残留 `E0460 itoa` / `libserde_json.rlib`
  缺失；`/tmp/r0-3-target*` 是干净独立 target，**不是 crate 代码问题**。
- 离线解析：根 `Cargo.lock` 含 tauri 全树后，`cargo test --offline` 报
  `no matching package named web-sys`（crates.io 索引缓存缺包）；带镜像 config 正常。
- `cargo metadata` 在本 Pod 的 cargo 1.100 下也会触发部分 crate 下载（观察到 `Downloaded` 行），
  因此大依赖树的 metadata 也可能慢/超时；`--offline` 只适合索引与缓存齐全时。
- 未验证项：Windows/macOS 目标上 tauri 2 编译；`pulldown-cmark`/`regex` 实际接入后的行为；
  `notify` 定向 fetch 耗时；`reqwest`/`tauri` 全量 fetch 耗时；`ureq` 带 TLS 特性。

## 7. 写区与提交

- 写区：`crates/md-core/**`、`crates/export/**`；不改根 `Cargo.toml`/`Cargo.lock`（由 Rust Host/Platform 落）。
- 票：R0-3（本骨架）、R2-1/R2-2/R2-3（M2 对齐）。
