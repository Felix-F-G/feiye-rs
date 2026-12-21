import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  CODE_LANGUAGES,
  TEXT_LANGUAGE_LABEL,
  clearLanguageCache,
  findLanguage,
  languageLabel,
  loadLanguage,
  normalizeInfoLang,
  type CodeLanguage,
} from './languages'

afterEach(() => {
  clearLanguageCache()
})

describe('normalizeInfoLang：info string → 语言键', () => {
  test('大小写与首尾空白', () => {
    expect(normalizeInfoLang('js')).toBe('js')
    expect(normalizeInfoLang('  JS  ')).toBe('js')
    expect(normalizeInfoLang('Python')).toBe('python')
  })

  test('只取第一个词，后面的 title/行号不算', () => {
    expect(normalizeInfoLang('ts title="a.ts"')).toBe('ts')
    expect(normalizeInfoLang('cpp startFrom="12"')).toBe('cpp')
  })

  test('`{.js}` 与 `{.js .x}` 花括号写法', () => {
    expect(normalizeInfoLang('{.js}')).toBe('js')
    expect(normalizeInfoLang('{.js .extra}')).toBe('js')
  })

  test('空 info string、纯标点 → 空串', () => {
    expect(normalizeInfoLang('')).toBe('')
    expect(normalizeInfoLang(undefined)).toBe('')
    expect(normalizeInfoLang(null)).toBe('')
    expect(normalizeInfoLang('{.}')).toBe('')
  })
})

describe('findLanguage：别名表', () => {
  test.each([
    ['js', 'javascript'],
    ['javascript', 'javascript'],
    ['ts', 'typescript'],
    ['jsx', 'jsx'],
    ['tsx', 'tsx'],
    ['py', 'python'],
    ['rs', 'rust'],
    ['sh', 'shell'],
    ['bash', 'shell'],
    ['yml', 'yaml'],
    ['c++', 'cpp'],
    ['golang', 'go'],
    ['md', 'markdown'],
  ])('%s → %s', (alias, id) => {
    expect(findLanguage(alias)?.id).toBe(id)
  })

  test('未知语言返回 null（调用方降级纯文本）', () => {
    expect(findLanguage('foobar')).toBeNull()
    expect(findLanguage('')).toBeNull()
  })
})

describe('languageLabel：胶囊文案', () => {
  test('认识的用 label，不认识是「纯文本」', () => {
    expect(languageLabel('js')).toBe('JavaScript')
    expect(languageLabel('py')).toBe('Python')
    expect(languageLabel('foobar')).toBe(TEXT_LANGUAGE_LABEL)
    expect(TEXT_LANGUAGE_LABEL).toBe('纯文本')
    expect(languageLabel('')).toBe(TEXT_LANGUAGE_LABEL)
  })
})

describe('CODE_LANGUAGES：集合自身的一致性', () => {
  test('id 唯一、别名全小写、每个 id 都能被别名表找回', () => {
    const ids = CODE_LANGUAGES.map((language) => language.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const language of CODE_LANGUAGES) {
      for (const alias of language.aliases) {
        expect(alias).toBe(alias.toLowerCase())
        expect(findLanguage(alias)?.id).toBe(language.id)
      }
      expect(language.aliases).toContain(language.id)
    }
  })

  test('覆盖票面 v1 语言集', () => {
    const ids = new Set(CODE_LANGUAGES.map((language) => language.id))
    for (const id of [
      'javascript',
      'typescript',
      'jsx',
      'tsx',
      'json',
      'html',
      'css',
      'markdown',
      'python',
      'java',
      'c',
      'cpp',
      'rust',
      'go',
      'shell',
      'sql',
      'yaml',
      'diff',
    ]) {
      expect(ids.has(id)).toBe(true)
    }
  })
})

describe('loadLanguage：按需加载与降级契约', () => {
  test('同一语言只加载一次（记忆化，返回同一个 promise）', async () => {
    const language = findLanguage('js')!
    const first = loadLanguage(language)
    const second = loadLanguage(language)
    expect(second).toBe(first)
    const support = await first
    expect(support).not.toBeNull()
    expect(typeof support?.language.parser.parse).toBe('function')
  })

  test('加载失败吞成 null，不抛未捕获 rejection，且失败结果也缓存', async () => {
    const failing: CodeLanguage = {
      id: 'broken',
      label: 'Broken',
      aliases: ['broken'],
      load: vi.fn(() => Promise.reject(new Error('network down'))),
    }
    await expect(loadLanguage(failing)).resolves.toBeNull()
    await expect(loadLanguage(failing)).resolves.toBeNull()
    expect(failing.load).toHaveBeenCalledTimes(1)
  })
})
