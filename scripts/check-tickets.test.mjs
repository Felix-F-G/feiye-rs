/**
 * check-tickets.mjs 回归样例（R0-4）：规则 1（票头三行 + Status 四值 + Blocked by 引用）与
 * 规则 2（done 票验收节不许留裸未勾框）各钉正反两面。
 *
 * 跑法：`node --test scripts/check-tickets.test.mjs`
 * 夹具只写系统临时目录，用毕即删；每条都整脚本子进程跑，判的是退出码与输出。
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = fileURLToPath(new URL('./check-tickets.mjs', import.meta.url))

/** 一张最小票：票头三行 + 验收节。 */
function ticket({ id = 'R1-1', status = 'pending', blockedBy = '—', scope = 'crates/host/**', acceptance = '- [ ] 占位' } = {}) {
  return `# ${id} 夹具票\n\n**Status:** ${status}\n**Blocked by:** ${blockedBy}\n**写区:** ${scope}\n\n## 验收标准\n\n${acceptance}\n`
}

function makeRoot(tickets, extra = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'fye-check-tickets-'))
  const dir = path.join(root, 'docs', 'tickets')
  mkdirSync(dir, { recursive: true })
  for (const [name, body] of Object.entries(tickets)) writeFileSync(path.join(dir, name), body)
  for (const [name, body] of Object.entries(extra)) {
    const target = path.join(root, name)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, body)
  }
  return root
}

function runChecker(root) {
  return spawnSync(process.execPath, [SCRIPT, root], { encoding: 'utf8' })
}

function runFixture(tickets, expectedStatus, extra = {}) {
  const root = makeRoot(tickets, extra)
  try {
    const run = runChecker(root)
    assert.equal(run.status, expectedStatus, `exit=${run.status}\nstdout=${run.stdout}\nstderr=${run.stderr}`)
    return run.stdout
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('合规票池通过（pending / in-progress / ready-for-human / done 各一）', () => {
  const out = runFixture(
    {
      'R0-1-a.md': ticket({ id: 'R0-1', status: 'pending' }),
      'R0-2-b.md': ticket({ id: 'R0-2', status: 'in-progress', blockedBy: 'R0-1' }),
      'R0-3-c.md': ticket({ id: 'R0-3', status: 'ready-for-human', blockedBy: 'R0-1、R0-2' }),
      'R1-1-d.md': ticket({
        id: 'R1-1',
        status: 'done',
        blockedBy: 'R0-1..R0-3',
        acceptance: '- [x] 已勾\n- [ ] 不做：本票不判性能',
      }),
      'README.md': '# 票池说明（不是票，不校验）\n',
    },
    0,
  )
  assert.match(out, /TICKETS_OK files=4/)
  assert.match(out, /in-progress 1/)
})

test('缺 Status / 非法 Status 即红', () => {
  const noStatus = runFixture({ 'R0-1-a.md': '# 票\n\n**Blocked by:** —\n**写区:** x\n' }, 1)
  assert.match(noStatus, /缺 \*\*Status:\*\* 行/)
  const badStatus = runFixture({ 'R0-1-a.md': ticket({ status: 'working' }) }, 1)
  assert.match(badStatus, /Status 不是四值之一/)
})

test('缺 Blocked by / 写区 即红', () => {
  const out = runFixture({ 'R0-1-a.md': '# 票\n\n**Status:** pending\n' }, 1)
  assert.match(out, /缺 \*\*Blocked by:\*\* 行/)
  assert.match(out, /缺 \*\*写区:\*\* 行/)
})

test('文件名认不出 R 票号即红', () => {
  const out = runFixture({ 'm1-1-old.md': ticket() }, 1)
  assert.match(out, /文件名认不出票号/)
})

test('Blocked by 引用不存在的票 / 自己 / 空通配即红', () => {
  const missing = runFixture({ 'R0-1-a.md': ticket({ blockedBy: 'R0-9' }) }, 1)
  assert.match(missing, /引用的票 R0-9 不存在/)
  const self = runFixture({ 'R0-1-a.md': ticket({ id: 'R0-1', blockedBy: 'R0-1' }) }, 1)
  assert.match(self, /Blocked by 引用了自己/)
  const wildcard = runFixture({ 'R0-1-a.md': ticket({ blockedBy: 'R5-*' }) }, 1)
  assert.match(wildcard, /通配 R5-\* 没有任何票匹配/)
  const wildcardOk = runFixture(
    { 'R0-1-a.md': ticket({ blockedBy: 'R1-*' }), 'R1-1-b.md': ticket({ id: 'R1-1' }) },
    0,
  )
  assert.match(wildcardOk, /TICKETS_OK/)
})

test('Blocked by 外部阻塞说明（文字）不按票号校验', () => {
  const out = runFixture({ 'R0-7-a.md': ticket({ id: 'R0-7', blockedBy: '锋哥创建新仓或补 admin token' }) }, 0)
  assert.match(out, /TICKETS_OK/)
})

test('done 票验收节留裸未勾框即红', () => {
  const out = runFixture(
    {
      'R1-1-a.md': ticket({
        id: 'R1-1',
        status: 'done',
        acceptance: '- [x] 已勾\n- [ ] 没做也没写理由',
      }),
    },
    1,
  )
  assert.match(out, /\[规则2\] R1-1: done 票验收节还有 1 个裸未勾框/)
})

test('done 票留框写明守卫词＋理由不算欠账', () => {
  for (const guard of ['不做：Linux 不做', '不判：真机项', '跳过：无 runner', '不适用：非 IPC', '未验：待 runner']) {
    const out = runFixture(
      { 'R1-1-a.md': ticket({ id: 'R1-1', status: 'done', acceptance: `- [ ] ${guard}` }) },
      0,
    )
    assert.match(out, /TICKETS_OK/)
  }
})

test('非 done 票的未勾框不算欠账；非验收节的框不进范围', () => {
  const out = runFixture(
    {
      'R1-1-a.md': ticket({ id: 'R1-1', status: 'in-progress', acceptance: '- [ ] 还没做' }),
      'R1-2-b.md': ticket({
        id: 'R1-2',
        status: 'done',
        acceptance: '- [x] 已勾\n\n## Notes\n\n- [ ] 笔记里的框不在验收节',
      }),
    },
    0,
  )
  assert.match(out, /TICKETS_OK/)
})

test('空票面目录与不存在目录都判红（门禁没跑起来不算通过）', () => {
  const empty = makeRoot({})
  try {
    assert.equal(runChecker(empty).status, 1)
  } finally {
    rmSync(empty, { recursive: true, force: true })
  }
  const root = mkdtempSync(path.join(tmpdir(), 'fye-check-tickets-missing-'))
  try {
    const run = runChecker(root)
    assert.equal(run.status, 1)
    assert.match(run.stdout, /票面目录不存在/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
