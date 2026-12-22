# M1 探针读数汇总（Lead）

> 2026-12-21；run `50785675332`（workflow_dispatch，`rewrite` @ `f7a1210`，33 commits）**全部成功**。
> 说明：本表只记「已跑到的读数」；未跑的探针标「未跑/待真机」，不伪造。

## 1. CI 运行结果（run 50785675332 / 50790080104 / 50793609398 / 50798974202）

### run 50798974202（第四次，浏览器冒烟，`rewrite` @ `e475922`）

| Job | 结果 | 关键读数 |
|---|---|---|
| browser smoke（Playwright headless，单 worker） | ✅ | `1 passed (5.1s)`（`tests/e2e/smoke.spec.ts`：`#root` 可见、`.cm-editor`/`.cm-content` 可见、`pageerror` 0、title 非空） |
| frontend pnpm check | ✅ | typecheck + vitest 单 worker + build:web 通过 |
| rust fmt/clippy/test、tickets | ✅ | 166 passed；46 张 |
| Windows/macOS 出包探针 | skipped（仅 tag/手动） | — |

### run 50793609398（第三次，dialog 插件，`rewrite` @ `48ab867`）**五 job 全 success**

| Job | 结果 | 关键读数 |
|---|---|---|
| Windows 真壳 + NSIS 探针 | ✅ | `TAURI_CHECK_EXIT=0` 38.5s；`TAURI_CLI_EXIT=0`；`TAURI_BUILD_EXIT=0` 142.8s；`ARTIFACT ...\target\release\bundle\nsis\扉页_2.0.0-alpha.0_x64-setup.exe bytes=6357353 sha256=FE5201A6024249E8EAE19FEBF97730930DB30FBEB907CABCFAA49B38D26F5FF1` |
| macOS 真壳 + app/dmg 探针 | ✅ | `TAURI_CHECK_EXIT=0` 9s；`TAURI_CLI_EXIT=0`；`TAURI_BUILD_EXIT=0` 74s；`ARTIFACT .../macos/扉页.app/Contents/MacOS/Feiye bytes=14716608 sha256=0360f192ecc067c4753b198dc6006a85eb35581fde4437648c19b00ed12db0cd`；`ARTIFACT .../dmg/扉页_2.0.0-alpha.0_aarch64.dmg bytes=7244017 sha256=585246c7a22bdb1aba175f6d1689890ef021db8a737470d3e0359b39debb4deb` |
| frontend pnpm check | ✅ | typecheck + vitest 单 worker + build:web |
| rust fmt · clippy · test | ✅ | 166 passed |
| tickets · scripts | ✅ | 46 张；10 pass |

> 说明：`tauri-plugin-dialog`（2.7.3）在 Windows/macOS 真壳编译通过、出包成功；真对话框行为（打开/另存为/取消/过滤器/中文路径）待真机（R1-2）。

### run 50790080104（第二次，7 条 command，`rewrite` @ `36b7523`）**五 job 全 success**

| Job | 结果 | 关键读数 |
|---|---|---|
| Windows 真壳 + NSIS 探针 | ✅ | `TAURI_CHECK_EXIT=0` 16.9s；`TAURI_CLI_EXIT=0`；`TAURI_BUILD_EXIT=0` 91.7s；`ARTIFACT D:\a\feiye-rs\feiye-rs\target\release\bundle\nsis\扉页_2.0.0-alpha.0_x64-setup.exe bytes=6255737 sha256=5FDDECC86345A1BD40EF6BD0EC9D8AE00DE3BE5E7D88435DFC97B8E8CB10E978`（产物清单 bug 已修） |
| macOS 真壳 + app/dmg 探针 | ✅ | `TAURI_CHECK_EXIT=0` 3s；`TAURI_CLI_EXIT=0`；`TAURI_BUILD_EXIT=0` 50s；`ARTIFACT .../macos/扉页.app/Contents/MacOS/Feiye bytes=14197312 sha256=ff07ab29cdaa0279420e083a684b5aa2332945de38d82ffecab9fe1fd2cd6975`；`ARTIFACT .../dmg/扉页_2.0.0-alpha.0_aarch64.dmg bytes=7090586 sha256=71392e69c753e4acda889e07f09cad4b3639b86bb5527da1e804142840245300` |
| frontend pnpm check | ✅ | typecheck + vitest 单 worker + build:web |
| rust fmt · clippy · test | ✅ | 166 passed |
| tickets · scripts | ✅ | 46 张；10 pass |

### run 50785675332（第一次，5 条 command，`rewrite` @ `f7a1210`）**五 job 全 success**

| Job | 结果 | 关键读数 |
|---|---|---|
| `rust fmt · clippy · test`（Linux 快检） | ✅ | 166 passed（feiye-app 11、export 5、host 23、ipc 38、md-core 87、oracle smoke 2；以本地为准） |
| `frontend pnpm check` | ✅ | typecheck + vitest 单 worker + build:web 通过 |
| `tickets · scripts` | ✅ | 46 张票；scripts 10 pass |
| `macOS 真壳编译 + app/dmg 出包探针` | ✅ | `TAURI_CHECK_EXIT=0` 57.72s；`TAURI_CLI_EXIT=0`（tauri-cli 2.11.5）；`TAURI_BUILD_EXIT=0`（release 2m00s / bundle 2m143s）；产物 `target/release/bundle/macos/扉页.app/Contents/MacOS/Feiye` 14,187,248 B sha `3ed647f7…`；`target/release/bundle/dmg/扉页_2.0.0-alpha.0_aarch64.dmg` 7,083,507 B sha `26f0758a…`；`mainBinaryName: Feiye` 生效，中文 productName 在 mac 产物名正常 |
| `Windows 真壳编译 + NSIS 出包探针` | ✅ | `TAURI_CHECK_EXIT=0` 219.2s；`TAURI_CLI_EXIT=0`；`TAURI_BUILD_EXIT=0` 411.7s；`Finished 1 bundle at: target/release/bundle/nsis/扉页_2.0.0-alpha.0_x64-setup.exe`；artifact `feiye-windows-probe` zip 6,234,524 B 已上传（artifact id 17431871790） |

