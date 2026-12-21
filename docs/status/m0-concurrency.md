# Pod 内存上限与测试并发限制（2026-12-21 事件）

| 项 | 值 |
|---|---|
| 事件 | 2026-12-21 全量 vitest 跑批时 Pod 被系统 kill；IT 反馈「内存达到了上限，被系统杀掉了，跑测试的时候，可以限制一下最大并发数」 |
| 现象（日志） | `/tmp/vitest-fe-pkgs.log` 记「Isolate 125 workers spawned · ~25.30s startup each」；125 个 worker 并发是内存峰值来源 |
| 结论 | 不是产品代码问题；是测试跑批并发过高触发 Pod 内存上限 |
| 处置（已落） | `vitest.config.ts`：`maxWorkers: 1`、`fileParallelism: false`、`maxConcurrency: 1`；`package.json`：`test:web` 带 `--maxWorkers=1 --no-file-parallelism --maxConcurrency=1`；`check:rust` 用 `-j 2` / `RUST_TEST_THREADS=2`；新增 `.cargo/config.toml` 默认 `jobs = 2`、`RUST_TEST_THREADS = "2"`；`AGENTS.md` 环境事实已补 |
| 规则 | 1) 禁止无上限并发跑测试/构建；2) 禁止同时跑多个全量套件；3) 先跑子集再跑全量；4) 每次跑批只用一个通道（参考旧仓性能跑批三通道的「只杀自己进程树」）；5) 发现内存异常先停批、看 `dmesg`/OOM 记录，不盲目重跑 |
| 待验证 | 限并发后全量 vitest 的耗时与是否稳定（单 worker 串行）；`pnpm check` 含 `test:web` 后的总时长 |
