import { describe, expect, it } from 'vitest'
import {
  SEARCH_BINARY_SNIFF_CHARS,
  SEARCH_MAX_FILE_CHARS,
  SEARCH_MAX_PREVIEW_CHARS,
  scanTexts,
} from './search-engine'
import type {
  ScanTextsOptions,
  SearchEvent,
  SearchFileInput,
  SearchMatch,
} from './search-engine'

function mdFile(path: string, text: string, extra: Partial<SearchFileInput> = {}): SearchFileInput {
  return { path, read: async () => text, ...extra }
}

function countingFile(path: string, text: string, reads: { count: number }): SearchFileInput {
  return {
    path,
    read: async () => {
      reads.count += 1
      return text
    },
  }
}

async function run(
  files: readonly SearchFileInput[],
  query: string,
  opts: ScanTextsOptions = {},
): Promise<SearchEvent[]> {
  const events: SearchEvent[] = []
  await scanTexts(files, query, opts, (event) => events.push(event))
  return events
}

function matchesOf(events: readonly SearchEvent[]): SearchMatch[] {
  return events.flatMap((event) => (event.type === 'batch' ? [...event.matches] : []))
}

function typesOf(events: readonly SearchEvent[]): string[] {
  return events.map((event) => event.type)
}

describe('无效查询', () => {
  it('空查询 → invalid-query{empty}，且是唯一事件', async () => {
    const events = await run([mdFile('a.md', 'needle')], '')
    expect(events).toEqual([{ type: 'invalid-query', reason: 'empty' }])
  })

  it('纯空白查询按 empty 处理（QA 冻结口径）', async () => {
    const events = await run([], '   ')
    expect(events).toEqual([{ type: 'invalid-query', reason: 'empty' }])
  })

  it('查询含换行 → invalid-query{newline}，文件不被读取', async () => {
    const reads = { count: 0 }
    const files = [countingFile('a.md', 'needle', reads)]
    expect(await run(files, 'foo\nbar')).toEqual([{ type: 'invalid-query', reason: 'newline' }])
    expect(await run(files, 'foo\r\nbar')).toEqual([{ type: 'invalid-query', reason: 'newline' }])
    expect(reads.count).toBe(0)
  })
})

describe('按行匹配', () => {
  it('行号 1 基，from/to 是行内偏移，preview 是整行', async () => {
    const events = await run([mdFile('a.md', 'hello\nfind me here\nbye')], 'find')
    expect(matchesOf(events)).toEqual([
      {
        path: 'a.md',
        line: 2,
        from: 0,
        to: 4,
        preview: 'find me here',
        previewFrom: 0,
        previewTo: 4,
      },
    ])
  })

  it('同行多个命中逐个产出', async () => {
    const events = await run([mdFile('a.md', 'cat and cat')], 'cat')
    expect(matchesOf(events)).toEqual([
      { path: 'a.md', line: 1, from: 0, to: 3, preview: 'cat and cat', previewFrom: 0, previewTo: 3 },
      {
        path: 'a.md',
        line: 1,
        from: 8,
        to: 11,
        preview: 'cat and cat',
        previewFrom: 8,
        previewTo: 11,
      },
    ])
  })

  it('matcher 跨行复用不串状态：连续两行同词都命中（lastIndex 纪律钉）', async () => {
    // compileMatcher 返回 g 正则；跨行复用若不重置 lastIndex，前一行执行完
    // 下一行就可能漏配。Chief 七条第 4 条的钉子，固定在这里。
    const events = await run([mdFile('a.md', 'foo\nfoo')], 'foo')
    expect(matchesOf(events).map((match) => match.line)).toEqual([1, 2])
  })

  it('CRLF 文件：\\r 不进 preview 与偏移（编辑器 doc 坐标口径）', async () => {
    const events = await run([mdFile('a.md', 'x\r\nfoo bar\r\ny')], 'foo')
    expect(matchesOf(events)).toEqual([
      { path: 'a.md', line: 2, from: 0, to: 3, preview: 'foo bar', previewFrom: 0, previewTo: 3 },
    ])
  })

  it('caseSensitive 透传', async () => {
    const text = 'Hello hello HELLO'
    expect(matchesOf(await run([mdFile('a.md', text)], 'hello')).length).toBe(3)
    const strict = await run([mdFile('a.md', text)], 'hello', { caseSensitive: true })
    expect(matchesOf(strict)).toEqual([
      { path: 'a.md', line: 1, from: 6, to: 11, preview: text, previewFrom: 6, previewTo: 11 },
    ])
  })

  it('word 透传', async () => {
    const text = 'concatenate cat'
    expect(matchesOf(await run([mdFile('a.md', text)], 'cat', { word: true }))).toEqual([
      {
        path: 'a.md',
        line: 1,
        from: 12,
        to: 15,
        preview: text,
        previewFrom: 12,
        previewTo: 15,
      },
    ])
    expect(matchesOf(await run([mdFile('a.md', text)], 'cat')).map((m) => m.from)).toEqual([3, 12])
  })

  it('regex 透传：^ 锚按行生效', async () => {
    const events = await run([mdFile('a.md', '# title\ntext # x')], '^#', { regex: true })
    // ^ 是零宽锚：命中只有 '#' 一个字符（独立来源核：m[0] 长度 1）
    expect(matchesOf(events)).toEqual([
      { path: 'a.md', line: 1, from: 0, to: 1, preview: '# title', previewFrom: 0, previewTo: 1 },
    ])
  })

  it('非法正则 → 无命中、不读任何文件、正常 done', async () => {
    const reads = { count: 0 }
    const files = [countingFile('a.md', '(', reads)]
    const events = await run(files, '(', { regex: true })
    expect(events).toEqual([{ type: 'done', matchCount: 0, fileCount: 0, truncated: false }])
    expect(reads.count).toBe(0)
  })
})

