import type { LanguageSupport } from '@codemirror/language'
import { afterEach, describe, expect, it } from 'vitest'
import { clearLanguageCache, findLanguage, loadLanguage, type CodeLanguage } from './languages'
import { clearSyntaxCache, highlightText, onSyntaxUpdate, syntaxSpans } from './syntax'

const js = findLanguage('js')
if (!js) throw new Error('语言表里没有 js，M0-25 的 fixture 失效')

/** 等一次「语言加载完成」通知。 */
function nextUpdate(): Promise<void> {
  return new Promise((resolve) => {
    const off = onSyntaxUpdate(() => {
      off()
      resolve()
    })
  })
}

/** 首帧必然 `null`，等加载完成后取第二次。 */
async function spansAfterLoad(
  language: CodeLanguage,
  text: string,
): Promise<readonly { from: number; to: number; className: string }[]> {
  const ready = nextUpdate()
  expect(syntaxSpans(language, text)).toBeNull()
  await ready
  const spans = syntaxSpans(language, text)
  expect(spans).not.toBeNull()
  return spans ?? []
}

const sliceOf = (text: string, span: { from: number; to: number }): string =>
  text.slice(span.from, span.to)

afterEach(() => {
  clearSyntaxCache()
  clearLanguageCache()
})

describe('syntaxSpans', () => {
  it('首帧返回 null 表示未就绪，加载完成后给出染色区间', async () => {
    const text = 'const answer = 42'
    const spans = await spansAfterLoad(js, text)

    expect(spans.length).toBeGreaterThan(0)
    const keywords = spans.filter((span) => span.className === 'cm-md-syn-keyword')
    expect(keywords.map((span) => sliceOf(text, span))).toContain('const')
    expect(spans.some((span) => span.className === 'cm-md-syn-number')).toBe(true)
    for (const span of spans) {
      expect(span.from).toBeGreaterThanOrEqual(0)
      expect(span.to).toBeLessThanOrEqual(text.length)
      expect(span.from).toBeLessThan(span.to)
    }
  })

  it('加载完成只通知一次订阅者，退订后不再通知', async () => {
    let calls = 0
    const off = onSyntaxUpdate(() => {
      calls += 1
    })
    const ready = nextUpdate()
    expect(syntaxSpans(js, 'let b = 2')).toBeNull()
    await ready
    off()

    expect(calls).toBe(1)

    // 退订后再触发一次新的加载，计数不动。
    const readyAgain = nextUpdate()
    expect(syntaxSpans(js, 'let c = 3')).toBeNull()
    await readyAgain
    expect(calls).toBe(1)
  })

  it('同一语言 54 个块同一批完成只通知一次（M1-29 合批）', async () => {
    let calls = 0
    const off = onSyntaxUpdate(() => {
      calls += 1
    })
    const ready = nextUpdate()
    // 54 个不同文本 = 54 个 pending，全挂在同一个 loadLanguage promise 上，
    // 完成时同一个微任务批逐个落缓存——修前逐条通知（1+N 放大器）。
    const texts = Array.from({ length: 54 }, (_, i) => `let v${i} = ${i}`)
    for (const text of texts) expect(syntaxSpans(js, text)).toBeNull()
    await ready
    off()

    expect(calls).toBe(1)
  })

  it('合批不吞通知：下一批完成仍会再次通知', async () => {
    let calls = 0
    const off = onSyntaxUpdate(() => {
      calls += 1
    })
    const first = nextUpdate()
    expect(syntaxSpans(js, 'let a = 1')).toBeNull()
    await first
    expect(calls).toBe(1)

    const second = nextUpdate()
    expect(syntaxSpans(js, 'let b = 2')).toBeNull()
    await second
    off()

    expect(calls).toBe(2)
  })

  it('语言加载失败时降级为空数组，不抛错', async () => {
    const broken: CodeLanguage = {
      id: 'zz-broken',
      label: 'Broken',
      aliases: ['zz-broken'],
      load: async () => {
        throw new Error('offline')
      },
    }
    const ready = nextUpdate()
    expect(syntaxSpans(broken, 'whatever')).toBeNull()
    await ready
    expect(syntaxSpans(broken, 'whatever')).toEqual([])
  })

  it('parser 抛错也降级为空数组，不把异常抛给装饰管线', async () => {
    const throwing = {
      id: 'zz-throwing',
      label: 'Throwing',
      aliases: ['zz-throwing'],
      load: async () =>
        ({
          language: {
            parser: {
              parse() {
                throw new Error('boom')
              },
            },
          },
        }) as unknown as LanguageSupport,
    }
    const ready = nextUpdate()
    expect(syntaxSpans(throwing, 'const x = 1')).toBeNull()
    await ready
    expect(syntaxSpans(throwing, 'const x = 1')).toEqual([])
  })

  it('同一语言同一文本命中缓存，返回同一个数组实例', async () => {
    const text = 'const cached = 1'
    const first = await spansAfterLoad(js, text)
    expect(syntaxSpans(js, text)).toBe(first)
  })

  it('clearSyntaxCache 后重新回到「未就绪」', async () => {
    const text = 'const again = 1'
    await spansAfterLoad(js, text)
    clearSyntaxCache()

    const ready = nextUpdate()
    expect(syntaxSpans(js, text)).toBeNull()
    await ready
    expect(syntaxSpans(js, text)?.length).toBeGreaterThan(0)
  })

  it('空文本没有染色区间', async () => {
    expect(await spansAfterLoad(js, '')).toEqual([])
  })
})

describe('highlightText', () => {
  it('对已加载的 parser 直接出区间，不修改输入', async () => {
    const support = await loadLanguage(js)
    if (!support) throw new Error('js 语言应能加载')
    const text = 'function f() { return "hi" }'
    const spans = highlightText(support.language.parser, text)

    expect(spans.length).toBeGreaterThan(0)
    expect(spans.some((span) => span.className === 'cm-md-syn-string')).toBe(true)
    expect(text).toBe('function f() { return "hi" }')
  })
})
