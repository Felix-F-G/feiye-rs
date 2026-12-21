# M1-229 判据：正文 measure `--editor-measure: 40em` ＋水平居中

**相位：** 判据先定（本文件落于产品码之前；判据先定是 Chief 2026-11-28 群令的要求，不是事后补）。现状：
Widgets 的 token 侧已落库（`d9bf0fb`），Host 的 `.cm-content` 消费笔已落库（`2314533d`，
`apps/desktop/src/renderer/src/styles.css:605`，选择器 `.editor .cm-editor .cm-content`）。
**票：** `docs/tickets/m1-229-editor-measure-40em-center.md`
**落档：** 判据＝本文件（QA 写区 `docs/parity/**`）；可执行门＝`tests/unit/m1-229-editor-measure.test.ts`；
票面 Notes 只需加一行引用（我不写票面：`docs/tickets/**` 是 Architect 写区）。
**引令：** Chief 2026-11-27 12:14Z 私聊令（票面已抄）；Chief 2026-11-28 群令（判据先定）。

## 前置事实（写判据的前提，别写成另一张票）

1. `--editor-measure` 是**新增键**（`d9bf0fb`，Widgets 落），这棵树上**之前从不存在**。所以 C1 按
   「新增键入单源」写，不按「修既有键」写。
2. 键名照令**字面** `--editor-measure`，**无** `--md-` 前缀——这是 `TOKEN_NAMES` 里唯一的登记例外
   （`themes/src/tokens.ts:16` 头注释、`:33` 登记处、`themes/README.md:42/47` 已写死这个口径）。
3. M0-46 孤儿钉（`themes/src/tokens.test.ts:414`）的**过渡白名单**现已清空
   （`PENDING_CONSUMPTION = new Set([])`，与消费笔同批）；规矩是：消费行没落之前必须挂着
   （不挂则孤儿门当场红），落库时必须清空。**白名单残留到 1.1 收尾即红**（C8）。

## 判据总表

| 编号 | 判据名 | 一句话判法 | 相位 | 现状 |
|---|---|---|---|---|
| C1 | `TOKEN-NEW-KEY` | `--editor-measure: 40em` 按键名字面入 `TOKEN_NAMES`＋light/dark 两套值表＋两件生成 CSS，且不进 `SHELL_TOKEN_NAMES` | 落码前可加 | **已绿**（`d9bf0fb`） |
| C2 | `MEASURE-TOKEN-ONLY` | `.cm-content` 的 `max-width` 逐字为 `var(--editor-measure)`（静态解析）**且**解析值＝token 解析值×字号、随 token 覆写而变（解析值轨） | 静态轨可先加；解析值轨等码落 | 静态轨**已绿**（`2314533d`）；解析值轨待 e2e |
| C3 | `MEASURE-DECL-ALLOWLIST` | 命中 `.cm-content` 的规则：选择器恰好两种（D-022）、measure 块恰好一处、属性 ⊆ `{max-width, margin, margin-inline}`，越界即红 | 落码前可加 | **已绿**（`2314533d`，含 7 条正控） |
| C4 | `MEASURE-ONE-LINE-REVERT` | 全仓 `var(--editor-measure)` 消费点**恰好 1 处**、独占一行、无 `!important`／无 `var()` 回退值／不在 `@supports`·`@media` 里 | 落码前可加 | **已绿**（`2314533d`，绊线壳已删） |
| C5 | `SCROLL-STRUCTURE-FROZEN` | `.cm-editor .cm-scroller` 规则体属性集仍只有 `{font-family}`，且 `.cm-content` 规则块全文件唯一 | 落码前可加 | **已绿**（须守住） |
| C6 | `PROTECTED-DIFF-WHITELIST` | 提交级：`git diff --name-only <base>..<land>` ⊆ 白名单，`packages/editor-core/**` 零文件；行号槽：装配列无 gutter 扩展、DOM 无 `.cm-gutters` | 提交时取证＋常驻静态门 | 半绿（静态门绿） |
| C7 | `E2E-RESOLVED-VALUE` | e2e 断「计算后 `maxWidth` ＝ `40 × 计算 fontSize`」，字号 **16/20/24** 三档＋token 覆写敏感度＋两档窗宽等宽＋544 窄窗不溢出；断言一律读 `.cm-content` 的 computed `font-size`／`max-width`（只读 `.cm-editor` 不算覆盖） | 必须等码落地 | **已可跑**：`4f2d7ff6` 起 `tests/e2e/m1-229-editor-measure.spec.ts` **5 条全绿／EXIT=0**（16／20 两档另有 M1-231 面板写入腿 `m1-231-settings-font-size.spec.ts`） |
| C8 | `WHITELIST-CLEARED` | 若 `styles.css` 已出现 `var(--editor-measure)`，则 `PENDING_CONSUMPTION` 必须为空 | 落码前可加（条件门） | **已绿**（消费已落、白名单已空） |