**已知小 bug（待修）**：Windows 产物清单步骤输出 `ARTIFACT_NONE t 不存在`——PowerShell 里 `$dir` 变量名冲突/被覆盖，未打印 exe 的 bytes/sha；已让 Rust Host 把 `$dirs/$dir` 改 `$bundleDirs/$bundleDir` 后重跑。artifact 上传本身成功（6.2 MB zip），exe 已产出。

> 说明：两次 run 都验证了真壳在 Windows/macOS runner 上可编译、可出最小 NSIS / app+dmg 包；7 条 command（`287b044`）在第二次 run 编译通过。真打开/另存为对话框（`tauri-plugin-dialog`）仍待 R1-2 后续（task-13）。

## 2. 6 个探针状态

| 探针 | 票 | 状态 | 读数/说明 |
|---|---|---|---|
| ① 系统菜单/快捷键 | R1-3 | 未跑 | 真壳当前 7 条 command，无原生菜单/快捷键接线；待真机/runner 探针 |
| ② 打印/PDF | R1-4 | 未跑 | WebView2 PrintToPdf / WKWebView createPDF 未实现/未测；待 R1-4 |
| ③ mac open-file/文件关联 | R1-5 | 未跑 | mac 双击 .md 时序/Windows ProgID 待真机；`host_files_initial` 恒 None（M1 最小实现） |
| ④ 中文 IME/高 DPI | R1-6 | 未跑 | 需真机；`platform` 未注入（mac Tauri 按 win 默认） |
| ⑤ 出包链 | R1-7 | **部分完成** | Windows NSIS（6,255,737 B）与 macOS app+dmg（dmg 7,090,586 B）最小链已在 runner 跑通（run 50790080104，ARTIFACT 行已拿到）；文件关联/ProgID/签名/公证/自动更新未做（M4/out of scope）；试出包非正式交付 |
| ⑥ 旧版数据/设置升级兼容 | R1-8 | 未跑 | 数据目录/注册表/设置迁移未实现；待真机 |

## 3. 前端 Tauri 宿主腿（R1-9/R1-2）

- 提交：`aa43fd4` + `70dc44f` + `ac2a353`（`createServices` Tauri 分支、`tauri-host-bridge.ts`、`RendererHost.runtime` 增 `tauri`、`readHostBridge` Tauri 优先）。
- 单测：新增 3 文件 33 passed；typecheck/build:web EXIT=0；CI frontend job ✅。
- 真壳 7 条 command：`host_describe`/`host_files_open`/`host_files_read`/`host_files_save`/`host_settings_snapshot`/`host_files_initial`/`host_files_set_dirty`（`287b044`）。
- 已知限制：`host_files_open` 仅探针语义（`defaultDir` 指已存在文件）；另存为未接 dialog；`platform` 未注入；settings 落 localStorage；无 journal/close 握手/原生菜单/md-asset/搜索/附件落盘（详见 `apps/desktop/README.md` §9）。

## 3.1 真机验收清单与下载

- **r2 复验（2026-12-22）**：`tests/manual/2.0.0-alpha.0-r2-acceptance.md` 格 1/2/3 **全判「对」**（Windows；命令行 argv 修复确认）；r2 Release `v2.0.0-alpha.0-r2`（setup 6,351,004 B sha `9f5ced09…b391`；run 50812407179）。

- **GitHub Release（M1 试出包，prerelease）**：`https://github.com/Felix-F-G/feiye-rs/releases/tag/v2.0.0-alpha.0`
  - `Feiye-2.0.0-alpha.0-setup-x64.exe`（6,357,353 B，SHA-256 `fe5201a6…5ff1`）直接下载：`https://github.com/Felix-F-G/feiye-rs/releases/download/v2.0.0-alpha.0/Feiye-2.0.0-alpha.0-setup-x64.exe`
  - `2.0.0-alpha.0-acceptance.md`、`SHA256SUMS.txt`
  - tag 指向 build head `48ab867`（run 50793609398）；release id 491218458
- **口径（锋哥 2026-12-21）**：本轮**只验 Windows**；macOS 两格标「不判——留正式版找 mac 用户」；Windows 问题记 `docs/status/m1-windows-issues.md` 并在 macOS 侧同步注意。
- 清单：`tests/manual/2.0.0-alpha.0-acceptance.md`（Windows 格 1/2/3/6；mac 格 4/5 不判）

- `tests/manual/2.0.0-alpha.0-acceptance.md`（6 格：Win 安装/启动/打开、Win 编辑/保存/重开、Win 退出/卸载、mac 启动/打开、mac 编辑/保存/重开、命令行/双击打开）；产物为 run 50793609398 的 Windows setup（6,357,353 B）与 mac app/dmg；**待锋哥真机回填**。

## 4. 待验证

- 真机验收（Windows 11 安装/启动/打开/退出；macOS 首次打开）；R1-2 真机格 1–2。
- 6 探针中 ①–④、⑥ 未跑；⑤ 的正式出包/文件关联/签名不在 M1。
- `ARTIFACT` bytes/sha：第二次 run 已拿到（见上）；第三次 run 待 dialog 插件接线后验证。
- 浏览器最小冒烟（QA task-11）待 QA 报读数。
