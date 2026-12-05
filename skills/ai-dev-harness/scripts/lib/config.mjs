// scripts/lib/config.mjs
//
// 配置、目录遍历、根目录白名单、文件分类。零配置可用。

import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, extname, basename } from 'node:path'
import { GUIDE_DIR, entry, object, parseJson, readOptional, validRelative } from './common.mjs'

export const configPath = `${GUIDE_DIR}/config.json`

const SEVERITY = {
  // 结构
  rootWhitelist: 'warn',
  nameBlacklist: 'error',
  dirDepth: 'warn',
  fileLines: 'warn',
  layerReadme: 'warn',
  layerDirection: 'error',
  // 收尾
  scratchTracked: 'error',
  debugResidue: 'warn',
  focusedTest: 'error',
  skippedTest: 'warn',
  bareTodo: 'warn',
  errorSwallow: 'error',
  weakenedTest: 'warn',
  logIndex: 'warn',
  evidenceManifest: 'warn',
  archiveReadme: 'warn',
  readmePlaceholder: 'warn',
}

export const DEFAULTS = {
  version: 3,
  // 源码根候选，按顺序取第一个存在的
  sourceRoots: ['src', 'app', 'lib', 'source', 'internal', 'pkg'],
  // 分层顺序：靠前的层不得依赖靠后的层。只检查实际出现的层。
  layers: ['shared', 'domain', 'application', 'infra', 'interfaces'],
  // 别名前缀，映射到源码根。@/interfaces/api → src/interfaces/api
  aliases: ['@/', '~/'],
  limits: { maxFileLines: 300, maxFunctionLines: 50, maxParams: 4, maxDirDepth: 4 },
  // Q1 阈值：改动文件数 > 此值即 T2
  multiFileThreshold: 2,
  ignoreDirs: [
    '.git', 'node_modules', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt',
    '.turbo', '.cache', '.venv', 'venv', '__pycache__', 'target', 'vendor',
    'bin', 'obj', GUIDE_DIR, '.dsh', '.agents',
  ],
  sourceExt: [
    '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.mts', '.cts', '.vue', '.svelte',
    '.py', '.go', '.rs', '.java', '.kt', '.cs', '.rb', '.php', '.swift',
  ],
  testExt: [
    '.test.js', '.test.ts', '.test.tsx', '.test.jsx', '.test.mjs',
    '.spec.js', '.spec.ts', '.spec.tsx', '.spec.mjs',
    '_test.py', '_test.go',
  ],
  rootWhitelistExtra: [],
  strictRoot: false,
  // 敏感域：命中即至少 T3。用户可在 config 里追加。
  riskPaths: [
    '(^|/)(auth|authn|authz|authorization|permissions?|rbac|acl|tokens?|oauth|sso|sessions?)(?=[./_-]|$)',
    '(^|/)(payments?|billing|invoices?|refunds?|wallet|pricing|money|tax)(?=[./_-]|$)',
    '(^|/)(concurrency|mutex|locks?|transactions?|queues?|workers?)(?=[./_-]|$)',
    '(^|/)(secrets?|credentials?|crypto|keys?)(?=[./_-]|$)',
    '(^|/)(migrations?|schemas?|contracts?)(/|$)',
    '\\.(sql|graphql|gql|proto|avsc|thrift)$',
    '(^|/)(openapi|swagger|asyncapi)[._-]',
    '(^|/)(Dockerfile|docker-compose\\.ya?ml)$',
    '(^|/)(package-lock\\.json|pnpm-lock\\.yaml|yarn\\.lock|Cargo\\.lock|go\\.sum|uv\\.lock|poetry\\.lock)$',
  ],
  severity: SEVERITY,
  commands: {},
}

