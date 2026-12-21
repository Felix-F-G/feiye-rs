# R 票池（feiye-rs）

> 唯一真相：本目录一票一文件；状态四值 `pending / in-progress / ready-for-human / done`；`done` 只由 Lead/Chief 关票令或锋哥拍板。
> 票号规则 `R<里程碑>-<序号>`；与旧仓 `m1-*` / `M0-*` 不混。
> 立票：2026-12-21（M0 开工，设计评审已通过，锋哥「全部同意」）。

## 总表

| 里程碑 | 票 | 主题 | 状态 |
|---|---|---|---|
| M0 | R0-1 | 基线冻结与验收资产迁移（QA） | in-progress |
| M0 | R0-2 | ADR 继承、crate 边界与 IPC 契约设计（Architect） | in-progress |
| M0 | R0-3 | Rust 工具链/crates 可达性实测与核心 crate 骨架（Rust Core） | in-progress |
| M0 | R0-4 | Tauri 2 壳、host/ipc crate 与 CI 骨架（Rust Host/Platform） | in-progress |
| M0 | R0-5 | 前端/编辑器基线迁入与 Tauri 适配接口（Frontend/Editor-UI） | in-progress |
| M0 | R0-6 | M0 出口自检与 R 票池核对（QA） | pending（blocked_by R0-1..R0-5） |
| M0 | R0-7 | GitHub 新仓 `feiye-rs` 创建与权限/CI 启用（Lead） | pending（blocked_by 锋哥创建新仓/补 admin token） |
| M0 | R0-8 | M1 六个探针立项（菜单/PDF/mac open-file/IME/出包/升级） | pending |
| M0 | R0-9 | M0 出口验收与评审回填（Lead） | pending（blocked_by R0-1..R0-8） |
| M1 | R1-1..R1-10 | 工程骨架、最小冒烟、6 探针、前端引入、试出包 | pending |
| M2 | R2-1..R2-6 | md-core/export 迁移、oracle 差分、alpha.1 | pending |
| M3 | R3-1..R3-10 | U1–U19 编辑器/UI/Widgets 对齐、beta.1 | pending |
| M4 | R4-1..R4-5 | 宿主/平台/打包、数据迁移、test-docs 门 | pending |
| M5 | R5-1..R5-3 | RC 真机验收、2.0.0 发布、复盘 | pending |
| M6 | R6-1..R6-3 | P0 性能门、长尾、文档收口 | pending |

## 迁移单元（U1–U19）→ R 票映射

| 单元 | 主题 | 主责票 |
|---|---|---|
| U1/U2 | 窗口外壳、菜单/快捷键/命令栏 | R3-1、R3-8 |
| U3 | 打开/保存/编码/换行 | R1-2、R4-1 |
| U4 | 文件树与工作区 | R4-1 |
| U5 | 编辑器混合预览 | R3-2 |
| U6 | Markdown 语法与装饰 | R3-3 |
| U7 | 表格编辑 | R3-4 |
| U8 | 查找替换 | R3-4 |
| U9 | 大纲/TOC/锚点 | R3-5 |
| U10 | 图片/远程图片 | R3-6、R4-2 |
| U11 | 代码高亮/Shiki | R3-6 |
| U12 | KaTeX 公式 | R3-6 |
| U13 | Mermaid 图表 | R3-6 |
| U14 | HTML 沙箱 | R3-6 |
| U15 | 主题/设置/排版 | R3-7 |
| U16 | 导出/打印 | R3-7、R1-4 |
| U17 | 自动保存/崩溃恢复/关闭确认 | R3-7、R4-1 |
| U18 | 全局搜索/快速打开 | R3-5 |
| U19 | 文件关联/安装/macOS 外壳 | R3-8、R1-5、R4-3 |

> 逐条 parity/syntax id 的验收矩阵见 `docs/parity/m0-acceptance-matrix.md`（QA 产出）；P0 条条有票以该矩阵为准。

## 票头格式

```
# R0-1 标题
**Status:** pending | in-progress | ready-for-human | done
**Blocked by:** — 或票号
**写区:** 目录
**Owner:** 角色
**里程碑:** M0
## 目标
## 验收标准
- [ ] ...
## Notes
```

- 完成定义：验收标准全勾 + 门禁绿 + 无未声明依赖 + Notes 写清变更与遗留 + 两轴 review 通过 + Lead 验收。
- `done` 票的验收节不许留裸未勾框；留框必须写「不做/不判/跳过＋理由」。
