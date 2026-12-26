# R4-17 状态栏运行时字样「Tauri」→「扉页」

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src/App.tsx
**Owner:** Lead
**里程碑:** M4

## 现象（锋哥 r6 真机）

状态栏显示 `Tauri · 已打开 2.0.0-beta.2-r6-retest.md`；锋哥：「提示栏字样不对，『Tauri 已打开……』，我觉得不应该出现『Tauri』，这是我们的技术选型。可以改为『扉页』」。

## 修法

`App.tsx` 状态栏首段：`browser` → `浏览器预览`；其余（Tauri/Electron）统一显示 **`PRODUCT_DISPLAY_NAME`（扉页）**——不再暴露 Tauri/Electron 技术选型（Electron 旧版曾显示 Electron；一并收成产品名，保持一致）。`· 已打开…` 状态文本/字数/自动保存/重试保存等不变。

## 验收

- [ ] 状态栏显示「扉页 · 已打开 …」而非「Tauri · …」（Tauri）；Electron 同；浏览器预览仍「浏览器预览」
- [ ] typecheck/build + r7 真机

## Notes

- 2026-12-25 锋哥 r6 回填发现；`App.tsx` 改；r7 复验。
- 2026-12-25 mac 截图状态栏仍「Tauri · 拖入 .md 文件…」说明 r6 未含 R4-17（r7 才含）；r7 复验。
- 2026-12-26 r7 已发（id 497948511）；待真机复验。
- 2026-12-26 锋哥 r9 回填：**R9-1..R9-7 全部 对**（A6 默认目录、A1 沿用旧目录、A5 删数据、A4 保留、A7 回归、宽表横向不跳、回归）；本票关（done）。
