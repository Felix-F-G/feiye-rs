# M1-153 判据：setup 包内 payload 机读身份（QA 定稿 v1，2026-11-22）

**票**：`docs/tickets/m1-153-setup-payload-machine-readable.md`（写区 `scripts/**`，Host 承做）
**判官**：QA。本文是验收口径的**唯一机读真相源**；票面与本文件冲突时以本文为准，改本文须 QA 落笔。
**Chief 红线原话**（本群 2026-11-22）：「不许再写间接证据（asar 条目数对得上这种），要能机读出**包内那份的身份**（文件清单／sha），缺 7z 就自己解。」

## §0 三层与判定归属

| 层 | 判什么 | 谁跑 | 容器内可否验 |
|---|---|---|---|
| L1 | 清单解析／sha 比对／差集／排序／红因文案＝纯函数单测 | Host | 可（vitest） |
| L2 | 对**真 setup.exe 样包**跑一条命令，出包内清单＋sha，与 `win-unpacked` 逐字节比对 | Host 出读数、QA 复跑 | 可（本层是主判） |
| L3 | 安装后落盘形态（NSIS 真装出来的目录） | 真机（锋哥） | 不可，留 0.22.0 之后 |

**本票的主判在 L2。** L1 绿不代替 L2；L3 不存在也不阻断本票（本票交付的是器具，不是安装后形态）。

## §1 被测物与判据链

被测物＝`dist:win:setup` 产出的 `setup.exe` **本体**。禁止把「审 `win-unpacked` 打包树」当主判（那是现行 `--dir` 模式，本票起降级为对照面）。

判据链三环，缺一环即装置红：

1. **解出**：从 `setup.exe` 解出 payload，至少拿到 `resources/app.asar`，再从中取出 `resources/app/**` 文件树（或直接对 asar 做清单）。
2. **出身份**：输出包内文件清单＋逐文件 sha256（可脚本比对的行，不是人读摘要）。
3. **比对**：包内 `resources/app.asar` 的 sha256 与出包链 `win-unpacked/resources/app.asar` 的 sha256 **逐位一致**；其余 payload 文件按相对路径对账，差集逐条解释（缺／多／内容不同分开记）。

## §2 机读输出契约（Host 按此实现，QA 按此解析）

一次运行必须同时产出下列行（`<...>` 为占位；行前缀沿用脚本现有 `[verify:package]` 之外的**裸行**，便于 `grep`/`awk` 直读）：

```
SETUP_FILE=<abs path>
SETUP_BYTES=<bytes>
SETUP_SHA256=<64 hex>
SETUP_EXTRACTOR=<tool name + version 或 "self-written:<模块路径>">
PAYLOAD_MANIFEST_BEGIN
FILE <relpath> <bytes> <sha256>
...                       # 至少 1 行；按 relpath 字典序，稳定输出
PAYLOAD_MANIFEST_END
PAYLOAD_FILES=<n>         # 必须等于 MANIFEST 内 FILE 行数
PAYLOAD_SETUP_ONLY_COUNT=<n>                               # 豁免件数（见 §3-2），无豁免时为 0
PAYLOAD_SETUP_ONLY <relpath> <bytes> <sha256> <reason>     # 每条豁免一件，reason 只能取 §3-2 闭集
APP_ASAR_SETUP_SHA256=<64 hex>
APP_ASAR_TREE_SHA256=<64 hex>
PAYLOAD_VS_TREE=MATCH | DIFF
PAYLOAD_DIFF_COUNT=<n>    # MATCH 时必须为 0
SETUP_PAYLOAD_GATE=OK | FAIL
```

规则：

- **`FILE` 行是身份本体**：`sha256` 必须是 64 位小写 hex；`relpath` 用 `/` 分隔、相对 payload 根、不含 `..`。
- 清单**不许抽稀**：对照树（`--payload-dir`，实测为 `win-unpacked` 整棵树，不止 `resources/app/**`）里有几个文件，`FILE` 行就有几个（setup-only 除外，见 §3-2；差集走 `PAYLOAD_DIFF_COUNT` 记账，不许用「只列关键文件」代替）。
- 现有 `ASAR_FILES` 条目数一类**只许作附带信息行**，不得参与 `SETUP_PAYLOAD_GATE` 判定。诊断行（`SETUP_ARCHIVE`／`SETUP_FILES_EXTRACTED`／`TREE_FILES` 等）允许存在，同样不进 GATE。
- 退出码语义沿用脚本惯例：**0＝绿，1＝包红，2＝装置问题（refuse）**。三类分开，QA 报数时分开写。

