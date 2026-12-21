# M1-152 关窗未保存确认框（自绘 + 全部保存并关闭）验收口径

**Status:** 草案 v4（QA 2026-11-22；v2＝Chief 核准框架；v3/v4＝Host 方案四项＋Chief 四条修正已注入，本文件为唯一口径源，票面只许指向它）
**依据:** Chief 2026-11-22 群令（三按钮版）：`取消` ｜ `不保存，直接关闭`（危险色，次要）｜ `全部保存并关闭`（主按钮，默认焦点）；五条红线逐条对应下面 L1/L2/L3。
**票面:** `docs/tickets/m1-152-close-confirm-custom-dialog.md`（顺序门 Blocked by M1-151）。

## 0. 一句话结论（先说装置限制）

**「窗口真的关了」这一条在容器里没有腿。** 容器无 DISPLAY/GTK、不起 Electron（AGENTS.md 环境事实），而关窗判定的实现面在 main（`apps/desktop/src/main/close-confirm.ts` 的 `decideClose`＋现在的 `dialog.showMessageBoxSync`）。所以本票验收必须拆三层，**任何一层不许冒充另一层**：

| 层 | 能验什么 | 不能验什么 | 装置 |
|---|---|---|---|
| L1 单测（jsdom/vitest） | 三选一映射、保存序列逐个跑、任一步失败→中止、未命名→中止、超时/异常→取消、按钮禁用期不重入 | 真实窗口生命周期 | 容器可跑 |
| L2 浏览器腿 e2e（Playwright + Vite） | 自绘弹窗的渲染与交互：三按钮文案与顺序、默认焦点、危险色、Esc、弹窗期间的按钮禁用、失败文案与「取消／重试」退化、遮罩点击无动作 | main 侧真 IPC、窗口真关、**第二次 close 不叠加**（闸在 main，见 L1-11／L3-5） | 容器可跑 |
| L3 真机（锋哥手工） | 窗口真关／真不关、原生 vs 自绘的观感、真实磁盘只读/路径失效 | — | 只能在 Windows 真机 |

**判红口径（Chief 2026-11-22 核准，本条即验收框架，Host 方案不得改框架）：** L3 未回之前，本票最高只能到 `ready-for-human`；**L1 与 L2 全部通过也不许写成「窗口关闭已验证」**。L2 若为了可测而在产品里加测试桥，按既有约定只挂 `?e2e=1`，生产环境零引用。

## 1. L1 单测（必须纯函数、先红后绿）

被测对象＝`decideClose` 与新抽出的保存序列纯逻辑；**不 mock 真实窗口**，只注入端口。

| # | 用例 | 期望 | 对应红线 |
|---|---|---|---|
| L1-1 | 无脏标签，点关闭 | 直接关，不进弹窗 | — |
| L1-2 | 有脏标签，选「取消」 | 不关、不保存、脏状态原样 | 4 |
| L1-3 | 选「不保存，直接关闭」 | 不落盘、关窗；语义与改造前逐字一致（对照组：旧实现输出） | 5 |
| L1-4 | 选「全部保存并关闭」，全部成功 | 每个脏标签各保存一次、顺序稳定（按标签序）、全成功后才关 | 1 |
| L1-5 | 第 k 个保存失败（只读／路径失效／IO 错） | **立刻中止**：不关窗、后面不再继续保存、失败清单含该文件名与原因、按钮退成「取消／重试」 | 1 |
| L1-6 | 脏列里有未命名文档 | 先走保存位置选择；用户取消 → 中止关闭，**不许跳过该文档**、不许静默丢弃 | 2 |
| L1-7 | 保存序列进行中再点关闭／再点按钮 | 其他按钮禁用、不产生第二次序列（调用计数＝1） | 3 |
| L1-8 | 渲染层不响应／超时／抛异常 | 主进程按**取消**处理（不关、不写盘）。超时用**可注入的假时钟**推进，测试里**禁用真实 sleep**（Chief 2026-11-22 钉）。阈值 `CLOSE_PROMPT_TIMEOUT_MS = 10_000`，**只走假时钟，真机不复测**（Chief 2026-11-22 令：L3 不含超时格） | 4 |
| L1-9 | 未知选择值（脏数据） | 按取消处理（沿用 `decideClose` 的「未知一律按取消」，口径一字不改） | 4 |
| L1-10 | 「重试」路径：失败后点重试 | 只重跑失败的，已成功的不得重复写（写次数断言） | 1 |
| L1-11 | **重入闸**（Host 方案第 1 条 `closePromptInFlight`）：弹窗在途时第二次 `close` 事件到达 | 第二次被闸吞掉：不新发 `host:close:prompt`、不产生第二个弹窗、不改已有弹窗状态（调用计数＝1）；闸必须是可单测的纯状态，不许只靠 main 里一个局部变量且无测试 | 3 |

