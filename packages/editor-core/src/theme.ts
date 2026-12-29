/**
 * 编辑器主题扩展（M0-10）。
 *
 * 三条硬约束（票 M0-10）：
 * 1. 样式值只引用 `--md-*` token，一律裸引用、不写 `var(--md-x, 兜底)`（ADR-0005 决定；
 *    存量兜底按 Lead 2026-11-14 群内裁定的「零 fallback 漂移」口径清零，M0-45）。
 * 2. 不判断系统主题，也不生成 `[data-theme]` 规则：暗色由根节点 class 切换 token 值
 *    （token 单源在 `themes`，ADR-0005），本文件不出现 `prefers-color-scheme` / `matchMedia`。
 * 3. 表格是 block widget，样式单点在 `themes/widgets.css`（M0-15 冻结 class 契约）；
 *    这里只负责正文排版与编辑器自身的选区/光标，不重复实现 widget 内部样式。
 *
 * 主题实例是模块级单例：`EditorView.theme()` 每次调用都会生成新的 class 与 style module，
 * 多标签页各自调用会让样式表线性膨胀；单例只挂一次，切换 Compartment 复用它。
 */
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

/** 正文/等宽字体栈走 token：值在 themes 单源，这里只留裸引用（ADR-0005，不写兜底）。 */
const SANS_VAR = 'var(--md-font-family)'
const MONO_VAR = 'var(--md-mono-font-family)'

/**
 * 代码高亮（M0-25）：12 组类 → `--md-syn-*` token。
 * 与 `themes/src/tokens.ts` 的 token 名、导出期高亮的 scope 组一一对应，
 * 编辑期与导出侧同色（token 单源在 themes，这里不写主题判断，也不写兜底值）。
 */
const SYNTAX_CLASSES: readonly {
  readonly name: string
  readonly token: string
  readonly italic?: boolean
}[] = [
  { name: 'keyword', token: '--md-syn-keyword' },
  { name: 'string', token: '--md-syn-string' },
  { name: 'comment', token: '--md-syn-comment', italic: true },
  { name: 'number', token: '--md-syn-number' },
  { name: 'constant', token: '--md-syn-constant' },
  { name: 'function', token: '--md-syn-function' },
  { name: 'type', token: '--md-syn-type' },
  { name: 'variable', token: '--md-syn-variable' },
  { name: 'operator', token: '--md-syn-operator' },
  { name: 'punctuation', token: '--md-syn-punctuation' },
  { name: 'tag', token: '--md-syn-tag' },
  { name: 'attribute', token: '--md-syn-attribute' },
]

function syntaxRules(): Rules {
  const rules: Rules = {}
  for (const entry of SYNTAX_CLASSES) {
    rules[`.cm-md-syn-${entry.name}`] = {
      color: `var(${entry.token})`,
      ...(entry.italic ? { fontStyle: 'italic' } : {}),
    }
  }
  return rules
}


type Rules = Record<string, Record<string, string>>

function headingRules(): Rules {
  const rules: Rules = {}
  for (let level = 1; level <= 6; level += 1) {
    rules[`.cm-line.cm-md-h${level}`] = {
      fontSize: `var(--md-h${level}-size)`,
      fontWeight: 'var(--md-heading-weight)',
      lineHeight: 'var(--md-heading-line-height)',
      paddingBlock: 'var(--md-heading-space-before) var(--md-heading-space-after)',
    }
  }
  return rules
}

/** 列表缩进按嵌套层级出一组类；8 层以上按 8 层算（深列表的缩进不再增长，避免把行挤出视口）。 */
function listRules(): Rules {
  const rules: Rules = {}
  for (let level = 1; level <= 8; level += 1) {
    rules[`.cm-line.cm-md-li--${level}`] = {
      paddingInlineStart: `calc(var(--md-list-indent) * ${level})`,
    }
  }
  return rules
}

/**
 * 多层引用（M0-18）：2 层起按层累加缩进；多层只画最外层一条竖线，是票面记的已知降级。
 */
