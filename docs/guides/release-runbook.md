# 扉页发布 / 热修 runbook（2.0.1–2.0.9 复盘落盘）

> 适用：`feiye-rs` 任意补丁版/最终版发布（Windows + macOS 双包）。上级：`AGENTS.md`（项目规范）；复盘：`docs/retro/rust-rewrite-retro.md`。
> 原则：**能合批不拆版**；真机回填前只叫「候选」；真机全对才宣布最终；「对/不对/留空」不虚报；已知缺口照实。

## 0. 前置检查（每次发版前）

- [ ] 本轮真机问题清单已收齐（「对」后追问边界：撤销/剪贴板/图片/下一行/正文/多页/取消）；能合批的修一起进本版。
- [ ] 工作树干净、`node scripts/check-tickets.mjs` 欠账 0；票已开/已回填。
- [ ] 远端 `rewrite` 与本地一致（`git log -1` vs GitHub branch head）；无在途 push/CI 占用。

## 1. 版本 bump（11 文件 + 断言 + README）

- 根 `Cargo.toml`（workspace version）；`Cargo.lock` 5 个 `fye-*`（`feiye-app`/`fye-export`/`fye-host`/`fye-ipc`/`fye-md-core`）。
- `apps/desktop/src-tauri/tauri.conf.json`；根 `package.json`；`apps/desktop/package.json`。
- 断言：`apps/desktop/src-tauri/src/lib.rs`（VERSION）、`commands.rs`（2 处）、`crates/host/src/lib.rs`（VERSION）；`apps/desktop/src-tauri/README.md` 当前版本 3 处（历史行不动）。
- `apps/desktop/src/shared/release-notes.ts` 表首加 `'<ver>'`；`release-notes.test.ts` 键序/文案/notesFor/historyFor/compareVersionDesc/护栏。
- **文案规则**（`about-release` e2e 按子串判历史条目）：当前条**不带版本前缀**；**当前条不得包含任何历史版本条目整句/子串**；「已知缺口」逐版区分措辞（如 `打印/PDF（待做）`→`打印/PDF（待做）` 需改字面；`notify（轮询未做）` vs `文件监听 notify（轮询未做）`）；`historyFor` 组数 +1。
- 验收清单 `tests/manual/<ver>-acceptance.md`（每格：怎么验/预期/证据/边界；结果只写 对/不对/留空）。
- 读：`pnpm exec vitest run apps/desktop/src/shared/release-notes.test.ts --maxWorkers=1 --no-file-parallelism --maxConcurrency=1` → 15 passed；`pnpm typecheck`；`pnpm build:web`。

## 2. 发布前预检（本机）

- [ ] **release-notes 子串预检**：当前条 `notesFor(ver)` 对每个历史 `historyFor(ver)` 的每条 `note`：`current.includes(historyNote)` 全 false（临时 node 脚本或 `scripts/check-release-notes.mjs`）；`about-release` e2e 依赖此规则。
- [ ] 能力/测试契约：改 `exportPdf`/`scrollbar-gutter`/菜单模型等 → 同步 `services-tauri.test`/`m1-229`/`context-menu.test`/`ContextMenu.test`/`App.tab-rename.test` 并写理由。
- [ ] 单测子集：`App.tab-rename`/`App.tab-close`/`App.tree-crud`/`export-pdf`/`services-tauri`/`release-notes`（单 worker 串行）。
- [ ] `git diff` 审：不含 `.env`/token/大二进制；改动文件与票写区一致。

## 3. 推送

- 命令（token 只放环境变量，不落文件）：`GITHUB_TOKEN=… GITHUB_REPO=Felix-F-G/feiye-rs GITHUB_BRANCH=rewrite node scripts/github-push-api.mjs --history > /tmp/push-<tag>.log 2>&1 &`（`--history` 全历史重写，336 commits 约 10–20 分钟；慢/限流/`ensureBlob`/`updateTree` 201 空体 → 重试；**不边推边 kill/重启**）。
- 推完**核对远端 head**：`curl -H "Authorization: Bearer $GH_TOKEN" .../branches/rewrite` → `commit.sha`；与本地 `git log -1` 对应（远端 hash 与本地不同，因重写；看 commit message/文件内容）。
- 收口文档提交单独推（同上）；若推被限流：等 `x-ratelimit-reset` 或退避重试，不并发。

