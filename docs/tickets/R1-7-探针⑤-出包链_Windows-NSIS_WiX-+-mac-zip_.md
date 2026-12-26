# R1-7 探针⑤ 出包链（Windows NSIS/WiX + mac zip）

**Status:** done
**Blocked by:** —
**写区:** scripts/**、.github/**
**Owner:** Rust Host/Platform
**里程碑:** M1

## 目标

探针⑤ 出包链（Windows NSIS/WiX + mac zip）

## 验收标准

- [x] Windows runner 出包能力验证（run 44/46）
- [x] mac runner 出包能力验证（run 44/46）
- [x] 包身份四数与 SHA-256（DIST-IDENTITY*.json）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-21：run 50790080104 Windows/macOS 出包探针均 success；产物路径/大小/SHA 已记 `docs/status/m1-probes.md`；文件关联/ProgID/签名/公证/自动更新仍待 M4/out of scope。
- 2026-12-26 收口（qa-2 审计）：mac dmg+zip + 四数 + test-docs 已有 run 44/46 读数；Windows NSIS 自定义模板（R4-21）通过；WiX 按裁定不判/延后；关票。