describe('流式与进度', () => {
  it('batchSize 截批：单文件 120 命中 → 50/50/20', async () => {
    const text = Array.from({ length: 120 }, () => 'hit').join('\n')
    const events = await run([mdFile('a.md', text)], 'hit', { batchSize: 50 })
    const batches = events
      .filter((event) => event.type === 'batch')
      .map((event) => (event.type === 'batch' ? event.matches.length : 0))
    expect(batches).toEqual([50, 50, 20])
  })

  it('batch 不跨文件：文件边界 flush（UI 分组即到即渲）', async () => {
    const events = await run([mdFile('a.md', 'hit\nhit'), mdFile('b.md', 'hit\nhit\nhit')], 'hit')
    const batches = events
      .filter((event) => event.type === 'batch')
      .map((event) => (event.type === 'batch' ? event.matches.map((m) => m.path) : []))
    expect(batches).toEqual([['a.md', 'a.md'], ['b.md', 'b.md', 'b.md']])
  })

  it('progress 每 progressEvery 文件一报，跳过的文件也计入 scanned', async () => {
    const files = [
      mdFile('a.md', 'needle'),
      mdFile('bin.md', 'a\0bneedle'), // NUL → 引擎跳过，scanned 照计
      mdFile('c.md', 'x needle y'),
      mdFile('d.md', 'needle'),
      mdFile('e.md', 'needle'),
    ]
    const events = await run(files, 'needle', { progressEvery: 2 })
    const progress = events
      .filter((event) => event.type === 'progress')
      .map((event) => (event.type === 'progress' ? [event.scanned, event.total] : []))
    expect(progress).toEqual([
      [2, 5],
      [4, 5],
    ])
    expect(events[events.length - 1]).toEqual({
      type: 'done',
      matchCount: 4,
      fileCount: 4,
      truncated: false,
    })
  })
})

describe('取消（真实停止语义）', () => {
  it('shouldContinue=false → cancelled{scanned} 是终态：无 done、无后续事件', async () => {
    const reads = { count: 0 }
    const files = [1, 2, 3].map((i) => countingFile(`f${i}.md`, 'hit', reads))
    const events = await run(files, 'hit', { shouldContinue: () => reads.count < 2 })
    expect(typesOf(events)).toEqual(['batch', 'batch', 'cancelled'])
    expect(events[events.length - 1]).toEqual({ type: 'cancelled', scanned: 2 })
    // 已出的两批仍在（Esc 两段式「取消留结果」），未 flush 的不补发
    expect(events.filter((event) => event.type === 'batch').length).toBe(2)
  })

  it('开扫前即取消：cancelled{scanned:0}，一个文件都不读', async () => {
    const reads = { count: 0 }
    const files = [countingFile('a.md', 'hit', reads)]
    const events = await run(files, 'hit', { shouldContinue: () => false })
    expect(events).toEqual([{ type: 'cancelled', scanned: 0 }])
    expect(reads.count).toBe(0)
  })
})

