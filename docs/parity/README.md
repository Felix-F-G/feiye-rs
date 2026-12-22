# docs/parity — 基线验收资产（QA 写区）

> 来源：旧仓 `Felix-F-G/HEHY` `master` @ `ff6d0453e04800c3ba73828532af242c2541c66e`（1.12.2，2026-12-09T19:38:49Z），快照 `HEHY/src`；19 个旧仓 parity 文档 + 键位基线 1 件**原样复制**（`cmp` 一致，sha256 见 `docs/baseline/README.md`），未改写。
> 对照：`docs/baseline/1.12.2-baseline.md`（冻结底账）、`docs/baseline/README.md`（迁移清单与 sha256）。

## 1. 本目录文件

| 文件 | 来源 | 用途 |
|---|---|---|
| `typora-parity.md` | 旧仓原样（v0.6/v0.8.5，142 条） | **功能矩阵唯一真相**：142 条 = P0 43 / P1 57 / P2 38 / out 4；「验收/测试资产」列是判据 |
| `parity-current-2026-11-28.md` | 旧仓原样 | 2026-11-28 逐条状态复核（附录 A：93/10/35/4）；**1.12.2 增量推算见矩阵 §9.2** |
| `syntax-coverage.md` | 旧仓原样（v0.4，43 条） | **语法矩阵唯一真相**：已支持 38 / 未支持 3 / 已知偏差 1 / out 1 |
| `test-strategy.md` | 旧仓原样 | L1/L2/L3 分层、P0 性能门槛、验收口径、收集数闸门 |
| `0.8.1-perf-baseline.md` | 旧仓原样 | 性能基线（47k 正式读数 v2 三跑；50k/578k 定性） |
| `parity-gaps-2026-11.md` | 旧仓原样 | 历史缺口表（2026-11-16，已被 parity-current 取代，留作沿革） |
| `perf-probes-handoff.md` | 旧仓原样 | 性能探针交接 |
| `0.6.2-manual-retest.md`、`0.9.0-manual-retest.md`、`0.8.1-test-docs-acceptance.md`、`0.10.0-lang-badge-overflow.md` | 旧仓原样 | 历史验真/读数留档 |
| `m1-*.md`（7 件） | 旧仓原样 | 判据文档（M1-88/103/125/152/153/154/195/229 对应票的验收判据）；Rust 侧引用时以 id/判据为准，不引用行号 |
| `typora-keymap-parity.md` | 旧仓 `docs/typora-keymap-parity.md` 原样（Lead 2026-12-21 拍板放本目录） | 键位对标基线：Windows 列＝现状逐字；mac 列＝Typora macOS 表；与 `docs/guides/shortcuts.md` 配套 |
| **`m0-acceptance-matrix.md`** | **QA 新写（R0-1）** | 142 功能 / 43 语法 / 122 e2e / 361 单测（461 = 339 单测 + 122 e2e，Lead 2026-12-21 拍板）/ 121 manual → U1–U19 → R0–R6 映射；标「机读/真机」 |
| **`m3-e2e-map.md`** | **QA 新写（R3-9 第一/二波，2026-12-22）** | 旧仓 122 e2e 逐文件 → 本仓 `tests/e2e/**` 等价：已有 9（`smoke` 1 + U5 第一批 8：`tracer`/`widgets`/`m1-15`/`m1-229`/`m1-23-hit`/`m1-23-spacing`/`m1-254`/`m1-37`；本仓 10 文件 25 条，`--list` EXIT=0）＋ 待补 107 ＋ 不适用 6（旧 Electron 专属）；旧 514/122 登记与字面 497 口径；U5 剩 7 后批 |
| **`m3-visual-diff.md`** | **QA 新写（R3-9 第一/二波，2026-12-22）** | 旧 1.12.2 视觉验收点/存证位（菜单/标题栏/编辑器/预览/侧栏/状态栏/主题）逐项「已对齐 / 待 R3-x / 未验」；已对齐仅 2 项（启动/挂载、窗口标题）；源码基线 ≠ 视觉验收；U5 批次 8 spec 已迁入（待 CI，不替代视觉）；未验/关闭条件 |
| `README.md` | QA 新写（R0-1；R3-9 增补） | 本文件 |

## 2. 怎么用（口径）

- **判据而不是实现**：parity id（A–N、N6a–d）与 syntax id（CB/CI/GF/TY）一经发布不改名；票、spec、e2e 一律引用 id，不引用行号（`syntax-coverage.md` §1、`typora-parity.md` §1）。Rust 侧沿用同一套 id，不另起编号。
- **对齐 = 1.12.2 实际行为**：已实现/部分/未实现/out 按 1.12.2 现状保留；**不新增 Typora 未实现功能**；out 清单（B21、C4、C5、M7、TY-14）不实现。
- **计数以逐条为准**：142 条逐行解析、43 条主表 43 行、122 e2e 文件；**Lead 2026-12-21 拍板**：461 = 339 单测 + 122 e2e；vitest 收集面 361；1.12.2 门禁 359（差 2 待复核，候选 `tests/artifact`）；e2e 以登记 514/122 为准（R3-9 当场 `--list` 复核）；功能现状 100/8/30/4 与 101/7/30/4 并列、均标「推算/待复核」；性能以 0.8.1 v2 三跑为当前正式凭据（历史两跑只作历史链）。详见基线 §8 与矩阵 §9.1/§9.2/§9.2b，不要混写。
- **验收方式**：机读（cargo test/vitest/e2e 浏览器腿/静态门/包身份四数）与真机（`tests/manual/<ver>-acceptance.md`「对/不对/留空」）分开；**容器绿 ≠ 真机绿**。`m0-acceptance-matrix.md` §8 给口径。
- **新增测试资产**：e2e 等价覆盖在 R3-9 落到 `tests/e2e/`；fixture/属性测试在 R2-5 落到 `tests/fixtures/` 与 `crates/`；本目录只增不改旧仓原样文件（改判据须走票并同步旧仓口径，不在这里私改）。
- **来源标注**：本目录 19 个旧仓文件均为 `cmp` 一致的复制件；任何改动都应在票面与 `docs/baseline/README.md` 记来源/差异。

## 3. 相关

- 真机清单：`tests/manual/1.12.2-acceptance.md`（3 格待回填）
- 夹具：`tests/fixtures/markdown/`（10 件）＋`tests/fixtures/basic.md`
- 用户文档：`docs/guides/`（旧仓 `docs/guides/` 6 件，Lead 2026-12-21 授权 R0-1 例外；后续 Designer/Docs-PM、Release 接管）＋ `docs/baseline/source/guides/`（只读快照）
- 键位基线：`docs/parity/typora-keymap-parity.md`（旧仓 `docs/typora-keymap-parity.md` 原样）
- 基线底账：`docs/baseline/1.12.2-baseline.md`