## 逐条

### C1 `TOKEN-NEW-KEY`（新增键入单源）

**断言什么：** `themes/src/tokens.ts` 的 `TOKEN_NAMES` 里有且只有一处 `'--editor-measure'`；
light／dark 两张值表各有 `'--editor-measure': '40em'`（共 2 处）；`themes/light.css`、`themes/dark.css`
各有 `--editor-measure: 40em;`；`SHELL_TOKEN_NAMES` 不含它（它属文档面 token，不是外壳键）；
且**不含** `--md-editor-measure`（草稿键名，令已否）。

**怎么判：** `tests/unit/m1-229-editor-measure.test.ts` → `M1-229 C1 …`。手工复核等价命令：

```bash
rg -n "'--editor-measure'" themes/src/tokens.ts          # 期望 3 行：键清单 1 ＋ 两套值表
rg -n -- "--editor-measure: 40em;" themes/light.css themes/dark.css
rg -n -- "--md-editor-measure" themes apps || echo 草稿键名 0 命中（绿）
```

**红绿：** 键集两套一致／生成件同步**不重复造门**（既有 `themes/src/tokens.test.ts` 已硬覆盖：
`TOKEN_NAMES` 与 light/dark 键集必须相等、`light.css`/`dark.css` 必须由 `tokensToCss` 重生成一致）。
本判据只钉**票面字面**：键名、值、归属分组。
**假绿点：** 键写对了但值只落一套（light 40em、dark 缺）→ 既有键集门抓；值写成 `40em` 之外的等价形式
（`2.5rem` 在默认字号下也是 40em 的量级）→ 本门抓（值必须逐字 `40em`）。

### C2 `MEASURE-TOKEN-ONLY`（禁硬编码；双轨判法）

**判据（不动）：** `.cm-content` 的宽度与居中读 token，**不许出现硬编码 `560px`／`40em` 字面值**。

**原判法为什么会假绿（必须先说清，再换实现）**

旧判法＝在默认字号下断一次计算值：`getComputedStyle(.cm-content).maxWidth === '640px'`。

**em 基是 `.cm-content` 自身 font-size（D-023 订正）**：不是设置里的「正文字号」，而是
`packages/editor-core/src/theme.ts:127` 给 `.cm-content` 钉的 `var(--md-font-size)`，亮暗都是 **16px**
⇒ 40em＝**640px**。票面「≈560px」是残值（Widgets 正在把票面订正为「默认字号下约 640px」）。
我 2026-11-28 早先这行写成「默认 15px × 40em＝600px」是错的：15px 是 `.cm-editor` 那层继承值，
`.cm-content` 自己有更高的特异性声明。

它假绿是因为**三个错法在单点上都给同一个读数**：

| styles.css 里实际写的 | 默认字号（16px）下 computed `maxWidth` | 旧判法 |
|---|---|---|
| `max-width: var(--editor-measure)`（正确） | `640px` | 过 |
| `max-width: 640px`（写死像素） | `640px` | **过（假绿）** |
| `max-width: 40em`（写死 em 字面） | `640px` | **过（假绿）** |

