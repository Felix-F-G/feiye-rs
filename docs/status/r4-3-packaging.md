# R4-3 出包链设计：NSIS 主交付 + mac zip/dmg + test-docs + 四数（Architect，2026-12-23）

> 性质：**只读分析 + 设计文档**（未改 `ci.yml`/`scripts/**`/产品码/票面）。写区：`docs/status/r4-3-packaging.md`。
> 依据：`docs/status/r4-readiness.md` §3/§5、`docs/status/r4-decisions.md` ⑤（**NSIS 为主，WiX 不判/延后**；旧 1.12.2 交付 = setup + test-docs，无 WiX）、`scripts/lib/test-docs-gate.mjs` / `dist-identity.mjs` / `zip.mjs` / `verify-package.mjs`（R4-5 已落）、`.github/workflows/ci.yml`、`apps/desktop/src-tauri/tauri.conf.json`、`installer/hooks.nsh`、旧仓 `HEHY/src/scripts/win-install/HEHYMD-setup.nsi`、`HEHY/src/scripts/{dist-win-nsis,dist-mac-dmg,lib/test-docs-gate,lib/dist-identity,verify-package}.mjs`。
> 约束：**不改 CI/脚本**；只给可执行清单/命令/顺序/风险。Pod 可做 = 静态/单测；真构建/安装/升级/卸载只能 Windows/macOS runner 或真机（R4-4）。

## 0. 结论（先看）

1. **主交付 = Windows NSIS setup.exe + test-docs zip**（Lead 裁定 ⑤；mac = app+dmg+zip 第二目标，不签名）。WiX/MSI **不判/延后**（旧 1.12.2 无；如锋哥要求再做）。
2. **现状**：`ci.yml` `package-windows`（`tauri build --bundles nsis`，仅 tag/手动）与 `package-macos`（`--bundles app,dmg`）；产物清单只有 `ARTIFACT bytes sha256`（无条目数/打包 HEAD）；`test-docs` 包**不存在**；R4-5 已落纯函数/CLI（`test-docs-gate.mjs`/`dist-identity.mjs`/`zip.mjs`/`verify-package.mjs`，21 tests）但**未接 `package.json` `test:scripts`/`ci.yml` docs-checks**，也未在出包 job 消费。**→ 2026-12-23 已落码（本文件 §8）：`test:scripts`/docs-checks 改 `node --test scripts/*.test.mjs`；`build-test-docs.mjs`/`compute-identity.mjs` 已落；`ci.yml` 已加步骤（待 run 25 实跑）。**
3. **R4-3 最小可落（不改产品逻辑，仅 `ci.yml`/`scripts/**`/`package.json`；①–③ 已落 §8，④ 待 Rust Host 2/下批，⑤–⑥ 可选）**：
   - ① `package.json` 加 `test:scripts`（`node --test scripts/*.test.mjs`）并挂进 `pnpm check` / `ci.yml` docs-checks（含 `verify-package`/`test-docs-gate`/`dist-identity` 单测）；
   - ② `package-windows` 出包后：构建 test-docs zip（旧 `dist-win-nsis.mjs` 的 test-docs 面：同版清单 `2.0.0-beta.1-r3-acceptance.md`（最新 rN）+ `使用说明.txt` 末行「版本 x.y.z」；**不带历史夹具**——Lead 2026-12-23 裁定）；`verify-package.mjs --test-docs <zip>` 门；四数（`computeArtifactFourNumbers` 吃 setup.exe + zip，`PACKAGE_BYTES/SHA256/ENTRIES/HEAD` 机读行；打包 HEAD = `git rev-parse HEAD`）；产物清单补 `ARTIFACT ... entries= head=`（或 `PACKAGE_*` 行）；上传产物含 setup + test-docs zip；
   - ③ `package-macos`：`--bundles app,dmg` 之外补 zip（`--bundles app,dmg,zip` 或脚本 zip；命名对齐旧 `Feiye-<ver>-mac-arm64-app.zip`）；dmg 卷名/签名策略文档化（ADR-0027 未签名/不公证；mac 出包探针 run 19/20 已验证 app/dmg）；
   - ④ `hooks.nsh` 未覆盖项（默认安装目录/卸载器名/Uninstall 键 `HEHYMD`/开始菜单卸载快捷方式/卸载「删除应用数据」勾选框）→ **自定义 NSIS 模板**（`bundle.windows.nsis.template`）或后续票；R4-4 真机格依赖（1.12.2 覆盖安装/卸载）；Tauri 2.11.x bundler 模板口径**待 runner 实跑**（不预设可编）；
   - ⑤ `check-r38-installer.mjs` 已做静态一致性（tauri.conf/hooks.nsh/Info.plist）；R4-3 可扩「hooks 未覆盖项清单/自定义模板存在性」静态断言（可选）；
   - ⑥ 包体预算：AGENTS.md「≤50MB 首选 ≤30MB」；旧 1.12.2 setup ≈120MB；新 Tauri 产物读数待 CI 实测（不预设数字）；可加报告行（不阻断）。
