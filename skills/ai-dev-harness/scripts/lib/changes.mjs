// scripts/lib/changes.mjs
//
// Git 变更集合。支持工作区、暂存区、分支比较、提交比较，以及全仓审计模式。

import { lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from 'node:fs'
import { join, normalize, relative, sep } from 'node:path'
import { execute, validRelative } from './common.mjs'

const noRepo = /not a git repository/i

export function git(root, args, { optional = false } = {}) {
  const result = execute('git', ['--literal-pathspecs', ...args], root)
  if (result.error) throw new Error(`Git ${args[0]} 失败：${result.error.message}`, { cause: result.error })
  if (result.status === 0) return result.stdout
  if (optional && result.status === 1) return undefined
  throw new Error(`Git ${args[0]} 失败：${result.stderr.trim() || result.signal || result.status}`)
}

export function repository(root) {
  const result = execute('git', ['rev-parse', '--show-toplevel'], root)
  if (result.error?.code === 'ENOENT') return { state: 'no-git', reason: '找不到 Git' }
  if (result.error) throw result.error
  if (result.status !== 0 && noRepo.test(result.stderr)) return { state: 'no-git', reason: '项目没有 Git 仓库' }
  if (result.status !== 0) throw new Error(result.stderr.trim() || '无法读取 Git 仓库')
  const top = normalize(result.stdout.trim())
  if (realpathSync(root) !== realpathSync(top)) {
    return { state: 'not-root', reason: `请使用 Git 仓库根目录 ${top}` }
  }
  return { state: 'ready' }
}

function resolveCommit(root, ref) {
  const result = execute('git', ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], root)
  if (result.error) throw result.error
  if (result.status === 0) return result.stdout.trim()
  if (result.status === 1) return undefined
  throw new Error(`Git 无法解析引用 ${ref}：${result.stderr.trim() || result.status}`)
}

function fields(output) {
  return output.split('\0').filter(part => part !== '')
}

function trackedChanges(root, args, source, before, after) {
  const items = fields(git(root, ['diff', '--name-status', '-z', '--no-ext-diff', '--no-textconv', '--no-renames', ...args, '--']))
  const changes = []
  for (let index = 0; index < items.length; index += 2) {
    const [status, path] = items.slice(index, index + 2)
    if (!validRelative(path)) throw new Error(`无法检查 Git 路径 ${JSON.stringify(path)}`)
    if (status === 'U') throw new Error(`请先解决合并冲突：${path}`)
    if (!['A', 'D', 'M', 'T'].includes(status)) throw new Error(`未知的 Git 变更类型 ${status}：${path}`)
    changes.push({ path, status, source, before, after })
  }
  return changes
}

/** 全仓扫描：工作区里所有未被忽略的文件都作为候选项。 */
function auditChanges(root, config) {
  const out = []
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const item of entries) {
      if (item.isDirectory() && config.ignoreDirs.includes(item.name)) continue
      const full = join(dir, item.name)
      if (item.isDirectory()) walk(full)
      else if (item.isFile()) {
        const path = relative(root, full).split(sep).join('/')
        out.push({ path, status: 'M', source: 'audit', before: undefined, after: 'worktree' })
      }
    }
  }
  walk(root)
  return out
}

/**
 * 收集本次要检查的变更集合。
 *
 * 两种模式：
 * - diff 模式（默认）：只看本次改动，历史遗留不计入，避免老项目一接入就有大量告警。
 * - audit 模式（--audit）：扫描工作区全部文件，回答"这个仓库现在健康吗"，用于体检与定期扫描。
 */