> L1-11 是 v3 新增：原写作 L2-5 的一半，但 L2 浏览器腿没有主进程、根本收不到第二个 `close` 事件（Host 方案第 8 条「浏览器腿不启用」），这一条在 E2E 里只能测出假象，故下沉 L1＋L3-5。

## 2. L2 浏览器腿 e2e（自绘弹窗交互）

前置：照既有跑批纪律——`bash tests/e2e/lock.sh acquire <holder-with-pid>`、显式 spec 路径、`-c tests/playwright.config.ts`、`EXIT` 落文件、前后验端口空。

**装置前置（Host 方案第 ④ 条，Chief 2026-11-22 修正后钉死）：** 浏览器腿没有主进程，没人发 `host:close:prompt`，弹窗拉不起来，所以 L2 必须靠 `?e2e=1` 专属桥组 `closeConfirm.open({ unsaved })`／`closeConfirm.state()`。
- **声明侧**：`tests/e2e/bridge.ts`（QA 写区，唯一 `window.__mdstudioTest` 全局声明源）；
- **实现侧**：挂到**现有** `apps/desktop/src/renderer/src/testing/test-bridge.ts`（`?e2e=1` 挂载点已在那里，与 `saveFailure` 同一处）——Chief 明令**不另起 `apps/desktop/testing/` 目录**；
- 端口 `RendererServices.closeConfirm`：electron＝IPC，browser＝`available: false`；组件只依赖端口，L2 只测组件＋假端口。
- L2 的失败注入复用现有 `saveFailure.once()` 桥组，不新增 seam。

| # | 场景 | 断言 |
|---|---|---|
| L2-1 | 经桥 `closeConfirm.open({ unsaved })` 拉起弹窗（App.tsx 未改也能跑，见 §5⑤） | 弹窗出现、`data-mode="prompt"`；三按钮文案与顺序＝取消／不保存，直接关闭／全部保存并关闭 |
| L2-2 | 默认焦点 | 焦点在「全部保存并关闭」上（`document.activeElement` 读）；危险色只在该按钮 |
| L2-3 | Esc | 等价取消：弹窗消失、脏状态不变 |
| L2-4 | 失败态渲染 | 注入保存失败 → 文案列出未存上的文件名与原因、按钮退化「取消／重试」、无「全部保存并关闭」可点 |
| L2-5 | 序列期间 | `data-mode="saving"`＋`aria-busy="true"` 时三键 disabled，点任一键无动作、不产生第二次保存（`saveOne` 调用计数＝1）。**「第二个弹窗不叠加」不在本行验**——闸在 main，浏览器腿收不到第二个 close 事件，见 L1-11／L3-5 |
| L2-6 | 遮罩与层级 | 弹窗在应用根之上、遮罩覆盖编辑区；不改变窗口尺寸。**点遮罩后弹窗仍在**（Chief 2026-11-22 决定：alertdialog 不靠点外部关闭，理由是误触风险；该决定的依据写进票面，不写「锋哥没说所以不动」） |
| L2-7 | 与主界面一致性 | 字体/圆角/色取自现有 token（机读 computed style 与设置面板同源 token 一致），不出现系统原生框 |

## 3. L3 真机（锋哥手工，QA 出格）

| # | 格 | 期望 |
|---|---|---|
| L3-1 | 三个脏标签 → 全部保存并关闭 | 三件文件真的落盘（mtime＋内容），窗口关闭 |
| L3-2 | 一个只读文件混在脏列 | 中止、窗口还在、脏状态一个不丢、文案说清哪件没存上 |
| L3-3 | 未命名脏文档 | 先弹保存位置；取消 → 窗口还在 |
| L3-4 | 观感 | 弹窗与主界面同一视觉语言（不再是 Windows 原生框） |
| L3-5 | 连点关闭 | 弹窗开着时再点窗口关闭按钮（标题栏 ×）：只有一个弹窗、不叠加、不卡死；Esc 后仍能正常关窗 |

