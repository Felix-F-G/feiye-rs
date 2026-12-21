# M1-154 判据：门禁 e2e 跑产物（被测物＝build 产物，QA 定稿 v1.1，2026-11-22）

**票**：`docs/tickets/m1-154-gate-e2e-run-build-artifacts.md`（QA 腿 `tests/**`／Host 腿 `.github/workflows/**`＋`scripts/**`）
**判官**：QA。本文是产物腿的**判定口径单源**；改本文须 QA 落笔。
**Chief 红线原话**（本群 2026-11-22）：「最容易做成『又跑一套 dev』：判据必须钉死被测物是 build 产物（`out/` 与 asar 内那份），不能拿 dev server 冒充；验收要能证明『被加载的代码来自产物』，不是『跑通了』。」

## §0 三层与判定归属

| 层 | 判什么 | 谁跑 | 备注 |
|---|---|---|---|
| L1 | 身份判定纯函数（manifest 解析、sha 比对、dev 特征检测、计数一致性）＋单测 | QA | 先红后绿，含注入自证 |
| L2 | **容器内产物腿**：静态服务 `out/renderer` → 身份门 → 全量 e2e | QA 跑、Host 提供 build 与服务件 | **主判** |
| L3 | CI job 跑产物腿（`.github/workflows`）＋ asar 直服务加强腿 | Host／CI；加强腿挂 M1-153 后 | CI 无真机面 |

L2 绿不代替 L3；L3 绿也不代替 L2（CI 与本机产物可能不同源，两边都报身份行）。

## §1 被测物定义（写死，不许改名换物）

- **被测物目录**：`apps/desktop/out/renderer`（`electron-vite build` 的 renderer 产物；与 asar 内那份同字节，asar 直服务作加强腿另记）。
- **被服务集合**：`index.html` ＋ `assets/**/*.{js,css}` **全量**。当前树读数示例：assets 共 469 文件、其中 `.js|.css` **410**（全量口径与 Runner `buildIdentity` 的走查范围一致，字体／图片不在逐哈希主判内，但要能在清单里出现——见 §2-④）。**410 是现树快照，不是硬编码值**；判据用「磁盘计数＝校验计数」比，不比常数。
- **加载方式**：同源 HTTP 静态服务（node http 或现成件），**禁 `file://`**（opaque origin 会让保存链证据失真）。
- **禁 dev transform**：产物腿 server 的链路里不许出现 vite dev／`vite --config`（无 `preview`、无 dev server 命令行特征）。

## §2 身份门（valid 四条同口径，跑前一次、整轮绑定）

跑批开始前由 globalSetup（或等价入口）完成冻结，四条齐全才允许跑：

1. **冻结**：对 `out/renderer/index.html` 与 `assets/**/*.{js,css}` 全量算 sha256，写冻结清单（内存或 `build.index-frozen` 文件），并记 `HEAD`、`out/renderer` mtime。
2. **served index 一致**：对**页面实际加载的 URL**（`http://127.0.0.1:<port>/`）发 HTTP GET，响应体 sha256 与冻结值逐位一致。**不许读磁盘冒充 HTTP**——这是「被加载的代码来自产物」的核心那条。
3. **全量 asset 逐哈希**：对每个冻结的 asset 发 HTTP GET，sha256 与冻结值一致；`校验数 == 磁盘计数` 且 `>0`；请求并发自定，但**必须全量**，抽样不算过。
4. **服务身份**：端口 LISTEN 实据 ＋ 监听进程命令行（须是静态服务件，非 vite dev）＋ 服务目录＝`out/renderer`；`reuseExistingServer` 关闭（或复用即跑身份断言，M1-32 同型）。

机读行契约（一行 JSON 便于归档与 CI 留痕）：

```
ARTIFACT_IDENTITY {"url":"http://127.0.0.1:4183/","port":4183,"head":"<hash>",
 "servedIndexSha256":"<64hex>","diskIndexSha256":"<64hex>",
 "assetsExpected":410,"assetsVerified":410,"assetMismatches":0,
 "serverCmdline":"<原样>","serverCwd":"<abs out/renderer>","devMarkers":0}
ARTIFACT_GATE=OK | FAIL
```

## §3 反向 dev 断言（三条，任一命中即整轮红）

只用「产物里不该有的东西」判，不靠人眼：