再加一层：`var(--editor-measure, 40em)` 这种**带回退值**的写法，token 拼错／未定义时也照样出 640px；
`!important` 也能盖掉别人（含未来）的规则。单点等值三样全看不出来。
换句话说：只断一个数，断的是「当前这一档字号下长得对不对」，断不了「值是不是从 token 来的」——
而这条判据存在的理由恰恰是后者（「值走一个 token，可一行回退」）。

**新判法：静态轨＋解析值轨，两轨都要绿**

- **轨 A（静态结构解析，抓字面量；Chief 条件①）**：解析 `styles.css` 的规则块，取**命中 `.cm-content`**
  的规则块（允许的选择器恰好两种，见 C3；选择器判定按「最右复合选择器含 `.cm-content` 类」，不是字面等值——
  见 C3 的「空转」教训），逐条声明判：
  - `max-width` 必须存在，规范化空白后**逐字等于** `var(--editor-measure)`；出现
    `\d+(px|em|rem|%|vw|vh|pt|ch)` 字面量 → `MEASURE-HARDCODED` 红；出现
    `var(--editor-measure, …)` 回退 → `MEASURE-FALLBACK` 红；`!important` → `MEASURE-IMPORTANT` 红。
  - 这样 `560px`、`600px`、`40em`、`2.5rem`、`var(--editor-measure, 40em)` 全部命中红。
- **轨 B（解析值＋敏感度；Chief 条件②「怎么读 token 解析值」）**：
  1. 读 token 自身的解析值：`getComputedStyle(document.documentElement).getPropertyValue('--editor-measure')`
     → 期望字符串 `40em`（**不许**在断言里写 `40`）；
  2. 读字号：`getComputedStyle(cmContent).fontSize` → 例 `16px`（**不许**在断言里写 `16` 或 `640`）；
  3. 断 `parseFloat(computed.maxWidth) === parseFloat(fontSize) * parseFloat(tokenValue)`（容差 0.5px）；
  4. **敏感度**（这才是真判据）：`document.documentElement.style.setProperty('--editor-measure', '30em')`
     → 重读 computed `maxWidth`，必须变成 `30 × fontSize`；撤掉内联覆写后必须复原成 `40 × fontSize`。
     任一次读数不随 token 变＝值不是从 token 来的＝红。
  5. 字号三档各跑一遍 3–4：**期望值一律按实测 `.cm-content` computed font-size × token 倍数算**，
     不假设设置面板的数字会改正文。事实面（D-023／Chief #W22 第四件）：设置写的是 `.app` 的
     `--editor-font-size`（`App.tsx:3723`），只有 `styles.css` 的 `.cm-editor` 消费它；正文 `.cm-content`
     被 `theme.ts:127` 固定 `var(--md-font-size)`（16px）。设置档位与正文读数的实测对照见 C7 的取证段。

**红绿：** 轨 A 由 `tests/unit/m1-229-editor-measure.test.ts` 判（读 HEAD，消费笔 `2314533d` 落库后已常驻绿）；轨 B 由 e2e 判（C7）。
**假绿点：** 单点等值（上表三种错法，默认字号下都是 640px）；只跑默认字号；只断轨 A 不断敏感度（把 `max-width` 写到内联
`style` 属性或用 `calc(40em)` 形式的间接字面值，轨 A 会漏，轨 B 仍抓）；轨 B 若从 localStorage 读字号而没真设，
读到的档位与预期不符会假红。
**假红点：** 无文档时 `.cm-content` 不在场（e2e 须先开文档）；容器缺字体导致 `fontSize` 拿不到（e2e 先
`eval "$(bash tests/e2e/setup-container.sh)"`）。

### C3 `MEASURE-DECL-ALLOWLIST`（只动宽度与居中；选择器只准两种）

