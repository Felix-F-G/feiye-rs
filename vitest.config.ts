import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const r = (path: string): string => fileURLToPath(new URL(path, import.meta.url))

/**
 * 前端单测配置（R1-9 / R1-1b，2026-12-21）。
 *
 * 对齐旧仓 vitest.config.ts 的 alias/define/环境口径（只改路径到新仓）：
 * - 子路径 alias 必须排在裸包名之前（themes CSS ?raw、host/node、markdown-core/html-to-markdown、
 *   widgets/render|impl|registry、export/print）；
 * - `__MD_STUDIO_PREVIEW__` 固定 false（Tauri 应用构建语义；浏览器预览腿另用 true）；
 * - `scripts/vitest-electron-guard.ts` 防纯 Node 下 import 'electron' 挂死（旧仓 M1-75 先例）；
 * - passWithNoTests: false（0 收集即红）。
 * 说明：Lead 2026-12-21 代写；后续维护归 Rust Host/Platform + QA。
 */
export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@md-studio\/themes\/(base|widgets|print)\.css(\?.*)?$/,
        replacement: `${r('./themes/')}$1.css$2`,
      },
      { find: '@md-studio/host/node', replacement: r('./packages/host/src/node.ts') },
      { find: '@md-studio/host', replacement: r('./packages/host/src/index.ts') },
      {
        find: '@md-studio/markdown-core/html-to-markdown',
        replacement: r('./packages/markdown-core/src/html-to-markdown.ts'),
      },
      { find: '@md-studio/markdown-core', replacement: r('./packages/markdown-core/src/index.ts') },
      { find: '@md-studio/editor-core', replacement: r('./packages/editor-core/src/index.ts') },
      { find: '@md-studio/widgets/render', replacement: r('./packages/widgets/src/render/index.ts') },
      { find: '@md-studio/widgets/impl', replacement: r('./packages/widgets/src/impl/index.ts') },
      { find: '@md-studio/widgets/registry', replacement: r('./packages/widgets/src/registry/index.ts') },
      { find: '@md-studio/widgets', replacement: r('./packages/widgets/src/index.ts') },
      { find: '@md-studio/export/print', replacement: r('./packages/export/src/print.ts') },
      { find: '@md-studio/export', replacement: r('./packages/export/src/index.ts') },
      { find: '@md-studio/themes', replacement: r('./themes/src/index.ts') },
      { find: '@renderer', replacement: r('./apps/desktop/src') },
    ],
  },
  define: {
    __MD_STUDIO_PREVIEW__: false,
  },
  test: {
    setupFiles: ['./scripts/vitest-electron-guard.ts'],
    environment: 'node',
    include: [
      'packages/**/*.test.ts',
      'apps/**/*.test.ts',
      'themes/**/*.test.ts',
      'tests/**/*.test.ts',
      'packages/**/*.test.tsx',
      'apps/**/*.test.tsx',
      'themes/**/*.test.tsx',
      'tests/**/*.test.tsx',
    ],
    exclude: ['**/node_modules/**', '**/dist/**', '**/out/**', 'tests/e2e/**'],
    reporters: ['default'],
    // 2026-12-21 Pod 内存上限事件：全量并发 125 worker 被 OOM kill；单 worker 串行跑，防再犯。
    maxWorkers: 1,
    fileParallelism: false,
    maxConcurrency: 1,
    passWithNoTests: false,
  },
})