export function changeSet(root, options, config) {
  if (options.head && !options.base) throw new Error('--head 需要 --base')
  if (options.staged && (options.head || options.base)) throw new Error('--staged 与 --head / --base 不能同时使用')
  if (options.audit && (options.base || options.head || options.staged)) {
    throw new Error('--audit 扫描工作区全部文件，不能与 --base / --head / --staged 同时使用')
  }
  if (options.files && (options.base || options.head || options.staged || options.audit)) {
    throw new Error('--files 仅用于计划阶段')
  }

  if (options.files) {
    const files = [...new Set(options.files.map(path => path.replaceAll('\\', '/').replace(/^\.\//, '')))]
    if (!files.every(path => validRelative(path))) throw new Error('--files 需要相对于仓库根目录的路径')
    return { state: 'ready', source: 'plan', changes: files.map(path => ({ path, status: '?', source: 'plan' })) }
  }

  if (options.audit) {
    return { state: 'ready', source: 'audit', changes: auditChanges(root, config) }
  }

  const repo = repository(root)
  if (repo.state === 'not-root') return { ...repo, changes: [] }
  if (repo.state === 'no-git') {
    // 没有 Git 时退化为全仓审计，而不是直接失败。
    return { state: 'ready', source: 'audit-no-git', changes: auditChanges(root, config), degraded: true }
  }

  const head = resolveCommit(root, options.head ?? 'HEAD')
  const requestedBase = options.base ? resolveCommit(root, options.base) : undefined
  if (options.base && !requestedBase) {
    return { state: 'invalid-base', reason: `找不到基线 ${options.base}`, changes: [] }
  }
  if (!head && (options.base || options.head || !options.staged)) {
    return { state: 'no-head', reason: '缺少可比较的提交，首次提交可用 --staged', changes: [] }
  }

  const mergeBase = requestedBase ? git(root, ['merge-base', requestedBase, head], { optional: true })?.trim() : undefined
  if (requestedBase && !mergeBase) {
    return { state: 'no-merge-base', reason: '找不到共同祖先，请检查分支和浅克隆深度', changes: [] }
  }

  const committed = mergeBase ? trackedChanges(root, [mergeBase, head], 'committed', mergeBase, head) : []
  if (options.head) return { state: 'ready', source: 'commits', changes: committed, mergeBase, head, requestedBase }

  const staged = trackedChanges(root, ['--cached'], 'index', head, 'index')
  if (options.staged) return { state: 'ready', source: 'index', changes: staged, head }

  const unstaged = trackedChanges(root, [], 'worktree', 'index', 'worktree')
  const untracked = fields(git(root, ['ls-files', '--others', '--exclude-standard', '-z']))
    .map(path => ({ path, status: 'A', source: 'untracked', after: 'worktree' }))
  return {
    state: 'ready',
    source: mergeBase ? 'branch-and-worktree' : 'worktree',
    changes: [...committed, ...staged, ...unstaged, ...untracked], mergeBase, head, requestedBase,
  }
}

export function readAt(root, ref, path, { optional = false } = {}) {
  if (ref === undefined) return undefined
  if (!validRelative(path)) throw new Error(`无法读取路径 ${JSON.stringify(path)}`)
  if (ref === 'worktree') {
    const full = join(root, path)
    try {
      const info = lstatSync(full)
      if (info.isSymbolicLink()) return readlinkSync(full)
      if (info.isDirectory()) return undefined
      if (!info.isFile()) throw new Error(`不支持的文件类型：${path}`)
      return readFileSync(full, 'utf8')
    } catch (error) {
      if (optional && error.code === 'ENOENT') return undefined
      throw error
    }
  }
  if (optional) {
    const listing = ref === 'index' ? ['ls-files', '--stage', '-z', '--', path] : ['ls-tree', '-z', ref, '--', path]
    if (!git(root, listing)) return undefined
  }
  return git(root, ['show', ref === 'index' ? `:${path}` : `${ref}:${path}`])
}

export function changeReader(root) {
  const cache = new Map()
  return (change, side) => {
    if (side === 'before' && change.status === 'A' || side === 'after' && change.status === 'D') return undefined
    const ref = change[side]
    if (ref === undefined) return undefined
    const key = `${ref}\0${change.path}`
    if (!cache.has(key)) cache.set(key, readAt(root, ref, change.path, { optional: true }))
    return cache.get(key)
  }
}