4. **Pod 本地可做**：`node --test scripts/*.test.mjs`（R4-5 21 tests 已绿）、`node scripts/check-r38-installer.mjs`、纯函数单测；**不能做**：`makensis`/dmg（Pod 无工具链）、真安装/升级/卸载、真实四数（须 runner 产物）。`verify-package` 读 zip 在 Node 可跑（用假/真 zip 自测），真实产物在 CI。
5. **依赖**：R4-3 依赖 R1-7（出包链探针，in-progress；run 19/20 mac app/dmg 已验证）与 R1-8（旧版升级，归 R4-4）；R4-5 的「真实 test-docs zip/真实四数」验收依赖 R4-3 出包后 CI 实证 → **R4-3 与 R4-5 需成对收口**（R4-5 票已 in-progress，待 R4-3 出包）。

## 1. 现状证据（本仓 vs 旧仓）

| 项 | 本仓现状 | 证据 | 旧仓参照 |
|---|---|---|---|
| Windows 出包 | `ci.yml` `package-windows`：`pnpm dlx @tauri-apps/cli@$TAURI_CLI_VERSION build --bundles nsis`（仅 tag/手动） | `.github/workflows/ci.yml:153-247` | `scripts/dist-win-nsis.mjs`（electron-builder NSIS + 保留策略） |
| macOS 出包 | `package-macos`：`--bundles app,dmg`（run 19/20 已成功） | `ci.yml:249-336` | `scripts/dist-mac-dmg.mjs`（dmg 卷名/ad-hoc 签名策略） |
| 产物清单 | 只有 `ARTIFACT <path> bytes= sha256=` | `ci.yml:221-237`（win）、`:316-328`（mac） | `scripts/lib/dist-identity.mjs`（files/hash 清单）+ `verify-dist-provenance.mjs` |
| test-docs | **无**（`ci.yml` 无构建/门） | `r4-readiness.md` §5 | `scripts/lib/test-docs-gate.mjs` + `verify-package.mjs --test-docs` |
| test-docs 门/四数 | R4-5 已落纯函数+CLI+21 tests；未接 `package.json`/`ci.yml` | `scripts/lib/{test-docs-gate,dist-identity,zip}.mjs`、`verify-package.mjs`、`scripts/*.test.mjs` | 同上 |
| 安装器配置 | `tauri.conf.json`：`installMode=currentUser`、`installerHooks=installer/hooks.nsh`、`languages=[SimpChinese]`、`startMenuFolder=扉页`、`fileAssociations`（`HEHYMD.md`）、`macOS.minimumSystemVersion=13.0`、`targets="all"` | `apps/desktop/src-tauri/tauri.conf.json` | `HEHY/src/scripts/win-install/HEHYMD-setup.nsi`：默认 `%LOCALAPPDATA%\Programs\Feiye`、允许改目录、`InstallDirRegKey HKCU Software\HEHYMD InstallDir`、Uninstall 键 `...\Uninstall\HEHYMD`、卸载保留 `%APPDATA%\HEHYMD`、升级清理旧名 `HEHYMD.exe`/`uninstall-HEHYMD.exe` |
| hooks.nsh | 已覆盖：还原被抢默认值、OpenWithProgids、`Applications\Feiye.exe`（FriendlyAppName 扉页）、MuiCache、Content Type、`Software\HEHYMD`、QuietUninstallString、旧名清理、SHChangeNotify；**未覆盖**：默认安装目录/卸载器名/Uninstall 键/开始菜单卸载快捷方式/卸载「删除应用数据」勾选框 | `installer/hooks.nsh` 头注 | 旧 nsi: `InstallDir`/`UNINST_KEY`/`uninstall-Feiye.exe`/卸载 Section |
| 签名 | ADR-0027：不签名、不公证（mac ad-hoc 都不做）；旧仓 1.10.2 曾 ad-hoc | 旧 ADR-0027 | 旧 `dist-mac-dmg.mjs` 出包后补 ad-hoc（rcodesign）——**2.0 不做**（ADR-0027；M5 再定） |
| 包体 | AGENTS.md ≤50MB 首选 ≤30MB；读数待 CI | `AGENTS.md` | 1.12.2 setup ≈120MB（`facts.md`） |

