# R2-4 export AST→HTML/资源内联/CSP 对齐

**Status:** in-progress
**Blocked by:** —
**写区:** crates/export/**
**Owner:** Rust Core
**里程碑:** M2

## 目标

export AST→HTML/资源内联/CSP 对齐

## 验收标准

- [ ] AST→HTML 输出与旧导出一致
- [ ] 零脚本/CSP/资源内联
- [ ] 导出样例 diff 0

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-21：export 生产路径/Tier 2 由 R2-4 spec 裁定（Tier 1 = 固定 profile + fake 渲染器，R2-4 必过）；`crates/export/tests/oracle/**` 差分目录；`known-deviations.json` 需 `ticket`+`approvedBy`；`copy-as-html.ts` 随该裁决。
- 2026-12-22：Rust Core 2 接 R2-4（写区 crates/export/**；先 fixture-basic 再扩 25 例；AST 由 R2-1 演进）。