## 4. CI（run）

- `curl -X POST .../actions/workflows/ci.yml/dispatches -d '{"ref":"rewrite"}'`；记 run id + head。
- 等 job：browser smoke（430）、heavy（39）、Windows 真壳+NSIS、macOS 真壳+dmg/zip、rust fmt/clippy/test、frontend、tickets。
- **mac job 排队 10+ 分钟可能被 GitHub 取消**（取消 ≠ 失败 ≠ 绿）：同 head 重跑 `workflow_dispatch`；发布取同 head 的 Windows + macOS 包，记 Win/mac 各自 run id（如 2.0.7 Win run 64 + mac run 65；2.0.8/2.0.9 run 66/67）。
- smoke 失败先看日志（`about-release` 文案子串、`m1-229`/`m1-97` 几何、flake）；修 → 重新 bump/提交/推送/run；不把旧 head 的绿当新 head。

## 5. 下载 artifact 与校验

- 下载 URL：`https://api.github.com/repos/Felix-F-G/feiye-rs/actions/artifacts/<id>/zip`（带 `-L`）；artifact 因 `target/release/bundle` 累积旧版可达 55–144 MB，GitHub 慢（10–20 分钟）；建议后台 job + 进度；`curl -C -` 续传偶发损坏 → 下载后 **`zipfile.ZipFile(...).testzip()`** + 大小核对；损坏重下（不要盲信续传）。
- 解出当前版本：`target/release/bundle/nsis/扉页_<ver>_x64-setup.exe`、`target/release/bundle/macos/扉页_<ver>_aarch64-app.zip`、`target/release/bundle/dmg/扉页_<ver>_aarch64.dmg`、`release/test-docs.zip`、`release/DIST-IDENTITY.json`；校验 SHA 与日志 `ARTIFACT`/`PACKAGE_SHA256` 一致。
- mac zip 确认 `_CodeSignature` 在场（ad-hoc）；生成 `DIST-IDENTITY-macos.json`（dmg/zip 四数 + head + sign）。

## 6. 清单四数 + test-docs

- 填 `tests/manual/<ver>-acceptance.md` 头部：run/head/Windows 字节+SHA/macOS dmg/zip 字节+SHA/test-docs；`node scripts/build-test-docs.mjs --version <ver> --out /tmp/<ver>-test-docs-new.zip`（读清单头）；把新 test-docs 字节/SHA 回填清单头（`待回填` → 数字），再重建一次（最终资产）；`SHA256SUMS.txt`。
- 复制 `r4-samples.zip`；清单/资产/`DIST-IDENTITY*.json` 与 Release 一致。

## 7. Release 与上传

- 建 annotated tag `v<ver>`（指向发布提交 `git rev-parse HEAD`）；`POST /releases`（tag_name/name/body；`draft:false`,`prerelease:false`）；上传 11 项：`Feiye-<ver>-setup-x64.exe`、`Feiye-<ver>-aarch64.dmg`、`Feiye-<ver>-aarch64-app.zip`、`<ver>-test-docs.zip`、`DIST-IDENTITY.json`、`DIST-IDENTITY-macos.json`、`<ver>-acceptance.md`、`<prev>-acceptance.md`、`r4-samples.zip`、`SHA256SUMS.txt`（按需 + 历史清单）。
- 上传用 `uploads.github.com/.../releases/<id>/assets?name=<name>`；失败重试；上传后核对资产清单/大小。

## 8. 收口文档

- `docs/guides/release-notes.md` 顶部加 `<ver>` 节（变更/包身份/已知边界）；`docs/tickets/<票>` 追加「已发」记录（Release id/run/四数/SHA）；`tests/manual/<ver>-acceptance.md` 回填（真机后）；`check-tickets` 欠账 0。
- 提交（显式路径）→ push → 核对远端 head；Release 说明/资产/清单/文档四者一致。

## 9. 真机回填后

- 回填：对 → 关票/收口；不对 → 立票/修 → 下一版（能合批就合批；「最终版」候选制）。
- 每版小复盘（回填/票尾）；里程碑/最终版大复盘（`docs/retro/*`）；教训经锋哥确认后进 `AGENTS.md`/全局记忆。