## 2. 可执行清单（R4-3；Owner Rust Host/Platform，写区 `scripts/**`、`.github/**`、`package.json`）

### 2.1 `docker`-无关的第一步（Pod 可做，不依赖 runner）

1. **`package.json:14` 现状**：`"test:scripts": "node --test scripts/check-tickets.test.mjs scripts/check-r38-installer.test.mjs"`——**只跑旧两项**；R4-5 的 `scripts/test-docs-gate.test.mjs`、`scripts/dist-identity.test.mjs`、`scripts/verify-package.test.mjs` **未纳入**。R4-3 改为 `node --test scripts/*.test.mjs`（或显式加这 3 个文件）；`check`（`package.json:16`）已含 `test:scripts` → 自动覆盖。
2. `docs-checks`（`ci.yml:76-77`）现只跑 `node --test scripts/check-tickets.test.mjs scripts/check-r38-installer.test.mjs`；改为 `node --test scripts/*.test.mjs`（或补 3 个新文件）——保证 R4-5 门单测在 CI 跑。
3. test-docs 构建脚本（`scripts/build-test-docs.mjs` 或类似，R4-3 写区）：输入 `tests/manual/` 同版清单 + `使用说明.txt`（末行「版本 x.y.z」）+ `README`（可选）；输出 `release/Feiye-<ver>-test-docs.zip`（用 `scripts/lib/zip.mjs` 已有工具）；**只带同版清单 + `使用说明.txt` +（若带）README，不带历史夹具**（Lead 2026-12-23 裁定，R4-5 已按此实现 `verify-package` 口径）。清单选择规则：版本 = `package.json`/`tauri.conf.json` 版本（`2.0.0-beta.1` 或 `2.0.0`）；同版清单名按 `tests/manual/<ver>-r*-acceptance.md` 选**最新 rN**（如 `2.0.0-beta.1-r3-acceptance.md`）；`使用说明.txt` 末行 `版本 <ver>`。**需与 QA 的 `tests/manual/**` 实际文件核对**。
4. 四数脚本（`scripts/compute-identity.mjs` 或复用 `lib/dist-identity.mjs` 的 `computeArtifactFourNumbers`）：对 setup.exe（win）/ dmg、zip（mac）/ test-docs zip 算 `bytes/sha256/entries/head`；**打包 HEAD = 出包时 `git rev-parse HEAD`**；输出机读行 `PACKAGE_BYTES= PACKAGE_SHA256= PACKAGE_ENTRIES= PACKAGE_HEAD=` + 写 `release/DIST-IDENTITY.json`（`identityLines`/`DIST-IDENTITY.json` 已在 R4-5 落；R4-3 调用）。
5. `verify-package.mjs --test-docs <zip>` 本地自测：用 R4-5 的假 zip 单测已过；真实 zip 需 runner（或 Pod 生成 zip 后跑——test-docs 是纯文件 zip，**Pod 可做**：造 zip → `verify-package --test-docs` 看 4 条判据 + 四数）。