> L3-5 与 L1-11 同源：闸在 main，浏览器腿验不到（见 L1-11 说明），故真机必须补这一格。

真机格必须回填三态（过／红／不便判）＋与包身份四数一并落 `docs/parity/**`；群聊只作旁证。

## 4. 回归不变量（任一条破＝红）

1. `decideClose` 的「未知一律按取消」语义不变（L1-9 对照组钉住）。
2. 「不保存，直接关闭」仍是显式丢弃，不做隐式保存。
3. 关窗链上任何失败都不许静默放行（放行＝数据丢失级）。
4. 自绘弹窗只挂渲染层；main 不得直接 new 组件、渲染层不得直连 `fs`。
5. 生产路径不挂测试桥（`?e2e=1` 之外 `window.__mdstudioTest` 不存在）。**`closeConfirm` 单独可机读验（Chief 2026-11-22 明令：光写注释「生产零引用」不算）**：prod 构建下不带 `?e2e=1` 打开页面，断言 `window.__mdstudioTest?.closeConfirm === undefined` 且 `host:close:prompt` 首帧不出现；带 `?e2e=1` 时同一断言取反成立（对照组）。

## 5. 装置与注入面（Host 方案四项，2026-11-22 已落定）

**① testid／选择器名单**（L2 断言用，Host 出，kebab 命名）
- `close-confirm-scrim`（遮罩）、`close-confirm`（卡片：`role="alertdialog" aria-modal="true" aria-labelledby="close-confirm-title"`）
- `close-confirm-title`、`close-confirm-message`、`close-confirm-detail`
- `close-confirm-cancel`、`close-confirm-discard`、`close-confirm-save-all`
- 失败态：`close-confirm-failures`＋每行 `data-testid="close-confirm-failure"` 带 `data-file`；`close-confirm-retry`；失败态取消复用同一个 `close-confirm-cancel`
- 状态：`data-mode="prompt|saving|failed"`；saving 额外 `aria-busy="true"`
- 断言口径：默认焦点读 `document.activeElement` 的 testid；危险色只断言 `close-confirm-discard` 的 computed color；主按钮断言 `background` 取 `--shell-accent`

**② 保存序列在渲染层**：抽纯函数 `runCloseSaveSequence({ targets, saveOne })`（放 `close-confirm/sequence.ts`，`targets` 由 `closeSaveTargetsOf(tabs)` 按真脏标签现算），App 只提供 `saveOne`。L1 注入假 `saveOne`；L2 失败注入复用 `saveFailure.once()`。

**②-补（2026-11-22 review 后收敛的口径，替代 `savedIds`）**：序列**不返回 `savedIds`**，返回 `{ ok, failures, aborted }`；「已成功的不重复写」改由**机制**保证——存成功即清脏，重试时 `closeSaveTargetsOf(tabs)` 现算只含仍脏者，已成功的自然不在 `targets` 里。因此 L1-10 的验收改为序列级写次数断言（`sequence.test.ts`「重试只写没存上的」：a 存上、b 首轮 EACCES、c 未轮到 → 重试 targets＝[b,c]，`writes === ['a','b','b','c']`，a 只写 1 次），不做「返回字段点名」断言。理由：字段是结果的反镜，机制才是真闸；带了字段但实现不清脏，照样重复写。票面记账见 M1-152 `bf20e2e`。

**③ 超时在主进程**：`createClosePrompt({ timeoutMs, timers: { setTimeout, clearTimeout } })`＋常量 `CLOSE_PROMPT_TIMEOUT_MS = 10_000`；`index.ts` 注真实定时器，单测 `vi.useFakeTimers()`。渲染层不做超时（红线＝渲染层不响应时由主进程按取消处理）。

**④ L2 装置缺口**：见 §2「装置前置」——桥组挂现有 `test-bridge.ts`，声明在 `tests/e2e/bridge.ts`，生产取不到（§4 第 5 条可机读）。

**⑤ 顺序（Chief 2026-11-22 令）**：先放行**不碰 `App.tsx`** 的六个面（`main/close-confirm.ts`、`main/index.ts`、`preload/index.ts`、`shared/api.ts`、`close-confirm/`、`styles.css`）；`App.tsx` 等 M1-151 修复合入后再放行。本票 L2 用例因此必须能在「App.tsx 未改」的状态下先跑通组件腿（`closeConfirm.open` 由桥直接拉起），不许把 L2 的绿绑在 App.tsx 改动上。