**断言什么（属性面）：** 命中 `.cm-content` 的规则块，声明名集合 ⊆ `{max-width, margin, margin-inline}`。
越界属性（`font-*`、`padding*`、`line-height`、`display`、`position`、`inset`、`overflow*`、`height`、
`min-height`、`color`、`background*`、`border*`、`text-*`、`letter-spacing`、`gap`、`content-visibility`，
以及 `flex`／`width`／`min-width`）出现即红，码 `MEASURE-DECL-FORBIDDEN:<名>`。
另断该块必须含居中声明：`margin-inline: auto` 或 `margin: … auto`（否则 `MEASURE-NO-CENTER`）。

**断言什么（选择器面，D-022）：** 命中 `.cm-content` 的规则，选择器**恰好**允许两种——
`.cm-content` 与 `.editor .cm-editor .cm-content`。其余一律红：通配（`* .cm-content`）、`>` 组合
（`.editor > .cm-editor > .cm-content`）、属性（`.cm-content[data-x]`）、伪类（`.cm-content:hover`）、
第二个前端节（`.cm-editor .cm-content`／`.app .editor .cm-editor .cm-content`）、元素限定（`div.cm-content`），
码 `MEASURE-SELECTOR-NOT-ALLOWED:<选择器>`。measure 块必须**恰好一处**（`MEASURE-BLOCK-COUNT:<n>`），
藏在 `@media`／`@supports` 里报 `MEASURE-IN-AT-RULE:<选择器>` 且不计入块数。

**为什么允许三节选择器：** CM6 baseTheme 自带 `.ͼ .cm-content { margin: 0 }`（`@codemirror/view` 6.x，
特异性 0,2,0，机核 `node_modules/@codemirror/view/dist/index.js:6899`）；裸类 0,1,0 会让 `margin-inline: auto`
判负、只剩收窄不居中。`.editor .cm-editor .cm-content` 是 0,3,0，压得住。Chief 2026-11-28 #W22 裁定准用
（D-022）。

**怎么判：** `tests/unit/m1-229-editor-measure.test.ts` 的 `scanMeasure(css)`——整文件一次性判完
「哪些规则算 measure 块／选择器准不准／属性准不准／块数／有没有被 at-rule 包」。真树门读 HEAD。

**空转教训（必须留在这，别再犯）：** 前一版写成 `rules.filter((rule) => rule.selector === '.cm-content')`，
对 Host 落库的 `.editor .cm-editor .cm-content` 命中 **0** 条 →「块必须唯一」的断言对着空数组发火：
门看着像在等落码，实际根本没检查那条规则（Chief #W22 点名）。现判法按**最右复合选择器含 `.cm-content` 类**
判定（`targetsContent()`），前缀／伪类／后代写法都逃不掉；并配 7 条合成样本正控，其中两条是 Chief 点名的：
往宿主那条规则里多写 `width: 640px` 必须报 `MEASURE-DECL-FORBIDDEN:width`；只写 `flex: 1` 的必须红。
**正控跑不出红码＝检查器空转＝红**（正控本身就是门的一部分）。

**裁定记录：** Chief 2026-11-28 #W22「属性白名单不放宽」，收回我原先按「宽度＋居中＋收缩」写的
`flex`／`width`／`min-width`——`ALLOWED_DECLS` 现为 `{max-width, margin, margin-inline}`。

### C4 `MEASURE-ONE-LINE-REVERT`（一行可回退）

**断言什么：** 全仓 `var(--editor-measure)` 的**消费点恰好 1 处**，且那处是一条独立声明（不是简写的一部分、
不带 `!important`、无回退值、不嵌在 `@supports`／`@media` 里）；`var(--editor-measure` 的总出现次数
＝ 1（消费）＋ 0（定义不是 `var()` 形式）。
**怎么判：** `rg -n "var\(--editor-measure" apps packages themes` → 期望恰好 1 行，落在
`apps/desktop/src/renderer/src/styles.css`；门文件同时校验该行所在规则块＝`.cm-content`。
**红绿：** ＞1 处即红（两处消费＝「一行回退」不成立）；0 处即红（还没落或已回退）。
**假绿点：** 用 `--editor-measure` 拼进 `calc()` 或简写里也算消费，但删一行删不干净 → 独立声明这条要一起断。
**回退演练（验收时做一次，不入常驻门）：** 删掉那一行 → `.cm-content` 的 computed `maxWidth` 回到
`none`、正文铺满、无横向滚动条；恢复后 C2 轨 B 全绿。这就是票面「可一行回退」的证据形态。