### 2.2 CI 步骤（`ci.yml` `package-windows`，Rust Host/Platform 落）

在 `Tauri NSIS 出包探针` 之后、`产物清单` 之前/之后加：

```
# 1) test-docs 构建（同版清单 + 使用说明.txt；不带历史夹具）
node scripts/build-test-docs.mjs --version <ver> --out release/Feiye-<ver>-test-docs.zip

# 2) test-docs 门 + 四数（verify-package 只实现 --test-docs 模式；--identity/--head 只能与 --test-docs 同用）
node scripts/verify-package.mjs --test-docs release/Feiye-<ver>-test-docs.zip

# 3) setup.exe 四数（PACKAGE_* 行 + DIST-IDENTITY.json；用 lib/dist-identity.mjs 的 computeArtifactFourNumbers，R4-3 加薄 CLI）
node scripts/compute-identity.mjs --artifact <bundle>/nsis/Feiye_<ver>_x64-setup.exe --out release/DIST-IDENTITY.json
```

> **注意**：`verify-package.mjs` 目前只实现 `--test-docs <zip>`（`--identity/--head` 只能与 `--test-docs` 同用；`scripts/verify-package.mjs:76-78`）；setup.exe 的四数校验须用 `lib/dist-identity.mjs` 的 `computeArtifactFourNumbers`（或 R4-3 新增 `compute-identity.mjs`/`verify-package` 新子模式），**不要写不存在的 `--identity` 独立模式**。

- 产物清单步骤补 `ARTIFACT ... bytes= sha256= entries= head=`（或改由 `PACKAGE_*` 行输出四数，保留 `ARTIFACT` 行兼容旧 grep）。
- 上传产物加 `release/Feiye-<ver>-test-docs.zip`、`release/DIST-IDENTITY.json`（retention 按现有 7 天或 Release 需要定）。
- **失败即红**（不 `continue-on-error`；出包本身已是真实门禁）。
- `package-macos`：`--bundles app,dmg,zip`（Tauri CLI 2.11.x 支持 `zip` bundle？**待 runner 实测**；若不支持，脚本 zip：`ditto -c -k --keepParent Feiye.app Feiye-<ver>-mac-arm64-app.zip`）；dmg 命名/卷名与旧 `Feiye-<ver>-mac-arm64.dmg` 对照；上传 zip+dmg+四数。

### 2.3 NSIS 模板/对齐旧安装器（R4-4 前置；R4-3 可选先做静态模板）

- `tauri.conf.json` `bundle.windows.nsis.template` 指向自定义 `.nsi`（Tauri 2.11.x 模板占位符需按实跑版本核对——**待 runner 编译实证**），以覆盖旧口径：默认 `%LOCALAPPDATA%\Programs\Feiye`、`InstallDirRegKey HKCU Software\HEHYMD InstallDir`、Uninstall 键 `...\Uninstall\HEHYMD`、卸载器 `uninstall-Feiye.exe`（旧 1.12.2 为 `uninstall-Feiye.exe`；更早 `uninstall-HEHYMD.exe` 需清理）、开始菜单卸载快捷方式、卸载「删除应用数据」勾选框、升级清理旧名 `HEHYMD.exe`/`uninstall-HEHYMD.exe`、卸载保留 `%APPDATA%\HEHYMD`。
- 风险：Tauri NSIS 模板是版本敏感资产；钩子 `hooks.nsh` 已按 2.11.1 口径（`installerHooks`）；自定义模板与 `installerHooks` 能否共存、宏展开点需实跑核。**若不改模板**：R4-4 真机格把这些未覆盖项记为「差距/不判+理由」，并由 Lead 定是否接受（旧口径对齐是升级兼容硬约束 → 建议 R4-4 前落模板或至少 R4-4 真机先验差距）。

