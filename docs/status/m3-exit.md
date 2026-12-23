# M3 出口报告（2.0.0-beta.1 / r2 / r3 · 2026-12-23）

> 结论：**M3 达成并关账**（R3-1..R3-16 全部 done；R3-18 为 M3 后追加改进、已发 r3、待锋哥抽查，不阻塞 M4）；M4 开工前只读分析进行中（`docs/status/r4-readiness.md`）。

## 一、交付物

| 包 | Release | 说明 |
|---|---|---|
| beta.1 | `v2.0.0-beta.1`（run 9） | M3 内部 beta（Tauri 真壳/菜单/单实例/导出 HTML 原生另存为/outline+anchor 接 Rust/文件关联 hooks）；真机 8 格：对 5（2/3/5/6/7）/不对 2（1 安装卸载、4 表格快捷键）/格 8 留空（已知缺口） |
| beta.1-r2 | `v2.0.0-beta.1-r2`（run 12） | 修 R3-14（表格格内 Ctrl+S 一次保存）/R3-15（Ctrl+/ 不丢最后一行）+ 导出 flush；真机 4 格 **全对** |
| beta.1-r3 | `v2.0.0-beta.1-r3`（run 20） | R3-18（锋哥选 B）：导出 HTML 屏幕态版心 40em 居中 + padding；打印/PDF 不变；r3 4 格待锋哥抽查 |

## 二、真机结论（Windows；mac 真机留正式版）

- beta.1：格 1 安装/卸载不对（先卸载再装 Error launching installer）→ 后续按锋哥 2026-12-23 确认「最新安装包不存在这个问题，暂不跟进，复现再跟进」；格 4 表格 Ctrl+S 两次 / Ctrl+/ 丢最后一行 → 已修（R3-14/R3-15），r2 格 2/3 对；格 6 备注空标题不显示 = 旧 1.12.2 口径（非缺陷）；格 8 点击无反应 = 已知缺口（R4-1/R4-2/R1-4）。
- r2：格 1/2/3/4 全对；格 4 备注导出 HTML 布局宽 → 旧 1.12.2 同款（非回归）→ R3-18 选 B 改进 → r3 已发。
- 视觉清单：锋哥 2026-12-23 确认「最新安装包不存在这个问题，暂不纠结，复现再跟进」；`docs/parity/m3-visual-diff.md` 记关闭记录（不代填像素）。

## 三、e2e 等价覆盖（R3-9）

- 旧 122 spec：**113 等价 / 3 待补 / 6 不适用**；3 待补 = `i7-file-tree-crud`（R4-1）、`m1-0-visual-capture`、`m1-221-chrome-two-tier-pixels`（视觉；锋哥确认暂不跟进）。
- 当前 e2e：**116 文件 469 条**（快 430 + 重 39；含 m3-baseline 3、R3-14/15 新写 4、R3-18 新写 3）。
- run 18（head b3b3dc7）：466 条全绿；run 19：429/430（1 红为新写断言 md-code vs shiki 装置问题，QA 订正）；**run 20（head 0ab04f0）：430+39=469 条全绿**；0 skipped；m1-279 取证腿 4 条绿。
- 旧 spec 迁移侧清零；`m3-e2e-map.md` v1.17。

## 四、其它 R3 票

- R3-2/3/4/5/6/11/12：done（R3-2 Rust outline 接线；R3-3 43 语法/装饰单测 100 文件 1388；R3-4 表格/查找 32 文件 684；R3-5 大纲/TOC/锚点/搜索 19 文件 275；R3-6 widgets/themes/export 回归 34 文件 669；R3-11 anchor 快路径；R3-12 性能 parse 458ms/export 0.89–0.95×/search 0.63ms）。
- R3-7（主题/导出/自动保存）done（格 3/7 对；PDF/DOCX/journal/close/设置完整迁移不判/延后 R4-1/R1-4）。
- R3-13（单实例+argv）done（格 5 对；run 8 编译）。
- R3-1（窗口/菜单/快捷键/命令栏）done（r2 格 1/4 对；WCO 差异按锋哥确认暂不跟进）。
- R3-10（beta.1 出包+真机）done；R3-14/R3-15 done；R3-16 done（按锋哥确认关闭）；R3-8 done（覆盖安装已验；文件关联静态/hooks；真机逐项未验，复现再开票）。
- R3-18：ready-for-human（r3 已发；导出 HTML 版心；待锋哥抽查）。
- 票务：54 张，**done 35 / in-progress 2（R1-5/R1-7，M1 残留）/ ready-for-human 1（R3-18）/ pending 16（R4）**。

## 五、环境/CI

- 仓库已 public（2026-12-23）；Actions 恢复；run 17–20 正常；macOS 在 run 19 出包成功（dmg 7,680,731 B），run 20 macOS 排队未执行（不阻塞）。
- 公开仓标准 runner 免费；Actions permissions 保持 Allow all；workflow permissions read；approve PR false；建议外部 fork PR 审批设 Require approval for all outside collaborators。

## 六、遗留/进 M4

- R4-1 host 迁移（fs/settings/journal/attachment/close-confirm/multi-window）、R4-2 搜索/监听/md-asset/远程图、R4-3 NSIS/WiX/mac zip+dmg/test-docs/包身份四数、R4-4 旧 1.12.2 升级/文件关联/打印/PDF/mac 真机、R4-5 test-docs 门、R4-6 TS 裁剪（ADR-0003 Decision 13 的 browser/e2e leg 决策先行）。
- 已知缺口（R4-1/R4-2/R1-4）：本地图片/远程图/附件/全局搜索 Tauri 后端/PDF/崩溃恢复 journal/关窗确认/设置完整迁移。
- M1 残留：R1-5 mac open-file、R1-7 出包链探针；探针①–④⑥；mac 真机正式版。