### C5 `SCROLL-STRUCTURE-FROZEN`（滚动结构 diff 为零）

**断言什么：** 滚动结构是**常量**，两处都钉：
① `styles.css` 里 `.cm-editor .cm-scroller` 规则体的属性名集合**仍恰好是** `{font-family}`，且该文件里
`.cm-scroller` 只有这一条规则（没有第二处覆盖块）；
② 装配层 `apps/desktop/src/renderer/src/editor/MarkdownEditor.tsx` 的 CM6 主题条目仍逐字是
`'.cm-scroller': { overflow: 'auto' }`（**这一处才是滚动结构本体**——`overflow` 改一个字就是动了硬约束）；
③ `.cm-content` 规则块全文件**唯一**（重复覆盖块＝红）。
**怎么判：** `tests/unit/m1-229-editor-measure.test.ts`（读 HEAD，常驻绿）。手工：
`rg -n -A6 "\.cm-editor \.cm-scroller \{" apps/desktop/src/renderer/src/styles.css` ＋
`rg -n -A2 "'\.cm-scroller'" apps/desktop/src/renderer/src/editor/MarkdownEditor.tsx`。
**为什么用「结构常量」而不是「sha 不变」：** sha 钉会把后续合法改动全拦（1.0.1 钉的是冻结产物，
不是活源码）。滚动结构不变的可判形态就是「这两处的常量不变」，它可读、可解释、改动必现。
**假绿点：** ① `editor-core/src/theme.ts:108` 还有一个 `.cm-scroller` 条目（打字机模式 padding，M1-95 的地盘），
但它挂类门 `.md-typewriter`、不是常态滚动结构——本判据**不**钉它，否则会把 M1-95 的合法改动判红；
② 只看 styles.css 会漏掉 `MarkdownEditor.tsx` 那半（真实先例：滚动结构本体就在那里）。

### C6 `PROTECTED-DIFF-WHITELIST`（装饰管线／行号槽 diff 为零）

**取证形态＝提交级 diff 面白名单**（一次性，证据记票尾），不是 sha 钉：

```bash
BASE=d9bf0fb     # 或本票开工基线
git diff --name-only $BASE..<land> | sort
# 期望 ⊆ ：
#   themes/src/tokens.ts
#   themes/light.css
#   themes/dark.css
#   themes/README.md
#   apps/desktop/src/renderer/src/styles.css
#   docs/parity/m1-229-editor-measure-criteria.md
#   tests/unit/m1-229-editor-measure.test.ts
git diff --name-only $BASE..<land> -- packages/editor-core | wc -l    # 必须 0
```

任意白名单外文件即红（命中即红，不讨论例外——要例外先改票）。装饰管线（`.cm-content` 的 decoration／
widget 装配）在 `packages/editor-core/**`，零文件即「diff 为零」。
**行号槽（常驻静态门）：** 产品**本来没有行号槽**（全仓 `gutter`／`lineNumbers` 只出现在样式与注释里），
所以判据是「不得引入」：`MarkdownEditor.tsx` 装配列不含 `lineNumbers(`／`gutters(`／`gutter(`；e2e 侧
DOM 无 `.cm-gutters`（C7 顺带断，或 e2e 单独一条）。
**假绿点：** 只看 `git diff --stat` 的「插入/删除行数」——行数相等也可能是换了内容；必须看 name-only 面。

### C7 `E2E-RESOLVED-VALUE`（e2e 腿：这版要断，断解析值）