### 2.4 签名与包体

- **签名**：ADR-0027 不签名、不公证（2.0 不改）；R4-3 只落「未签名策略」文档（本文件 §4）+ 验证「产物未签名/无证书」静态断言（可选）；不申请证书、不做 notarize。
- **包体**：安装包目标 ≤50MB（首选 ≤30MB，`AGENTS.md`）；旧 1.12.2 setup ≈120MB；新 Tauri NSIS 读数待 CI 实测（`ARTIFACT bytes=`）；**不预设达标**；可加报告行/预算检查（R4-5 未做独立门——R4-3 可加 `--budget-bytes` 报告不阻断，Lead 定）。

## 3. 顺序（R4-3 → R4-5 收口 → R4-4）

1. **R4-3a（Pod 可做）**：`package.json` `test:scripts`/`scripts/*.test.mjs` 接入；`build-test-docs.mjs`（或等价）+ `compute-identity` 脚本 + 本地假 zip/假 bundle 单测；`verify-package --test-docs` 本地跑通。
2. **R4-3b（CI runner）**：`package-windows` 加 test-docs/四数步骤 + 产物上传；`package-macos` 加 zip；实跑一次（tag/手动 workflow_dispatch）→ 读数落 `docs/status/m4-packaging.md`（或 R4-3 票尾）；R4-5 真实 test-docs/真实四数验收据此关。
3. **R4-3c（可选/与 R4-4 并行）**：自定义 NSIS 模板对齐旧安装器（`hooks.nsh` 未覆盖项）；静态门 `check-r38-installer` 扩展（模板存在/关键 define）。
4. **R4-4**：真机（安装/升级/卸载/文件关联/打印/PDF/mac）——见 `docs/status/r4-4-migration.md`。
5. **R4-3d**：Release 说明/包身份四数（R4-5 口径）；保留策略（旧「最近两版」是否沿用，R4-3 脚本可简化，Lead 定）。

## 4. 证据与限制（如实）

- **未验证**：Tauri CLI 2.11.5 `--bundles zip`（mac）是否支持；自定义 NSIS 模板与 `installerHooks` 共存；`makensis` 实际编译；真实产物四数/条目数/打包 HEAD；NSIS 默认目录/Uninstall 键/卸载勾选框在 2.0 包里的实际行为；mac dmg 卷名/安装；WiX（不判）。
- **Pod 限制**：无 makensis/dmg 工具链、无 Windows/macOS 真机；`cargo`/`pnpm` 本地可跑单测；zip 读写 Node 可跑。
- **R4-5 已落脚本与本设计对齐**：`test-docs-gate.mjs` 四判据 + `使用说明.txt` 版本行；`dist-identity.mjs` 四数（bytes/sha256/entries/head）+ `DIST-IDENTITY.json`（`fiye-dist-identity` kind）；`verify-package.mjs --test-docs <zip> [--identity <json>] [--head <sha>]`。R4-5 票面 Notes：`69f1e50`（test-docs 门 11 tests）+ `a545f8d`（四数/zip/verify-package + 10 tests；三文件 21 passed）；状态见 `docs/status/r4-5-test-docs-gate.md`（第一笔记录；第二笔四数/verify-package 以票面 Notes 为准）。
- **R1-7/R1-8**：R1-7（出包链探针）in-progress、run 19/20 已证 mac app/dmg、Windows NSIS 已证（第 7 次 run）；R1-8（旧版升级）归 R4-4；R4-3 不依赖 R1-8，但 R4-4 依赖 R4-3 产物。
- **旧仓参照**：`scripts/dist-win-nsis.mjs`（NSIS 出包 + 保留策略）、`scripts/win-install/HEHYMD-setup.nsi`（安装器行为）、`scripts/dist-mac-dmg.mjs` / `lib/mac-dmg.mjs`、`scripts/lib/{test-docs-gate,dist-identity,zip}.mjs`、`scripts/verify-package.mjs`、`scripts/verify-dist-provenance.mjs`。

