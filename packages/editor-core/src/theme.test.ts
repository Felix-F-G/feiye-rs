// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { themeExtension } from './theme'

interface Rule {
  selector: string
  declarations: [property: string, value: string][]
}

function stylesheet(): string {
  return Array.from(document.querySelectorAll('style'))
    .map((element) => element.textContent ?? '')
    .join('\n')
}

/** 本主题的生成 class：从含 `cm-md-h1` 的规则里反推，避免和 CM6 base theme 的 class 混在一起。 */
function themeClassOf(css: string): string {
  const match = /(\.\u037c[\w-]+)[^{}]*\.cm-md-h1[^{}]*\{/.exec(css)
  if (!match) throw new Error('themeExtension 没有生成含 .cm-md-h1 的规则')
  return match[1]
}

function parseRules(css: string, themeClass: string): Rule[] {
  const rules: Rule[] = []
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].trim()
    if (!selector.includes(themeClass)) continue
    const declarations: [string, string][] = []
    for (const part of match[2].split(';')) {
      const at = part.indexOf(':')
      if (at < 0) continue
      declarations.push([part.slice(0, at).trim(), part.slice(at + 1).trim()])
    }
    rules.push({ selector, declarations })
  }
  return rules
}

function mount(doc = '# Heading\n\nbody *text*\n'): {
  view: EditorView
  rules: Rule[]
} {
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [themeExtension()] }),
    parent: document.body,
  })
  const css = stylesheet()
  return { view, rules: parseRules(css, themeClassOf(css)) }
}

/** CSS 命名色（CSS Color 4 全表）；`transparent` / `currentColor` 是关键字，不算写死颜色。 */
const NAMED_COLORS = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue ' +
    'blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk ' +
    'crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki ' +
    'darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
    'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue ' +
    'dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite ' +
    'gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
    'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
    'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen ' +
    'lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen ' +
    'magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen ' +
    'mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream ' +
    'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid ' +
    'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
    'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown ' +
    'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen ' +
    'steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow ' +
    'yellowgreen'
  ).split(' '),
)

/** 剥掉所有 `var(...)`（括号可嵌套），剩下的是真写死的值。 */
function stripVarRefs(value: string): string {
  let out = ''
  let depth = 0
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]
    if (depth > 0) {
      if (char === '(') depth += 1
      else if (char === ')') depth -= 1
      continue
    }
    if (value.startsWith('var(', index)) {
      depth = 1
      index += 3
      continue
    }
    out += char
  }
  return out
}