**要断什么（回答 Chief 问题 5）：** 断，但断的是**相对量**，不是像素常量：

| # | 断言 | 判法 |
|---|---|---|
| 7.1 | `maxWidth` ＝ token 解析值 × **`.cm-content` 实测 computed fontSize** | 轨 B 步骤 3，字号三档各一次，容差 0.5px。**不许拿设置里的数字当 fontSize**（见下方取证段：设 20px 时正文仍是 16px）。**订正 2026-11-28（QA，#W71 决定四；截止 `1838e8d1`）：该括注已作废**——设置值现经 `documentElement` 内联同写 `--editor-font-size` 与 `--md-font-size`（`App.tsx:817-828`），正文与版心跟随（设 20px ⇒ 正文 20px／版心 800px）；「不许拿设置里的数字当 fontSize」这条**不变**，理由改为「期望值必须当场实测，不读设置值、不写死 16／640」——订正依据＝M1-231 `1838e8d1` 与判据腿 `4f2d7ff6` |
| 7.2 | 随 token 变（敏感度） | 覆写 `--editor-measure: 30em` → 变 30×字号；撤销 → 复原 40×字号 |
| 7.3 | 居中（两档窗宽等宽） | viewport 1440 与 1920 下 `.cm-content` 的 `rect.width` 差 ≤0.5px；相对 `.cm-scroller` 客户区左右余量差 ≤1px |
| 7.4 | 窄窗不溢出 | 544px 窗下 `.cm-scroller.scrollWidth ≤ clientWidth + 1` |
| 7.5 | 无行号槽 | DOM 无 `.cm-gutters`（C6 的 e2e 面） |

**会不会因窗口宽度/缩放假绿假红：** 7.1／7.2 与窗口宽度无关（em 只吃 fontSize），所以不会被窗口假绿；
7.3 才是宽度相关，它断的是「居中稳定」而不是绝对值。DPR 不影响 CSS px（e2e 配置 dsf=1），真机 125%/150%
缩放下 CSS px 读数不变，所以不必按 DPR 分支。
**假绿点：** 只断 7.1 不该断 7.2（写死 `40em` 字面也能过 7.1，两档字号都过；只有 7.2 区分）；
7.3 若只在单一窗口断「宽度 600」则等于没断居中。
**假红点（2026-11-28 实测踩过，写清别重犯）：** 字号里有两套值——设置写进 `.app` 的
`--editor-font-size`（只被 `styles.css` 的 `.cm-editor` 消费）与正文 `.cm-content` 自己的
`var(--md-font-size)`（`theme.ts:127`）。`settings.spec.ts:40` 读的是 `.cm-editor`，所以「设 20px → 读回 20px」
在那里是真的，**但它证不到正文**。若 C7 也拿 `.cm-editor` 的字号算期望值，会得到 20×40＝800px，而 `.cm-content`
实收 640px（16×40）——一条假红。**断言里的 fontSize 只能读 `.cm-content`**，倍数从读到的值算，不写 `16`/`640`。

> **订正（2026-11-28，QA，#W72 ①／承接 #W71 决定四）：上面这段的机制描述作废，旧文原样保留作留痕。**
> 截止 `1838e8d1`（M1-231）设置值不再写 `.app`——改为经 `documentElement` 内联**同写**
> `--editor-font-size` 与 `--md-font-size`（`App.tsx:817-828`，两套写入点合并到根这一处），正文
> `.cm-content` 跟着变（设 20px ⇒ 正文 20px／版心 800px）。所以「设置写 `.app`、正文恒读主题变量」
> 这条机制已不成立，由此推出的「『写 `.app` 会踩 m1-229 覆写』」也一并作废——那个覆写腿量的是
> `:root` 内联变量，与设置写入点同域、不再互踩。
> **仍然成立的部分**：C7 的 7.1 三档（16／20／24）仍由 `setToken` 在 `:root` 上覆写造值（装置造值，
> 不经设置面板，也不经 clamp），断言仍**只能读 `.cm-content`**、倍数从读到的值算——「`settings.spec.ts:40`
> 只读 `.cm-editor` 证不到正文」这条判断在 `1838e8d1` 之后依然对（只是原因从「值到不了正文」变成
> 「读数取错层」）。订正依据＝M1-231 落库 `1838e8d1` ＋ e2e 腿 `4f2d7ff6`
> （`m1-231-settings-font-size.spec.ts` 四条＋`m1-229-editor-measure.spec.ts` 五条全绿）。

