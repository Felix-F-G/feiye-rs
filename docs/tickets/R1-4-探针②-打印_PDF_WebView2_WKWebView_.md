# R1-4 探针② 打印/PDF（WebView2/WKWebView）

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src-tauri/**、crates/export/**
**Owner:** Rust Host/Platform
**里程碑:** M1

## 目标

探针② 打印/PDF（WebView2/WKWebView）

## 验收标准

- [ ] WebView2 PrintToPdf / WKWebView createPDF 样张（不判/延后 2.0.1：见 `docs/status/r1-probes-closure.md`）
- [ ] 分页/页眉页脚/字体/宽表右缘结论（不判/延后 2.0.1：见 `docs/status/r1-probes-closure.md`）
- [ ] 失败兜底路径记档（不判/延后 2.0.1：见 `docs/status/r1-probes-closure.md`）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-28 收口：**不判/延后 2.0.1**（`host_files_export_pdf` 未注册、`exportPdf=null`；WebView2 PrintToPdf/WKWebView createPDF 未探）；见 `docs/status/r1-probes-closure.md` 与 `docs/parity/2.0.1-candidates.md` P1；关票（不判/延后）。
