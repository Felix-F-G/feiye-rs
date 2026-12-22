# R3-3 U6 Markdown 语法与装饰（43 条语法）

**Status:** done
**Blocked by:** —
**写区:** packages/editor-core/**、crates/md-core/**
**Owner:** Frontend/Editor-UI
**里程碑:** M3

## 目标

U6 Markdown 语法与装饰（43 条语法）

## 验收标准

- [~] 43 条语法逐条对齐（回归读数见 Notes；e2e/真机缺口归 R3-9/R3-10）
- [~] CB-3 软换行偏差保留（回归读数见 Notes；e2e/真机缺口归 R3-9/R3-10）
- [~] all-syntax 夹具回归（回归读数见 Notes；e2e/真机缺口归 R3-9/R3-10）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-22：R2-2 已落；R3-2 后接。
- 2026-12-22 回归验证：`4dac00a`（Frontend；无产品代码改动，既有单测已覆盖）；等价前提：`packages/{widgets,markdown-core,export}/src` 与旧仓逐文件 diff 0；editor-core 仅 2 测试路径适配（`6da895c`）；读数全 0 failed（单 worker）：editor-core **100 文件/1388 tests**、widgets 9/221、markdown-core 16/399、export 9/145；Rust oracle 重跑 md-core 7 passed（34 例含 all-syntax/all-syntax.min）、export 9 passed；CB-3 软换行偏差保留；43 条状态 38 已支持/3 未支持（TY-4 flow、TY-5 sequence、TY-12 Emoji）/1 已知偏差（CB-3）/TY-14 out。**缺口**：旧 `all-syntax.spec.ts` 文本零漂移/DOM 断言/flow/sequence/emoji fixme 未迁 → 目前仅单测层覆盖 + diff 0 等价证据，无 per-entry 浏览器断言（建议 R3-9 第二波补 `all-syntax` spec）；真机 R3-10。Lead 关票（缺口记 R3-9/R3-10）。
