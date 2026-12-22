# tests/e2e — 浏览器腿 e2e（QA 写区）

> 基线：旧仓 `Felix-F-G/HEHY` `master` @ `ff6d0453`（1.12.2）`HEHY/src/tests/e2e/`：**122 个 `.spec.ts` / 514 tests（登记 #W771）**。本仓 R3-9 第一波只落「冒烟 + 基线小批 + 映射文档」，**不把 122 全量倾泻进 Pod**。
> 对照：`docs/parity/m3-e2e-map.md`（122 → 本仓等价映射）、`docs/parity/m3-visual-diff.md`（视觉差异清单）、`docs/spec/M3-scope.md`。

## 1. 当前文件

| 文件 | 票 | 条数 | 说明 |
|---|---|---:|---|
| `smoke.spec.ts` | R1-2（已 done） | 1 | 浏览器最小冒烟：`#root`/`.cm-editor`/`.cm-content` 可见、title 非空、pageerror 0；CI `browser-smoke` **1 passed / 5.1s**（run 50798974202） |
| `m3-baseline.spec.ts` | R3-9 第一波 | 3 | 浏览器腿基线小批：外壳/编辑器/工具栏/标题 `未命名.md — 扉页`；读数（title/#root 子节点/.cm-editor/console error/pageerror）＋ 可选截图 `/tmp/smoke.png`；产品路径不挂测试桥。**待 CI 首跑** |
| `playwright.smoke.config.ts` | R1-2/R3-9 | — | 单 worker、`fullyParallel: false`、headless Chromium；`testMatch` 只收 `smoke` + `m3-baseline`（2 文件 4 条）；webServer 起 `apps/desktop` Vite dev server（`__MD_STUDIO_PREVIEW__=false`，browser runtime） |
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

**读数记录**：R1-2 smoke = CI run 50798974202 `browser smoke` **1 passed / 5.1s**；R3-9 `m3-baseline` 3 条 **待 CI 首跑**（Pod 无 Chromium，未跑；不代填）；`--list` 机读 **4 tests / 2 files**（EXIT=0，2026-12-22）。

**Pod 实测（2026-12-22，不伪造绿）**：`pnpm exec playwright --version` → `Version 1.65.0`（EXIT=0）；`--list` → `Total: 4 tests in 2 files`（EXIT=0）；实跑 → **EXIT=1，4 failed**：`Error: browserType.launch: Executable doesn't exist at .../.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell`；`node_modules/.cache/ms-playwright` 为空，`ldconfig -p` 无 libglib-2.0/libnss3/libgbm/libatk → Pod 起不了 Chromium。**以 CI ubuntu `browser-smoke` 为准**。

## 3. 分档与扩档（不一次全量）

- **当前档**：`playwright.smoke.config.ts` 收 `smoke` + `m3-baseline`（2 文件 4 条）。
- **后续档**：R3-2..R3-8 落地后按域新增 spec；用 `testMatch` 分档（例如 `m3-core` / `m3-widgets` / `m3-shell`），每档单 worker 小批跑；**122 全量**另立 config/job（R3-9 后段），需报 Lead（`ci.yml` 归 Lead/Rust Host，QA 不直接改 CI job）。
- **不适用 6 文件**：旧 Electron WCO/Mica/菜单栏/像素基线（`m1-6`、`m1-50`、`m1-157`、`m1-178`、`m1-306`、`win-invariance`）不复用旧断言；Tauri 新等价归 R3-1/R3-8/R3-9（详见 `m3-e2e-map.md` §3）。
- **不把旧仓 122 全量硬搬**：旧 `tests/e2e/bridge.ts`/`?e2e=1` 测试桥未迁入；新用例只走产品路径（`page.goto('/')`，不挂 `window.__mdstudioTest`），Tauri 宿主腿的 e2e 另立（R3-9 后段）。

## 4. 新增用例规范（R3-9）

- **单条断言可判**：每条只断「可见/计数/文本/无 pageerror」之一类；读数写 `test.info().annotations` + `console.log('[R3-9-READING] ...')`，便于 CI 日志回填。
- **产品路径优先**：不依赖 `?e2e=1` 测试桥；确需桥的另立档并注明。
- **不伪造绿**：Pod 跑不了就写「未验证/待 CI」；失败保留错误/截图（`test-results/` 已 gitignore）；不把 `--list` 当绿。
- **视觉项另计**：像素/截图/真机观感按 `m3-visual-diff.md` 与 `ued.md` §7.1（观感项必须有像素级断言；CSSOM 只作辅证）；本目录的浏览器断言只作机读辅证。
- **不碰旧仓**：旧 `HEHY/src/tests/e2e/**` 只读参考；旧 `tests/e2e/README.md` 的 `--` 过滤教训沿用。

## 5. 相关

- 映射：`docs/parity/m3-e2e-map.md`（122 文件 → 已有/待补/不适用）
- 视觉：`docs/parity/m3-visual-diff.md`（逐项「已对齐/待 R3-x/未验」）
- 旧仓 e2e：`HEHY/src/tests/e2e/`（只读；122 spec / 514 tests 登记 #W771）
- CI：`.github/workflows/ci.yml` 的 `browser-smoke` job；`docs/status/m1-probes.md` §1