1. `GET /@vite/client` 必须 **404**（dev server 会 200 且返回 JS）。
2. served `index.html` **不含** `@vite/client`；且含至少一条 `<script ... src="./assets/<name>-<hash8>.js">` 形态的产物引用。
3. 入口 JS 响应体**不含** dev 注入特征：`import.meta.hot`／`createHotContext`／`hot.accept` 三者计数**都为 0**（任一 >0 即红，`devMarkers`＝三者之和）。

   **`__vite__mapDeps` 不是 dev 标记，不许拿它判红**（QA 2026-11-22 机读实证，订正本文 v1 的「`__vite__` 计数为 0」）：入口 `apps/desktop/out/renderer/assets/index-DBoqVubL.js`（3,063,635 B）实测 `__vite__mapDeps`=12、`__vite__`=12、`import.meta.hot`=0、`createHotContext`=0、`hot.accept`=0。`__vite__mapDeps` 是 Vite **构建期**生成的动态 import 预载助手（`const __vite__mapDeps=(i,m=__vite__mapDeps,…)`），合规 build 产物**必然有**；按旧写法判，每个合规产物都会被判红。它只作**正向构建签名**当诊断行打（`ARTIFACT_BUILD_SIGNATURE {"viteMapDeps":12}`），不入判红面、不进 `devMarkers`。

## §4 判红、装置红、用例登记

**判红（EXIT=1，产品／装置面都算整轮红，不许降级成报告附件）**

- 任一条 asset sha 不符、`assetsVerified ≠ assetsExpected`、`assetsExpected=0`。
- served index sha ≠ disk sha ≠ 冻结值（任一处不等）。
- 反向 dev 断言任一条命中。
- 收集数 0（M1-33 口径：0 条即红，不许用 EXIT=0 冒充）。
- `ARTIFACT_IDENTITY` 行缺字段或 `ARTIFACT_GATE` 行缺失。

**装置红／invalid（不作绿，也不算产品红）**

- `out/renderer` 不存在或 index 缺失（没 build，先 build）。
- 端口被占且未清场；server 起不来。
- 冻结发生在 build 之前（清单与产物不同源）。

**dev-only 用例**：确属 dev-only 的用例在 `tests/e2e/README.md` 登记（票号或「产物腿不适用＋原因」），不许静默 skip；`0 skipped` 仍是硬条件，条件式 `test.skip(cond, …)` 条件为假不计入。

## §5 能红自证（QA 交读数时必须带，逐条 EXIT≠0）

1. **dev 冒充**：把产物腿 server 换成 dev server（或让 webServer 走 `vite --config …`）→ 反向断言与身份门必须红（至少 `/@vite/client` 命中）。
2. **删一件**：从 `out/renderer/assets` 删一个 `.js` → 全量比对红（`assetsVerified < assetsExpected`）。
3. **改 index 一字节**：改 served 的 `index.html`（临时副本）→ served sha 与冻结值不等，红。
4. **采样冒充全量**（可选）：把全量循环改成 `slice(0,5)` → `assetsVerified < assetsExpected`，红。

注入只在 `/tmp` 或临时副本，跑完即删，不入库。

## §6 跑批口径（沿用现行跑批纪律，只加产物腿差异项）

- **端口**：产物腿用独立端口 `4183`（`E2E_ARTIFACT_PORT`，dev 腿仍 4173）；同一时刻单跑道，仍持 `tests/e2e/lock.sh`（`setup-container.sh` 互删问题不因产物腿消失）。
- **持锁**：`acquire`／`pidset`／`release` 三段 EXIT 全部落文件；holder 名带自己 pid。
- **输出**：落日志文件、不接管道、EXIT 单独取；报数带「文件数／用例数」＋`ARTIFACT_IDENTITY` 行。
- **跑前跑后**：4183／4173 验空（`/proc/net/tcp` 口径）；杀进程连子进程。
- **HEAD 漂移**：冻结清单在跑前写；窗内因文档提交漂移但四条齐（index sha／asset 全量／dist 未变／served sha）→ 判 valid（Lead 2026-11-21 UTC 令），不用请裁定。
- 产物腿**必须 build 先行**：`out/renderer` 与冻结清单同源；build 与跑批之间不得改产品源码（改了要重建重冻结）。

## §7 用例在产物腿的适配（已逆查的事实，写清防误判）

