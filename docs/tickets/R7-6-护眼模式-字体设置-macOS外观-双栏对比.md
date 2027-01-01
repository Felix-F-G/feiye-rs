# R7-6 护眼模式 + 字体设置 + macOS 风格外观 + 双栏对比（2.1.0）

**Status:** done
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
- 2026-12-31 2.1.0 已发（Release id 505078991，tag v2.1.0，head `5555b9c`，run 76 `52910694068` 全绿；Win 8,445,197 B `4ffca74b…10de`；mac dmg 11,117,035 B `42f2c30c…7554` + zip 10,403,139 B `66f9e178…6802`；test-docs 2,340 B `f6871392…4196`）。双栏第一版补齐**同步滚动（按比例）+ 右栏文档下拉**后重出包：**最终 head `4c2e31e`（run 77 `52934006741` 全绿）**，Release 资产已全部刷新（Win 8,441,013 B `9e2ef86e…b079`；mac dmg 11,116,874 B `5e48139c…0692`；zip 10,403,476 B `5195d05d…cd8`；test-docs 2,493 B `f53e3195…0fd5`），tag `v2.1.0` 已重指 `4c2e31e`。待锋哥 2.1.0 真机 E-1..E-5 回填。
- 2026-12-31 锋哥 2.1.0 真机回填：**E-1 对、E-3 对、E-5 对；E-2 不对**（① 选中文本设置字体→通篇生效而不是只对选中文字生效；② 设置一个字体后再次打开字体下拉只显示当前项、无法选别的）；**E-4 对（有反馈）**（双栏出现了但非平分/左侧栏太小、中间分隔条不能拖、隐藏左侧边栏后双栏要联动）。→ 2.1.1 由 R7-7 修（字体下拉改 select+自定义、选区字体行内 span、右键格式→字体、双栏平分+分隔条拖拽+侧栏联动）；本票待 2.1.1 F-1..F-4 回填后关。
- 2027-01-01 2.1.2 真机回填：G-1 对、G-2 对（2.1.1 F-1/F-3/F-4 对；2.1.2 G-1 表格内选区字体对、G-2 回归对）→ 本票 4 个新功能全部真机通过，关票。
