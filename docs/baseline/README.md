# 基线资产迁移清单（R0-1）

> 来源：旧仓 `Felix-F-G/HEHY` `master` @ **`ff6d0453e04800c3ba73828532af242c2541c66e`**（`ff6d0453`，2026-12-09T19:38:49Z），快照 `HEHY/src`（tarball 顶层目录 `Felix-F-G-HEHY-ff6d0453e04800c3ba73828532af242c2541c66e/`；`package.json` version **1.12.2**；无 `.git`）。
> 方法：只读 `cp -p` 从 `HEHY/src` 复制到本仓；复制后逐文件 `cmp -s` 与源比对，**38/38 个源文件一致（0 diff）**；下表 SHA-256 即源/目标同值。**未改旧仓任何文件；未复制 Electron 构建产物/大目录。**
> 落位（Lead 2026-12-21 拍板）：6 件旧仓 `docs/guides/` **复制到 `docs/guides/`**（R0-1 例外；后续 Designer/Docs-PM、Release 接管维护）；`docs/typora-keymap-parity.md` 放 **`docs/parity/typora-keymap-parity.md`**；`docs/baseline/source/guides/` 6 件保留为只读快照。

## 1. 复制了什么（38 个源文件，831,944 B；44 个目标副本，1,050,461 B）

| 类别 | 件数 | 旧仓路径 | 本仓路径 | 说明 |
|---|---:|---|---|---|
| parity 文档 | 19 | `docs/parity/*.md` | `docs/parity/*.md` | 全量 19 个 `.md`（facts 记 13+；实际 19）；保持原样 |
| 真机清单 | 1 | `tests/manual/1.12.2-acceptance.md` | `tests/manual/1.12.2-acceptance.md` | 同版唯一；3 格待回填 |
| 夹具 | 11 | `tests/fixtures/markdown/*.md`（10）＋`tests/fixtures/basic.md` | `tests/fixtures/markdown/*.md`、`tests/fixtures/basic.md` | 含 `all-syntax.md`、`all-syntax.min.md`（必迁）及 feature-inventory §5 建议继承的其余 8 件 |
| 用户文档 | 6 | `docs/guides/{user-manual,shortcuts,release-notes,faq,macos-first-run,portable-guide}.md` | `docs/guides/`（正式位，Lead 2026-12-21 授权 R0-1 例外）＋ `docs/baseline/source/guides/`（只读快照） | `docs/guides/user-manual.md`、`faq.md` 后续归 Designer/Docs-PM；`release-notes.md` 归 Release/Packager；快照只读、基线以快照为准（见 §5） |
| 键位基线 | 1 | `docs/typora-keymap-parity.md` | `docs/parity/typora-keymap-parity.md` | 与 `shortcuts.md` 配套（Windows 列＝现状逐字；mac 列＝Typora macOS 表）；Lead 2026-12-21 拍板放 `docs/parity/` |

**本仓新增（QA 编写，不是旧仓复制）**：`docs/baseline/1.12.2-baseline.md`、`docs/baseline/README.md`（本文）、`docs/parity/m0-acceptance-matrix.md`、`docs/parity/README.md`、`tests/manual/README.md`、`tests/fixtures/README.md`。

## 2. 未复制 / 不复制

| 项 | 原因 |
|---|---|
| `release/`、`out/`、`dist/`、`node_modules/`、`*.exe`、`*.zip`、asar/PE 等 Electron 构建产物 | Electron 构建产物/大目录；M0 只冻结基线，不迁产品码/产物 |
| 旧仓源码（`apps/`、`packages/`、`themes/`、`scripts/` 等） | R0-5 前端基线迁入归 Frontend；R0-2/R0-3/R0-4 各归其主；本票只复制基线文档/夹具/清单 |
| `tests/manual/` 其余 120 项（历史版本 checklist/acceptance/backfill/readings 与 `fixtures*` 目录、`使用说明.txt`） | 本仓只迁 1.12.2 一份（同版唯一）；历史项留旧仓只读，供口径/结构参考 |
| `tests/e2e/**`、`tests/perf/**`、单测、`docs/tickets/**`、`docs/adr/**` 等 | 归 R0-2/R0-5/R1/R3-9 等；本票未复制；e2e 等价覆盖在 R3-9 重建 |
| 旧仓 `docs/parity/` 以外的 docs（spec/tickets/adr/design/retro 等） | 非本票基线资产；ADR 继承归 R0-2，票池归 Lead |