- **测试桥在产物里也在**：`isE2E()` 读的是运行时 `?e2e=1`（`apps/desktop/src/renderer/src/testing/test-bridge.ts:271`），不是 `import.meta.env.DEV`；产物 bundle 未 DCE 掉桥。所以产物腿**能跑现有全量用例**（`?e2e=1` 开桥），**不需要第二个 build 变体**。
- **不变量不许被产物腿放宽**：M1-152 §4 第 5 条（不带 `?e2e=1` 时 `window.__mdstudioTest === undefined`）在产物腿同样是硬断言——产物腿开桥跑用例，但 L2-8 那格自己会开一个不带参数的页面验空。
- **dev/prod 分支差异**：`services/index.ts` 的 `import.meta.env.DEV` 分支在产物里走 prod 腿（导出入口、shiki wasm、worker 腿）。这正是本票要覆盖的面；若某用例在 prod 腿语义不同，登记并写明原因，不许改断言凑绿（M1-64 教训）。
- 产物腿不重复跑「dev 腿专用」的 HMR／优化器断言（若有），登记在 README。

## §8 Host 腿（CI）要求与遗留

- CI 新立或改造 job：`pnpm build` → 静态服务 `out/renderer` → 产物腿 e2e → 报数带 `ARTIFACT_IDENTITY` 与收集数；**不许**在该 job 里跑 `pnpm e2e`（那是 dev 腿）。
- CI 面没有真机；asar 直服务加强腿挂 M1-153 产出后另立，不 block 本票。
- **遗留**：dev 腿（`pnpm e2e`）去留由 Chief 后令定；本票只保证 dev 腿行为不回退。

## §9 落库实读（QA 腿，2026-11-22）

判据落成可执行件，三件：`tests/artifact/identity.ts`（判据＋11 条判红字段，单测 24 例／每条判红字段单独注入）、
`tests/artifact/verify.ts`（抓取，能红自证 2 例）、`tests/playwright.artifact.config.ts`＋`tests/e2e/artifact-global-setup.ts`
（端口 4183、独立 `outputDir`、与 dev 腿同锁单跑道、`reuseExistingServer: false`）。单测合计 2 files／26 passed、`EXIT=0`；`pnpm typecheck` `EXIT=0`。

**§8 Host 腿已落地**：`scripts/serve-renderer.mjs`（`3eb6bc0`，16 例单测）——静态服务 `out/renderer`、`/__artifact-server` 自报 root＋pid、越界路径 404、`/@vite/client` 404。§2-④ 的「服务目录＝out/renderer」由该端点给出机读证据。

### §9.1 排除清单（整文件排除，登记即真相）

| 文件 | 条数 | 排除原因 | dev 腿去处 |
|---|---|---|---|
| `m1-90-asset-url-docpath.spec.ts` | 4 | ①②③ 动态 import `/src/services/renderer-host.ts`（仅 dev server 有此 URL，产物腿必 `Failed to fetch dynamically imported module`）；④ 为 UI 占位用例，本可在产物上通过，随文件整体排除 | 同文件 4 条在 `pnpm e2e`（dev 腿）照跑 |

- 首跑（含该文件）实测：3 failed，红因原文 `page.evaluate: TypeError: Failed to fetch dynamically imported module: http://127.0.0.1:4183/src/services/renderer-host.ts`（①:58 ②:79 ③:93）；④:108 通过。
- 处置口径（Chief 2026-11-22）：用显式 `testIgnore` 排该文件，**不许 `test.skip` 壳、不许改产品码或改用例、不许为一条占位用例拆文件**；判据写排除清单＋算术对账。
- 算术（HEAD `b9bd106` 那棵树）：dev 腿 80 spec／334 条；产物腿 `--list` 实测 `Total: 330 tests in 79 files`，330＝334−4。
- **基线随 spec 增删走，不做等值门**：同日 QA 的 `tests/e2e/m1-157-appmenu.spec.ts` 进 `tests/e2e/**`（当时 3 条），Host 侧 `--list` 实测 `Total: 337 tests in 80 files`，减整文件排除 4 条＝**333**（330→333 即新增该 spec 的 3 条，不是谁漏跑）。本笔 QA `56a142c` 把该 spec 由 3 条增至 5 条（新增 app-region 计算样式、能红自证两条），下次产物腿实跑按「只报数」口径记录实测值，**不预填**。

### §9.2 全量读数（四次）

