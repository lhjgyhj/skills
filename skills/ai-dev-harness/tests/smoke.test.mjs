// tests/smoke.test.mjs
//
// 包内回归测试。覆盖：安装幂等、分级判据、差异基线、异常遮蔽、Python、别名导入、审计模式。
// 运行： node --test tests/smoke.test.mjs

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const INSTALLER = fileURLToPath(new URL('../scripts/init.mjs', import.meta.url))
const TEMP_ROOT = process.env.HARNESS_TEST_ROOT ?? tmpdir()
const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: join(TEMP_ROOT, `harness-test-${process.pid}.gitconfig`),
  GIT_CONFIG_NOSYSTEM: '1',
  LC_ALL: 'C',
}

function run(cwd, command, args, expected = 0) {
  const result = spawnSync(command, args, { cwd, env: ENV, encoding: 'utf8', windowsHide: true })
  assert.ifError(result.error)
  assert.equal(result.status, expected, `${command} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`)
  return result.stdout
}

function git(root, ...args) {
  return run(root, 'git', args).trim()
}

function fixture(t, { repo = true } = {}) {
  const root = mkdtempSync(join(TEMP_ROOT, 'ai-harness-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  if (repo) {
    git(root, 'init', '-q')
    git(root, 'config', 'user.name', 'Harness fixture')
    git(root, 'config', 'user.email', 'harness@example.invalid')
    git(root, 'config', 'commit.gpgsign', 'false')
  }
  return root
}

function put(root, file, value) {
  const path = join(root, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, value)
}

function get(root, file) {
  return readFileSync(join(root, file), 'utf8')
}

function install(root, ...flags) {
  return JSON.parse(run(root, process.execPath, [INSTALLER, '--root', root, '--json', ...flags]))
}

function tool(root, script, flags = [], expected = 0) {
  return JSON.parse(run(root, process.execPath, [join(root, '.ai-harness/scripts', script), '--json', ...flags], expected))
}

function commit(root, message) {
  git(root, 'add', '-A')
  git(root, 'commit', '--quiet', '-m', message)
  return git(root, 'rev-parse', 'HEAD')
}

// ---------- 安装 ----------

test('安装生成完整骨架，且重复运行幂等', (t) => {
  const root = fixture(t)
  const first = install(root)
  assert.equal(first.status, 'installed')
  assert.ok(first.changed.includes('AGENTS.md'))
  assert.ok(first.changed.includes('.ai-harness/config.json'))
  assert.ok(first.changed.includes('docs/INDEX.md'))
  assert.ok(existsSync(join(root, '.ai-harness/scripts/check.mjs')))
  assert.ok(existsSync(join(root, '.ai-harness/guides/errors.md')))

  const second = install(root)
  assert.deepEqual(second.changed, [], '重复安装不应再改任何文件')
})

test('用户改过的受管文件不会被覆盖，加 --force 才覆盖', (t) => {
  const root = fixture(t)
  install(root)
  const target = '.ai-harness/guides/tiers.md'
  put(root, target, '我自己的规则\n')
  const result = install(root)
  assert.equal(get(root, target), '我自己的规则\n')
  assert.ok(result.skipped.includes(target))

  install(root, '--force')
  assert.match(get(root, target), /分级/)
})

test('AGENTS.md 托管段之外的用户内容原样保留', (t) => {
  const root = fixture(t)
  const mine = '# 团队自有规范\n\n禁止直接改 main。\n'
  put(root, 'AGENTS.md', mine)
  install(root)
  const content = get(root, 'AGENTS.md')
  assert.ok(content.includes('<!-- ai-dev-harness:begin -->'))
  assert.ok(content.includes('# 团队自有规范'))
  assert.ok(content.includes('禁止直接改 main。'))

  // 再装一次不应重复插入托管段
  install(root)
  assert.equal(content.split('<!-- ai-dev-harness:begin -->').length, 2)
})

test('dry-run 不写任何文件', (t) => {
  const root = fixture(t)
  const result = install(root, '--dry-run')
  assert.equal(result.status, 'planned')
  assert.equal(existsSync(join(root, '.ai-harness')), false)
})

// ---------- 分级 ----------

test('分级：无改动 / 单文件 / 多文件 / 敏感路径 / 文本级', (t) => {
  const root = fixture(t)
  install(root)
  commit(root, 'baseline')

  assert.equal(tool(root, 'tier.mjs').tier, 'NONE')

  put(root, 'src/domain/a.ts', 'export const a = 1\n')
  assert.equal(tool(root, 'tier.mjs').tier, 'T1')

  put(root, 'src/domain/b.ts', 'export const b = 1\n')
  assert.equal(tool(root, 'tier.mjs').tier, 'T1', '2 个文件不应触发 T2（阈值为 2）')

  put(root, 'src/domain/c.ts', 'export const c = 1\n')
  assert.equal(tool(root, 'tier.mjs').tier, 'T2', '3 个文件应触发 T2')

  commit(root, 'multi')
  put(root, 'src/domain/auth-service.ts', 'export function login() {}\n')
  const sensitive = tool(root, 'tier.mjs')
  assert.equal(sensitive.tier, 'T3')
  assert.equal(sensitive.criteria.Q5, true)

  commit(root, 'auth')
  put(root, 'src/locales/zh-CN.json', '{"save":"删除"}\n')
  assert.equal(tool(root, 'tier.mjs').tier, 'T0', '单个文案资源应为 T0')
})

test('分级：删除文件与依赖变化升为 T3', (t) => {
  const root = fixture(t)
  put(root, 'package.json', '{"name":"demo","dependencies":{"lib":"1.0.0"}}\n')
  put(root, 'src/remove.ts', 'export const x = 1\n')
  install(root)
  commit(root, 'baseline')

  put(root, 'package.json', '{"name":"demo","dependencies":{"lib":"2.0.0"}}\n')
  const dep = tool(root, 'tier.mjs')
  assert.equal(dep.tier, 'T3')
  assert.equal(dep.criteria.Q2, true)

  commit(root, 'dep')
  git(root, 'rm', '-q', '--', 'src/remove.ts')
  const deleted = tool(root, 'tier.mjs')
  assert.equal(deleted.tier, 'T3')
  assert.equal(deleted.criteria.Q4, true)
  assert.ok(deleted.deleted.includes('src/remove.ts'))
})

test('无 Git 时退化为全仓扫描而不是直接报错', (t) => {
  const root = fixture(t, { repo: false })
  put(root, 'src/domain/a.ts', 'export const a = 1\n')
  install(root)
  const result = tool(root, 'tier.mjs')
  assert.equal(result.source, 'audit-no-git')
  assert.equal(result.degraded, true)
})

// ---------- 差异基线 ----------

test('历史遗留不计入差异检查，但全仓审计能查出来', (t) => {
  const root = fixture(t)
  put(root, 'src/domain/legacy.ts', 'export function f() { try { return 1 } catch (e) { return null } }\n')
  put(root, 'src/domain/noisy.ts', "// TODO fix\nconsole.log('debug')\n")
  install(root)
  commit(root, 'baseline')

  const diff = tool(root, 'check.mjs')
  assert.equal(diff.findings.length, 0, '已提交的历史问题不应出现在差异检查里')

  const audit = tool(root, 'check.mjs', ['--audit'], 1)
  const rules = audit.findings.map(item => item.rule)
  assert.ok(rules.includes('errorSwallow'))
  assert.ok(rules.includes('debugResidue'))
  assert.ok(rules.includes('bareTodo'))
})

// ---------- 规则 ----------

test('新引入的聚焦测试与空 catch 会阻断', (t) => {
  const root = fixture(t)
  install(root)
  commit(root, 'baseline')

  put(root, 'tests/a.test.mjs', "test.only('focus', () => {})\n")
  put(root, 'src/domain/bad.ts', 'export function f() { try { return 1 } catch (e) {} }\n')
  const result = tool(root, 'check.mjs', [], 1)
  const rules = result.findings.map(item => item.rule)
  assert.ok(rules.includes('focusedTest'))
  assert.ok(rules.includes('errorSwallow'))
})

test('Python 的空 except 会被检出', (t) => {
  const root = fixture(t)
  install(root)
  commit(root, 'baseline')
  put(root, 'py/bad.py', 'def f():\n    try:\n        return 1\n    except Exception:\n        pass\n')
  const result = tool(root, 'check.mjs', [], 1)
  assert.ok(result.findings.some(item => item.rule === 'errorSwallow' && item.path === 'py/bad.py'))
})

test('别名导入的反向依赖会被检出', (t) => {
  const root = fixture(t)
  put(root, '.ai-harness/config.json', JSON.stringify({
    version: 3,
    sourceRoots: ['src'],
    layers: ['shared', 'domain', 'application', 'infra', 'interfaces'],
  }, null, 2))
  put(root, 'src/interfaces/api.ts', 'export const x = 1\n')
  install(root)
  commit(root, 'baseline')
  put(root, 'src/domain/alias.ts', "import { x } from '@/interfaces/api'\nexport const bad = x\n")
  const result = tool(root, 'check.mjs', [], 1)
  assert.ok(result.findings.some(item => item.rule === 'layerDirection'))
})

test('相对路径的反向依赖会被检出', (t) => {
  const root = fixture(t)
  put(root, '.ai-harness/config.json', JSON.stringify({
    version: 3,
    sourceRoots: ['src'],
    layers: ['shared', 'domain', 'application', 'infra', 'interfaces'],
  }, null, 2))
  put(root, 'src/interfaces/api.ts', 'export const x = 1\n')
  install(root)
  commit(root, 'baseline')
  put(root, 'src/domain/relative.ts', "import { x } from '../interfaces/api'\nexport const bad = x\n")
  const result = tool(root, 'check.mjs', [], 1)
  assert.ok(result.findings.some(item => item.rule === 'layerDirection'))
})

test('断言被删改会提示复核', (t) => {
  const root = fixture(t)
  install(root)
  put(root, 'tests/b.test.mjs', 'test("x", () => {\n  expect(add(1, 2)).toBe(3)\n})\n')
  commit(root, 'with assertion')
  put(root, 'tests/b.test.mjs', 'test("x", () => {\n})\n')
  const result = tool(root, 'check.mjs', [], 0)
  assert.ok(result.findings.some(item => item.rule === 'weakenedTest'))
  assert.equal(result.findings.find(item => item.rule === 'weakenedTest').severity, 'warn')
})

test('根目录游离文件会提示（warn 不阻断）', (t) => {
  const root = fixture(t)
  install(root)
  commit(root, 'baseline')
  put(root, 'notes.txt', 'x\n')
  const result = tool(root, 'check.mjs', [], 0)
  assert.ok(result.findings.some(item => item.rule === 'rootWhitelist' && item.path === 'notes.txt'))
})

test('临时区文件被追踪时阻断', (t) => {
  const root = fixture(t)
  install(root)
  commit(root, 'baseline')
  put(root, 'scratch/probe.mjs', 'export const x = 1\n')
  const result = tool(root, 'check.mjs', [], 1)
  assert.ok(result.findings.some(item => item.rule === 'scratchTracked'))
})

test('工具脚本不会自己举报自己', (t) => {
  const root = fixture(t)
  install(root)
  commit(root, 'baseline')
  put(root, 'scripts/build.mjs', "// TODO(#1): later\nconsole.log('build')\n")
  const result = tool(root, 'check.mjs', [], 0)
  assert.equal(result.findings.filter(item => item.path.startsWith('scripts/')).length, 0)
})

test('--strict 把提示升级为错误', (t) => {
  const root = fixture(t)
  install(root)
  commit(root, 'baseline')
  put(root, 'notes.txt', 'x\n')
  assert.equal(tool(root, 'check.mjs', [], 0).status, 'pass')
  assert.equal(tool(root, 'check.mjs', ['--strict'], 1).status, 'fail')
})

test('配置错误返回 2 而不是 1', (t) => {
  const root = fixture(t)
  install(root)
  commit(root, 'baseline')
  put(root, '.ai-harness/config.json', '{ malformed }\n')
  const result = tool(root, 'check.mjs', [], 2)
  assert.match(result.message, /config\.json/)
})

test('--verify 执行项目命令并报告真实退出码', (t) => {
  const root = fixture(t)
  put(root, 'unit.mjs', 'console.log("actual test output")\n')
  put(root, 'package.json', JSON.stringify({
    name: 'demo',
    scripts: { test: 'node unit.mjs', lint: 'node --check unit.mjs' },
  }, null, 2))
  install(root)
  commit(root, 'baseline')
  const report = tool(root, 'check.mjs', ['--verify'])
  assert.deepEqual(report.verification.map(item => item.exitCode), [0, 0])
  assert.match(report.verification[1].stdout, /actual test output/)
})
