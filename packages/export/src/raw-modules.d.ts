/**
 * 构建期资源导入的类型声明（M0-44）。
 *
 * 运行时语义由 Vite 的 `?raw`（文件原文）/ `?inline`（强制 base64 data URI）后缀插件给出；
 * 这里只补类型。只声明本包用到的形态，通配声明放别的包会撞 TS2717（全局声明单源）。
 */
declare module 'katex/dist/katex.min.css?raw' {
  const css: string
  export default css
}

declare module 'katex/dist/fonts/*.woff2?inline' {
  const dataUri: string
  export default dataUri
}