| 跑次 | 收集 | passed | failed | skipped | EXIT | 说明 |
|---|---|---|---|---|---|---|
| 第 1 跑（含 m1-90） | 334 | 331 | 3 | 0 | 1 | 红因即上表 dev-only 动态 import；判为用例与腿的边界，不是产品红 |
| 第 2 跑（加 `testIgnore`） | 330 | 330 | 0 | 0 | 0 | holder `QA-m154-art-3432364` |
| 第 3 跑（最终代码复跑） | 330 | 330 | 0 | 0 | 0 | holder `QA-m154-art-3440683`，2.8m |
| 第 4 跑（Host 腿·本地等价腿，含 m1-157 spec） | 333 | 333 | 0 | 0 | 0 | holder `Host-M1-154-artifact` pid `3482585`，2.7m，09:18:53→09:21:34Z；收集 333＝337−4 |

第 3 跑身份读数：`servedIndexSha256`＝`diskIndexSha256`＝`c8b9e85e…0dcc`；`assetsExpected`＝`assetsVerified`＝410、`assetMismatches=0`；
`serverCmdline` 含 `scripts/serve-renderer.mjs --port 4183 --root …/apps/desktop/out/renderer`、`serverCwd`＝仓库根；
`ARTIFACT_SERVER_ROOT matches=true`；`devMarkers=0`；`ARTIFACT_BUILD_SIGNATURE {"viteMapDeps":12}`；`ARTIFACT_GATE OK reasons=0`；
4183／4173 跑前跑后 `LISTEN=0`。起跑 HEAD `b9bd106`、跑后 HEAD `3b8c12b`（纯文档漂移，`out index sha` 未变）→ 按 §6「HEAD 漂移」判 valid。

第 4 跑（Host 腿，HEAD `940aade`）身份读数，QA 已逐条核对 Host 日志原文判 **通过**：
`servedIndexSha256`＝`diskIndexSha256`＝`9a8bcbe2…c4285`（与第 3 跑的 `c8b9e85e…0dcc` 不同属重构建，非异常）；
`assetsExpected`＝`assetsVerified`＝**410**、`assetMismatches=0`；`devMarkers=0`；`ARTIFACT_GATE OK reasons=0`；
`ARTIFACT_BUILD_SIGNATURE {"viteMapDeps":12}`；`serverCmdline` 含 `node scripts/serve-renderer.mjs --port 4183 --root …/apps/desktop/out/renderer`；
m1-90 整文件在 `--list`／run 两处各命中 0；锁 `ACQUIRED holder=Host-M1-154-artifact pid=3482585`→`RELEASED`，跑前跑后 4183／4173 `LISTEN=0`；
窗内 HEAD `940aade` 未漂（票面笔 `181d6fa` 在 09:22:04，晚于收锁 09:21:34）。判 **valid**；按 Chief 令「本地等价腿过关即两腿齐」翻 `ready-for-human`。

### §9.3 能红自证（判据自身的红绿对照）

- **伪造 dev 树对照组**：用真 `scripts/serve-renderer.mjs` 服务一棵含 `@vite/client`＋`import.meta.hot` 的树 → `reasons` **恰好 2 条**（`含 @vite/client`、`devMarkers=1`），其余四条全绿。
- **真实产物对照组**：`reasons=[]`，`assets>300` 全量验过。
- **判红字段单测**：11 条判红字段逐条单独注入各有一条红例，防「加字段不加断言」；服务身份走**正向**判据（`serverCmdline` 不含 `serve-renderer` 即红，而不是命中黑名单才红）。
- **`__vite__mapDeps` 口径订正**：判据初稿把它当 dev 注入特征，实测真实 build 产物必然含（入口 JS 12 次），照初稿会把每个合规产物判红。已改为**正向构建签名**（`ARTIFACT_BUILD_SIGNATURE`，只诊断不判红），dev 特征只留 `import.meta.hot`／`createHotContext`／`hot.accept` 三条。

## §10 `/src/` 静态门（写法门，Chief 2026-11-22 令）

**令原话**：「真正该红的是**写法**，换成一条静态门：`tests/e2e/**` 里只要出现 `/src/` 路径引用就红，因为产物腿没有 dev server 能服务它。……你要做的是**违规即红＋只给它一条白名单**，白名单要写死文件名、标注原因，新增要经我批；不要用『按目录忽略』或『按后缀忽略』这种宽口径。」

### §10.1 扫描面与匹配规则（写死，防宽口径）

