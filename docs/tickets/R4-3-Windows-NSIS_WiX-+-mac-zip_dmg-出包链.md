# R4-3 Windows NSIS/WiX + mac zip/dmg 出包链

**Status:** done
**Blocked by:** —（R1-7 已证 NSIS/mac app+dmg；自定义 NSIS 模板/R4-4 真机待续）
**写区:** scripts/**、.github/**
**Owner:** Rust Host/Platform
**里程碑:** M4

## 目标

Windows NSIS/WiX + mac zip/dmg 出包链

## 验收标准

- [x] Win setup 主交付（R4-21 自定义 NSIS 模板；r9 对）
- [x] mac zip/dmg 第二目标（ad-hoc 签名；r9 对）
- [x] 包身份四数/SHA-256（run 44/46；DIST-IDENTITY*.json）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-23 设计稿 `docs/status/r4-3-packaging.md`（Architect `5ff48be`）；Lead 裁定见 `r4-decisions.md`（自定义 NSIS 模板做；dmg主+zip备；test-docs 同版清单+使用说明.txt；test:scripts 改 node --test scripts/*.test.mjs；四数/verify-package 接 CI）；待 Rust Host/Platform 落 CI/脚本（先 CI/四数/test-docs/mac zip，再 NSIS 模板）。
- 2026-12-23 R4-3 本地可测部分：`55ed581`（`package.json` test:scripts → `node --test scripts/*.test.mjs`；`ci.yml` docs-checks 同步；`scripts/build-test-docs.mjs`+9 tests、`compute-identity.mjs`+4 tests；`ci.yml` package-windows 加 test-docs 构建/verify/四数/上传，package-macos 加 ditto zip；`pnpm test:scripts` 46 passed；本地真实 test-docs 构建 2 条目 2281 B + verify-package OK）；**待 run 25 验 CI Windows test-docs/四数 + macOS ditto zip**；自定义 NSIS 模板/真机 R4-4 后续。
- 2026-12-23 run 25（head 756ba2c）：Windows 真壳编译出包 success；R4-3 CI 新步骤跑通：`build-test-docs`（2 条目 2288 B，版本 2.0.0-beta.1-r3）→ `verify-package --test-docs` **TESTDOCS_GATE=OK** → `compute-identity` 打印 `PACKAGE_*`；**发现 bug**：`bundle/nsis` 残留旧 alpha.0 setup，`Select-Object -First 1` 选中了 alpha.0（6357353 B）而非 beta.1（7071874 B）；已修 ci.yml：按 `package.json` version 过滤 + 最新 LastWriteTime，找不到再回退最新（Lead 代修；`IDENTITY_SETUP=` 行）；待 run 26 复验四数选中 beta.1；Windows setup 7,071,874 B sha `037CEA44…6C9D`（artifact 20,003,747 B）；browser smoke 进行中；macOS 排队。
- run 25 其余：browser smoke 430 + heavy 39 全绿；frontend/rust/tickets success；Windows 出包 success；macOS 排队；identity 选错旧 alpha.0 已修（`49d4b09`），待 run 26 复验。
- run 25 后待 run 26 复验 identity 选号修复 + macOS ditto zip；`host_menu_popup`/`copy_image` 保持 Err 记票尾。
- 2026-12-23 run 26（e0a38d5）：**identity 选号修复验证通过**：`IDENTITY_SETUP=扉页_2.0.0-beta.1_x64-setup.exe version=2.0.0-beta.1`；四数 `PACKAGE_BYTES=7133511` sha `106f10a0…789c` entries=1 HEAD `e0a38d5`；test-docs `TESTDOCS_GATE=OK`（2 条目 2288B sha `789fa34b…95e5`）；Windows 真壳编译出包 success（49 命令）；macOS 进行中；browser smoke 进行中。
- run 26 全绿：browser smoke 430 + heavy 39；Windows/macOS success；identity/test-docs 绿（见上）；**R4-3 待自定义 NSIS 模板 + R4-4 真机**。
- 2026-12-24 版本升 `2.0.0-beta.2` + release notes `38fe1e8`（Cargo/tauri.conf/package.json/Cargo.lock/断言/release notes；release-notes 15 passed；fye-host 156/feiye-app 73；typecheck/build 绿）；R4-4 清单 `tests/manual/2.0.0-beta.2-acceptance.md` `874762b`（3 批 A+B/F+G/C+D+H；已知缺口/不判照实）；待 run 28 验 beta.2 版本进包/test-docs/四数/identity。
- 2026-12-24 run 28（51479613642，head a0f4b38，beta.2）：**全绿**：browser smoke 429 passed + 1 flaky（m1-283 ③ 重试过；m1-283 ④/其他 table 用例本次绿）、heavy 39、Windows/macOS 真壳出包 success、frontend/rust/tickets success；`TESTDOCS_BUILD_VERSION=2.0.0-beta.2`、`TESTDOCS_CHECKLIST=2.0.0-beta.2-acceptance.md`、`TESTDOCS_GATE=OK`（2 条目 7146 B sha `584fa10f…ff10`）；`IDENTITY_SETUP=扉页_2.0.0-beta.2_x64-setup.exe version=2.0.0-beta.2`；四数 `8438359 B / d15bb3f2…22f4 / 1 / HEAD a0f4b38`；macOS dmg 10,477,167 B sha `279fddb2…2944` + zip 10,462,139 B sha `b200eca0…6162`；**`v2.0.0-beta.2` Release 已发**（id 495467567；exe/test-docs/DIST-IDENTITY/acceptance/SHA256SUMS）；**自定义 NSIS 模板仍未落**（A3/A5/A6/A7 差距照实）；待锋哥真机 3 批。
- 2026-12-24 run 30（51523050170，head bddbafa，beta.2-r2）：**全绿**：browser smoke **430 passed（0 flaky）** + heavy 39；Windows/macOS 真壳出包 success；frontend/rust/tickets success；`TESTDOCS_GATE=OK`（2 条目 7347 B sha `06d4f662…b173`）；`IDENTITY_SETUP=扉页_2.0.0-beta.2_x64-setup.exe`；四数 `8439048 B / 3558370c…8d3d / 1 / HEAD bddbafa`；**`v2.0.0-beta.2-r2` Release 已发**（id 495703928；exe/test-docs/DIST-IDENTITY/acceptance/r2-retest/r4-samples/SHA256SUMS）；R4-10/R4-11 修复进包；**自定义 NSIS 模板仍未落**（A3/A5/A6/A7 差距照实；A5 勾选删数据现象）；待锋哥 r2 复验 R2-1..R2-8。
- 2026-12-24 run 33（51543597182，head bc1096a，beta.2-r3）：**全绿**：browser smoke **429 passed + 1 flaky**（m1-283 ① 重试过；m1-259 ⑦ 本次绿）+ heavy 39；Windows/macOS 真壳出包 success；frontend/rust/tickets success；`TESTDOCS_GATE=OK`（2 条目 7347 B sha `23313f5c…9a1c`）；`IDENTITY_SETUP=扉页_2.0.0-beta.2_x64-setup.exe`；四数 `8446026 B / 5b36b80d…208c / 1 / HEAD bc1096a`；**`v2.0.0-beta.2-r3` Release 已发**（id 495826426；exe/test-docs/DIST-IDENTITY/acceptance/r3-retest/r4-samples/SHA256SUMS）；R4-13 编码路径 + demo 合法、R4-12 scrollTop 只 flush、R4-16 P3′/Ctrl+K/图标 B 进包；待锋哥 r3 复验 R3-1..R3-9；NSIS 模板仍未落。
- 2026-12-25 锋哥新要求：**以后每次打包必须带 macOS 包（dmg + zip）**；macOS 真机环境已就绪。r4 Release 起资产含 Windows exe + macOS dmg/zip + 双身份四数；`package-macos` 已产 dmg/zip；发布流程/清单更新。
- 2026-12-25 run 35（51567227645，head 9872ff1，beta.2-r4）：**rust 全绿（fmt 修后）**；browser smoke 428 passed + 2 flaky（重试过）+ heavy 39；Windows/macOS 出包 success；frontend/tickets success；`TESTDOCS_GATE=OK`（7347 B `6dd2b23f…9ad0`）；Windows 四数 8447833 / `7ed3bc85…67b8` / 1 / `9872ff1`；macOS dmg 10,534,634 B `fb29fa3e…d163` + zip 10,507,747 B `fedda2fe…e096`；icon.icns 53,172 B 新图标；**`v2.0.0-beta.2-r4` Release 已发**（id 496755336；Windows exe + macOS dmg/zip + test-docs + 双身份四数 + acceptance/r4-retest/r4-samples/SHA256SUMS）；**每次打包带 macOS 已执行**。
- 2026-12-25 run 37（51705042477，head 651f328，beta.2-r5）：**browser smoke 430 + heavy 39 全绿**；Windows 出包 success；rust/frontend/tickets success；**macOS job 排队过久被取消** → mac 包取 run 36（dc77e22）同码；test-docs 7347 B `3b4dddb3…82d9`；Windows 四数 8449955 / `e626bb42…a4e9` / 1 / `651f328`；mac dmg 10,560,040 `2379d07c…42e9` + zip 10,507,367 `3c04df0c…d072`；**`v2.0.0-beta.2-r5` Release 已发**（id 496832937；Win+mac）；R4-13 真因（`md-asset://localhost`）修复进包；R4-8 去 `.app__bar` 进包。
- 2026-12-25 锋哥 mac 真机：Safari 下载 r5 dmg/zip 后启动报「扉页已损坏，无法打开」→ 根因：未签名（Apple Silicon arm64 需至少 ad-hoc 签名）+ Safari 下载 quarantine；**修**：`tauri.conf.json` `bundle.macOS.signingIdentity="-"` + `hardenedRuntime:false`（Tauri 构建时 ad-hoc 签名 app；dmg 不签）；r6 mac 包起 ad-hoc 签名；**未公证**（无 Apple Developer ID）→ 首次仍需右键打开/`xattr -dr com.apple.quarantine`；r5 包为未签名旧包，临时可用 `codesign --force --deep --sign - /Applications/扉页.app` + `xattr -dr com.apple.quarantine /Applications/扉页.app`；待 r6 真机。
- 2026-12-25 锋哥：**Windows 代码签名暂不做**（未签名包；SmartScreen 提示属预期，内部点「仍要运行」）；不采购证书/不接 Azure；mac r6 已 ad-hoc 签名；r6 Release 已发（id 496986088；Win 8,451,703 B `8a300403…38bf`；mac dmg 11,077,420 B `f8d03cc5…2245` + zip 10,391,189 B `f0274be5…f98f` 含 `_CodeSignature`；test-docs 7,347 B `a7e44a92…5e29`）。
- 2026-12-26 run 41（51781657172，head 4d1f173，beta.2-r7）：**macOS 出包 success（ad-hoc 签名 + `_CodeSignature`）、Windows 出包 success、heavy 39、rust/frontend/tickets success；browser smoke 被 GitHub 取消（非失败；run 40 430 全绿）**；Windows 四数 8449494 / `a0ccbcde…5ca4` / 1 / `4d1f173`；mac dmg 11,079,682 B `75719c70…474d` + zip 10,390,976 B `29bcf2af…778c`；test-docs 7347 B `a9ea8e71…0436`；**`v2.0.0-beta.2-r7` Release 已发**（id 497948511；Win+mac）；R4-17 状态栏「扉页」+ R4-20 mac 标签条拖动进包；R4-18/R4-19 撤回（mac 原设计）。
- 2026-12-26 run 43（51892367595，head 0802908，beta.2-r8）：**browser smoke 430 + heavy 39 全绿；Windows 出包 success（makensis 编译自定义 NSIS 模板通过）；macOS success；rust/frontend/tickets success**；Windows 四数 8448333 / `c3028305…6e03` / 1 / `0802908`；mac dmg 11,078,726 B `a83bdb4a…ec65` + zip 10,390,976 B `e76dc966…2c58`；test-docs 7347 B `469551d6…b0ac`；**`v2.0.0-beta.2-r8` Release 已发**（id 498029620；Win+mac）；R4-21 NSIS 模板（默认目录 Programs\Feiye / uninstall-HEHYMD / Uninstall 键 HEHYMD / 删数据 HEHYMD / 旧名清理）进包；待 A3/A5/A6/A7/A1/A4 真机。
- 2026-12-26 run 44（51912038934，head 4c6008a，beta.2-r9）：**全绿（browser smoke 430 + heavy 39、Windows/macOS 出包、rust/frontend/tickets）**；Windows 四数 8449050 / `f0b730bf…b3c9` / 1 / `4c6008a`；mac dmg 11,078,546 B `b60242ee…6ef4` + zip 10,391,336 B `b664a820…fc5f`；test-docs 7347 B `56c59610…fee5`；**`v2.0.0-beta.2-r9` Release 已发**（id 498147828；Win+mac）；R4-22 宽表横向 rAF + R4-23 A6/A5 修复进包。
- 2026-12-26 收口（qa-2 审计）：Windows NSIS 自定义模板（R4-21）+ mac dmg/zip（ad-hoc 签名）+ 四数/test-docs 已验；WiX 按裁定不判/延后；关票。