## §3 判红清单（逐条，任一命中即 `SETUP_PAYLOAD_GATE=FAIL`／EXIT=1）

1. `APP_ASAR_SETUP_SHA256` ≠ `APP_ASAR_TREE_SHA256`。
2. `PAYLOAD_VS_TREE=DIFF` 且 `PAYLOAD_DIFF_COUNT>0`（含「树里有、包里没有」「包里多出」「同路径内容不同」）。

   **setup-only 窄化（2026-11-22 定稿；Chief 条件：只放宽列明的机制，不按模式匹配放宽）**：真实 NSIS 包必然自带安装器自身的文件，与 `win-unpacked` 打包树不可能逐件相等，所以允许把**且仅把**下列两类件移出 payload 等价面。它们逐条打印、计入 `PAYLOAD_SETUP_ONLY_COUNT`，但不参与 `PAYLOAD_VS_TREE` 对账：

   | `reason`（闭集，只这两个值） | 识别机制（机读，不按文件名匹配） |
   |---|---|
   | `nsis-plugins-dir` | relpath 落在 `$PLUGINSDIR/` 前缀下（NSIS 界面插件目录，安装器自用） |
   | `installer-generated` | 7z-wasm `l -slt` 清单里该条目 `Size` 为空（安装期生成，典型＝`uninstall-*.exe`） |

   三条边界同时生效：

   - **闭集**：`reason` 只许上面两个值。新增第三个值必须先改本节（QA 落笔）并经 Chief 批准；实现里出现闭集外的值＝装置红（EXIT=2），不许当豁免。
   - **逐条留痕**：每条必须打 `PAYLOAD_SETUP_ONLY <relpath> <bytes> <sha256> <reason>`，不许只给计数；`PAYLOAD_SETUP_ONLY_COUNT` 必须等于这些行数。
   - **不按名字宽容**：同名卸载器只要清单里有 `Size` 就算 payload（落到「包里多出」照旧判红）；`$PLUGINSDIR/` 前缀以外的多出件一律不豁免。反证见 §5 第 4 条。
3. `PAYLOAD_FILES` ≠ `FILE` 行数，或 `PAYLOAD_FILES=0`。
4. 任一条 `FILE` 行的 sha256 不是 64 hex，或同一 relpath 重复出现。
5. 解出物里缺 `resources/app.asar`（或解出 0 文件）。
6. 声称 `SETUP_PAYLOAD_GATE=OK` 但上面任一必需行缺失——**缺行＝装置红**（见 §4），不许当绿。
7. 拿 `--dir` 树面读数冒充包内读数（判据：`SETUP_FILE` 指向的不是 `.exe`，或输出里没有 `APP_ASAR_SETUP_SHA256`）。

## §4 装置红与 invalid（这些不作绿、也不算包红）

- `setup.exe` 样包不存在／路径不是 `.exe` → EXIT=2，记 **invalid**（装置问题），不出 `SETUP_PAYLOAD_GATE` 行。
- 缺 `--payload-dir`（只有包内身份、没有对照臂）→ 只出 `SETUP_*`／`FILE`／`APP_ASAR_SETUP_SHA256` 身份行，**不出** `SETUP_PAYLOAD_GATE` 行，EXIT=2 记 **invalid**；不得算绿（0.21.0 未回填项即按此结案）。
- 解包工具缺失且**没有**自带解包实现 → EXIT=2，invalid。**不许**把「工具缺失」写成 `GATE=OK` 或跳过。
- 解出失败但脚本吞错继续比对 → 装置红（缺行判据同 §3-6）。
- 报数口径：绿／包红／invalid 三档分开报，invalid 不占补发名额（AGENTS「invalid 三态口径」）。

## §5 能红自证（Host 交读数时必须带，QA 复跑抽一条）

三条注入，每条都要求 **EXIT≠0 且红因原文可读**，只贴绿不认：

