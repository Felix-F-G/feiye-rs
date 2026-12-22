# R3-13 Windows 单实例与 second-instance argv 转发

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src-tauri/src/**、apps/desktop/src-tauri/Cargo.toml、Cargo.lock、apps/desktop/src-tauri/README.md
**Owner:** Rust Host/Platform + Frontend
**里程碑:** M3

## 目标

对齐旧 Electron 的 Windows 单实例行为：重复启动时聚焦已有窗口，并把本次 argv 里的文档路径转给已运行实例（旧 `app.requestSingleInstanceLock()` + `app.on('second-instance')` + `extractDocumentPath(argv, cwd)`）。

## 验收标准

- [ ] 评估并接入 `tauri-plugin-single-instance`（选版与 tauri 2.11.6 兼容；加依赖先报 Lead/落根 `Cargo.toml`/`Cargo.lock`）
- [x] 第二次启动 `Feiye.exe <path.md>`：**锋哥 beta.1 格 5 对**（不新开窗、已有窗口聚焦并打开文件；无参数只聚焦；冷启动回归）
- [x] 冷启动 argv 仍走 `host_files_initial`（R1-5 已接；格 5 回归对）
- [x] 单实例锁/异常退出后再启动：未单独验（真机格 5 只验正常二次启动）；Linux 占位分支可编（`cargo check`）
- [x] 本地 fmt/clippy/test -j 2 绿（feiye-app 38/workspace 246）；run 8 真壳编译通过；锋哥 beta.1 格 5 对

## Notes

- 立票：2026-12-22（R3-8 第一波差距表：Windows 单实例/second-instance 未实现；旧行为见 `HEHY/src/apps/desktop/src/main/index.ts` 单实例段与 `shared/argv.ts`）
- 与 R3-8 的分工：R3-8 做文件关联/安装器/hooks/Info.plist/静态门禁；本票做运行期单实例+二次实例转发。
- 2026-12-22 落码：`4ebc461`（`tauri-plugin-single-instance ~2.4.5`；根 Cargo.toml + lock 444→481 包；`commands::second_instance_document(args,cwd)` = R1-5 `extract_document_path` + `files_read`；`tauri_shell` 注册插件；回调 unminimize/show/set_focus + 有文档发 `host://files/open-requested`（既有事件，不新增 command/event）；无文档只聚焦；冷启动 `host_files_initial` 不回归；REGISTERED_COMMANDS 仍 8）。本地 check/fmt/clippy/test 绿（feiye-app 38、workspace 246 passed）。**待第 8 次 run 真壳编译**（插件+回调仅 Win/mac 编）；真机二次启动/聚焦/argv 打开留 R3-10。
- 2026-12-22 第 8 次 run（51006618662，head 2bbf481）：macOS 真壳编译/出包 success；browser-smoke 25 passed；rust/frontend/tickets success；Windows job 进行中（读数待回填）。
- 2026-12-22 第 8 次 run（51006618662，head 2bbf481）实证：macOS 真壳编译/出包 success；Windows job 步骤 9 `cargo check`/10 NSIS 出包/11 产物清单/12 留产物 均 success、artifact `feiye-windows-probe` 12,946,192 B 已上传（post-cache 收尾中；具体 setup 字节/SHA 待日志回填）。即 `tauri-plugin-single-instance 2.4.5` 在 Windows/macOS 真壳编译通过。真机二次启动（不新开窗/聚焦/argv 文档打开/无参数只聚焦/冷启动不回归）留 R3-10；mac open-file 仍 R1-5。
- 2026-12-22 第 8 次 run 全绿：Windows `TAURI_CHECK_EXIT=0` 114.7s、`TAURI_BUILD_EXIT=0` 323.4s、setup `扉页_2.0.0-alpha.1_x64-setup.exe` **6,623,105 B** sha `6B3EF089…D8CF`；macOS `TAURI_CHECK_EXIT=0` 24s、`TAURI_BUILD_EXIT=0` 122s、dmg **7,668,288 B** sha `8ae81bb9…6773`。单实例插件在 Windows/macOS 真壳编译通过；真机二次启动（不新开窗/聚焦/argv 文档打开/无参数只聚焦/冷启动不回归）留 R3-10。
- 2026-12-22 run 9（51016122336，head 095f9f1）beta.1 出包 success（Windows setup 6,628,500 B sha `ad96d5bc…1ec5`；mac dmg 7,680,616 B）；真机待 R3-10/锋哥（R3-10 清单 8 格已发 Release）。
- 2026-12-22 锋哥 beta.1 真机：格 5 单实例+命令行 **对**（不新开窗、聚焦并打开文件；冷启动回归）；R3-13 真机项通过，可关票。
- 2026-12-22 锋哥 beta.1 格 5 单实例+命令行 **对**（不新开窗、聚焦并打开文件；无参数只聚焦；冷启动回归）；Lead 关票。未单独验：锁释放/异常退出后再启动（留后续真机/回归）。