## 3. 复制件 sha256 清单（与旧仓源逐字节一致）

| 目标路径（本仓） | 字节数 | SHA-256（＝旧仓源） | 核对 |
|---|---:|---|---|
| `docs/parity/0.10.0-lang-badge-overflow.md` | 17,022 | `32bdfb884a508b88ebe2566dec5faf4484d05f6298e7443849edee11ee56eb84` | cmp 一致 |
| `docs/parity/0.6.2-manual-retest.md` | 5,846 | `e53e52cfa2e794323dee773fb2679f68c789f01f505d000aded98ba7f412d468` | cmp 一致 |
| `docs/parity/0.8.1-perf-baseline.md` | 26,952 | `cfb253c172528b1fbb331cae2c49e69b0a5d558c1f25b035f913e1acfcddac22` | cmp 一致 |
| `docs/parity/0.8.1-test-docs-acceptance.md` | 3,685 | `ebd6562990f8aa49b2afd5001746ab0445d1d6ef29b960ebfbb8dde79af6e2d6` | cmp 一致 |
| `docs/parity/0.9.0-manual-retest.md` | 7,908 | `ec9b23fd1bc12667054649e193ca567e78091b5cc8c81a2a0ab5868f1fe1fa35` | cmp 一致 |
| `docs/parity/m1-103-build-scope-criteria.md` | 71,956 | `d8b1243b88b18e26283e99f5334e3c229260c6e527df8969f2755e79e75a933f` | cmp 一致 |
| `docs/parity/m1-125-theme-switch-criteria.md` | 56,930 | `02dc98435fbbff65f5643991c9df6db4381acd60e73ecbea2dfa4247da0be1d7` | cmp 一致 |
| `docs/parity/m1-152-close-confirm-criteria.md` | 11,453 | `c22bf99c38351f204fc2d7c3625afa6adea498243b075fef77a90687323b5dec` | cmp 一致 |
| `docs/parity/m1-153-setup-payload-criteria.md` | 13,322 | `1c7bb4ff15aa01e2c30898dcd631a82f25c2ec3456c9cf0cd76ebd5b89445438` | cmp 一致 |
| `docs/parity/m1-154-artifact-e2e-criteria.md` | 18,736 | `9f0190bae056f22f258e4cf7f6928e6af006133cf06950d8b932220415819e49` | cmp 一致 |
| `docs/parity/m1-195-tree-manual-refresh-criteria.md` | 15,557 | `6a4372eececdc77edf3099338f8f6aaf11822c5b9711cc3e25d65579670df733` | cmp 一致 |
| `docs/parity/m1-229-editor-measure-criteria.md` | 27,151 | `b3fdf7e30785a349fddca563f8983af5644b2fe0419057ae4d1a91fde0266cec` | cmp 一致 |
| `docs/parity/m1-88-50k-threshold-probe.md` | 49,286 | `9a07657aa1814efe4db21268cf918fb5e2476094815fe7dda4ee2942292106bf` | cmp 一致 |
| `docs/parity/parity-current-2026-11-28.md` | 42,242 | `bbb8f56c67aa96917567ae6a42340febbde5ba0c8e4d882c6ad8b9c11b8d0a7b` | cmp 一致 |
| `docs/parity/parity-gaps-2026-11.md` | 16,641 | `51262db96403295989b2718b107ce87aa1070e08e80194349c34448e6e90e78c` | cmp 一致 |
| `docs/parity/perf-probes-handoff.md` | 9,626 | `ba17268ccd6e86b962dc69fe513f3c0369f172e96a7e1894ad06149938ef2cab` | cmp 一致 |
| `docs/parity/syntax-coverage.md` | 31,209 | `ab03af8a78135d9c1e10e7bdf64542272dcc72ac7ee4f85b29e0152f1807d598` | cmp 一致 |
| `docs/parity/test-strategy.md` | 95,303 | `7dc707a05f78a049bf2f7254daeaa3491cd1e0671035b4387b82176fc535825b` | cmp 一致 |
| `docs/parity/typora-parity.md` | 59,545 | `d35f403363d58d550ca1e1a97bed6723a153c914e8e3726fb3d7ea3de688ea5b` | cmp 一致 |
| `tests/manual/1.12.2-acceptance.md` | 12,868 | `2446eb849779393c267b854925ac2953701a92dd25a79954958803de6f7256b8` | cmp 一致 |
| `tests/fixtures/markdown/all-syntax.md` | 5,249 | `a8cb48438a7150196ae0ff05de807eb13d3772ec10a162136ddd6828210c8cbd` | cmp 一致 |
| `tests/fixtures/markdown/all-syntax.min.md` | 996 | `7ddbf74887bcc02fa15a6a89e646d37bf602092d873453b4b700197a2f191b60` | cmp 一致 |
| `tests/fixtures/markdown/block-markers.md` | 467 | `af3ff80d429a60636e4006cba60c4176aae6f4e3a58f48663d0401aec64c4047` | cmp 一致 |
| `tests/fixtures/markdown/core-basic.md` | 928 | `ce9554dfe0844df885795a0a07a021858735b01cc2ae6e164d3dd935a339e570` | cmp 一致 |
| `tests/fixtures/markdown/find-replace.md` | 706 | `2aa00f198d32c7d2659650802b30e6efa1493c0042807a3820a68646030f0f74` | cmp 一致 |
| `tests/fixtures/markdown/footnotes.md` | 486 | `7b1cd2ff3fa8664e66a8c37d302dd0346aee06ed59335f90b71bfe0a7ce0f63b` | cmp 一致 |
| `tests/fixtures/markdown/html-blocks.md` | 1,430 | `94ad3a93a9d690af5cabdc32d8585667d6a698edbef6c31a75fe6d3cd5b4082e` | cmp 一致 |
| `tests/fixtures/markdown/indented-code-find.md` | 280 | `90ccb8dca6e803d55470c74a239f40efd25cd620cf5585ecf924480ea6cbc6aa` | cmp 一致 |
| `tests/fixtures/markdown/math-widget.md` | 548 | `9d5b361dbf55d174eaff47b73626176ea4a8b21c0c1a086da503e5b6878a1d4a` | cmp 一致 |
| `tests/fixtures/markdown/mermaid-widget.md` | 346 | `45c5e1d48cdbbaff7dc2e6255b326d62f745cb6807689078663a1d226b308b37` | cmp 一致 |
| `tests/fixtures/basic.md` | 465 | `cf7d243d05fc86f8358969058448ac3015a7e6d363644fb80475c84753be666d` | cmp 一致 |
| `docs/baseline/source/guides/user-manual.md` | 9,620 | `1dc4819117dc5d947f4ac21c9a326f8d84b67600f63dcf101be5a077b2dcbf1b` | cmp 一致 |
| `docs/baseline/source/guides/shortcuts.md` | 2,610 | `db52e3df08597c0d5f079a0bb9c6c7240bb3915565115d3f467e8ff207b048d8` | cmp 一致 |
| `docs/baseline/source/guides/release-notes.md` | 173,517 | `a14eea68883a492ab9c0715acd0939450056a9b047f11c1bd5b450be1a7b06a9` | cmp 一致 |
| `docs/baseline/source/guides/faq.md` | 7,415 | `1cae49de0b21300ad10c6b5f84871e964e2aef2ceef7c724949a22e3b58c1d81` | cmp 一致 |
| `docs/baseline/source/guides/macos-first-run.md` | 3,306 | `d6fcdcf8edb84c3e00347d951c5f7ba43d9512dbef20367303312000c8998912` | cmp 一致 |
| `docs/baseline/source/guides/portable-guide.md` | 22,049 | `408456da8c2f19f9302c3dfa90823579fad9dda36cc56335a23e3e5d4351713f` | cmp 一致 |
| `docs/parity/typora-keymap-parity.md` | 8,288 | `cec6a5065ad114fe485b068ba4679b676c96e2b1e623d238b68a9fd0f0f14040` | cmp 一致 |
| `docs/guides/user-manual.md`（正式位，同快照） | 9,620 | `1dc4819117dc5d947f4ac21c9a326f8d84b67600f63dcf101be5a077b2dcbf1b` | cmp 一致 |
| `docs/guides/shortcuts.md`（正式位，同快照） | 2,610 | `db52e3df08597c0d5f079a0bb9c6c7240bb3915565115d3f467e8ff207b048d8` | cmp 一致 |
| `docs/guides/release-notes.md`（正式位，同快照） | 173,517 | `a14eea68883a492ab9c0715acd0939450056a9b047f11c1bd5b450be1a7b06a9` | cmp 一致 |
| `docs/guides/faq.md`（正式位，同快照） | 7,415 | `1cae49de0b21300ad10c6b5f84871e964e2aef2ceef7c724949a22e3b58c1d81` | cmp 一致 |
| `docs/guides/macos-first-run.md`（正式位，同快照） | 3,306 | `d6fcdcf8edb84c3e00347d951c5f7ba43d9512dbef20367303312000c8998912` | cmp 一致 |
| `docs/guides/portable-guide.md`（正式位，同快照） | 22,049 | `408456da8c2f19f9302c3dfa90823579fad9dda36cc56335a23e3e5d4351713f` | cmp 一致 |

