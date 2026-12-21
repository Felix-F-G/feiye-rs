/**
 * 渲染层构建期常量。
 * - Electron 构建（electron.vite.config.ts）注入 false；
 * - 浏览器预览包（vite.preview.config.mts）注入 true，Electron 专属分支被 DCE 掉。
 */
declare global {
  const __MD_STUDIO_PREVIEW__: boolean
}

/**
 * Vite `?raw` 构建期通道（M0-42）：打包时把导入替换成文件原文字符串。
 * 显式声明而不是依赖 vite/client 的宽匹配（`*?raw`）：导入面一眼可查，
 * 且不依赖根 tsconfig 是否挂了 vite/client。运行时不存在该路径（ADR-0006 不碰 fs）。
 */
declare module '*.css?raw' {
  const content: string
  export default content
}

/**
 * Vite `?url` 构建期通道（M1-14 0.5.2 标题栏图标）：打包时把导入替换成
 * 资产 URL 字符串。同 `?raw` 的理由：显式声明不依赖 vite/client 宽匹配，
 * 导入面一眼可查。
 */
declare module '*.png?url' {
  const url: string
  export default url
}

/**
 * Vite `?worker` 构建期通道（M1-64 浏览器腿）：导入得到 Worker 构造器，构建时
 * 打成独立 chunk。同 `?raw` 的理由：显式声明不依赖 vite/client 宽匹配。
 */
declare module '*?worker' {
  const workerConstructor: new () => Worker
  export default workerConstructor
}

/**
 * 注意：`Window.__mdstudioTest` 的全局声明属于 `tests/e2e/bridge.ts`（QA 写区，
 * W0-7 冻结的签名）。这里**不要**再声明一遍——两处类型必须逐字一致，
 * 桥每加一个方法就会撞 TS2717。渲染层自己用 `WindowWithTestBridge` 局部断言。 */

export {}