- **扫描面**：`tests/e2e/**` 下 `.ts`／`.tsx`／`.js`／`.mjs` **全部**文件（含 helper 与非 spec）。
- **命中定义**（两条取并集）：
  1. **URL 形态引用**：`/src/` 的前一个字符不属于 `[A-Za-z0-9_.-]`（即路径起点：`'/src/…'`、反引号、`${x}/src/`、`( '/src/` 等）。
  2. **绝对 URL 形态**：`://<authority>/src/`（如 `http://127.0.0.1:4173/src/foo.ts`）。
- **正则（机读实现照此）**：`/(?<![\w.-])\/src\//`、`/:\/\/[^\/\s'"]+\/src\//`。
- **裸 `/src/` 子串匹配不算命中**。实测现树裸扫命中 16 文件 33 行，其中 31 行是仓库相对路径（`packages/widgets/src/render/…`、`themes/src/…`）与注释里的源码位置说明，这些在产物腿上无害；按裸串判会把 15 个良性文件判红，与 Chief 禁止的宽口径同型。按上面两条规则扫，现树恰好 **1 文件 2 行**（`m1-90-asset-url-docpath.spec.ts:8/18`），与 Chief 扫读一致。
- 注释里的同形态引用**同样计命中**（宁可严）：注释里的 dev-URL 通常是从真实 URL 抄来的；确属正当注释例外走白名单／Chief 批。

### §10.2 白名单（写死，新增需 Chief 批）

| 文件 | 原因 |
|---|---|
| `tests/e2e/m1-90-asset-url-docpath.spec.ts` | 该文件 3 条用例动态 import `/src/services/renderer-host.ts`，仅 dev server 有此 URL；产物腿已整文件 `testIgnore` 排除（§9.1）。属既有登记例外，不是本门要拦的新写法。 |

- 匹配按**文件名精确相等**，不写目录通配、不写后缀通配、不做前缀匹配。
- 白名单文件被删/改名时同步删条目；新增必须经 Chief 批并在本节记原因与原话。

### §10.3 判定

- 命中且不在白名单 → **红**：EXIT＝1，日志逐条输出 `<file>:<line>: <原文>` 与命中数。
- 无命中 → 绿：输出「扫描文件数／命中数／白名单豁免数」。
- 门与被测物无关（纯静态），跑在产物腿 job 的 e2e **之前**；本地入口调同一脚本，不依赖浏览器与端口。

### §10.4 能红自证（交读数必须带，四条）

1. **镜像树注入**：把 `tests/e2e` 拷到 `/tmp` 镜像，新增一个含 `page.goto('/src/services/x.ts')` 的文件 → 门红、指出该文件:行；删掉 → 绿。脚本须支持 `--root <dir>`，探针只落 `/tmp`、不往仓库写。
2. **白名单对口**：真实树对 m1-90 豁免后 0 红；把白名单那行删掉 → 同一文件立刻红（证明豁免来自白名单，不是漏判）。
3. **拷贝件必红**：把白名单文件拷成 `m1-90-asset-url-docpath-copy.spec.ts` 放镜像树 → 必须红（证明白名单不是按前缀/目录匹配）。
4. **反例必须绿**：镜像树新增文件写 `packages/widgets/src/render/x.ts` 这类仓库相对路径 → 必须绿（防把良性写法判红）。

### §10.5 收集数口径（只报数，不设等值门）

- **基线只作登记（330→333），不设等值断言**（Chief 原话：「spec 增删不该让 CI 变红，那是正常演进」）。330＝334−4 是 HEAD `b9bd106` 那棵树的算术；CI 侧现用 `BASELINE=333`（新增 QA m1-157 spec 3 条），实现见 §9.1。
- 收集数 ≠基线时：日志写明「差几个、差在哪」（新增/删除的 spec 文件名），只报数不判红。Host 侧报数演练读数：`LIST_TESTS=333 LIST_FILES=80 RUN=330 BASELINE=333 DIFF=-3`（RUN 用 QA 第 3 跑真实日志回放，DIFF 只报数）。
- 判红只落在：本门命中、身份四条（§2）、`0 skipped`、收集数 0。

### §10.6 实现归属（待与 Host 一句对齐，只一处）

脚本位置二选一、**只一处**：`scripts/check-e2e-src-paths.mjs`（Host 写区，与 `serve-renderer.mjs` 同批）或 `tests/artifact/` 内（QA 写区）。CI job 与本地入口调同一脚本；**本节是判据单源**，脚本实现不得放宽 §10.1–§10.4。