describe('上限与截断（硬指标）', () => {
  it('maxHits 截断：5 命中 cap 3 → 3 条 + truncated', async () => {
    const text = Array.from({ length: 5 }, () => 'hit').join('\n')
    const events = await run([mdFile('a.md', text)], 'hit', { maxHits: 3 })
    expect(matchesOf(events).length).toBe(3)
    expect(events[events.length - 1]).toEqual({
      type: 'done',
      matchCount: 3,
      fileCount: 1,
      truncated: true,
    })
  })

  it('maxHits 默认 1000：1001 命中 → 恰 1000 条 + truncated', async () => {
    const text = Array.from({ length: 1001 }, () => 'hit').join('\n')
    const events = await run([mdFile('a.md', text)], 'hit')
    expect(matchesOf(events).length).toBe(1000)
    expect(events[events.length - 1]).toEqual({
      type: 'done',
      matchCount: 1000,
      fileCount: 1,
      truncated: true,
    })
  })

  it('maxMatchFiles 截断：第 3 个匹配文件不再产出，truncated', async () => {
    const files = [mdFile('a.md', 'hit'), mdFile('b.md', 'hit'), mdFile('c.md', 'hit')]
    const events = await run(files, 'hit', { maxMatchFiles: 2 })
    expect(matchesOf(events).map((match) => match.path)).toEqual(['a.md', 'b.md'])
    expect(events[events.length - 1]).toEqual({
      type: 'done',
      matchCount: 2,
      fileCount: 2,
      truncated: true,
    })
  })
})

describe('二进制与超尺寸（跳过判定单源在引擎）', () => {
  it('前 8K 含 NUL → 跳过，不产命中', async () => {
    const events = await run([mdFile('a.md', 'a\0bneedle')], 'needle')
    expect(events[events.length - 1]).toEqual({
      type: 'done',
      matchCount: 0,
      fileCount: 0,
      truncated: false,
    })
  })

  it('NUL 恰在窗口末位（index = 8K-1）→ 跳过', async () => {
    const text = 'a'.repeat(SEARCH_BINARY_SNIFF_CHARS - 1) + '\0needle'
    expect(matchesOf(await run([mdFile('a.md', text)], 'needle'))).toEqual([])
  })

  it('NUL 在窗口之外（index = 8K）→ 正常搜索', async () => {
    const text = 'a'.repeat(SEARCH_BINARY_SNIFF_CHARS) + '\0needle'
    expect(matchesOf(await run([mdFile('a.md', text)], 'needle')).length).toBe(1)
  })

  it('size 已知超阈 → 短路，read 不被调用（worker 只供数不决策）', async () => {
    const reads = { count: 0 }
    const files = [
      {
        path: 'a.md',
        size: SEARCH_MAX_FILE_CHARS + 1,
        read: async () => {
          reads.count += 1
          return 'needle'
        },
      },
    ]
    const events = await run(files, 'needle')
    expect(reads.count).toBe(0)
    expect(events[events.length - 1]).toEqual({
      type: 'done',
      matchCount: 0,
      fileCount: 0,
      truncated: false,
    })
  })

  it('size 恰在阈值上 → 不短路，正常搜索', async () => {
    const files = [
      { path: 'a.md', size: SEARCH_MAX_FILE_CHARS, read: async () => 'needle' },
    ]
    expect(matchesOf(await run(files, 'needle')).length).toBe(1)
  })

  it('无 size 兜底按 text.length：超阈读进来即弃（字节/字符双轨，v1 接受的边界差）', async () => {
    const reads = { count: 0 }
    const files = [
      countingFile('a.md', 'a'.repeat(SEARCH_MAX_FILE_CHARS + 1) + 'needle', reads),
    ]
    const events = await run(files, 'needle')
    expect(reads.count).toBe(1)
    expect(events[events.length - 1]).toEqual({
      type: 'done',
      matchCount: 0,
      fileCount: 0,
      truncated: false,
    })
  })

  it('read 抛错 → 跳过该文件，搜索不中断', async () => {
    const files = [
      mdFile('a.md', 'needle'),
      {
        path: 'bad.md',
        read: async () => {
          throw new Error('EACCES')
        },
      },
      mdFile('c.md', 'needle'),
    ]
    const events = await run(files, 'needle')
    expect(matchesOf(events).map((match) => match.path)).toEqual(['a.md', 'c.md'])
    expect(events[events.length - 1]).toEqual({
      type: 'done',
      matchCount: 2,
      fileCount: 2,
      truncated: false,
    })
  })
})

