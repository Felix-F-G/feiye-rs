# M1 Windows 真机验证：问题台账（macOS 同步注意）

> 口径（锋哥 2026-12-21）：**本轮只验 Windows**；macOS 那两格留到最后正式版再找 mac 用户验。
> 本文件记录 Windows 真机发现的问题，以及「在 macOS 侧要同步/注意什么」。问题回填后由 Lead 逐条转票（R 票号）。

## 验收结果（2026-12-21，锋哥真机 Windows 11）

| 格 | 结果 | 锋哥原话/备注 |
|---|---|---|
| 1 Windows 安装/启动/打开 | **对** | — |
| 2 Windows 编辑/保存/重开 | **对** | — |
| 3 Windows 退出/卸载 | **对** | — |
| 4 macOS 启动/打开 | 不判（本轮只验 Windows） | 留正式版 |
| 5 macOS 编辑/保存/重开 | 不判（本轮只验 Windows） | 留正式版 |
| 6 命令行启动 | **不对** | 「Feiye.exe可以打开，但是没有打开文件」 |

## 问题台账

| # | 格 | 现象（锋哥原话/复现） | 定性 | 转票 | macOS 侧注意 |
|---|---|---|---|---|---|
| 1 | 6 | 命令行 `Feiye.exe <某个.md 路径>` 能启动，但没有打开文件 | **M1 未实现（已知缺口，非产品逻辑错）**：`host_files_initial` 恒返回 None，argv 未接；清单判据要求判「不对」 | **已修**：`d7656b9`（R1-5，真壳接 argv：`extract_document_path` + `InitialDocumentSlot` 消费一次 + `host_files_initial` 返回 `HostFileContent`；本地 172 passed）；第 5 次 run `50812407179` 五 job 全 success；Windows setup 6,351,004 B sha `9f5ced09…b391`；已发 r2 Release `v2.0.0-alpha.0-r2`（tag 指向 162b80b）待锋哥真机复验格 6 | macOS：`open -a 扉页 x.md` 走 `open-file` 事件（不走 argv），M1 同样未接，归 R1-5 后续；Windows 修法（argv 解析/扩展名集合/相对路径 join cwd）只对 Windows 冷启动；mac 侧要单独接 `open-file`（Tauri/objc 或 tauri-plugin-deep-link 评估） |

## 修复记录（2026-12-21）

- `d7656b9`（R1-5/task-14）：`commands.rs` 加 `extract_document_path(args, cwd)`（对齐旧 `shared/argv.ts`：跳 exe/空/`.`/`-` 开头；扩展名 md/markdown/mdown/mdx/txt 大小写不敏感；只认首个；Windows 盘符/UNC 与 POSIX 绝对路径都认；相对路径按旧 joinPath 拼 cwd）；`InitialDocumentSlot = Mutex<Option<PathBuf>>` 消费一次；`tauri_shell::run()` 启动时 `std::env::args()` + `current_dir()` 解析并 `manage(InitialDocument)`；`host_files_initial` 消费槽返回 `HostFileContent`（读失败 None）；本地 172 passed（新增 6 条 argv/槽单测）。
- 未验证：第 5 次 run 的 Windows/macOS 真壳编译与出包；锋哥真机复验格 6；macOS `open-file` 仍未接（R1-5 后续）。
- 已发 r2 Release：`https://github.com/Felix-F-G/feiye-rs/releases/tag/v2.0.0-alpha.0-r2`；资产 `Feiye-2.0.0-alpha.0-r2-setup-x64.exe`（6,351,004 B，SHA-256 `9f5ced093154ce749daa2a069c07eb243a5a2956961f6e8a847559774078b391`）；复验清单 `tests/manual/2.0.0-alpha.0-r2-acceptance.md`。**已复验：格 6 判「对」**（2026-12-22，r2 包；`Feiye.exe <path.md>` 能启动并打开文件）。

## r2 复验结果（2026-12-22，锋哥真机 Windows 11）

| 格 | 结果 | 说明 |
|---|---|---|
| 1 装 r2 包启动（回归） | **对** | — |
| 2 命令行 `Feiye.exe <path.md>` 打开文件（主修） | **对** | 格 6 修复确认 |
| 3 改字保存→关闭重开→退出（回归） | **对** | — |

- 结论：Windows 侧 M1 真机验证全部通过（alpha.0 格 1/2/3 + r2 格 1/2/3）；macOS 真机验证按锋哥口径留正式版，mac `open-file` 仍未接（R1-5 后续）。

## 定性说明

- 格 1/2/3 对 → **M1 目标（真壳能装/能起/能打开/能保存/能退出）达成**。
- 格 6 不对 → 已在验收清单里提前标注「M1 最可能不对、属已知缺口」；不影响 M1 其余格结论。
- 本轮未验的：macOS 格 4/5（留正式版）；探针 ①–④⑥（待后续）；e2e 全量（R3-9）。

## 回填规则

- 锋哥只写「对 / 不对 / 留空」与现象；Lead 逐条记录、定性（产品缺陷 / 清单判据写错 / 未实现 / 环境问题）、转票并回填本表。
- Windows 复现的同一根因（快捷键/菜单/对话框/路径/换行/IME/字体渲染等）在 macOS 上是否同型，由对应票面在 mac 侧同步检查；mac 真机验证留正式版。
