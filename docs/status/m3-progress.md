# M3 进度（UI/交互对齐、前端切 Rust core、e2e 等价）

> 2026-12-22 起；范围/出口见 `docs/spec/M3-scope.md`。读数只记已提交的。

## 已落

| 票 | 提交 | 读数 |
|---|---|---|
| R3-1 外壳/菜单 | `8d090a5` + `7b4345d` + `14296ed` | 菜单单表（Win/mac 逐字对齐旧 app-menu/menu-template）；窗口标题「扉页」1280×860/min 544×480/center；tauri.conf create:false + Overlay/hiddenTitle/transparent:true；tauri features devtools+macos-private-api；cargo test -p fye-app 31 passed；clippy/fmt 绿；**待第 6 次 run 真壳编译 + R3-10 真机** |
| R3-9 第一波 | `8f31d69` | `docs/parity/m3-visual-diff.md`（34 项：已对齐 2 / 待 R3-x / 未验；未关闭）、`docs/parity/m3-e2e-map.md`（122 旧 spec：已有 1+3 / 待补 115 / 不适用 6）；CI run 50988106451 browser-smoke **4 passed/8.5s**（m3-baseline 3 + smoke 1）；Pod 无 Chromium 实跑失败如实记 |
| R3-12 性能热点 | `681c9b8` + `8519ba2` | export 大文档 621.65→**537.36ms**（−13.6%；同会话 TS 605.41 → **0.89×**；对 R2-6 TS 0.95×）；search 34 例 238 查询 5.59→**0.63ms**（−88.7%；TS 0.69 → **0.91×**）；oracle 34/34 0 diff；HTML 与 TS 逐字节一致；workspace **225 passed**；fmt/clippy 绿；`docs/status/m3-perf.md` |

## 进行中 / 待接

| 票 | 状态 | 说明 |
|---|---|---|
| R3-1 | in-progress | 待第 6 次 run 真壳编译/出包；真机 R3-10；WCO 缺口登记 R3-9/待裁定；appMenu/settings 桥归 R3-11 |
| R3-2 | pending | R3-1 后接（Frontend/Editor-UI）：混合预览 + Rust 解析接线 |
| R3-3/R3-4/R3-5/R3-6/R3-7 | pending | R3-2 后接 |
| R3-8 | pending | R3-1 后接（Rust Host/Platform）：文件关联/安装/macOS 外壳 |
| R3-11 | pending | R3-2 后接：前端生产切 Rust core（anchor-link/copy-as-html/export-html/frontmatter-warning/host outline/search-engine） |
| R3-9 | in-progress | 全量等价/视觉关闭等 R3-2..R3-8 |
| R3-10 | pending | beta.1 出包 + 真机 3–5 格（锋哥 Windows） |

## 待办

- 第 6 次 run：R3-1（`8d090a5`+`7b4345d`+`14296ed`）Windows/macOS 真壳编译/出包；读数回填 R3-1/README。
- R3-2 开工（Frontend）：混合预览 + Rust 解析接线（先读旧 `editor-core`/`App` 行为）。
- R3-8（Rust Host）：文件关联/安装/macOS 外壳；R3-11 前端桥（appMenu/settings）。
- R3-9 第二波：R3-2..R3-8 落地后按域补 e2e/视觉；R3-10 beta.1。
