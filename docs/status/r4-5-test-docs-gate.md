# R4-5 进行中：test-docs 门纯函数 + 单测（第一笔，2026-12-23）

> 状态：**部分完成**（test-docs 门纯函数 + 单测已落；`dist-identity.mjs` 四数、`verify-package.mjs --test-docs`、真实 zip 门与 CI 接入**待续**）。Owner 变更：QA-2/QA 连续中断，Lead 指派 Frontend 代落（`[by: QA]` 提交标记按票面）。

## 已落
- `scripts/lib/test-docs-gate.mjs`（移植旧 `HEHY/src/scripts/lib/test-docs-gate.mjs`，判据四条继承旧 M1-223/#W391）：
  - ① 同版唯一：包版本取 `使用说明.txt` 末行「版本 x」；无说明件退回唯一清单版本；0 份同版 `MISSING`、≥2 份 `AMBIGUOUS count=`；低版本清单＝夹具（不参与唯一/同版，须被同包清单引用）；高版本清单 `TESTDOCS_CHECKLIST_FUTURE` 红；
  - ② 其余每条（含夹具、普通件）在同包清单正文按 basename 引用 ≥1，否则 `TESTDOCS_UNREFERENCED`；
  - ③ 白名单件（`使用说明.txt` + `README*`）末行「版本 x」= 包版本，否则 `TESTDOCS_VERSION_MISMATCH`；
  - ④ 非 `--test-docs` 模式不调用本模块（由 verify-package 保持，待续）。
  - **新仓适配**：清单名/版本支持预发布与 rN 修订后缀（`2.0.0-beta.1-r3-acceptance.md`、`2.0.0-alpha.0-r2-acceptance.md`、`0.21.0-checklist.md` 等）；`compareVersions` 改为「数字核心 + 后缀逐段」（`alpha.0 < alpha.1 < beta.1 < beta.1-r2 < beta.1-r3`；正式版 > 预发布；`0.21.0 < 1.12.2 < 2.0.0-beta.1`）。
- `scripts/test-docs-gate.test.mjs`（`node --test`，**11 tests / 11 passed / 0 failed / EXIT 0**，147.9ms）：纯函数小件、绿包（使用说明定版 + 同版唯一 + 0.21.0 夹具/普通夹具被引用）、无说明件回退唯一清单、夹具豁免/未引用红、高版本红、MISSING、AMBIGUOUS count=2、白名单末行不符红、普通件引用规则、无清单宁红不绿、新仓 alpha/beta/r2/r3 文件名适配（notes 非清单）。

## 待续（第二笔，未做）
1. `scripts/lib/dist-identity.mjs`：包身份四数（files 清单 + bytes/SHA-256/条目数/打包 HEAD；移植旧 `lib/dist-identity.mjs`/`verify-dist-provenance.mjs` 并适配新仓产物）；单测。
2. `scripts/verify-package.mjs`：`--test-docs <zip>` 解包取证 + 四数校验；非 `--test-docs` 行为不变（判据④）；假 bundle 单测；真实产物校验留 R4-3/CI。
3. 包体预算检查（≤50MB/首选 ≤30MB）与 CI 接入（`ci.yml` 属 Rust Host/Platform，不改）。

## 与 `tests/manual/` 实际文件核对（待 Lead/QA-2 定）
- 现有文件：`1.12.2-acceptance.md`、`0.21.0-checklist.md`（夹具）、`2.0.0-alpha.0-acceptance.md`、`2.0.0-alpha.0-r2-acceptance.md`、`2.0.0-alpha.1-notes.md`、`2.0.0-beta.1-acceptance.md`、`2.0.0-beta.1-r2-acceptance.md`、`2.0.0-beta.1-r3-acceptance.md`、`README.md`、`fixtures-0.30.0/*`（4 件）。
- 门按旧口径：**同版唯一清单**为「与包版本同版」的一份（当前若包版本=`2.0.0-beta.1-r3` → `2.0.0-beta.1-r3-acceptance.md`；旧 `2.0.0-beta.1`/`-r2`/`alpha.*`/`1.12.2` 清单为低版本夹具，`0.21.0-checklist.md`/`fixtures-0.30.0` 亦为夹具）。夹具/普通件必须被同版清单正文按 basename 引用——**当前 `2.0.0-beta.1-r3-acceptance.md` 未引用这些夹具**；R4-3 组 test-docs 包时二选一：① 包内只带同版清单 + `使用说明.txt`（+ 需要版式校验的 README）；② 清单正文补夹具引用（属 `tests/manual/**` QA 写区，需 QA/Lead 定）。**不删/不改现有清单**。
- 旧门对 `README*` 也核末行「版本 x」；当前 `tests/manual/README.md` 末行不是版本行 → R4-3 若把该 README 入包需带版本末行（或由 test-docs 构建生成包内 README/使用说明；待定）。`使用说明.txt` 当前 `tests/manual/` 无（旧仓有；R4-3 构建时生成或迁入）。

## 未验证
- 真实 test-docs zip 解包/门（R4-3 构建 + CI）；四数（bytes/SHA-256/条目数/HEAD）在真实出包产物上（CI）；CI `ci.yml` 接入（Rust Host/Platform）。