/** 一条声明里残留的颜色字面量：hex / 任意颜色函数（rgb、hsl、oklch…）/ 命名色。 */
function hardcodedColors(value: string): string[] {
  const residual = stripVarRefs(value)
  const hits: string[] = []
  if (/#[0-9a-f]{3,8}\b/i.test(residual)) hits.push('#hex')
  if (/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\s*\(/i.test(residual)) hits.push('fn()')
  for (const token of residual.toLowerCase().match(/[a-z][a-z0-9-]*/g) ?? []) {
    if (NAMED_COLORS.has(token)) hits.push(token)
  }
  return hits
}

describe('themeExtension：选择器覆盖（M0-10 验收第 2 条）', () => {
  const { view, rules } = mount()
  const selectors = rules.map((rule) => rule.selector)

  test('正文与行高：editor 根 / scroller / content / 行', () => {
    const joined = selectors.join('\n')
    expect(joined).toMatch(/\.cm-scroller\b/)
    expect(joined).toMatch(/\.cm-content\b/)
    expect(joined).toMatch(/\.cm-line\b/)
  })

  test('h1–h6 字号与间距', () => {
    for (let level = 1; level <= 6; level += 1) {
      expect(selectors.some((s) => s.includes(`.cm-md-h${level}`))).toBe(true)
    }
  })

  test('引用、列表、代码块、行内代码、链接', () => {
    const joined = selectors.join('\n')
    expect(joined).toContain('.cm-md-quote')
    expect(joined).toContain('.cm-md-li--1')
    expect(joined).toContain('.cm-md-li--2')
    expect(joined).toContain('.cm-md-block--code')
    expect(joined).toContain('.cm-md-code-inline')
    expect(joined).toContain('.cm-md-link')
    expect(joined).toContain('.cm-md-strong')
    expect(joined).toContain('.cm-md-em')
  })

  test('选区、光标、活动块高亮', () => {
    const joined = selectors.join('\n')
    expect(joined).toContain('.cm-selectionBackground')
    expect(joined).toContain('.cm-cursor')
    expect(joined).toContain('.cm-activeLine')
  })

  test('挂上扩展后视图正常，内容与文档不变', () => {
    expect(view.dom.querySelector('.cm-content')).not.toBeNull()
    expect(view.state.doc.toString()).toBe('# Heading\n\nbody *text*\n')
    view.destroy()
  })
})

describe('themeExtension：只消费 token（M0-10 验收第 1 条）', () => {
  const { rules } = mount()

  test('所有颜色值都来自 `--md-*`：剥掉 var() 后没有残留颜色字面量', () => {
    // 仍然要断言「真的有很多颜色声明走 var」，否则测试会变成空转
    const references = rules.flatMap((rule) =>
      rule.declarations.flatMap(([, value]) => value.match(/var\(--md-[a-z0-9-]*/g) ?? []),
    )
    expect(references.length).toBeGreaterThan(20)

    const leftovers = rules.flatMap((rule) =>
      rule.declarations.flatMap(([property, value]) =>
        hardcodedColors(value).map(
          (hit) => `${rule.selector} { ${property}: ${value} } → 残留 ${hit}`,
        ),
      ),
    )
    expect(leftovers).toEqual([])

    // 检测器本身不能是空转：hex / rgb / hsl / 命名色都要能抓到
    expect(hardcodedColors('#fff')).not.toEqual([])
    expect(hardcodedColors('rgb(0 0 0 / 50%)')).not.toEqual([])
    expect(hardcodedColors('hsl(210 10% 20%)')).not.toEqual([])
    expect(hardcodedColors('rebeccapurple')).not.toEqual([])
    expect(hardcodedColors('var(--md-fg, #1f2328)')).toEqual([])
    expect(hardcodedColors('1px solid var(--md-border, #d0d7de)')).toEqual([])
  })

  test('全样式表零兜底（ADR-0005；存量已按 M0-45 清零）', () => {
    // ADR-0005（Chief 2026-11-12 裁定）：样式只消费 token、一律不写 `var(--md-x, 兜底)`。
    // 兜底值会把「token 名写错」藏成「颜色/间距差一档」，而 themes 是 token 单源、
    // `tokensToCss()` 每次全量输出，缺 token 只可能是 bug，应该当场红。
    // 作用域：M0-18 时按裁定只查当票两条规则、存量兜底记 M1 统一清；M0-45 存量清零后
    // （Lead 2026-11-14 群内裁定「零 fallback 漂移」），检查扩到整张样式表。
    // 空转保护：检测器要能真的抓到兜底形态
    expect(/var\(--md-[a-z0-9-]*,\s*/.test('var(--md-x, 1px)')).toBe(true)

    const withFallback = rules.flatMap((rule) =>
      rule.declarations
        .filter(([, value]) => /var\(--md-[a-z0-9-]*,\s*/.test(value))
        .map(([property, value]) => `${rule.selector} { ${property}: ${value} }`),
    )
    expect(withFallback).toEqual([])
  })

  test('marker span 外观只有一处源：theme.ts 不出现 `--md-marker-*`', () => {
    // M0-18 票面：marker 的 DOM 由 editor-core 建，span 外观归 `themes/widgets.css`。
    // 这条守的是「同一套规则两处源」——谁把 `.md-marker` 的颜色/间距抄回 CM6 基础主题，
    // 这里当场红，而不是靠人肉 grep 才能发现主题文件里多了一份。
    const css = rules
      .map(
        (rule) =>
          `${rule.selector} { ${rule.declarations.map(([p, v]) => `${p}: ${v}`).join('; ')} }`,
      )
      .join('\n')
    expect(css).not.toContain('--md-marker')
  })

  test('不判断系统主题：没有 prefers-color-scheme、media query、[data-theme]', () => {
    const css = rules
      .map(
        (rule) =>
          `${rule.selector} { ${rule.declarations.map(([p, v]) => `${p}: ${v}`).join('; ')} }`,
      )
      .join('\n')
    expect(css).not.toContain('prefers-color-scheme')
    expect(css).not.toContain('[data-theme')
    expect(css).not.toContain('@media')
    expect(css).not.toContain('matchMedia')
  })

  test('主题实例是单例：挂多个视图不再新增样式规则', () => {
    // 注意：style-mod 对每个 document 只建**一个** <style>，所有 StyleModule 的规则都拼进它，
    // 所以「style 元素个数不增长」是恒真的，拦不住泄漏。真实可观测的是 CSS 文本：
    // 每多一个 StyleModule 就多一整套 `ͼN` class 规则。
    const before = stylesheet()
    const make = (doc: string, extensions = [themeExtension()]): EditorView =>
      new EditorView({
        state: EditorState.create({ doc, extensions }),
        parent: document.body,
      })

    const first = make('# one\n')
    const second = make('# two\n')
    expect(stylesheet()).toBe(before)

    // 反证：每次新调 EditorView.theme() 都会追加一整套新规则，这正是单例要避免的膨胀
    const adhoc = make('x\n', [EditorView.theme({ '&': { padding: '0px' } })])
    expect(stylesheet().length).toBeGreaterThan(before.length)

    first.destroy()
    second.destroy()
    adhoc.destroy()
  })
})

describe('themeExtension：块级源码隐藏的排版规则（M0-17）', () => {
  const { rules } = mount()
  const declarationsOf = (needle: string): Map<string, string> => {
    const rule = rules.find((candidate) => candidate.selector.includes(needle))
    if (!rule) throw new Error(`没有找到选择器含 ${needle} 的规则`)
    return new Map(rule.declarations)
  }

  test('hr：留白进 border-box（padding），线由渐变背景画在 padding 区（M1-23）', () => {
    const declarations = declarationsOf('.cm-md-hr--rendered')
    expect(declarations.get('line-height')).toBe('0')
    // 机制钉死：盒外不放任何东西——margin/border 都不得出现（CM6 量的是 border-box，
    // 盒外的缝留在高度图外，点击/右键按图解析系统性偏移，M1-23 主机理）。
    expect(declarations.has('margin-block-start')).toBe(false)
    expect(declarations.has('margin-block-end')).toBe(false)
    expect(declarations.has('border-block-start')).toBe(false)
    // 留白走 padding：上 8px、下 8px+1px（背景线不占布局高度，补 1px 抵消）。
    // 行内容是 CM6 cm-widgetBuffer（1em=16px，line-height:0 压不掉），盒高 33 = 8+9+16，
    // 与旧 margin(8)+盒(border 1+内容 16)+margin(8) 的视觉跨距 33 一致、线都在前行下 8px，
    // 且整盒被高度图量到（旧版 16px margin 是高度图盲区，M1-23 主机理）。
    expect(declarations.get('padding-block')).toBe(
      'var(--md-space-2) calc(var(--md-space-2) + 1px)',
    )
    // 线 = 1px 渐变背景，钉在 padding 区 8px 处（留白—线—留白）；origin 用 border-box，
    // 线横贯整行（含行内 padding 区），与旧 border 同宽；no-repeat 防渐变铺满整盒。
    expect(declarations.get('background-image')).toBe(
      'linear-gradient(var(--md-divider), var(--md-divider))',
    )
    expect(declarations.get('background-size')).toBe('100% 1px')
    expect(declarations.get('background-position')).toBe('0 var(--md-space-2)')
    expect(declarations.get('background-origin')).toBe('border-box')
    expect(declarations.get('background-repeat')).toBe('no-repeat')
  })

  test('非活动围栏行与 Setext 下划线：行高压成 0，不留空行缝隙', () => {
    expect(declarationsOf('.cm-md-code-block--collapsed').get('line-height')).toBe('0')
    expect(declarationsOf('.cm-md-setext-underline').get('line-height')).toBe('0')
  })

  test('列表松紧间距（M1-17 值、M1-23 机制）：宽松行 `--md-space-1` 走 padding-block，紧凑行 0，不写 margin', () => {
    // M1-23（Chief 裁定①②）：cm-line 上的 margin 在盒外，CM6 高度图量不到，点击映射会
    // 系统性偏移；间距必须打在 padding 上进 border-box、随行高一起被量。机制钉死：
    // loose 行不得再出现 margin-block-start（值单源仍在 themes token）。
    const loose = declarationsOf('.cm-md-list--loose')
    expect(loose.get('padding-block-start')).toBe('var(--md-space-1)')
    expect(loose.has('margin-block-start')).toBe(false)
    expect(declarationsOf('.cm-md-list--tight').get('padding-block-start')).toBe('0')
  })
})

describe('引用形状轴接线（1.4.0 观感修复）', () => {
  // 背景：M1-248 把 `--md-quote-padding` 从单值 `1em` 改成**简写**
  // （设置风 `0 0 0 calc(行内边距 + 16px)`／邮件风 `14px 18px 14px calc(行内边距 + 18px)`），
  // 而本文件的消费方仍按单值写 `paddingInlineStart: var(--md-quote-padding)`。单边属性收
  // 简写值＝声明在计算值阶段整条无效，两套皮的引用块左内缩实测退成 0（锋哥真机验出的回归）。
  // 左内缩的目标是「引用首字 − 正文首字」＝竖线 3px ＋ 16／18px（平铺 19／卡片 21，原型实测）。
  const { rules } = mount('> a\n\n> > b\n')
  const LONGHANDS = [
    'padding-inline-start',
    'padding-inline-end',
    'padding-inline',
    'padding-left',
    'padding-right',
    'padding-top',
    'padding-bottom',
    'padding-block',
    'padding-block-start',
    'padding-block-end',
  ]
  const ruleWithClass = (cls: string): Rule => {
    const pattern = new RegExp(`\\.${cls}(?![\\w-])`)
    const found = rules.find((candidate) => pattern.test(candidate.selector))
    if (!found) throw new Error(`没有找到选择器含 .${cls} 的规则`)
    return found
  }
  const declarationsOf = (cls: string): Map<string, string> =>
    new Map(ruleWithClass(cls).declarations)

  test('基规则用简写 padding 整体收 --md-quote-padding，不再塞给单边属性', () => {
    const quote = declarationsOf('cm-md-quote')
    expect(quote.get('padding')).toBe('var(--md-quote-padding)')
    // 机制钉死：简写 token 只能被简写属性接住，单边属性一律不许出现它。
    for (const longhand of LONGHANDS) {
      expect(quote.get(longhand), `.cm-md-quote 的 ${longhand} 收到了简写 token`).toBeUndefined()
    }
  })

  test('基规则接上 --md-quote-radius（设置风 0／邮件风 12px，此前零消费）', () => {
    expect(declarationsOf('cm-md-quote').get('border-radius')).toBe('var(--md-quote-radius)')
  })

  test('嵌套引用按层累加改吃单值 --md-quote-indent，且与基规则同一套算法叠正文行内边距', () => {
    for (const level of [2, 8]) {
      const declarations = declarationsOf(`cm-md-quote--${level}`)
      // 基规则已把正文那 6px 算进 padding，按层累加时也必须叠上，否则第 2 层比第 1 层浅 6px。
      expect(declarations.get('padding-inline-start')).toBe(
        `calc(var(--md-line-padding-inline) + var(--md-quote-indent) * ${level})`,
      )
    }
  })

  test('竖线宽度只经 token 进来（两套都 3px，卡片风透明但占位）', () => {
    expect(declarationsOf('cm-md-quote').get('border-inline-start')).toBe(
      'var(--md-quote-border-width) solid var(--md-quote-border)',
    )
  })

  test('全表零「单边属性收简写 token」形态（防下次改 token 形态时再丢内缩）', () => {
    // 只守引用这一个简写 token：它是本仓唯一一处「值带空格却被单边属性消费」的形态。
    const hits = rules.flatMap((rule) =>
      rule.declarations
        .filter(
          ([property, value]) =>
            LONGHANDS.includes(property) && value.trim() === 'var(--md-quote-padding)',
        )
        .map(([property]) => `${rule.selector} { ${property} }`),
    )
    expect(hits).toEqual([])
  })
})

describe('themeExtension：上标／下标（m1-287）', () => {
  const { rules } = mount()
  const declarationsOf = (needle: string): Map<string, string> => {
    const rule = rules.find((candidate) => candidate.selector.includes(needle))
    if (!rule) throw new Error(`没有找到选择器含 ${needle} 的规则`)
    return new Map(rule.declarations)
  }

  test('位移类两条都在：字号与基线位移各吃自己的 token', () => {
    const sup = declarationsOf('.cm-md-sup')
    expect(sup.get('font-size')).toBe('var(--md-sup-size)')
    expect(sup.get('vertical-align')).toBe('var(--md-sup-offset)')
    const sub = declarationsOf('.cm-md-sub')
    expect(sub.get('font-size')).toBe('var(--md-sub-size)')
    expect(sub.get('vertical-align')).toBe('var(--md-sub-offset)')
  })

  test('四个 token 名全上屏（值在 themes，Designer 侧补齐后即生效）', () => {
    const values = rules.flatMap((rule) => rule.declarations.map(([, value]) => value)).join('\n')
    for (const token of ['--md-sup-size', '--md-sup-offset', '--md-sub-size', '--md-sub-offset']) {
      expect(values).toContain(`var(${token})`)
    }
  })

  test('上标／下标类不许串味：`.cm-md-sup` 规则不引用 sub 的 token，反之亦然', () => {
    const sup = [...declarationsOf('.cm-md-sup').values()].join(' ')
    const sub = [...declarationsOf('.cm-md-sub').values()].join(' ')
    expect(sup).not.toContain('--md-sub-')
    expect(sub).not.toContain('--md-sup-')
  })
})
