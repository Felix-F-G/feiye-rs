# tests/e2e — 浏览器腿 e2e（QA 写区）

> 基线：旧仓 `Felix-F-G/HEHY` `master` @ `ff6d0453`（1.12.2）`HEHY/src/tests/e2e/`：**122 个 `.spec.ts` / 514 tests（登记 #W771）**。本仓 R3-9 第一波落「冒烟 + 基线小批 + 映射/视觉文档」；第二波落 **U5 第一批 8 个旧 spec 等价**（`tracer`/`widgets`/`m1-15`/`m1-229`/`m1-23-hit`/`m1-23-spacing`/`m1-254`/`m1-37`）＋旧 QA 测试桥封装；**不把 122 全量倾泻进 Pod**。
> 对照：`docs/parity/m3-e2e-map.md`（122 → 本仓等价映射）、`docs/parity/m3-visual-diff.md`（视觉差异清单）、`docs/spec/M3-scope.md`。

## 1. 当前文件

| 文件 | 票 | 条数 | 说明 |
|---|---|---:|---|
| `smoke.spec.ts` | R1-2（已 done） | 1 | 浏览器最小冒烟：`#root`/`.cm-editor`/`.cm-content` 可见、title 非空、pageerror 0；CI `browser-smoke` **1 passed / 5.1s**（run 50798974202） |
| `m3-baseline.spec.ts` | R3-9 第一波 | 3 | 浏览器腿基线小批：外壳/编辑器/工具栏/标题 `未命名.md — 扉页`；读数（title/#root 子节点/.cm-editor/console error/pageerror）＋ 可选截图 `/tmp/smoke.png`；产品路径不挂测试桥。**待 CI 首跑** |
| `tracer.spec.ts`、`widgets.spec.ts` | R3-9 第二波（U5） | 4 + 1 | 旧仓 U5 原样迁入（`cmp` 一致）：打开/编辑/保存 tracer、组合根真 widget registry（KaTeX）。**待 CI 首跑** |
| `m1-15-viewport-scroll.spec.ts`、`m1-229-editor-measure.spec.ts` | R3-9 第二波（U5） | 2 + 5 | 视口化滚动、正文 measure（42.5em/居中/窄窗/无行号槽）。**待 CI 首跑** |
| `m1-23-hit-region-offset.spec.ts`、`m1-23-spacing-border-box.spec.ts` | R3-9 第二波（U5） | 2 + 3 | 命中区偏移、px 几何/行为口径。**待 CI 首跑** |
| `m1-254-editor-refocus.spec.ts`、`m1-37-ctrl-multi-select.spec.ts` | R3-9 第二波（U5） | 2 + 2 | 点侧栏/空白回焦、Ctrl 多选。**待 CI 首跑** |
| `bridge.ts`、`bridge-viewport.ts` | R3-9 第二波 | — | 旧仓 QA 测试桥封装原样迁入（`cmp` 一致）：`?e2e=1` + `window.__mdstudioTest`；新仓 `apps/desktop/src/testing/test-bridge.ts` 与旧仓逐字节一致 |
| `playwright.smoke.config.ts` | R1-2/R3-9 | — | 单 worker、`fullyParallel: false`、headless Chromium；`testMatch` 收 `smoke` + `m3-baseline` + U5 第一批 8 spec（**10 文件 25 条**）；`use` 对齐旧仓（1440×900、zh-CN、Asia/Shanghai、降动画、clipboard 权限）；webServer 起 `apps/desktop` Vite dev server（`__MD_STUDIO_PREVIEW__=false`，browser runtime） |
| `README.md` | R3-9 | — | 本文件 |

## 2. 怎么跑（Pod / CI / 单 worker）

**CI（ubuntu-latest，当前主路；Pod 无 glib/Chromium）**：`.github/workflows/ci.yml` 的 `browser-smoke` job：

```bash
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps chromium
pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts
```

**本地/Pod（有浏览器缓存时）**：Playwright 1.65.0 已装（根 devDependencies；`pnpm exec playwright --version`）；Pod 缺 glib/Chromium，装浏览器可能失败，失败就记录错误、**不伪造绿**，以 CI 为准：

```bash
# 只装 headless shell（约比整包小）；缓存指工作区（node_modules 已 gitignore）
PLAYWRIGHT_BROWSERS_PATH="$PWD/node_modules/.cache/ms-playwright" \
  pnpm exec playwright install chromium-headless-shell
PLAYWRIGHT_BROWSERS_PATH="$PWD/node_modules/.cache/ms-playwright" \
  pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts
```

**只收集不跑（不启 webServer/浏览器）**：

```bash
pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts --list
```

**单 spec 过滤**：不带 `--` 分隔符（旧仓 2026-11-21 实证：`pnpm e2e -- tests/e2e/<spec>` 会收全量）：

```bash
pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts tests/e2e/smoke.spec.ts
```

