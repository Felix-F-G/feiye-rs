import { vi } from 'vitest'

/**
 * M1-75 A 层：测试链 electron 防护。
 *
 * 机理（M1-64 实证）：skip-binary 安装态（无 path.txt、dist/ 空）下，纯 Node 运行时
 * import 'electron' 会执行包内 getElectronPath() → spawnSync(install.js) → 网络下载
 * 重试，同步挂死整条测试链。本文件把 'electron' 全局 mock 成「加载成功、属性访问即抛
 * 带指引错误」的 Proxy——加载不挂死；任何真用 electron.* 立刻红且红因可读。
 *
 * 边界：不供行为——行为断言照旧走 DI／测试文件内 vi.mock；`import type`（编译期擦除）
 * 不经模块加载，零影响。worker_threads／`?worker` 子模块图是独立模块注册表，本防护
 * 管不到（票面验收 4「防护边界」挂账）。
 */

const deny = (where: string, prop: string | symbol): never => {
  throw new Error(
    `测试链禁止运行时使用 electron（${where}.${String(prop)}）：` +
      '类型用 import type（编译期擦除）；确需运行时面就在该测试文件 vi.mock(\'electron\')。' +
      '机理见 docs/tickets/m1-75-test-electron-guard.md（M1-64 挂死实证，M1-75 防护）。',
  )
}

vi.mock('electron', () => {
  // `import electron from 'electron'`（钉测走这条路）：default 是属性访问即抛的 Proxy。
  const defaultExport = new Proxy(
    {},
    { get: (_target, prop) => deny('default', prop) },
  )
  return new Proxy(
    { default: defaultExport },
    {
      get(target, prop) {
        // vitest interop 只认 default/__esModule；Symbol 键（toStringTag 等）放行，防内部枚举误伤。
        // `then` 同样放行（返回 undefined）：模块装载器 import 时会摸 namespace.then 做
        // thenable 探测，这是加载机制不是 electron 用法——拒绝它会让 mock 模块自身
        // 装载失败、套件 0 收集（M1-75 钉测首跑实证）。
        if (
          prop === 'default' ||
          prop === '__esModule' ||
          prop === 'then' ||
          typeof prop === 'symbol'
        ) {
          return Reflect.get(target, prop)
        }
        return deny('namespace', prop)
      },
    },
  )
})

/**
 * 2026-12-22 alpha.1 出包 run 实证（run 50958797763 frontend job）：
 * 全套 289 文件 / 3994 用例通过后仍报 1 个 unhandled error：
 * `TypeError: textRange(...).getClientRects is not a function`（CodeMirror 6 measure 在 jsdom 里
 * 走 `Range.getClientRects`；jsdom 的 Range 没有该方法，CM 在 view 卸载后的延迟 measure 里触发，
 * 变成「用例全绿但进程退出码 1」的红，属基线 flaky）。
 * 这里只给 jsdom 环境的 `Range.prototype` 补 `getClientRects`/`getBoundingClientRect`
 * （返回空列表/零矩形），不改任何被测行为；node 环境没有 `Range` 全局，直接跳过。
 */
if (typeof Range !== 'undefined') {
  const proto = Range.prototype as unknown as Record<string, unknown>
  if (typeof proto.getClientRects !== 'function') {
    proto.getClientRects = () => []
  }
  if (typeof proto.getBoundingClientRect !== 'function') {
    proto.getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      toJSON: () => ({}),
    })
  }
}
