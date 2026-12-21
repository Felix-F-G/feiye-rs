import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const FIXTURES = new URL('../fixtures/', import.meta.url)

/** 读取 `tests/fixtures/` 根下的共用 fixture，例如 `basic.md`。 */
export function readFixture(name: string): string {
  return readFileSync(new URL(name, FIXTURES), 'utf8')
}

/** 读取 `tests/fixtures/markdown/` 下的语法样本。 */
export function readMarkdownFixture(name: string): string {
  return readFileSync(new URL(`markdown/${name}`, FIXTURES), 'utf8')
}

/** 解析后的绝对路径，便于 E2E 传给 page.addInitScript。 */
export function fixturePath(name: string): string {
  return fileURLToPath(new URL(name, FIXTURES))
}