## 8. 落码回填（2026-12-23，Architect；R4-3 本地可测部分）

**已落文件（本笔 commit）**：

| 文件 | 改动 |
|---|---|
| `package.json` | **仅 `test:scripts` 一行**：`node --test scripts/check-tickets.test.mjs scripts/check-r38-installer.test.mjs` → `node --test scripts/*.test.mjs`（纳入 R4-5 三测试 + R4-3 两测试；`check` 已含 `test:scripts`） |
| `scripts/build-test-docs.mjs` | 新建：test-docs 构建（同版清单 + `使用说明.txt`；缺省最新清单按 `compareVersions`，当前 = `2.0.0-beta.1-r3`；`--out` `.zip`→zip/否则目录；`--version`/`--checklist`/`--manual-dir`/`--instructions`；构建前 `auditTestDocs` 自检，红则不产出 exit 1；机读行 `TESTDOCS_BUILD_*`） |
| `scripts/build-test-docs.test.mjs` | 新建：**9 tests**（最新选择/指定/版本不符红/默认说明/目录与 zip/CLI 端到端 `verify-package` 绿/红不产出/用法/真实仓库默认可规划） |
| `scripts/compute-identity.mjs` | 新建：单件产物四数薄 CLI（`computeArtifactFourNumbers`；`PACKAGE_*` 行；`--out` 写 `{bytes, sha256, entries, head}` 可喂 `verify-package --test-docs --identity`；`--entries` 缺省 1（单件产物）；`--head` 缺省 `git rev-parse HEAD`） |
| `scripts/compute-identity.test.mjs` | 新建：**4 tests**（PACKAGE_* 与文件一致/缺省 entries=1/`--out` JSON 四键/缺 HEAD 读 git/缺产物 exit 1/用法 exit 2） |
| `.github/workflows/ci.yml` | docs-checks：`node --test scripts/*.test.mjs`（原只两项）；`package-windows`：NSIS 构建后加「test-docs 构建 + test-docs 门」（`build-test-docs` → `verify-package --test-docs`，失败即红）与「包身份四数」（找 `bundle/nsis/*-setup*.exe` → `compute-identity --out release/DIST-IDENTITY.json`；找不到 setup exit 1），上传加 `release/test-docs.zip`、`release/DIST-IDENTITY.json`；`package-macos`：app/dmg 构建后加「mac zip 备件」（`ditto -c -k --keepParent <app> <bundle>/macos/扉页_<ver>_aarch64-app.zip`；dmg 主 + zip 备）；**既有步骤不改**（仅 docs-checks 命令替换为全量 glob） |
| `docs/status/r4-3-packaging.md` | 本节回填 |

**读数（Pod 本地，2026-12-23）**：