describe('排序与分组（QA 冻结口径）', () => {
  it('组序 = 文件表扫描序，组内命中按行升序', async () => {
    const files = [mdFile('b.md', 'hit\nx\nhit'), mdFile('a.md', 'hit')]
    const matches = matchesOf(await run(files, 'hit'))
    expect(matches.map((match) => match.path)).toEqual(['b.md', 'b.md', 'a.md'])
    expect(matches.map((match) => match.line)).toEqual([1, 3, 1])
  })
})

describe('preview 截窗（from/to 绝对口径，QA 冻结）', () => {
  it('超长行截窗：preview ≤ MAX_PREVIEW_CHARS，previewFrom/To 指向窗内高亮', async () => {
    const line = 'x'.repeat(400) + 'needle' + 'y'.repeat(402)
    const match = matchesOf(await run([mdFile('a.md', line)], 'needle'))[0]
    expect(match.preview.length).toBeLessThanOrEqual(SEARCH_MAX_PREVIEW_CHARS)
    expect(match.preview.slice(match.previewFrom, match.previewTo)).toBe('needle')
    // from/to 是行内绝对偏移，不随截窗改写
    expect(match.from).toBe(400)
    expect(match.to).toBe(406)
    expect(match.line).toBe(1)
  })

  it('QA e2e 跳转场景：906 字符行 needle@[600,606) 截窗后绝对偏移不变', async () => {
    // 与 tests/e2e/global-search.spec.ts 长行用例同构：点击后选区必须落 [600,606)
    const line = 'z'.repeat(600) + 'needle' + 'w'.repeat(300)
    expect(line.length).toBe(906)
    const match = matchesOf(await run([mdFile('a.md', line)], 'needle'))[0]
    expect(match.from).toBe(600)
    expect(match.to).toBe(606)
    expect(match.preview.length).toBeLessThan(line.length)
    expect(match.preview.slice(match.previewFrom, match.previewTo)).toBe('needle')
  })

  it('命中本身超窗：preview 取命中前段铺满窗口，绝对偏移仍是真实命中范围', async () => {
    const line = 'a'.repeat(10) + 'b'.repeat(600) + 'c'.repeat(10)
    const match = matchesOf(await run([mdFile('a.md', line)], 'b{600}', { regex: true }))[0]
    expect(match.from).toBe(10)
    expect(match.to).toBe(610)
    expect(match.preview).toBe('b'.repeat(SEARCH_MAX_PREVIEW_CHARS))
    expect(match.previewFrom).toBe(0)
    expect(match.previewTo).toBe(SEARCH_MAX_PREVIEW_CHARS)
  })

  it('短行不截窗：preview = 整行，previewFrom/To === from/to', async () => {
    const match = matchesOf(await run([mdFile('a.md', 'a needle b')], 'needle'))[0]
    expect(match.preview).toBe('a needle b')
    expect(match.from).toBe(2)
    expect(match.to).toBe(8)
    expect(match.previewFrom).toBe(2)
    expect(match.previewTo).toBe(8)
  })
})

describe('generation 回显', () => {
  it('opts.generation 回显到每个事件', async () => {
    const events = await run([mdFile('a.md', 'hit')], 'hit', { generation: 7 })
    expect(events.length).toBeGreaterThan(0)
    expect(events.every((event) => event.generation === 7)).toBe(true)
  })

  it('未传 generation → 事件不带该键', async () => {
    const events = await run([mdFile('a.md', 'hit')], 'hit')
    expect(events.every((event) => !('generation' in event))).toBe(true)
  })
})

describe('终态语义（QA emit 契约）', () => {
  it('终态（done）之后不再 emit 任何事件', async () => {
    const events = await run([mdFile('a.md', 'hit')], 'hit')
    const terminalIndex = events.findIndex((event) => event.type === 'done')
    expect(terminalIndex).toBe(events.length - 1)
  })

  it('终态（invalid-query）之后不再 emit 任何事件', async () => {
    const events = await run([mdFile('a.md', 'hit')], '')
    expect(events).toHaveLength(1)
  })
})