/** 根目录内置白名单：固定名配置文件与顶层文档。 */
export const ROOT_WHITELIST = new Set([
  'readme.md', 'readme', 'agents.md', 'claude.md', 'gemini.md', 'project_status.md',
  'changelog.md', 'contributing.md', 'code_of_conduct.md', 'security.md',
  'license', 'license.md', 'license.txt', 'notice', 'notice.md',
  'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  'yarn.lock', 'bun.lock', 'bun.lockb', 'go.sum', 'go.mod', 'cargo.toml', 'cargo.lock',
  'tsconfig.json', 'tsconfig.build.json', 'jsconfig.json', 'deno.json',
  'vite.config.ts', 'vite.config.js', 'vite.config.mjs',
  'vitest.config.ts', 'vitest.config.js', 'vitest.config.mjs',
  'jest.config.js', 'jest.config.ts', 'jest.config.mjs', 'jest.config.cjs',
  'playwright.config.ts', 'playwright.config.js',
  'eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs',
  '.eslintrc', '.eslintrc.json', '.eslintrc.cjs', '.eslintrc.js',
  '.prettierrc', '.prettierrc.json', '.prettierrc.js', 'prettier.config.js',
  'biome.json', 'oxlint.json', '.oxlintrc.json',
  '.gitignore', '.gitattributes', '.editorconfig', '.npmrc', '.nvmrc',
  '.python-version', '.tool-versions', '.babelrc', '.browserslistrc',
  'dockerfile', 'docker-compose.yml', 'docker-compose.yaml', '.dockerignore',
  'makefile', 'justfile', 'taskfile.yml',
  'pyproject.toml', 'requirements.txt', 'requirements-dev.txt', 'setup.py', 'setup.cfg',
  'poetry.lock', 'uv.lock', 'pipfile', 'pipfile.lock', 'tox.ini', 'mypy.ini',
  'pytest.ini', 'ruff.toml', '.ruff.toml', 'noxfile.py',
  '.env', '.env.example', '.env.local', '.env.development', '.env.production',
  'renovate.json', '.commitlintrc', '.commitlintrc.json', '.lintstagedrc',
  '.gitlab-ci.yml', '.travis.yml', 'lerna.json', 'nx.json', 'turbo.json',
  'index.html', 'favicon.ico', 'robots.txt', 'manifest.json',
])

/** 一旦出现就会永久存在、最终变成第二个代码库的名字。 */
export const NAME_BLACKLIST = [
  /^old$/i, /^backup$/i, /^bak$/i, /^temp$/i, /^tmp$/i, /^misc$/i, /^new$/i,
  /^v[0-9]+$/, /^新建文件夹$/, /^未命名/, /^untitled/i,
  /[\s_-]copy(\.|$)/i, /\.bak$/i, /\.orig$/i, /~$/, /\(\d+\)\./,
  /^utils?\d+\./i, /^test\d+\./i,
]

function isPlainObject(value) {
  return object(value)
}

function deepMerge(base, override) {
  if (!isPlainObject(override)) return override === undefined ? base : override
  const out = { ...base }
  for (const [key, value] of Object.entries(override)) {
    out[key] = isPlainObject(value) && isPlainObject(base[key])
      ? deepMerge(base[key], value)
      : value
  }
  return out
}

function requireField(ok, path, expected) {
  if (!ok) throw new Error(`${configPath} 的 ${path} 应为${expected}`)
}

export function validateConfig(raw) {
  requireField(isPlainObject(raw), '根对象', '对象')
  const config = deepMerge(DEFAULTS, raw)
  requireField(config.version === DEFAULTS.version, 'version', `受支持的版本（当前为 ${DEFAULTS.version}）`)
  requireField(Array.isArray(config.sourceRoots) && config.sourceRoots.length > 0
    && config.sourceRoots.every(path => validRelative(path, { dot: true })), 'sourceRoots', '相对目录列表')
  for (const key of ['layers', 'ignoreDirs', 'aliases', 'rootWhitelistExtra']) {
    requireField(Array.isArray(config[key]) && config[key].every(item => typeof item === 'string'),
      key, '字符串列表')
  }
  requireField(Array.isArray(config.sourceExt) && Array.isArray(config.testExt), 'sourceExt / testExt', '字符串列表')
  for (const [key, value] of Object.entries(config.limits)) {
    requireField(Number.isSafeInteger(value) && value > 0, `limits.${key}`, '正整数')
  }
  requireField(Number.isSafeInteger(config.multiFileThreshold) && config.multiFileThreshold >= 1,
    'multiFileThreshold', '正整数')
  for (const [key, value] of Object.entries(config.severity)) {
    requireField(['error', 'warn', 'off'].includes(value), `severity.${key}`, 'error、warn 或 off')
  }
  requireField(Array.isArray(config.riskPaths) && config.riskPaths.every(pattern => {
    try { new RegExp(pattern, 'i'); return true } catch { return false }
  }), 'riskPaths', '有效的正则表达式列表')
  return config
}

/**
 * 读取项目配置。
 * @param root 项目根
 * @param read 可选的自定义读取器（--trusted-base 从基线提交读取时使用）
 */
export function loadConfig(root, read) {
  const text = read ? read(configPath) : readOptional(join(root, configPath))
  if (text === undefined) return DEFAULTS
  return validateConfig(parseJson(text.replace(/^\uFEFF/, ''), configPath))
}

/** 递归遍历，跳过忽略目录。 */
export function walk(root, config, dir = root, depth = 0, out = []) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const item of entries) {
    if (item.isDirectory() && config.ignoreDirs.includes(item.name)) continue
    const full = join(dir, item.name)
    if (item.isDirectory()) {
      out.push({ path: full, type: 'dir', depth })
      walk(root, config, full, depth + 1, out)
    } else if (item.isFile()) {
      out.push({ path: full, type: 'file', depth })
    }
  }
  return out
}