### 字号设置取证段（Chief #W22 第四件，2026-11-28，headless preview 实测）

装置：`pnpm exec playwright test -c tests/playwright.config.ts`（`vite.preview.config.mts` 起的浏览器腿，无 DISPLAY），
临时探针 spec 跑完即删、未入库；HEAD `2314533d`，`EXIT=0`，1 条 1 passed／5.2s。

| 状态 | `.app` 的 `--editor-font-size` | `:root` 的 `--md-font-size` | `.cm-editor` font-size | `.cm-content` font-size | computed `max-width` | 正文段落行盒高／文字盒高 |
|---|---|---|---|---|---|---|
| 默认态 | `15px` | `16px` | `15px` | **`16px`** | `640px` | 28.8px／19px |
| 设置「正文字号」＝20px | `20px` | `16px` | `20px` | **`16px`**（不变） | `640px`（不变） | 28.8px／19px（不变） |
| 附：覆写 `--md-font-size: 20px` | `20px` | `20px` | `20px` | **`20px`** | **`800px`**（＝20×40） | 36px／24px |

三条结论：
1. **设置的「正文字号」对正文无效**：它只把 `.cm-editor` 从 15px 抬到 20px，正文与 measure 一字不动
   （`line-height` 与文字盒高逐位相同）。默认态两者还差 1px（编辑器 15／正文 16），说明设置值本就不是正文口径。
2. **em 基确实是 `.cm-content` 自身 font-size**（D-023）：覆写 `--md-font-size` 16→20，`max-width` 640→800，
   精确 ×40，且正文行盒高跟着变——Host 注释里那句「em 基＝`--md-font-size`」实测成立。
3. 所以 C7 三档期望值只能由**实测 `.cm-content` computed fontSize × 40** 得出；当前树上无论设置设成几，
   正文都是 16px ⇒ 期望恒 640px，三档之间没有差别（这本身就是「设置无效」的表现，已报 Chief，不进 1.1）。

> **订正（2026-11-28，QA，#W71 决定四）：本节三条结论已作废，旧文原样保留作留痕。**
> 截至 `1838e8d1`（M1-231 产品面，10 files +405/−101）设置值经 `documentElement` 内联**同写**
> `--editor-font-size` 与 `--md-font-size`（`App.tsx:817-828`，两套写入点合并到根这一处），正文
> `.cm-content` 的 font-size 与版心 `max-width` 一起跟随：设 20px ⇒ 正文 20px／版心 800px。
> 订正依据＝M1-231 与 `4f2d7ff6` 的 e2e 腿——`m1-231-settings-font-size.spec.ts` 四条（默认 16px／640px、
> 改 20px ⇒ 20px／800px、reload 保持 20px／800px、v2 旧文件迁移回 16px／640px）＋
> `m1-229-editor-measure.spec.ts` 五条（7.1–7.5，判据档字面零改）全绿。
> **仍成立的只有这一条**：C7 的 7.1 期望值必须由**当场实测**的 `.cm-content` computed fontSize × token 解析值
> 得出，不读设置值、不写死 `16`／`640`——理由从「设置值到不了正文」换成「设置值能到正文，但读数仍须当场取」。
> 上面表格与本节结论是 `1838e8d1` 之前的旧装置（设 20px 时 `.cm-content` 仍是 16px），不要当现状引用；
> 同节「假红点」段（`:217-221`）里「设置写进 `.app` 的 `--editor-font-size`」也是旧机制描述，属同类过期——
> #W71 点名范围外未动，**已按 Chief #W72 ① 同批订正，见该段下的订正块**。

