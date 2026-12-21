/**
 * oracle 生成器专用 vitest 配置（R2-1 前置，Rust Core 写区）。
 *
 * 只跑 `crates/**\/tests/oracle/**\/*.test.ts`（生成器），**不**进入默认 `pnpm test:web`
 * （根 `vitest.config.ts` 的 include 不含 `crates/**`）。
 * alias 与根 `vitest.config.ts` 对齐（子路径在前、裸包名在后），只保留 oracle 需要的；
 * 单 worker 串行（Pod 内存上限，见 docs/status/m0-concurrency.md）。
 *
 * 用法（工作区根）：
 *   pnpm exec vitest run -c crates/md-core/tests/oracle/vitest.oracle.config.ts
 */
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const root = fileURLToPath(new URL('../../../..', import.meta.url))
const r = (path: string): string => `${root}/${path}`

export default defineConfig({
  root,
  resolve: {
    alias: [
      {
        find: /^@md-studio\/themes\/(base|widgets|print)\.css(\?.*)?$/,
        replacement: `${r('themes/')}$1.css$2`,
      },
      {
        find: '@md-studio/markdown-core/html-to-markdown',
        replacement: r('packages/markdown-core/src/html-to-markdown.ts'),
      },
      { find: '@md-studio/markdown-core', replacement: r('packages/markdown-core/src/index.ts') },
      { find: '@md-studio/widgets/render', replacement: r('packages/widgets/src/render/index.ts') },
      { find: '@md-studio/export/print', replacement: r('packages/export/src/print.ts') },
      { find: '@md-studio/export', replacement: r('packages/export/src/index.ts') },
      { find: '@md-studio/themes', replacement: r('themes/src/index.ts') },
    ],
  },
  define: {
    __MD_STUDIO_PREVIEW__: false,
  },
  test: {
    environment: 'node',
    include: [
      'crates/md-core/tests/oracle/**/*.test.ts',
      'crates/export/tests/oracle/**/*.test.ts',
    ],
    maxWorkers: 1,
    fileParallelism: false,
    maxConcurrency: 1,
    passWithNoTests: false,
    // 生成器要解析全部夹具（all-syntax 含 remark/unified 全管线）；默认 5s 太紧（实测 4–5.4s，抖动）。
    testTimeout: 120_000,
  },
})