function quoteLevelRules(): Rules {
  const rules: Rules = {}
  for (let level = 2; level <= 8; level += 1) {
    rules[`.cm-line.cm-md-quote--${level}`] = {
      // 1.4.0 观感修复：`--md-quote-padding` 自 M1-248 起是**简写**
      // （设置风 `0 0 0 calc(行内边距 + 16px)`／邮件风 `14px 18px 14px calc(行内边距 + 18px)`），
      // 单边属性收简写值在计算值阶段整条丢弃（两套皮左内缩实测 0）。按层累加改用形状轴
      // 新立的单值 `--md-quote-indent`（16px／18px），并与基规则同一套算法叠上正文行内边距，
      // 否则第 2 层会比基规则浅一档（基规则已含那 6px）。竖线宽度不进这里：
      // 两层都画同一条 border-left，天然同宽。
      paddingInlineStart: `calc(var(--md-line-padding-inline) + var(--md-quote-indent) * ${level})`,
    }
  }
  return rules
}

function themeRules(): Rules {
  return {
    // 正文与行高
    '&': {
      color: 'var(--md-fg)',
      backgroundColor: 'var(--md-bg)',
      fontFamily: SANS_VAR,
      fontSize: 'var(--md-font-size)',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily: SANS_VAR,
      lineHeight: 'var(--md-line-height)',
      // R7-1 修（2.0.7，锋哥 2026-12-29 纯文本录入跳动）：回车/退格让内容跨过一屏时，
      // 平台滚动条出现/消失会占掉/释放布局宽度 → 全文重新折行、视图跳几行。
      // 钉死滚动条槽位（gutter 常驻），宽度恒定不再跳。注意：scrollbar-gutter 是
      // 布局属性，不是 scrollbar-width/color 那组外观属性，不会让 ::-webkit-scrollbar 失效。
      // 只钉右侧槽位（与平台滚动条同侧）；both-edges 会改变窄窗重排几何（m1-97 code-lang
      // 徽标跟随漂 25.89px），故不用。m1-229 7.3 的左右余量对称按 client 区（排除滚动条
      // 槽位）量——槽位是滚动条 chrome，不属于正文可用区。
      scrollbarGutter: 'stable',
    },
    // 打字机余量（M1-95）：严格类门——`.md-typewriter` 由 typewriter-mode 翻转腿挂/摘在
    // .cm-scroller 上；关态无此类即无 padding，不造空白滚动区（M1-87 spec 4 关态零空白
    // 在开态被本票有意取代，票面有取代记账）。值在 themes 单源（50vh，明暗同值）。
    // padding 挂 .cm-content、不挂滚动盒（QA 2026-11-21 实测定性 82.5px 缺陷，Chief
    // 二选一令取后者）：全局 border-box（外壳 styles.css `*` 重置）＋CM6 base
    // `.cm-scroller{height:100%}`（无自家 box-sizing）下，padding 总量 2×50vh＝100vh＞
    // 盒高时内容高度钳 0、盒膨胀到 padding 总量（实测 735→900），居中拿错 clientHeight
    // 偏 82.5px。挂 content 只增 scrollHeight、滚动盒尺寸全程不动——开态物理上边距
    // （content paddingTop≈innerHeight/2）与翻转 ±P 对冲（P＝事务内实测
    // ΔscrollHeight/2，CM6 base content padding 4px 基线被实测吸收）两条不变量原样闭合。
    '.cm-scroller.md-typewriter .cm-content': {
      paddingBlock: 'var(--md-typewriter-margin)',
    },
    '.cm-content': {
      fontFamily: SANS_VAR,
      fontSize: 'var(--md-font-size)',
      lineHeight: 'var(--md-line-height)',
      color: 'var(--md-fg)',
      caretColor: 'var(--md-caret)',
      // M1-181：压掉 CM6 base 的 `minHeight:100%`（6.43.15 dist:6910）。它让短文档下
      // content 高恒等视口（本仓实测 735==735，真实内容 341），CM6 measure() 的
      // `contentDOMHeight != domRect.height`（dist:6388）恒 false，widget 异步改高后
      // 整轮跳过 measureVisibleLineHeights（dist:6447），heightMap 停在估算值——点击
      // 映射整体下偏 55px≈2 行盒。压掉后 content 回归真实高度，不等式在下一轮
      // measure 恢复成立；content 之下的视口空白点击由 blank-click.ts 兜底
      // （CM6 事件 handler 全挂 contentDOM，dist:4630）。
      minHeight: 'auto',
    },
    '.cm-line': {
      paddingInline: 'var(--md-line-padding-inline)',
    },

    // 标题层级
    ...headingRules(),

    // 引用：只给左侧竖线与内边距，`>` 标记的隐藏归块渲染（M0-1 口径），本票不改隐藏行为
    '.cm-line.cm-md-quote': {
      borderInlineStart:
        'var(--md-quote-border-width) solid var(--md-quote-border)',
      // 1.4.0 观感修复：四边都用简写整体收 `--md-quote-padding`（设置风
      // `0 0 0 calc(行内边距 + 16px)`／邮件风 `14px 18px 14px calc(行内边距 + 18px)`）。
      // 写成单边 `paddingInlineStart` 时，单边属性收简写值＝整条声明在计算值阶段无效，
      // 左内缩被丢掉（实测 0）。左内边距里已含正文那 6px，竖线宽度不计入 padding：
      // 两套的竖线都 3px（卡片风透明但占位），「引用首字 − 正文首字」＝3＋16／3＋18。
      padding: 'var(--md-quote-padding)',
      // 圆角 token 自 M1-248 起就有值（设置风 0／邮件风 12px），此前零消费：
      // 邮件风整块淡蓝底因此一直是方角。
      borderRadius: 'var(--md-quote-radius)',
      color: 'var(--md-quote-fg)',
      backgroundColor: 'var(--md-quote-bg)',
    },

    // 列表：嵌套层级 → 缩进
    ...listRules(),
    ...quoteLevelRules(),

    // 列表/引用 marker 的 span 外观在 `themes/widgets.css`（M0-18 票面：DOM 由 editor-core 建、
    // 样式归 Widgets）；本文件只留 CM6 行级布局，同一套选择器不留两处源。
    // 紧凑/宽松列表（M0-18 验收 5）：宽松项之间用既有 `--md-space-1`，紧凑项之间 0。
    // M1-23：间距必须进 border-box——CM6 量高取 getBoundingClientRect().height（不含
    // margin），margin-block-start 会把每对相邻行之间 4px 的缝留在高度图外，点击/右键
    // 按图解析系统性向下偏。改 padding-block-start，数值不变、缝随盒子一起被量。
    '.cm-line.cm-md-list--loose': {
      paddingBlockStart: 'var(--md-space-1)',
    },
    '.cm-line.cm-md-list--tight': { paddingBlockStart: '0' },

    // 代码块非活动态：壳铺满整块（每行一段背景，首末行收圆角），内容行再叠等宽字体
    '.cm-line.cm-md-code-block': {
      backgroundColor: 'var(--md-code-block-bg)',
      paddingInline: 'var(--md-code-block-padding-inline)',
    },
    '.cm-line.cm-md-code-block--first': {
      borderTopLeftRadius: 'var(--md-code-radius)',
      borderTopRightRadius: 'var(--md-code-radius)',
      paddingBlockStart: 'var(--md-code-block-padding-block)',
    },
    '.cm-line.cm-md-code-block--last': {
      borderBottomLeftRadius: 'var(--md-code-radius)',
      borderBottomRightRadius: 'var(--md-code-radius)',
      paddingBlockEnd: 'var(--md-code-block-padding-block)',
    },
    // 围栏行（```js）：活动块里保留源码但弱化；非活动块整行换成空并压成 0 高（M0-17）
    '.cm-line.cm-md-code-block--fence': {
      color: 'var(--md-fg-muted)',
    },
    '.cm-line.cm-md-code-block--collapsed': {
      lineHeight: '0',
      paddingBlock: '0',
    },
    // 分隔线（M0-17 渲染 / M1-23 机制）：非活动块整行换成空；留白与线全收进 border-box——
    // margin/border 留在盒外，CM6 高度图量不到，点击/右键按图解析会系统性偏移（M1-23 主机理）。
    // 线 = 1px 渐变背景钉在盒顶 +8px 处（留白—线—留白），origin=border-box 让线横贯整行与旧 border 同宽；
    // 背景不占布局高度，padding 下沿补 1px 抵消。行内容是 CM6 cm-widgetBuffer（1em=16px，line-height:0 压不掉），
    // 盒高 33 = 8+9+16，与旧版跨距 margin(8)+盒(17)+margin(8)=33 一致，线都在前行下 8px（dpr 1.0/1.25 实测）。
    '.cm-line.cm-md-hr--rendered': {
      lineHeight: '0',
      paddingBlock: 'var(--md-space-2) calc(var(--md-space-2) + 1px)',
      backgroundImage: 'linear-gradient(var(--md-divider), var(--md-divider))',
      backgroundSize: '100% 1px',
      backgroundPosition: '0 var(--md-space-2)',
      backgroundOrigin: 'border-box',
      backgroundRepeat: 'no-repeat',
    },
    // Setext 下划线行（M0-17）：收成 0 高，标题文字行照旧按 H1/H2 排版
    '.cm-line.cm-md-setext-underline': {
      lineHeight: '0',
    },
    // HTML 注释块（M0-23）：非活动块整行藏掉并收成 0 高，不占视觉高度；
    // 光标进入该块时这个类消失，源码回到正常行高（ADR-0002 当前行展开）。
    '.cm-line.cm-md-html-comment': {
      lineHeight: '0',
      paddingBlock: '0',
    },
    '.cm-line.cm-md-block--code': {
      fontFamily: MONO_VAR,
      fontSize: 'var(--md-code-font-size)',
    },
    // 语法高亮（M0-25）：只在非活动块上出现，类名由 `syntax.ts` 的 tagHighlighter 给出
    ...syntaxRules(),
    // 语言胶囊层（M0-25）：绝对定位盖在编辑器上，自己不接收事件，只有按钮/菜单可点
    '.cm-md-code-lang-layer': {
      position: 'absolute',
      inset: '0',
      pointerEvents: 'none',
      zIndex: '5',
    },
    '.md-code-lang': {
      position: 'absolute',
      pointerEvents: 'auto',
      fontFamily: MONO_VAR,
      fontSize: 'var(--md-code-lang-size)',
      lineHeight: '1.6',
      color: 'var(--md-fg-muted)',
      backgroundColor: 'var(--md-bg-subtle)',
      border: '1px solid var(--md-border)',
      borderRadius: 'var(--md-code-radius)',
      padding: '0 0.5em',
      cursor: 'pointer',
      opacity: '0.75',
    },
    '.md-code-lang:hover, .md-code-lang[aria-expanded="true"]': {
      opacity: '1',
    },
    // 代码块复制键（M1-237）：与胶囊同款浮层按钮，定位（top/right）由 code-lang.ts
    // 逐帧写行内样式，这里只管外观；button 默认底色/边框在此覆盖。
    '.cm-md-code-copy': {
      position: 'absolute',
      pointerEvents: 'auto',
      fontFamily: SANS_VAR,
      fontSize: 'var(--md-code-lang-size)',
      lineHeight: '1.6',
      color: 'var(--md-fg-muted)',
      backgroundColor: 'var(--md-bg-subtle)',
      border: '1px solid var(--md-border)',
      borderRadius: 'var(--md-code-radius)',
      padding: '0 0.5em',
      cursor: 'pointer',
      opacity: '0.75',
    },
    '.cm-md-code-copy:hover': {
      opacity: '1',
    },
    '.cm-md-code-lang-menu': {
      position: 'absolute',
      pointerEvents: 'auto',
      minWidth: '8em',
      maxHeight: '16em',
      overflowY: 'auto',
      padding: 'var(--md-space-1) 0',
      color: 'var(--md-fg)',
      backgroundColor: 'var(--md-bg)',
      border: '1px solid var(--md-border)',
      borderRadius: 'var(--md-code-radius)',
      boxShadow: 'var(--md-code-lang-shadow)',
      fontSize: 'var(--md-code-lang-size)',
    },
    '.cm-md-code-lang-item': {
      display: 'block',
      width: '100%',
      textAlign: 'left',
      padding: '0.25em 0.8em',
      color: 'inherit',
      backgroundColor: 'transparent',
      border: 'none',
      cursor: 'pointer',
      fontFamily: SANS_VAR,
    },
    '.cm-md-code-lang-item:hover, .cm-md-code-lang-item[aria-selected="true"]': {
      backgroundColor: 'var(--md-bg-subtle)',
    },
    // 语言标签：就是围栏 info string 那段源码，挂个胶囊样式
    '.cm-md-code-lang': {
      fontFamily: MONO_VAR,
      fontSize: '0.75em',
      color: 'var(--md-fg-muted)',
      padding: '0 0.4em',
      border: '1px solid var(--md-divider)',
      borderRadius: 'var(--md-code-radius)',
    },
    '.cm-md-code-inline': {
      backgroundColor: 'var(--md-inline-code-bg)',
      fontFamily: MONO_VAR,
      fontSize: 'var(--md-code-font-size)',
      borderRadius: 'var(--md-code-radius)',
      padding: '0.1em 0.3em',
    },

    // 行内语义
    '.cm-md-strong': { fontWeight: 'var(--md-strong-weight)' },
    '.cm-md-em': { fontStyle: 'italic' },
    '.cm-md-strike': { textDecoration: 'line-through' },
    // 上标／下标（m1-287）：与 `.cm-md-highlight` 不同，导出侧走原生 `<sup>`／`<sub>`
    // （样式在 themes 侧、不与本类共享一条规则），所以编辑态这两条落在这里。
    // 字号与基线位移只引用 token，值归 Designer；ADR-0005：裸引用、不写兜底。
    '.cm-md-sup': {
      fontSize: 'var(--md-sup-size)',
      verticalAlign: 'var(--md-sup-offset)',
    },
    '.cm-md-sub': {
      fontSize: 'var(--md-sub-size)',
      verticalAlign: 'var(--md-sub-offset)',
    },
    // `.cm-md-highlight` 不在此定义样式：ADR-0010 单源在 themes/base.css
    // （`mark, .cm-md-highlight` 同一条规则，--md-highlight-bg）。
    '.cm-md-link': {
      color: 'var(--md-link-fg)',
      textDecoration: 'var(--md-link-decoration)',
      cursor: 'pointer',
    },
    '.cm-md-image-alt': {
      color: 'var(--md-fg-muted)',
      fontStyle: 'italic',
    },
    '.cm-md-math-inline': { fontFamily: 'var(--md-math-font-family)' },
    '.cm-line.cm-md-block--math': {
      fontFamily: 'var(--md-math-font-family)',
      backgroundColor: 'var(--md-math-block-bg)',
    },

    // 选区（drawSelection 的层 + 浏览器原生选区两条路径都要覆盖）
    '& .cm-selectionLayer .cm-selectionBackground': {
      backgroundColor: 'var(--md-selection-bg)',
    },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
      backgroundColor: 'var(--md-selection-bg)',
    },
    '.cm-content ::selection': {
      backgroundColor: 'var(--md-selection-bg)',
    },

    // 光标
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--md-caret)',
    },

    // 活动块高亮（`highlightActiveLine()` 的类；外壳决定挂不挂）
    '.cm-activeLine': {
      backgroundColor: 'var(--md-active-line-bg)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'var(--md-active-line-bg)',
    },
  }
}

const editorTheme = EditorView.theme(themeRules())

/**
 * 主题扩展：挂到任意 `EditorView` 的 extensions 里即可。
 *
 * 暗色不需要第二次调用：根节点 `data-theme="dark"` 时 token 值变化，编辑器跟着变
 * （token 的亮/暗定义在 `themes`，M0-11）。
 */
export function themeExtension(): Extension {
  return editorTheme
}