### C8 `WHITELIST-CLEARED`（M0-46 过渡白名单必须清）

**断言什么（条件门）：** 若 `styles.css` 里已出现 `var(--editor-measure)` 消费，则
`themes/src/tokens.test.ts` 的 `PENDING_CONSUMPTION` 必须为空集；未消费则白名单必须仍挂着
（提前摘会让孤儿门直接红）。
**为什么需要这条：** 挂着白名单时，既有孤儿门（「每个 token 至少在消费域被引用」）对
`--editor-measure` **永远绿**——消费行落了但白名单忘摘，孤儿门不会报，等于钉失效。这条交叉检查补的正是
「孤儿门看不见」的那一格。
**怎么判：** `tests/unit/m1-229-editor-measure.test.ts` → `M1-229 C8 …`（读 HEAD，绿灯门，不是绊线）。
**红绿：** Host 消费笔落库而 Widgets 未摘白名单 → **当场红**，消息点名两票；1.1 收尾时仍红即阻断收尾。
**生命周期：** 白名单摘除（`PENDING_CONSUMPTION = new Set()` 或删该常量）后本门自动恒绿，可保留作回归
（防止有人再加一条无票号白名单）。

## 假绿点清单（这一版风险在哪）

1. **单点 computed 等值**（旧判法）：默认字号下 640px 一档分不出「token」和「写死」（三种错法同读数）。→ C2 轨 B＋C7 7.2。
2. **静态 grep 单轨**：`max-width: 40em` 字面能被 grep 抓到，但内联 `style="max-width:40em"`、
   `calc(40em)`、别处覆盖块都抓不到。→ 轨 A＋轨 B 双轨。
3. **白名单残留**：孤儿门对白名单条目免疫，忘了摘就是永久假绿。→ C8。
4. **`.cm-scroller` 结构被「顺手」改**：改了不报错，但滚动结构是硬约束。→ C5 属性集门＋「全仓只有一处」。
5. **窄窗横向滚动条**：只看 e2e 主干窗宽（1440）会让「不收缩」假绿。→ C7 7.4。
6. **e2e 跑的是旧 bundle**：`pnpm e2e` 走 Vite dev server 的浏览器模式，改的是源码即生效；但若拿
   `pnpm build:preview` 产物验，须核产物构建 hash（跑批身份核验）。

## 落码前／后分界

- **落码前就能加（已加）：** C1、C2 轨 A、C3、C4、C5、C6 行号槽静态面、C8。
  C2 轨 A 与 C3/C4 对「真树」的断言读 **HEAD**；消费笔 `2314533d` 落库前它们以 `it.fails` 绊线形态在库，
  落库后先看到「expected to fail, but passed」（`Error: Expect test to fail`，`EXIT=1`）再删壳、断言一字不改
  （`.fails` 清零纪律；本次两壳已删，读数 22 passed／0 expected fail／EXIT=0）。
- **必须等码落地：** C2 轨 B（要真实渲染的 computed 值）、C7 全条（e2e）、C4 的回退演练、C6 的提交级 diff 面。
  其中 C7 的三档期望值一律按 `.cm-content` 实测 computed fontSize × 40 算（取证段已有三行读数）。
- **归谁写：** 本文件与 `tests/unit/m1-229-editor-measure.test.ts` 由 QA 落；e2e 用例由 QA 落
  `tests/e2e/`（QA 写区），与 Host 的 styles.css 消费笔对齐后加。

## 维护

- 判据改动＝改本文件＋门文件同批提交，commit message 前缀 `M1-229`、尾标 `[by: QA]`。
- 票面引用行（由 Architect/Chief 落，我不写票面）：
  > 判据（QA，2026-11-28，落码前定）：`docs/parity/m1-229-editor-measure-criteria.md`（C1–C8，机器门 `tests/unit/m1-229-editor-measure.test.ts`）
