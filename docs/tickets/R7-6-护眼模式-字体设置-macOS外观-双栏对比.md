# R7-6 护眼模式 + 字体设置 + macOS 风格外观 + 双栏对比（2.1.0）

**Status:** in-progress
**Blocked by:** —
**写区:** packages/host/src/settings.ts、apps/desktop/src/shared/shell.ts、themes/src/*、packages/editor-core/src/theme.ts、apps/desktop/src/App.tsx、apps/desktop/src/styles.css、settings 相关
**Owner:** Lead
**里程碑:** 2.1.0

## 需求（锋哥 2026-12-31 确认，全部按推荐）

1. **护眼模式**（A：暖纸配色，亮/暗各一套；开关持久化；导出仍按亮/暗）
2. **字体设置**（A：正文字体 + 代码字体 + 字号；Windows/macOS 字体栈 + 自定义 family；即时生效、持久化、导出一致）
3. **macOS 风格外观**（新增 `ShellStyle='mac'`；mac 默认；Windows 可选；与平铺风/卡片风并存）
4. **双栏对比**（A：真双栏可编辑，左右各一套标签+编辑区、独立滚动、可选同步滚动；不做 diff 高亮/合并）
5. 另：R7-5 正文逐字删除跳动（WebView2 方向）；R7-4d 表格 X-1 已修（b5d4aa5）。

## 实现（第一版）

- 设置：`editor.fontFamily` / `editor.codeFontFamily`（空=默认）、`eyeCare: boolean`（workspace 顶层）、`ShellStyle` 增 `'mac'`（normalize/默认按平台：mac→'mac'、win→'outlook'）；缺键默认、不升 SETTINGS_VERSION。
- 主题：`eyeCare` 用 `<html data-eye-care>` + themes 里的 `html[data-eye-care]`/`html[data-eye-care][data-theme=dark]` 覆盖 token（暖纸色）。
- 字体：App 写 `--md-font-family`/`--md-mono-font-family` 内联；导出 HTML 同步。
- mac 风格：`html[data-style="mac"]` 形状段 + 交叉色（浅灰侧栏/白内容/细边/轻阴影/圆角/系统蓝）。
- 双栏：App 双栏状态 + 布局；第二编辑器/标签（第一版）。

## 验收（2.1.0 清单）
- E-1 护眼模式开关+持久化+导出不变；E-2 字体（正/代码/字号，Win+mac，自定义）；E-3 mac 风格（mac 默认+Windows 可选+三风格切换）；E-4 双栏（打开第二个文件、编辑、滚动、同步滚动）；E-5 回归。