1. **改一字节**：把解出的 `app.asar` 副本改 1 字节再喂比对 → `PAYLOAD_VS_TREE=DIFF`，`APP_ASAR_*` 两值不等。
2. **删一件**：从解出物删一个 `resources/app/**` 文件 → `PAYLOAD_DIFF_COUNT≥1` 且点名该 relpath。
3. **退回间接量**：把主判临时换成「只输出 `ASAR_FILES=<n>`」→ 缺 `FILE` 行／缺 `APP_ASAR_SETUP_SHA256`，按 §3-6 装置红。
4. **反证豁免不发散**（QA 必抽一条）：从对照树删一件真 payload（顶层 `ffmpeg.dll` 这类最合适）→ 该件必须出现在 `PAYLOAD_DIFF extra-in-package`、`SETUP_PAYLOAD_GATE=FAIL`、EXIT=1；不许被 setup-only 洗成绿。

四条跑完改回，改回后 EXIT=0。注入的临时改动只在 `/tmp` 或跑完即删，不入库。

## §6 QA 复跑与归档口径

- 命令（Host 实现后由 QA 复跑一次，写区不动）：全判 `node scripts/verify-package.mjs --setup <setup.exe> --payload-dir <win-unpacked>`；只读包内身份 `node scripts/verify-package.mjs --setup <setup.exe>`（EXIT=2 invalid，见 §4）。输出**落文件不接管道**，EXIT 单独取（`> log 2>&1; echo EXIT=$?`）。
- 本票不动 4173，不占 e2e 跑道；不持 e2e 锁。若实现里起临时 HTTP 服务（不应需要），按跑批纪律验端口空。
- **归档**：0.21.0 未回填四项第一条的读数，按下列模板抄进票尾 + QA 归档一段（`docs/parity/**`，QA 落笔）：

```
M1-153 READOUT setup=<文件名> bytes=<n> sha256=<64hex> extractor=<tool/self-written>
  payload_files=<n> app_asar_setup=<64hex> app_asar_tree=<64hex> verdict=MATCH
  命令=<原样> EXIT=0 生成 HEAD=<hash> 样包出包 HEAD=<hash>
```

## §7 不变量（回归面）

1. **zip 链不回退**：`node scripts/verify-package.mjs <zip>` 与 `--dir` 两条老路径行为、输出行、退出码不变（0.17.0 及更早历史包取证链原样）。
2. **`--no-installer` 三条防护不动**（0.18.0 起禁用、必须有 `INSTALLER_CHECK=SKIPPED` 行、出包链／CI 不得传）。
3. **参数白名单原则不破**：新增 setup 输入不许开「任意开关」口子；不认识的参数仍 `refuse`（EXIT=2）。
4. **零人手**：容器内一条命令跑完，不要求先手工解包、不要求 root、不要求 wine。

## §8 遗留与边界（不在本票判据内）

- **L3 安装后落盘形态**（NSIS 真装出来的 `%LOCALAPPDATA%\Programs\HEHYMD`）：真机腿，随 0.22.0 之后的真机验证走，不阻断本票。
- **uninstaller 提取**（A 路曾卡 wine）：本票不要求解 uninstaller，只要求 payload。
- 解包实现路线（零依赖自写／vendored／加依赖）由 Host 定；加依赖必须在票面「依赖请求」声明并由 Host 提交 lockfile——这条是 AGENTS 硬规矩，不由本判据放宽。

## §9 QA 复跑存档（2026-11-22，HEAD `1d79cec`，独立自跑非转述）

样包：`release/HEHYMD-0.21.0-setup-x64.exe`（`SETUP_BYTES=120293620`，`SETUP_SHA256=b7eb5de788f8d824e0257aade4c65f4d8d82c3dce2f254fc80bd2cafa071a4a9`）。

