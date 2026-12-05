// scripts/lib/run-check.mjs
//
// tier.mjs 与 check.mjs 的共享实现。

import { changeReader, changeSet } from './changes.mjs'
import { classify, SIGNALS, tierActions } from './tiering.mjs'
import { detectSourceRoot, loadConfig } from './config.mjs'
import { directoryFindings, findingsFor } from './rules.mjs'
import { execute, json, parseArgs, projectRoot } from './common.mjs'

const TIER_OPTIONS = {
  values: ['root', 'base', 'head'],
  flags: ['staged', 'audit', 'json', 'help'],
  lists: ['files', 'signal'],
}

export function runTier(args) {
  const options = parseArgs(args, TIER_OPTIONS)
  if (options.help) {
    console.log('tier.mjs [--root DIR] [--base REF [--head REF] | --staged | --audit | --files PATH ...] [--signal SIGNAL ...] [--json]')
    console.log('')
    console.log('  --base REF     与某分支比较（推荐，变化最准确）')
    console.log('  --staged       只检查暂存区')
    console.log('  --audit        扫描全部文件，用于判定"首次接入大体量项目"')
    console.log('  --files ...    计划阶段手动指定预计改动文件')
    console.log('')
    console.log('信号（人工补充机器判不出来的风险）：' + SIGNALS.join('、'))
    return 0
  }
  const root = projectRoot(options.root)
  const signals = options.signal ?? []
  const unknown = signals.filter(signal => !SIGNALS.includes(signal))
  if (unknown.length > 0) throw new Error(`未知的 --signal：${unknown.join('、')}；可用：${SIGNALS.join('、')}`)

  const config = loadConfig(root)
  const set = changeSet(root, options, config)
  const result = classify(set, changeReader(root), config, signals)

  if (options.json) {
    console.log(json(result).trimEnd())
  } else {
    printTier(result)
  }
  return result.tier === 'UNKNOWN' ? 2 : 0
}