- `pnpm test:scripts`：**46 passed / 0 failed**（EXIT 0；4.2s；逐文件：check-tickets 10、check-r38-installer 2、test-docs-gate 11、dist-identity 5、verify-package 5、build-test-docs 9、compute-identity 4）。
- 真实仓库 `tests/manual` 端到端（输出到 `/tmp`，不污染仓库）：`node scripts/build-test-docs.mjs --out /tmp/r43-test-docs/test-docs.zip` → `TESTDOCS_BUILD_VERSION=2.0.0-beta.1-r3`、`TESTDOCS_BUILD_CHECKLIST=2.0.0-beta.1-r3-acceptance.md`、`ENTRIES=2`、`BYTES=2281`、`SHA256=f96437a5…`；`node scripts/verify-package.mjs --test-docs /tmp/r43-test-docs/test-docs.zip` → `TESTDOCS_GATE=OK`、`TESTDOCS_CHECKLIST=2.0.0-beta.1-r3-acceptance.md`、`PACKAGE_BYTES=2281`、`PACKAGE_ENTRIES=2`、`PACKAGE_HEAD=<git HEAD>`、**EXIT 0**；`node scripts/compute-identity.mjs <fake-setup.exe> --out DIST-IDENTITY.json` → `PACKAGE_BYTES=10`/`ENTRIES=1`/`HEAD=<git HEAD>`、JSON 四键、EXIT 0。
- **说明件缺省顺序**（代码内）：`--instructions` > `<manual-dir>/使用说明.txt`（若存在，如 QA 随清单落档）> 脚本生成默认；末行均须「版本 <版本>」；不符则自检红。当前 `tests/manual/` 无 `使用说明.txt` → 用脚本生成默认；R4-4 QA 落 `tests/manual/使用说明.txt` 后 CI 自动采用（无需改 CI）。
- **`使用说明.txt` 默认文案**：扉页 `<ver>` 测试文档包；包内两件（使用说明.txt + 清单）；每格「怎么验/预期/证据」；结果只写对/不对/留空；卸载不删 `%APPDATA%\HEHYMD`；末行 `版本 <ver>`。

**未验证（待 run 25 / 真机）**：
- Windows runner：`build-test-docs` 生成 `release/test-docs.zip` 是否过门；`*-setup*.exe` 实际名/路径（预期 `扉页_2.0.0-beta.1_x64-setup.exe`，`bundle/nsis` 下）；`compute-identity` 真实四数/HEAD；上传 `release/**` 是否成功；`node --test scripts/*.test.mjs` 在 runner（Node 24）与 `pnpm test:scripts` 在 Windows 的 glob 展开（Node 24 支持 glob；Pod 已过）。
- macOS runner：`ditto` zip 路径/命名（预期 `bundle/macos/扉页.app` → `扉页_<ver>_aarch64-app.zip`）、产物清单是否含 zip、上传；**未用 `--bundles app,dmg,zip`**（Tauri CLI zip bundle 未实测，ditto 稳；如 Lead 要 CLI zip 可另试）。
- 真实 setup.exe/dmg 四数与 test-docs 真包：Pod 无产物/无 makensis/dmg 工具链，只能假文件/假 zip 单测 + 本地真实清单 zip 验证；真实读数由 run 25 出。
- **未做/后续**：自定义 NSIS 模板（Rust Host 2/下批；Lead 裁定 P1 做；`hooks.nsh`/`tauri.conf.json` 本笔未改）；R4-4 真机清单 `tests/manual/<新版本>-r4-acceptance.md`（QA，待 R4-3 新包后落）；WiX 不判/延后。

## 5. 需 Lead 决定项

| # | 事项 | 选项 | 建议 |
|---|---|---|---|
| P1 | NSIS 自定义模板（未覆盖项）是否 R4-3 做还是 R4-4 真机验差距后另票 | R4-3 做（模板对齐旧） / R4-4 先验差距再定 | **R4-4 前做**（升级兼容硬约束：默认目录/Uninstall 键/卸载保留数据）；若 runner 实测模板不可编则记差距+另票 |
| P2 | mac 第二目标发布形态：zip+dmg 都出还是只 dmg（旧 1.10.2 因 Linux 容器无 hdiutil 改 zip） | zip+dmg / 只 dmg / 只 zip | **dmg 主 + zip 备**（CI mac runner 有 hdiutil；命名对齐旧） |
| P3 | 包体预算是否加阻断门 | 报告不阻断 / 硬门（≤50MB） | 报告不阻断（R4-5 未做独立门；旧脚本亦无） |
| P4 | `release/` 保留「最近两版」是否沿用 | 沿用 / 简化 | 沿用旧口径（R4-3 脚本按旧 `dist-artifact-retention`） |
| P5 | R4-3 与 R4-5 的关票顺序 | R4-3 先出包读数 → R4-5 收 | **R4-3b 实跑后 R4-5 关**（R4-5 票已 in-progress 待真实产物） |