| 腿 | 命令 | 读数 | 判 |
|---|---|---|---|
| 身份臂 | `--setup <0.21.0 setup>` | `SETUP_FILES_EXTRACTED=78`／`FILE` 行 **74**＝`PAYLOAD_FILES=74`／`PAYLOAD_SETUP_ONLY_COUNT=4`（逐条见下）／`APP_ASAR_SETUP_SHA256=6a953fcbd56d3942728a67863577f08ae63737bb1b301f4bd3b166e60ca6e637`／`ASAR_FILES=479`（附带行） | EXIT=2 **invalid**（缺对照臂，按 §4 不出 GATE 行；0.21.0 未回填项按身份臂结案） |
| 合成对照臂 | `--setup <同包> --payload-dir <解出 payload 复制的 74 件树>` | `TREE_FILES=74`／两臂 `APP_ASAR` 同值／`PAYLOAD_VS_TREE=MATCH`／`PAYLOAD_DIFF_COUNT=0`／`SETUP_PAYLOAD_GATE=OK` | EXIT=0（**只证代码路径，不证「那次包里装的是那次构建」**；真树臂随 0.22.0 `dist:win:setup` 自动跑） |
| 反证 | 同上，从对照树删 `ffmpeg.dll` | `PAYLOAD_DIFF extra-in-package ffmpeg.dll`／`PAYLOAD_DIFF_COUNT=1`／`GATE=FAIL` | EXIT=1（setup-only 窄化没把真件洗掉） |

setup-only 四件（`reason` 全在 §3-2 闭集内）：
`$PLUGINSDIR/System.dll` `nsis-plugins-dir`／`$PLUGINSDIR/modern-wizard.bmp` `nsis-plugins-dir`／`$PLUGINSDIR/nsDialogs.dll` `nsis-plugins-dir`／`uninstall-HEHYMD.exe` `installer-generated`。

探针与解出物全在 `/tmp`（`qa-m153-*`），跑完已删；本票不动 4173、未占 e2e 跑道。

## §10 0.22.0 归档（真树臂，QA 独立复算，2026-11-22）

按 §6 模板：

```
M1-153 READOUT setup=HEHYMD-0.22.0-setup-x64.exe bytes=120360002
  sha256=2219fdc3027846902804ed4e1b9a0a99879c08da3690c255a824ba9c2b5f58cf
  extractor=7z-wasm@1.2.0 (7-Zip 24.09, NSIS handler) payload_files=74
  app_asar_setup=131e85880b78c7e3f83e06a2eab18fc5d1f273eb4e89c91f95826590a8dbf21e
  app_asar_tree=131e85880b78c7e3f83e06a2eab18fc5d1f273eb4e89c91f95826590a8dbf21e
  verdict=MATCH 命令=pnpm dist:win:setup -- --electron-dist .cache/electron-dist/electron-v45.3.1-win32-x64
  EXIT=0 生成 HEAD=1d65db7 样包出包 HEAD=1d65db7
```

- 全判读数（`TREE_FILES=74`／`PAYLOAD_DIFF_COUNT=0`／`SETUP_PAYLOAD_GATE=OK`）见票尾「0.22.0 真树臂机读读数」节与出包日志 `/tmp/host-022-dist.log:678-684`。对照树是**真树**（本次 `win-unpacked`，`cleanIntermediates()` 之前读）。
- QA 独立侧证（非转述）：`--setup` 单腿实测 74 条 `FILE` 行＝`PAYLOAD_FILES=74`、setup-only 4 件全在 §3-2 闭集、`APP_ASAR_SETUP_SHA256` 与日志 setup 臂逐位相同；另自己用 `7z-wasm` 解 setup、解 asar 头部，核 479 叶／包内 version 0.22.0／两笔修证据（`seedDocStringOf` 2、`host:close:answer` 2＝`ipcMain.on` 1＋`ipcRenderer.send` 1、旧 `ipcMain.handle` 0）。完整读数归档 `tests/manual/0.22.0-container-readings.md`。
- **不可重跑性**：真树臂只在构建期成立，`win-unpacked` 门禁后按链清理，事后无法重出 `APP_ASAR_TREE_SHA256`；本项证据形态＝构建期自动门禁日志＋QA 事后独立复核「包侧同值」。下版不要把它当可重跑项。
- **§3-4 机读复核（2026-11-22，出包日志 74 条 `FILE` 行现场解析）**：`FILE_LINES=74 UNIQUE_PATHS=74 BAD=0`——每行 4 字段、sha256 全为 64 位小写 hex、74 条 relpath 无重复。此条与 §3-3（`PAYLOAD_FILES=74`）合起来堵「抽稀一条换一条」。
- 结论：0.21.0 未回填的「比对臂」在 0.22.0 这一发闭合（验收项 4 证据链齐）；§3-2 闭集未新增第三个 `reason` 值。