function printTier(result) {
  if (result.tier === 'UNKNOWN') {
    console.log(`无法判定：${result.message}`)
    return
  }
  if (result.tier === 'AUDIT') {
    console.log(`全仓体检 · ${result.files.length} 个文件（${result.source}）`)
    if (result.degraded) console.log('  注意：没有 Git 仓库，按工作区全量扫描')
    if (result.note) console.log(`  ${result.note}`)
    return
  }
  if (result.tier === 'NONE') {
    console.log('没有检测到改动（工作区干净）')
    console.log('  需要分级时指定 --base <分支> / --staged / --files <路径...>')
    return
  }
  console.log(`${result.tier} · ${result.label} · ${result.files.length} 个改动文件（${result.source}）`)
  if (result.degraded) console.log('  注意：没有 Git 仓库，本次按全仓审计处理，级别仅供参考')
  for (const reason of result.reasons) {
    console.log(`  ${reason.code} ${reason.message}：${reason.files.slice(0, 6).join('、')}${reason.files.length > 6 ? ' …' : ''}`)
  }
  console.log('')
  console.log('必做动作：')
  for (const [index, action] of tierActions(result.tier).entries()) console.log(`  ${index + 1}. ${action}`)
  if (result.note) console.log(`\n注意：${result.note}`)
}
export function runCheck(args, subset) {
  const options = parseArgs(args, {
    values: TIER_OPTIONS.values,
    flags: [...TIER_OPTIONS.flags, 'strict', 'verify', 'trusted-base'],
    lists: TIER_OPTIONS.lists,
  })
  if (options.help) {
    console.log('check.mjs [--root DIR] [--base REF [--head REF] | --staged | --audit] [--verify] [--strict] [--json]')
    console.log('')
    console.log('  --audit      全仓体检：回答"这个仓库现在健康吗"，用于接手老项目或定期扫描')
    console.log('  --strict     把所有启用中的级别提升为 error')
    console.log('  --verify     额外运行已识别的 lint 与 test 命令')
    console.log('  --trusted-base  CI 模式：从基线提交读取规则，防止 PR 自行放行')
    console.log('')
    console.log('退出码：0 通过（含仅有 warn）/ 1 有 error / 2 配置或环境问题')
    return 0
  }
  if (options.verify && (options.staged || options.head || options['trusted-base'])) {
    throw new Error('--verify 在工作区执行项目命令，请与提交比较模式分开运行')
  }

  const root = projectRoot(options.root)
  const config = loadConfig(root)
  const set = changeSet(root, options, config)
  if (set.state !== 'ready') {
    const response = { status: 'unknown', state: set.state, message: set.reason }
    if (options.json) console.log(json(response).trimEnd())
    else console.error(`无法完成检查：${set.reason}`)
    return 2
  }

  const read = changeReader(root)
  const sourceRoot = detectSourceRoot(root, config)
  const shape = { sourceRoot, layers: config.layers }
  const tier = classify(set, read, config)

  const findings = findingsFor(set, read, config, { strict: options.strict, subset, shape })
  // 分层 README 只能在目录层判定，diff 模式里仅当该层有文件改动时才报
  if (options.audit || set.source === 'audit-no-git') {
    findings.push(...directoryFindings(root, config, sourceRoot).map(item => ({
      ...item,
      severity: options.strict ? 'error' : item.severity,
    })))
  } else {
    const touchedLayers = new Set()
    for (const change of set.changes) {
      if (sourceRoot === undefined) break
      const parts = change.path.split('/')
      if (parts[0] !== sourceRoot || parts.length < 3) continue
      touchedLayers.add(parts[1])
    }
    if (touchedLayers.size > 0) {
      findings.push(...directoryFindings(root, config, sourceRoot)
        .filter(item => touchedLayers.has(item.detail))
        .map(item => ({ ...item, severity: options.strict ? 'error' : item.severity })))
    }
  }

  const blocked = findings.some(item => item.severity === 'error')
  const verification = options.verify && !blocked
    ? ['lint', 'test'].map(kind => projectCommand(root, kind, config.commands?.[kind]))
    : []
  const status = blocked || verification.some(run => run.status === 'fail') ? 'fail' : 'pass'
  const response = { status, tier, findings, verification }

  if (options.json) {
    console.log(json(response).trimEnd())
  } else {
    printTier(tier)
    for (const finding of findings) {
      const location = finding.line ? `${finding.path}:${finding.line}` : finding.path
      console.log(`[${finding.severity}] ${location} ${finding.rule} · ${finding.message}`)
    }
    for (const run of verification) {
      if (run.status === 'unconfigured') {
        console.log(`[${run.kind}] 未识别已配置命令，按项目现有文档验证并说明缺口`)
      } else {
        console.log(`[${run.kind}] ${run.command.join(' ')} · exit=${run.exitCode ?? 'unavailable'} · ${run.durationMs}ms`)
        for (const output of [run.stdout, run.stderr, run.error]) if (output?.trim()) console.log(output.trimEnd())
      }
    }
    const errors = findings.filter(item => item.severity === 'error').length
    const warns = findings.length - errors
    const scope = subset ? `（${subset}）` : ''
    const auditTag = options.audit ? '全仓体检' : '差异检查'
    console.log('')
    console.log(`${status === 'pass' ? '✓' : '✗'} ${auditTag}${scope} · ${errors} 个错误，${warns} 个提示`)
  }
  return status === 'pass' ? 0 : 1
}

const ALLOWED_BINS = new Set([
  'npm', 'pnpm', 'yarn', 'bun', 'python', 'python3', 'go', 'cargo',
  'uv', 'ruff', 'poetry', 'pytest', 'mvn', 'gradle', 'dotnet', 'make', 'node',
])

function projectCommand(root, kind, spec) {
  if (spec === undefined) return { kind, status: 'unconfigured' }
  if (!ALLOWED_BINS.has(spec.command)) throw new Error(`不支持的项目命令：${spec.command}`)
  const npmFamily = ['npm', 'pnpm', 'yarn'].includes(spec.command)
  const cmd = process.platform === 'win32' && npmFamily
    ? { command: 'cmd.exe', args: ['/d', '/c', `${spec.command}.cmd`, ...spec.args] }
    : spec
  const start = Date.now()
  const result = execute(cmd.command, cmd.args, root)
  return {
    kind,
    command: [spec.command, ...spec.args],
    status: result.status === 0 ? 'pass' : 'fail',
    exitCode: result.status,
    durationMs: Date.now() - start,
    stdout: result.stdout,
    stderr: result.stderr,
    error: result.error?.message,
  }
}
