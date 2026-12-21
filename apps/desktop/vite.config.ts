/**
 * 扉页（Feiye）Tauri 2 前端构建配置（R1-1b / R1-9）。
 *
 * - root = apps/desktop（`index.html` 的 `src/main.tsx` 为入口；产物落 `apps/desktop/dist`，
 *   与 `apps/desktop/src-tauri/tauri.conf.json` 的 `frontendDist: "../dist"` 对齐）；
 * - base = './'：Tauri 生产态走自定义协议，相对路径资源不依赖 origin；
 * - define `__MD_STUDIO_PREVIEW__ = 'false'`：Lead 2026-12-21 拍板——Tauri 应用构建走
 *   native 腿（`services/index.ts` 不早退到浏览器预览腿）；浏览器预览腿另用 true，不混在这里；
 * - alias `@renderer` → `apps/desktop/src`；`@md-studio/*` 走 pnpm workspace 链接 + 各包
 *   package.json `exports`（含 `@md-studio/themes/*.css?raw` 子路径与 `@md-studio/host/node`）；
 * - `decode-named-character-reference` 钉到无 DOM 的 `index.js`（旧仓 M1-91 先例：worker 解析
 *   条件集没有 `worker`，会命中 browser 的 `index.dom.js`，大纲 worker 出生即死；主线程与
 *   worker 两条管线同吃这一条 alias）；
 * - dev/preview 端口 1420，与 `tauri.conf.json` 的 `devUrl` 对齐；strictPort 防止端口漂移。
 *
 * 不搬旧仓预览包的 CSP/font/预算单文件插件（那是 `vite.preview.config.mts` 的浏览器预览腿，
 * 由 R1-9/后续单独落）；本配置只服务 Tauri 应用构建与 dev。
 */
import { createRequire } from 'node:module'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const appRoot = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(appRoot, '../..')

const DOM_FREE_DEP = 'decode-named-character-reference'
const domFreeEntry = createRequire(resolve(repoRoot, 'packages/markdown-core/package.json')).resolve(
  DOM_FREE_DEP,
)
if (basename(domFreeEntry) !== 'index.js') {
  throw new Error(
    `[feiye] ${DOM_FREE_DEP} 解析到 ${domFreeEntry}，不是无 DOM 的表版 index.js；worker 会出生即死，先修解析条件再构建。`,
  )
}

export default defineConfig({
  root: appRoot,
  base: './',
  define: {
    // Tauri 应用构建（Lead 2026-12-21 拍板）：false = native 腿；浏览器预览腿另用 true。
    __MD_STUDIO_PREVIEW__: 'false',
  },
  plugins: [react()],
  resolve: {
    alias: [
      // M1-91：主线程与 worker 同源，钉无 DOM 表版。
      { find: DOM_FREE_DEP, replacement: domFreeEntry },
      // 渲染层别名（旧仓 electron.vite.config.ts:70 同指向）；`@md-studio/*` 走 workspace exports。
      { find: '@renderer', replacement: resolve(appRoot, 'src') },
    ],
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
  },
  server: {
    port: 1420,
    strictPort: true,
  },
  preview: {
    port: 1420,
    strictPort: true,
  },
})
