# Pod 内存上限与测试并发限制（2026-12-21 事件）

| 项 | 值 |
|---|---|
| 事件 | 2026-12-21 全量 vitest 跑批时 Pod 被系统 kill；IT 反馈「内存达到了上限，被系统杀掉了，跑测试的时候，可以限制一下最大并发数」 |
| 现象（日志） | `/tmp/vitest-fe-pkgs.log` 记「Isolate 125 workers spawned · ~25.30s startup each」；125 个 worker 并发是内存峰值来源 |
| 结论 | 不是产品代码问题；是测试跑批并发过高触发 Pod 内存上限 |
| 处置（已落） | `vitest.config.ts`：`maxWorkers: 1`、`fileParallelism: false`、`maxConcurrency: 1`；`package.json`：`test:web` 带 `--maxWorkers=1 --no-file-parallelism --maxConcurrency=1`；`check:rust` 用 `-j 2` / `RUST_TEST_THREADS=2`；新增 `.cargo/config.toml` 默认 `jobs = 2`、`RUST_TEST_THREADS = "2"`；`AGENTS.md` 环境事实已补 |
| 规则 | 1) 禁止无上限并发跑测试/构建；2) 禁止同时跑多个全量套件；3) 先跑子集再跑全量；4) 每次跑批只用一个通道（参考旧仓性能跑批三通道的「只杀自己进程树」）；5) 发现内存异常先停批、看 `dmesg`/OOM 记录，不盲目重跑 |
| 验证（2026-12-21 15:1x–15:3x 北京） | 子集 `shortcuts.test.ts` 27 passed（10.48s，单 worker）；**全量单 worker**：`vitest run --maxWorkers=1 --no-file-parallelism --maxConcurrency=1` → **282 passed / 4 failed files，3884 passed / 2 failed tests，686.84s（11.4 分钟）**；期间 vitest 主进程 RSS 约 200–305 MB、pnpm 约 120 MB，未触发 OOM |
| 4 个失败（均为基线路径/版本适配，非产品回归） | ① `themes/src/tokens.test.ts`、② `active-line-highlight.test.ts` 读旧路径 `apps/desktop/src/renderer/src/styles.css` → 改新路径 `apps/desktop/src/styles.css`；③ `scan.alignment.test.ts` 缺 `tests/manual/fixtures-1.5.1/long-doc-with-table.md` → 迁到 `tests/fixtures/manual/fixtures-1.5.1/` 并改引用；④ `release-notes.test.ts` 缺 `2.0.0-alpha.0` 表键 → 补 alpha 说明并更新 history 期望。修复后 4 文件定向复跑 **98 passed / 0 failed**（`6da895c`） |
| 待验证 | 全量单 worker 复跑（4 失败清零后）与 `pnpm check`（含 `test:web`）总时长；`pnpm check` 现在会跑 vitest 单 worker 全量，约 11+ 分钟，CI 需注意超时/并发 |