export function detectSourceRoot(root, config) {
  for (const candidate of config.sourceRoots) {
    if (entry(root, candidate)?.isDirectory()) return candidate
  }
  return undefined
}

export function isTestFile(path, config) {
  return config.testExt.some(ext => path.endsWith(ext))
    || /(^|\/)(tests?|__tests__|spec|specs)\//.test(path)
}

export function isSourceFile(path, config) {
  return config.sourceExt.includes(extname(path))
}

/**
 * 工具文件不参与内容类扫描：脚本里必然出现待检测的模式字面量，
 * 否则会自己举报自己，产生永远无法消除的噪音。
 */
export function isToolingFile(path) {
  const normalized = path.replace(/\\/g, '/')
  if (normalized.startsWith(`${GUIDE_DIR}/`)) return true
  if (/^scripts\//.test(normalized)) return true
  if (/\.config\.(m?js|cjs|ts|mts)$/.test(normalized)) return true
  return false
}

export function isRootFile(path) {
  return !path.replace(/\\/g, '/').includes('/')
}

export function rootAllowed(path, config) {
  const name = basename(path).toLowerCase()
  if (ROOT_WHITELIST.has(name)) return true
  return config.rootWhitelistExtra.some(extra => extra.toLowerCase() === name)
}

/** 探测技术栈与可用的验证命令。 */
export function detectStack(root, has) {
  const commands = {}
  const pkgText = readOptional(join(root, 'package.json'))
  if (pkgText !== undefined) {
    const data = parseJson(pkgText, 'package.json')
    if (!object(data)) throw new Error('package.json 的根应为对象')
    const manager = ['pnpm', 'yarn', 'bun', 'npm'].find(name => String(data.packageManager ?? '').startsWith(name + '@'))
      ?? (has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : (has('bun.lock') || has('bun.lockb')) ? 'bun' : 'npm')
    for (const name of ['test', 'lint']) {
      const script = data.scripts?.[name]
      if (typeof script === 'string' && script.trim() && !/no test specified|^echo\b/i.test(script.trim())) {
        commands[name] = { command: manager, args: ['run', name] }
      }
    }
    const framework = ['next', 'nuxt', 'vite', 'react', 'vue', 'svelte', 'express', 'fastify', 'koa', 'hono']
      .find(name => data.dependencies?.[name] ?? data.devDependencies?.[name])
    return {
      kind: 'node',
      label: ['Node.js', manager, framework].filter(Boolean).join(' / '),
      name: data.name,
      commands,
    }
  }
  if (has('go.mod')) {
    return {
      kind: 'go', label: 'Go', commands: {
        test: { command: 'go', args: ['test', './...'] },
        lint: { command: 'go', args: ['vet', './...'] },
      },
    }
  }
  if (has('Cargo.toml')) {
    return { kind: 'rust', label: 'Rust', commands: { test: { command: 'cargo', args: ['test'] } } }
  }
  if (has('pyproject.toml') || has('requirements.txt') || has('setup.py')) {
    const pyproject = readOptional(join(root, 'pyproject.toml')) ?? ''
    const detected = {}
    if (has('pytest.ini') || /\[tool\.pytest/.test(pyproject) || has('tests')) {
      detected.test = has('uv.lock') ? { command: 'uv', args: ['run', 'pytest'] } : { command: 'python', args: ['-m', 'pytest'] }
    }
    if (has('ruff.toml') || has('.ruff.toml') || /\[tool\.ruff/.test(pyproject)) {
      detected.lint = has('uv.lock') ? { command: 'uv', args: ['run', 'ruff', 'check', '.'] } : { command: 'ruff', args: ['check', '.'] }
    }
    return { kind: 'python', label: 'Python', commands: detected }
  }
  if (has('pom.xml')) {
    return { kind: 'java', label: 'Java / Maven', commands: { test: { command: 'mvn', args: ['test'] } } }
  }
  return { kind: 'generic', label: '未识别（通用配置）', commands: {} }
}

export function readProjectName(root) {
  const pkg = readOptional(join(root, 'package.json'))
  if (pkg !== undefined) {
    try {
      const name = JSON.parse(pkg)?.name
      if (typeof name === 'string' && name) return name
    } catch { /* 忽略，继续尝试其他来源 */ }
  }
  const pyproject = readOptional(join(root, 'pyproject.toml'))
  const pyName = pyproject?.match(/^name\s*=\s*["']([^"']+)["']/m)?.[1]
  if (pyName) return pyName
  const gomod = readOptional(join(root, 'go.mod'))
  const goName = gomod?.match(/^module\s+(\S+)/m)?.[1]
  if (goName) return goName
  return basename(root)
}

export function exists(root, path) {
  return existsSync(join(root, path))
}

export function readText(root, path) {
  return readFileSync(join(root, path), 'utf8')
}
