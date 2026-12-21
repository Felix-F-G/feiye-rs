/**
 * 新文档换行的平台缺省（m1-296，scope §9）。
 *
 * 只决定**文件里一处换行都没有**时的「主导换行」：空文档、单行文件。已有换行的文件
 * 打开时仍按文件自己的多数派走（`captureLineEndings` 的老口径），保存还原逻辑一个字不改。
 *
 * 为什么要有这层：`packages/host` 的纯函数不许读 `process`／`window`，默认值必须由
 * 调用方注入；而「哪台机器」的读数在渲染层只有一处——preload 的 `host.platform`。
 * 值只在启动时设一次（`main.tsx`），与键位 seam 同一时点，不散写 `navigator`。
 *
 * 值域：Windows → `\r\n`（现网逐字不变）；mac → `\n`；**没有桥**（浏览器预览包／
 * e2e 浏览器腿）也落 `\r\n`——那条腿跑在 Linux 容器上但不是产品目标，保持旧读数
 * 才能让既有断言继续有意义。
 */
import type { LineEnding } from '@md-studio/host'

const CRLF: LineEnding = '\r\n'
const LF: LineEnding = '\n'

let current: LineEnding = CRLF

/** 启动时按宿主平台设一次（`main.tsx`）；单测可直接调，用完请复位成 `\r\n`。 */
export function setPlatformDefaultEol(eol: LineEnding): void {
  current = eol
}

/** 当前平台的新文档缺省换行。 */
export function platformDefaultEol(): LineEnding {
  return current
}

/**
 * `process.platform` 原值 → 新文档缺省换行。
 *
 * 只有 `'darwin'` 给 LF：Linux 不是产品目标，`'linux'` 与跳板机上的其它值都保持
 * 现网的 CRLF，避免容器里的读数与真机口径分叉。
 */
export function defaultEolForPlatform(platform: string | undefined): LineEnding {
  return platform === 'darwin' ? LF : CRLF
}
