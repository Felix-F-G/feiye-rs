#!/usr/bin/env node
/**
 * Push the current git HEAD to a GitHub repository through `api.github.com` (feiye-rs, 2026-12-21;
 * adapted from the DSH-Plugin script, with bounded concurrency + recursive/incremental trees).
 *
 * Why: this Pod cannot reach `github.com:443` (git protocol blocked/timeout), while `api.github.com`
 * is reachable. This script publishes with the Git Data API: blobs -> tree -> commit -> update ref.
 * It does not need a local git remote and never writes the token anywhere.
 *
 * Environment:
 *   GITHUB_TOKEN   fine-grained token with Contents: read/write (and Workflows: read/write if the
 *                  tree contains .github/workflows/*; Administration: read/write for --meta)
 *   GITHUB_REPO    owner/repo (default: Felix-F-G/feiye-rs)
 *   GITHUB_BRANCH  branch to update (default: rewrite)
 *   GITHUB_MESSAGE optional commit message override (default: HEAD's subject/body)
 *
 * Usage: node scripts/github-push-api.mjs [--dry-run] [--meta] [--history] [--skip-workflows]
 *   --history replays the whole local commit history (every commit on the first-parent chain,
 *   with original message/author/date) instead of a single HEAD snapshot.
 *   --skip-workflows leaves `.github/workflows/*` out of the tree (token without Workflows permission).
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const API = 'https://api.github.com'
const DRY = process.argv.includes('--dry-run')
const META = process.argv.includes('--meta')
const HISTORY = process.argv.includes('--history')
const SKIP_WORKFLOWS = process.argv.includes('--skip-workflows')
const TOKEN = process.env.GITHUB_TOKEN
const REPO = process.env.GITHUB_REPO ?? 'Felix-F-G/feiye-rs'
const BRANCH = process.env.GITHUB_BRANCH ?? 'rewrite'
const messageOverride = process.env.GITHUB_MESSAGE
const CONCURRENCY = 4

if (!DRY && (typeof TOKEN !== 'string' || TOKEN.trim() === '')) {
  console.error('github-push-api: GITHUB_TOKEN is required (fine-grained token with Contents: read and write)')
  process.exit(2)
}

/** Run one git command in the repository and return its stdout (trimmed). */
function git(...args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim()
}