**并发与内存**（AGENTS.md 2026-12-21 OOM 后立）：`workers: 1`、`fullyParallel: false`；**禁止并发全量**；不要同时跑多个全量套件/构建；Pod 只跑单 spec/小批或 `--list`，全量走 CI。

**读数记录**：R1-2 smoke = CI run 50798974202 `browser smoke` **1 passed / 5.1s**；R3-9 `m3-baseline` 3 条 + U5 第一批 21 条 **待 CI 首跑**（Pod 无 Chromium，未跑；不代填）；`--list` 机读 **25 tests / 10 files**（EXIT=0，2026-12-22）。

**Pod 实测（2026-12-22，不伪造绿）**：`pnpm exec playwright --version` → `Version 1.65.0`（EXIT=0）；`--list` → `Total: 25 tests in 10 files`（EXIT=0）；实跑 → **EXIT=1，25 failed**：`Error: browserType.launch: Executable doesn't exist at .../.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell`；`node_modules/.cache/ms-playwright` 为空，`ldconfig -p` 无 libglib-2.0/libnss3/libgbm/libatk → Pod 起不了 Chromium。**以 CI ubuntu `browser-smoke` 为准**。

## 3. 分档与扩档（不一次全量）

- **当前档**：`playwright.smoke.config.ts` 收 `smoke` + `m3-baseline` + U5 第一批 8 spec（**10 文件 25 条**）；**未改 `ci.yml`**，现有 `browser-smoke` job 直接收这 25 条（无需新 job）。
- **U5 第二批（下一批候选）**：`m1-288-paste-plain`（5，剪贴板权限已配）、`m1-39-three-tab-paste-stress`（1，压测）；再后 `m1-99-extreme-convergence`（2）、`m1-99-viewport-gate`（4）、`m1-103-build-scope`（13）、`m1-103-load-frame-readout`（1，重/读数装置）、`m0-acceptance`（8，含工作区/自动保存/导出）——重/复杂用例后批，不一次倾泻。
- **后续档**：R3-2..R3-8 落地后按域新增 spec；用 `testMatch` 扩档/分档，每档单 worker 小批跑；**122 全量**另立 config/job（R3-9 后段），需报 Lead（`ci.yml` 归 Lead/Rust Host，QA 不直接改 CI job）。
- **不适用 6 文件**：旧 Electron WCO/Mica/菜单栏/像素基线（`m1-6`、`m1-50`、`m1-157`、`m1-178`、`m1-306`、`win-invariance`）不复用旧断言；Tauri 新等价归 R3-1/R3-8/R3-9（详见 `m3-e2e-map.md` §3）。
- **测试桥**：U5 旧 spec 依赖 `./bridge`（`?e2e=1` + `window.__mdstudioTest`）；`bridge.ts`（1,199 行）+ `bridge-viewport.ts` 已原样迁入（`cmp` 一致）；新仓 `test-bridge.ts` 与旧仓逐字节一致（`diff -q` 0）。产品路径基线（`smoke`/`m3-baseline`）仍不带桥；依赖 Electron `window.host`/WCO/像素的旧用例不在此批（见 `m3-e2e-map.md` §3）。

## 4. 新增用例规范（R3-9）

- **单条断言可判**：每条只断「可见/计数/文本/无 pageerror」之一类；读数写 `test.info().annotations` + `console.log('[R3-9-READING] ...')`，便于 CI 日志回填。
- **产品路径优先**：新增基线用例不依赖 `?e2e=1` 测试桥；U5 旧 spec 等价按旧仓用 `./bridge`（`?e2e=1`），不改旧断言；确需桥的另立档并注明。
- **不伪造绿**：Pod 跑不了就写「未验证/待 CI」；失败保留错误/截图（`test-results/` 已 gitignore）；不把 `--list` 当绿。
- **视觉项另计**：像素/截图/真机观感按 `m3-visual-diff.md` 与 `ued.md` §7.1（观感项必须有像素级断言；CSSOM 只作辅证）；本目录的浏览器断言只作机读辅证。
- **不碰旧仓**：旧 `HEHY/src/tests/e2e/**` 只读参考；旧 `tests/e2e/README.md` 的 `--` 过滤教训沿用。

## 5. 相关

- 映射：`docs/parity/m3-e2e-map.md`（122 文件 → 已有/待补/不适用）
- 视觉：`docs/parity/m3-visual-diff.md`（逐项「已对齐/待 R3-x/未验」）
- 旧仓 e2e：`HEHY/src/tests/e2e/`（只读；122 spec / 514 tests 登记 #W771）
- 测试桥：`tests/e2e/bridge.ts`、`tests/e2e/bridge-viewport.ts`（旧仓原样）；新仓 `apps/desktop/src/testing/test-bridge.ts`（与旧仓逐字节一致）
- CI：`.github/workflows/ci.yml` 的 `browser-smoke` job；`docs/status/m1-probes.md` §1
- R3-10 真机格提醒（Architect）：anchor 跳转 + `#section` 兜底、outline 高亮/跳转需进 R3-10 真机清单（browser 腿只作机读辅证）