## 4. 来源核验

| 核验点 | 证据 | 结论 |
|---|---|---|
| 来源 commit | `HEHY/hehy.tar.gz` 顶层目录 `Felix-F-G-HEHY-ff6d0453e04800c3ba73828532af242c2541c66e/`；`HEHY/analysis/facts.md` 记 `master` @ `ff6d0453`（2026-12-09T19:38:49Z） | 一致 |
| 版本 | `HEHY/src/package.json`：`"name": "md-studio"`、`"version": "1.12.2"` | 一致 |
| 快照时间 | `HEHY/src` 文件 mtime 2026-12-09 19:38 | 与提交时刻一致 |
| 内容一致 | 38 个源文件 `cmp -s` 全部 0 diff；`docs/guides/` 6 件另与源 `cmp` 一致；sha256 见 §3 | 通过 |
| 快照无 `.git` | `HEHY/src/.git` 不存在 | 无法在快照内 `git rev-parse`；以 tarball 名 + facts + 版本交叉核，标「来源高可信、非 git 自证」 |

## 5. 写区与归属说明

- R0-1 票面写区：`docs/baseline/**`、`docs/parity/**`、`tests/manual/**`、`tests/fixtures/**`（本票任务与 `docs/tickets/R0-1-*.md`）；本票未改 `apps/`、`crates/`、`docs/adr/`、`docs/tickets/`、`docs/status/` 等。
- **`docs/guides/`（Lead 2026-12-21 授权 R0-1 例外）**：Lead 拍板授权本票把旧仓 `docs/guides/` 6 件复制到 `docs/guides/`；**后续由 Designer/Docs-PM（`user-manual.md`、`faq.md`）与 Release/Packager（`release-notes.md`）接管维护**。本票只落这 6 件复制件，不改其内容；`docs/baseline/source/guides/` 6 件保留为只读快照（基线以快照为准）。
- **keymap**：Lead 2026-12-21 拍板放 `docs/parity/typora-keymap-parity.md`；原 `docs/baseline/source/typora-keymap-parity.md` 已移至该位置（同件、`cmp` 一致）。
- **AGENTS.md 对账**：Lead 2026-12-21 已让 Architect 把 `docs/baseline/**`、`tests/fixtures/**` 补进 AGENTS.md QA 写区；AGENTS.md 已更新（QA 行现含 `tests/fixtures/**`、`docs/baseline/**`），本票按票面写区执行。

## 6. 目录说明

| 路径 | 内容 |
|---|---|
| `docs/baseline/1.12.2-baseline.md` | 1.12.2 基线冻结底账（版本/HEAD/包身份/矩阵计数/性能基线/验收清单/待复核） |
| `docs/baseline/source/guides/` | 旧仓用户文档 6 件只读快照（原样） |
| `docs/guides/` | 旧仓用户文档 6 件正式位（原样；Lead 2026-12-21 授权 R0-1 例外；后续 Designer/Docs-PM、Release 接管） |
| `docs/parity/` | 旧仓 parity 19 件（原样）＋ 键位基线 `typora-keymap-parity.md`（原样）＋ QA 新增 `m0-acceptance-matrix.md`、`README.md` |
| `tests/manual/1.12.2-acceptance.md` | 1.12.2 真机验收清单（原样，3 格待回填） |
| `tests/fixtures/markdown/` | 旧仓夹具 10 件（原样；含 `all-syntax.md`、`all-syntax.min.md`） |
| `tests/fixtures/basic.md` | 旧仓基础夹具（原样） |