/** Call the GitHub API with the auth header; retry transport/5xx/rate-limit, never other 4xx. */
async function api(method, urlPath, body) {
  const attempts = 12
  let lastError
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await new Promise((resolve) => setTimeout(resolve, 120))
      const response = await fetch(`${API}${urlPath}`, {
        method,
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${TOKEN}`,
          'x-github-api-version': '2022-11-28',
          'user-agent': 'feiye-rs-publish',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      let parsed
      try {
        parsed = await response.json()
      } catch {
        parsed = undefined
      }
      const rateLimited =
        response.status === 429 ||
        (response.status === 403 && /rate limit|abuse|secondary/i.test(JSON.stringify(parsed ?? '')))
      if ((response.status >= 500 || rateLimited) && attempt + 1 < attempts) {
        lastError = `HTTP ${response.status}`
        await new Promise((resolve) => setTimeout(resolve, rateLimited ? 15000 : Math.min(30000, 1500 * 2 ** attempt)))
        continue
      }
      return { status: response.status, body: parsed }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
      if (attempt + 1 < attempts) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(30000, 1500 * 2 ** attempt)))
        continue
      }
    }
  }
  throw new Error(`GitHub API ${method} ${urlPath} failed after ${attempts} attempts: ${lastError}`)
}

/** Run async tasks with bounded concurrency (Pod egress dislikes bursts; memory-safe). */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next
      next += 1
      if (index >= items.length) return
      results[index] = await fn(items[index], index)
    }
  })
  await Promise.all(workers)
  return results
}

function listEntries(rev) {
  const entries = []
  for (const record of git('ls-tree', '-r', '-z', rev).split('\0')) {
    if (record === '') continue
    const tab = record.indexOf('\t')
    const meta = record.slice(0, tab).split(' ')
    const filePath = record.slice(tab + 1)
    if (meta[1] !== 'blob') continue
    if (SKIP_WORKFLOWS && filePath.startsWith('.github/workflows/')) continue
    entries.push({ path: filePath, mode: meta[0] === '100755' ? '100755' : '100644', localSha: meta[2] })
  }
  return entries
}

/** Upload (or reuse) one local blob; returns remote blob sha. */
const remoteBlob = new Map()
async function ensureBlob(localSha) {
  if (remoteBlob.has(localSha)) return remoteBlob.get(localSha)
  // 2026-12-31 修：GitHub 偶发 200 空体（body undefined）→ 原 `existing.body.sha` TypeError。
  // GET 最多重试 3 次；仍拿不到 sha 就当远端没有，走 POST 新建。
  let existing
  for (let attempt = 0; attempt < 3; attempt += 1) {
    existing = await api('GET', `/repos/${REPO}/git/blobs/${localSha}`)
    if (existing.status === 200 && existing.body !== undefined && typeof existing.body.sha === 'string') {
      remoteBlob.set(localSha, existing.body.sha)
      return existing.body.sha
    }
    if (existing.status !== 200) break
    await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)))
  }
  const bytes = execFileSync('git', ['cat-file', '-p', localSha], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 })
  const blob = await api('POST', `/repos/${REPO}/git/blobs`, { content: bytes.toString('base64'), encoding: 'base64' })
  if (blob.status !== 201) {
    throw new Error(`blob ${localSha.slice(0, 7)} failed: HTTP ${blob.status} ${JSON.stringify(blob.body).slice(0, 200)}`)
  }
  // 201 空体时 blob 其实已落库：再 GET 几次取 sha（拿不到才重抛，让上层重试）。
  if (blob.body === undefined || typeof blob.body.sha !== 'string') {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const confirmed = await api('GET', `/repos/${REPO}/git/blobs/${localSha}`)
      if (confirmed.status === 200 && confirmed.body !== undefined && typeof confirmed.body.sha === 'string') {
        remoteBlob.set(localSha, confirmed.body.sha)
        return confirmed.body.sha
      }
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)))
    }
    throw new Error(`blob ${localSha.slice(0, 7)} 201 空体且 GET 确认失败`)
  }
  remoteBlob.set(localSha, blob.body.sha)
  return blob.body.sha
}

/** Build a full tree recursively (subtree per directory) so no single tree request is too large. */
async function createFullTree(entries) {
  const root = new Map()
  for (const entry of entries) {
    const parts = entry.path.split('/')
    let node = root
    for (let i = 0; i < parts.length - 1; i += 1) {
      let child = node.get(parts[i])
      if (!(child instanceof Map)) {
        child = new Map()
        node.set(parts[i], child)
      }
      node = child
    }
    node.set(parts[parts.length - 1], entry)
  }
  async function walk(node) {
    const tree = []
    for (const [name, value] of node) {
      if (value instanceof Map) {
        const sha = await walk(value)
        tree.push({ path: name, mode: '040000', type: 'tree', sha })
      } else {
        const sha = await ensureBlob(value.localSha)
        tree.push({ path: name, mode: value.mode, type: 'blob', sha })
      }
    }
    const res = await api('POST', `/repos/${REPO}/git/trees`, { tree })
    if (res.status !== 201) {
      throw new Error(`tree failed: HTTP ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`)
    }
    return res.body.sha
  }
  return walk(root)
}

/** Incremental tree from a base tree: only changed/deleted paths. */
async function updateTree(baseTreeSha, prevEntries, nextEntries) {
  const prevMap = new Map(prevEntries.map((entry) => [entry.path, entry]))
  const nextMap = new Map(nextEntries.map((entry) => [entry.path, entry]))
  const tree = []
  for (const entry of nextEntries) {
    const prev = prevMap.get(entry.path)
    if (prev && prev.localSha === entry.localSha && prev.mode === entry.mode) continue
    tree.push({ path: entry.path, mode: entry.mode, type: 'blob', sha: await ensureBlob(entry.localSha) })
  }
  for (const prev of prevEntries) {
    if (!nextMap.has(prev.path)) tree.push({ path: prev.path, mode: prev.mode, type: 'blob', sha: null })
  }
  if (tree.length === 0) return baseTreeSha
  const res = await api('POST', `/repos/${REPO}/git/trees`, { base_tree: baseTreeSha, tree })
  // 2026-12-31 修：GitHub 偶发 201 空体（res.body undefined）→ 原 `res.body.sha` TypeError 崩掉整段推送。
  // 201 且 body 有 sha 才采信；201 空体/无 sha → 回退全量树（createFullTree，慢一点但安全）。
  if (res.status === 201 && res.body !== undefined && typeof res.body.sha === 'string') return res.body.sha
  if (res.status === 201 || res.status === 422) return createFullTree(nextEntries)
  throw new Error(`tree update failed: HTTP ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`)
}

const head = git('rev-parse', 'HEAD')
const shortHead = head.slice(0, 7)
console.log(`local HEAD: ${shortHead} (${git('log', '-1', '--format=%s', 'HEAD')})`)
const headEntries = listEntries('HEAD')
console.log(`HEAD has ${headEntries.length} files${SKIP_WORKFLOWS ? ' [.github/workflows/* skipped]' : ''}`)

if (DRY && !HISTORY) {
  console.log(`dry run: would push ${headEntries.length} files to ${REPO} (${BRANCH})`)
  for (const entry of headEntries.slice(0, 8)) console.log(`  ${entry.mode} ${entry.path}`)
  console.log('  ...')
  process.exit(0)
}

const commitList = HISTORY ? git('rev-list', '--first-parent', '--reverse', 'HEAD').split('\n').filter(Boolean) : [head]
if (DRY && HISTORY) {
  const unique = new Set()
  for (const sha of commitList) for (const entry of listEntries(sha)) unique.add(entry.localSha)
  console.log(`history dry run: ${commitList.length} commits, ${unique.size} unique blobs -> ${REPO} (${BRANCH})`)
  process.exit(0)
}

const repoInfo = await api('GET', `/repos/${REPO}`)
if (repoInfo.status !== 200) {
  console.error(`github-push-api: cannot read ${REPO}: HTTP ${repoInfo.status} ${JSON.stringify(repoInfo.body).slice(0, 200)}`)
  process.exit(1)
}
console.log(`repo: ${repoInfo.body.full_name} (${repoInfo.body.visibility}), branch: ${BRANCH}`)

let parentSha
const refInfo = await api('GET', `/repos/${REPO}/git/ref/heads/${BRANCH}`)
if (refInfo.status === 200) {
  parentSha = refInfo.body.object.sha
  console.log(`remote branch exists at ${parentSha.slice(0, 7)}`)
} else if (refInfo.status === 404 || refInfo.status === 409) {
  console.log('remote branch does not exist yet')
} else {
  console.error(`cannot read ref heads/${BRANCH}: HTTP ${refInfo.status} ${JSON.stringify(refInfo.body).slice(0, 200)}`)
  process.exit(1)
}

// Empty repository: the Git Data API refuses to create blobs before any commit exists.
// Bootstrap with the Contents API (first file -> first commit), then continue normally.
if (parentSha === undefined) {
  const seed = headEntries.find((entry) => entry.path === '.gitignore') ?? headEntries[0]
  const seedPut = await api('PUT', `/repos/${REPO}/contents/${encodeURIComponent(seed.path)}`, {
    message: 'chore: initial commit',
    content: readFileSync(path.join(ROOT, seed.path)).toString('base64'),
    branch: BRANCH,
  })
  if (seedPut.status !== 201) {
    console.error(`bootstrap empty repo failed: HTTP ${seedPut.status} ${JSON.stringify(seedPut.body).slice(0, 300)}`)
    process.exit(1)
  }
  parentSha = seedPut.body.commit.sha
  console.log(`bootstrap commit: ${parentSha.slice(0, 7)} (${seed.path})`)
}

if (HISTORY) {
  const unique = new Set()
  for (const sha of commitList) for (const entry of listEntries(sha)) unique.add(entry.localSha)
  const all = [...unique]
  let done = 0
  await mapLimit(all, CONCURRENCY, async (sha) => {
    await ensureBlob(sha)
    done += 1
    if (done % 100 === 0) console.log(`  blobs: ${done}/${all.length}`)
  })
  console.log(`blobs ready: ${all.length}`)

  let prevEntries = []
  let prevTree
  let prevCommit
  for (let index = 0; index < commitList.length; index += 1) {
    const sha = commitList[index]
    const entries = listEntries(sha)
    const meta = git('show', '-s', '--format=%an%n%ae%n%aI%n%cn%n%ce%n%cI', sha).split('\n')
    const message = git('show', '-s', '--format=%B', sha)
    let treeSha
    if (index === 0) treeSha = await createFullTree(entries)
    else treeSha = await updateTree(prevTree, prevEntries, entries)
    const commit = await api('POST', `/repos/${REPO}/git/commits`, {
      message,
      tree: treeSha,
      ...(prevCommit === undefined ? {} : { parents: [prevCommit] }),
      author: { name: meta[0], email: meta[1], date: meta[2] },
      committer: { name: meta[3], email: meta[4], date: meta[5] },
    })
    if (commit.status !== 201) {
      console.error(`commit ${sha.slice(0, 7)} failed: HTTP ${commit.status} ${JSON.stringify(commit.body).slice(0, 300)}`)
      process.exit(1)
    }
    prevTree = treeSha
    prevEntries = entries
    prevCommit = commit.body.sha
    console.log(`  commit ${index + 1}/${commitList.length}: ${sha.slice(0, 7)} -> ${prevCommit.slice(0, 7)}`)
  }
  let ref = await api('PATCH', `/repos/${REPO}/git/refs/heads/${BRANCH}`, { sha: prevCommit, force: true })
  if (ref.status === 404 || ref.status === 422) {
    ref = await api('POST', `/repos/${REPO}/git/refs`, { ref: `refs/heads/${BRANCH}`, sha: prevCommit })
  }
  if (ref.status !== 200 && ref.status !== 201) {
    console.error(`ref update failed: HTTP ${ref.status} ${JSON.stringify(ref.body).slice(0, 300)}`)
    process.exit(1)
  }
  console.log(`history pushed: ${REPO} ${BRANCH} -> ${prevCommit.slice(0, 7)} (${commitList.length} commits)`)
  console.log(`https://github.com/${REPO}/tree/${BRANCH}`)
  process.exit(0)
}

// Snapshot mode: push HEAD as one commit on top of the remote branch (if any).
// Pre-ensure all blobs with bounded concurrency before building the tree (tree walk is sequential).
{
  const unique = [...new Set(headEntries.map((entry) => entry.localSha))]
  let done = 0
  await mapLimit(unique, CONCURRENCY, async (sha) => {
    await ensureBlob(sha)
    done += 1
    if (done % 100 === 0) console.log(`  blobs: ${done}/${unique.length}`)
  })
  console.log(`blobs ready: ${unique.length}`)
}
const message = messageOverride ?? git('log', '-1', '--format=%B', 'HEAD')
const treeSha = await createFullTree(headEntries)
const commit = await api('POST', `/repos/${REPO}/git/commits`, {
  message,
  tree: treeSha,
  ...(parentSha === undefined ? {} : { parents: [parentSha] }),
})
if (commit.status !== 201) {
  console.error(`commit failed: HTTP ${commit.status} ${JSON.stringify(commit.body).slice(0, 300)}`)
  process.exit(1)
}
const ref = await api('PATCH', `/repos/${REPO}/git/refs/heads/${BRANCH}`, { sha: commit.body.sha, force: false })
if (ref.status !== 200 && ref.status !== 201) {
  console.error(`ref update failed: HTTP ${ref.status} ${JSON.stringify(ref.body).slice(0, 300)}`)
  process.exit(1)
}
console.log(`pushed: ${REPO} ${BRANCH} -> ${commit.body.sha.slice(0, 7)}`)
console.log(`https://github.com/${REPO}/tree/${BRANCH}`)

if (META) {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const patched = await api('PATCH', `/repos/${REPO}`, { description: pkg.description, homepage: pkg.homepage })
  if (patched.status === 200) console.log('meta: description + homepage set')
  else console.warn(`meta: description/homepage not set (HTTP ${patched.status}); needs Administration: write`)
  const topics = ['feiye', 'tauri', 'markdown', 'editor', 'rust']
  const topicResult = await api('PUT', `/repos/${REPO}/topics`, { names: topics })
  if (topicResult.status === 200) console.log(`meta: topics set (${topics.join(', ')})`)
  else console.warn(`meta: topics not set (HTTP ${topicResult.status})`)
}
