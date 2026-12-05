// scripts/init.mjs
//
// 一条命令把整套约束装进项目。装完即可用。
//
// 用法：
//   node <skill>/scripts/init.mjs --root <项目>
//   node <skill>/scripts/init.mjs --root <项目> --audit         顺便跑一次全仓体检
//   node <skill>/scripts/init.mjs --root <项目> --dry-run       只打印计划
//   node <skill>/scripts/init.mjs --root <项目> --agents all    生成所有客户端入口
//   node <skill>/scripts/init.mjs --root <项目> --git-hook      安装 pre-commit
//   node <skill>/scripts/init.mjs --root <项目> --force         覆盖受管文件
//
// 安装规则：
// - 受管文件（.ai-harness/ 下）由 install.json 的哈希清单守护，用户改过的不会被覆盖。
// - AGENTS.md 等入口文件用托管段写入，标记之外的内容原样保留。
// - 重复运行是幂等的。

import { createHash, randomUUID } from 'node:crypto'
import {
  lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  cli, entry, GUIDE_DIR, json, object, parseArgs, parseJson, projectRoot, validRelative,
} from './lib/common.mjs'
import { git, repository } from './lib/changes.mjs'
import { configPath, detectStack, loadConfig, readProjectName } from './lib/config.mjs'
import {
  agentsSection, BEGIN, CLIENTS, END, GITHUB_WORKFLOW, PRE_COMMIT_HOOK,
} from './lib/install-content.mjs'

const PACKAGE_ROOT = fileURLToPath(new URL('../', import.meta.url))
const MANIFEST_PATH = `${GUIDE_DIR}/install.json`
const normalize = text => text.replace(/\r\n/g, '\n')

const hash = text => createHash('sha256').update(normalize(text)).digest('hex')

function safePath(root, path) {
  if (!validRelative(path)) throw new Error(`不安全的安装路径 ${path}`)
  let current = root
  for (const part of path.split('/')) {
    current = join(current, part)
    try {
      if (lstatSync(current).isSymbolicLink()) throw new Error(`安装目标经过符号链接：${path}`)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  return current
}

function existing(root, file) {
  try {
    return readFileSync(safePath(root, file), 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return undefined
  }
}

/** 在文件里替换或插入托管段，保留标记外的用户内容。 */
function markedContent(file, old, body) {
  const before = old ?? ''
  const eol = before.includes('\r\n') ? '\r\n' : '\n'
  const block = [BEGIN, body.trim(), END].join('\n').replaceAll('\n', eol)
  const starts = before.split(BEGIN).length - 1
  const ends = before.split(END).length - 1
  if (starts || ends) {
    const start = before.indexOf(BEGIN)
    const finish = before.indexOf(END)
    if (starts !== 1 || ends !== 1 || start > finish) throw new Error(`${file} 的托管标记不完整或重复`)
    return before.slice(0, start) + block + before.slice(finish + END.length)
  }
  if (!before.trim()) return block + eol
  // 已有内容：保留 frontmatter 在最前，托管段插在其后
  const prefix = before.match(/^\uFEFF?(?:---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$))?/)?.[0] ?? ''
  const boundary = prefix.endsWith('---') ? eol : ''
  return prefix + boundary + block + eol + eol + before.slice(prefix.length)
}

function loadManifest(root) {
  const text = existing(root, MANIFEST_PATH)
  if (text === undefined) return { files: {} }
  const manifest = parseJson(text.replace(/^\uFEFF/, ''), MANIFEST_PATH)
  if (!object(manifest) || manifest.version !== 1 || !object(manifest.files)
    || !Object.entries(manifest.files).every(([file, digest]) => validRelative(file)
      && typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest))) {
    throw new Error(`无法读取安装记录 ${MANIFEST_PATH}`)
  }
  return manifest
}

function chooseClients(root, input = 'auto') {
  const supported = Object.keys(CLIENTS)
  if (input === 'all') return supported
  if (input === 'none') return []
  if (input === 'auto') {
    return supported.filter(client => CLIENTS[client].detect.some(path => entry(root, path)))
  }
  const requested = [...new Set(input.split(','))]
  const unknown = requested.filter(client => !Object.hasOwn(CLIENTS, client))
  if (unknown.length > 0) throw new Error(`--agents 支持 auto、all、none 或 ${supported.join(',')}；未知：${unknown.join(',')}`)
  return requested
}

function chooseCi(root, mode, repo) {
  if (mode === 'github' || mode === 'none') return mode
  if (mode !== 'auto') throw new Error('--ci 支持 auto、github 或 none')
  if (entry(root, '.github/workflows')?.isDirectory()) return 'github'
  if (repo.state === 'ready') {
    const url = git(root, ['config', '--get', 'remote.origin.url'], { optional: true })?.trim() ?? ''
    if (/^(?:(?:https?|ssh):\/\/(?:[^/@]+@)?|git@)github\.com[:/]/i.test(url)) return 'github'
  }
  return 'none'
}

function installFile(root, item) {
  const path = safePath(root, item.file)
  mkdirSync(dirname(path), { recursive: true })
  const temp = join(dirname(path), `.harness-write-${randomUUID()}`)
  try {
    writeFileSync(temp, item.content, { encoding: 'utf8', flag: 'wx', mode: item.mode })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}

function main(args) {
  const options = parseArgs(args, {
    values: ['root', 'agents', 'ci'],
    flags: ['git-hook', 'dry-run', 'json', 'help', 'force', 'audit'],
  })
  if (options.help) {
    console.log('init.mjs --root DIR [--agents auto|all|none|LIST] [--ci auto|github|none]')
    console.log('        [--git-hook] [--audit] [--force] [--dry-run] [--json]')
    console.log('')
    console.log('  --agents LIST   claude,cursor,copilot,gemini,windsurf 的子集')
    console.log('  --audit         装完顺便跑一次全仓体检')
    console.log('  --force         覆盖受管文件（用户改过的默认不动）')
    return 0
  }

  const root = projectRoot(options.root)
  if (root === projectRoot(PACKAGE_ROOT)) throw new Error('--root 请指定项目，保留 skill 目录作为安装来源')

  const repo = repository(root)
  if (repo.state === 'not-root') throw new Error(repo.reason)

  const targets = chooseClients(root, options.agents)
  const ci = chooseCi(root, options.ci ?? 'auto', repo)
  const previous = loadManifest(root)
  const managed = new Map(Object.entries(previous.files))
  const plan = []
  const messages = []
  const skipped = []

  const put = (file, content, old = existing(root, file), mode = 0o644) => {
    if (old !== undefined && normalize(old) === normalize(content)) return
    plan.push({ file, content, mode })
  }

  /** 受管文件：若用户改过且未加 --force，跳过并报告。 */
  const own = (file, content) => {
    const old = existing(root, file)
    if (old !== undefined && hash(old) !== hash(content) && previous.files[file] !== hash(old) && !options.force) {
      skipped.push(file)
      return
    }
    put(file, content, old)
    managed.set(file, hash(content))
  }

  const mark = (file, body) => {
    const old = existing(root, file)
    put(file, markedContent(file, old, body), old)
  }

  // ---- 配置 ----
  const has = path => entry(root, path) !== undefined
  const stack = detectStack(root, has)
  const projectName = readProjectName(root)
  const existingConfig = existing(root, configPath)
  const config = existingConfig === undefined
    ? loadConfig(root)
    : loadConfig(root)
  const requestedLayers = Array.isArray(config.layers) && config.layers.length >= 2

  const defaultConfig = {
    version: config.version,
    sourceRoots: config.sourceRoots,
    layers: requestedLayers ? config.layers : [],
    multiFileThreshold: config.multiFileThreshold,
    limits: config.limits,
    commands: Object.keys(stack.commands).length > 0 ? stack.commands : config.commands,
  }

  if (existingConfig === undefined) {
    put(configPath, json(defaultConfig))
  } else if (previous.files[configPath] === hash(existingConfig)) {
    // 未被用户改过：随探测结果更新
    put(configPath, json({ ...defaultConfig, ...JSON.parse(existingConfig) }))
  } else {
    messages.push('保留已自定义的 .ai-harness/config.json')
  }

  // ---- 脚本与指南 ----
  const copyTree = (fromFolder, toFolder, extension) => {
    const dir = join(PACKAGE_ROOT, fromFolder)
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (item.isDirectory()) {
        if (item.name === 'node_modules') continue
        copyTree(join(fromFolder, item.name), `${toFolder}/${item.name}`, extension)
        continue
      }
      if (!item.name.endsWith(extension)) continue
      if (item.name === 'init.mjs') continue
      own(`${GUIDE_DIR}/${toFolder}/${item.name}`, readFileSync(join(dir, item.name), 'utf8'), 0o644)
    }
  }
  copyTree('scripts', 'scripts', '.mjs')
  copyTree('references', 'guides', '.md')

  // ---- 规则入口 ----
  const effectiveConfig = loadConfig(root)
  const shapeConfig = { ...effectiveConfig, commands: defaultConfig.commands }
  const section = agentsSection({
    stack: stack.label,
    config: { ...shapeConfig, layers: requestedLayers ? effectiveConfig.layers : [] },
    projectName,
  })
  mark('AGENTS.md', section)
  if (existing(root, 'AGENTS.override.md') !== undefined) mark('AGENTS.override.md', section)

  for (const target of targets) {
    const client = CLIENTS[target]
    if (client.shared) mark(client.path, client.content)
    else own(client.path, client.content + '\n')
  }

  // ---- CI ----
  if (ci === 'github') {
    own('.github/workflows/ai-dev-harness.yml', GITHUB_WORKFLOW)
    messages.push('GitHub Actions 已生成：PR 走差异门，每周一跑全仓体检。')
  } else {
    messages.push('未启用 GitHub Actions。可手动把 CI 指向 check.mjs --base/--head 或 --audit。')
  }

  // ---- Git Hook ----
  let gitHook = 'not-requested'
  if (options['git-hook']) {
    const file = '.git/hooks/pre-commit'
    if (repo.state !== 'ready' || entry(root, '.git')?.isDirectory() !== true) {
      gitHook = 'not-available'
    } else if (git(root, ['config', '--get', 'core.hooksPath'], { optional: true }) !== undefined) {
      gitHook = 'custom-hooks-path'
    } else {
      const old = existing(root, file)
      gitHook = old !== undefined && normalize(old) !== PRE_COMMIT_HOOK ? 'existing-hook' : 'installed'
      if (gitHook === 'installed') put(file, PRE_COMMIT_HOOK, old, 0o755)
    }
    if (gitHook !== 'installed') messages.push(`pre-commit 未接入（${gitHook}），请通过现有 Hook 或 CI 执行检查。`)
  }

  // ---- 文档骨架 ----
  for (const [file, content] of docsScaffold(projectName, effectiveConfig, stack)) {
    // 文档属于用户内容，只补缺不覆盖
    if (existing(root, file) === undefined) put(file, content)
  }

  put(MANIFEST_PATH, json({
    version: 1,
    files: Object.fromEntries([...managed].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
  }))

  if (!options['dry-run']) for (const item of plan) installFile(root, item)
  if (skipped.length > 0) {
    messages.push(`以下受管文件被本地修改过，已跳过（需要覆盖时加 --force）：${skipped.join('、')}`)
  }

  const result = {
    status: options['dry-run'] ? 'planned' : 'installed',
    root,
    stack: stack.label,
    clients: ['AGENTS.md', ...targets],
    ci,
    gitHook,
    commands: defaultConfig.commands,
    changed: plan.map(item => item.file),
    skipped,
    messages,
  }

  if (options.json) {
    console.log(json(result).trimEnd())
  } else {
    console.log(`ai-dev-harness · ${result.status} · ${stack.label}`)
    console.log(`规则入口：${result.clients.join('、')}；CI：${ci}；Git Hook：${gitHook}`)
    for (const file of result.changed) console.log(`  ${file}`)
    for (const message of messages) console.log(message)
    console.log('')
    console.log('接下来：')
    const steps = []
    steps.push(`在 AGENTS.md 顶部把「项目一句话」换成真实描述`)
    if (Object.keys(defaultConfig.commands).length === 0) steps.push('补上测试与 lint 命令（.ai-harness/config.json 的 commands）')
    steps.push(`跑差异检查：node ${GUIDE_DIR}/scripts/check.mjs`)
    steps.push(`跑一次全仓体检看现状：node ${GUIDE_DIR}/scripts/check.mjs --audit`)
    for (const [index, step] of steps.entries()) console.log(`  ${index + 1}. ${step}`)
  }
  return 0
}

/** 记录体系骨架。已存在的文件不覆盖。 */
function docsScaffold(projectName, config, stack) {
  const commands = config.commands ?? {}
  const testLine = commands.test ? `${commands.test.command} ${commands.test.args.join(' ')}` : '# 填写测试命令'
  const lintLine = commands.lint ? `${commands.lint.command} ${commands.lint.args.join(' ')}` : '# 填写 lint 命令'
  const layers = config.layers.length >= 2 ? config.layers : ['shared', 'domain', 'application', 'infra', 'interfaces']
  const layerTable = layers.map((layer, index) => {
    const next = layers[index + 1]
    return `| \`src/${layer}/\` | ${layer === 'domain' ? '纯业务规则与不变量，无 IO' : layer === 'infra' ? '数据库、外部 API、文件系统' : layer === 'interfaces' ? 'HTTP / CLI / UI 入口' : layer === 'shared' ? '无业务语义的工具' : '用例编排'} | ${next ? `可依赖 \`${layers.slice(index + 1).join('\` / \`')}\`` : '无业务依赖'} |`
  }).join('\n')

  return [
    ['docs/INDEX.md', `# 文档索引

| 文档 | 内容 |
|---|---|
| [harness/](harness/) | 规则细则（分级、错误处理、局部最优、测试、记录、清理、恢复、接手） |
| [architecture.md](architecture.md) | 模块地图、依赖方向、数据流 |
| [decisions/](decisions/) | 架构决策记录（ADR） |
| [log/](log/) | 开发日志，按 Issue 一份 |
| [evidence/](evidence/) | 验收证据，按 Issue 一个目录 |
| [traceability.md](traceability.md) | 需求追溯矩阵 |
| [pitfalls.md](pitfalls.md) | 踩坑记录 |
| [tech-debt.md](tech-debt.md) | 技术债账本 |
| [runbook.md](runbook.md) | 故障排查与回滚 |
| [checklists/](checklists/) | 提交前 / 接手检查清单 |
| [archive/](archive/) | 已归档的过程材料 |
| [handover.md](handover.md) | 交接包 |

> 文档里的命令必须能复制粘贴直接跑通。跑不通等于没有文档。
`],
    ['docs/architecture.md', `# 架构

最后更新：初始化
维护者：${projectName} 的维护者

## 模块地图

| 目录 | 职责 | 依赖约束 |
|---|---|---|
${layerTable}

## 数据流

\`\`\`
interfaces → application → domain
                 ↓
              infra（实现 domain 定义的端口）
\`\`\`

## 关键决策

见 \`docs/decisions/\`。每条必须写清：背景、备选方案、决定、代价。

> 代码变了这张地图没变，AI 就会照过期地图继续跑偏。每个迭代重新生成一次，并人工校正——AI 会把"现状"当成"设计意图"写进去。
`],
    ['docs/traceability.md', `# 需求追溯

一行一个需求，必须能一路追到底。断链就是交付缺口。

| 需求ID | 来源 | Issue | 代码/PR | 测试 | 证据 | 状态 |
|---|---|---|---|---|---|---|
| REQ-001 | | | | | | |

> 规则：没有需求 ID 的改动不许进主干。这条同时解决"功能膨胀"和"死代码堆积"——无主代码会立刻暴露。
`],
    ['docs/pitfalls.md', `# 踩坑记录

每条五段，缺一不可。**最重要的一行是「已固化到」**——不变成规则或检查项，三个月后一定重踩。

## #1 示例

- 现象：
- 根因：
- 解决：
- 如何避免复发：
- 已固化到：（哪条规则 / 哪个检查项 / 哪个测试）

写完真实记录后删除本节示例。
`],
    ['docs/tech-debt.md', `# 技术债账本

发现即记，不攒"重构专项"。每条必须写清触发偿还的条件，否则永远不还。

## TD-1 示例

- 位置：
- 成因：
- 风险：
- 触发偿还：
- 关联：

写完真实记录后删除本节示例。
`],
    ['docs/runbook.md', `# 运行手册

## 本地启动

\`\`\`bash
# 填写启动命令，确保可复制粘贴直接跑通
\`\`\`

## 测试与检查

\`\`\`bash
${testLine}
${lintLine}
node .ai-harness/scripts/check.mjs
node .ai-harness/scripts/check.mjs --audit
\`\`\`

## 部署

## 常见故障

| 现象 | 排查步骤 | 处理 |
|---|---|---|

## 回滚

\`\`\`bash
# 填写回滚命令
\`\`\`
`],
    ['docs/log/INDEX.md', `# 开发日志索引

| 日期 | Issue | 标题 | 涉及模块 | 文件 |
|---|---|---|---|---|

> 没有索引的日志等于日记，翻不动。
`],
    ['docs/templates/log-entry.md', `# YYYY-MM-DD ISSUE-NNN 标题

## 目标

一句话说明这次要达成什么。

## 做了什么

只写结论，不复述 diff。

## 关键决策

理由与代价，或链接到 ADR。

## 遇到的问题

链接到 \`docs/pitfalls.md\` 的条目编号。

## 遗留

链接到 \`docs/tech-debt.md\`。

## 下一步
`],
    ['docs/templates/adr.md', `# ADR-NNNN 标题

## 背景

什么情况迫使必须做决定。

## 备选方案

1. 方案 A —— 优点 / 缺点
2. 方案 B —— 优点 / 缺点
3. 方案 C —— 优点 / 缺点

## 决定

选了哪个，一句话说明。

## 后果

- 代价：
- 收益：
- 若将来条件变化（具体条件），需要重新评估。

> 只写"决定了什么"的决策记录没有价值。价值在排除了什么、代价是什么。
`],
    ['docs/templates/evidence-manifest.md', `# ISSUE-NNN 证据清单

| 验收项 | 证据文件 | 结论 |
|---|---|---|
| | | |

## 无法验证的部分

（必须显式写出，不能因为看不懂就放过）
`],
    ['docs/checklists/pre-pr.md', `# 提交前自检

## 范围

- [ ] 只改了允许范围内的文件
- [ ] 没有顺手改动其他文件

## 代码

- [ ] 无 console.log / debugger / 注释掉的代码块
- [ ] 无裸 TODO（必须是 TODO(#issue)）
- [ ] 无空 catch / catch 只打日志 / catch 返回默认值
- [ ] 无新增 as any 或类型断言压制

## 测试

- [ ] 新增逻辑有对应测试
- [ ] 补测试与改代码是分开的提交
- [ ] 全量测试通过，已贴原始输出

## 记录（T2 以上）

- [ ] docs/log/ 已写并登记 INDEX
- [ ] docs/traceability.md 已更新
- [ ] 非显然问题已写入 docs/pitfalls.md 并注明「已固化到」

## 机器检查

- [ ] \`node .ai-harness/scripts/check.mjs\`
- [ ] \`node .ai-harness/scripts/tier.mjs\` 判定级别与实际相符
`],
    ['docs/checklists/takeover.md', `# 接手检查清单

用于交付前或换人前，验证"陌生人能否安全地改这个项目"。

- [ ] 全新会话中，只看 README 能否把项目跑起来
- [ ] 给它一句小需求，能否在 15 分钟内定位到正确文件
- [ ] 追问次数 ≤ 1（问需求细节正常，问"代码在哪"是失败信号）
- [ ] 改完后测试能跑通，且没有破坏别处

结果与失败归因记入 \`docs/handover.md\`。
`],
    ['docs/handover.md', `# 交接包

## 怎么跑起来

\`\`\`bash
# 实测可复制的命令
\`\`\`

## 架构一句话

## 关键决策

（链接 ADR 列表）

## 已知缺口

（traceability 断链项 + tech-debt 未偿还项）

## 运维要点

（runbook 链接、关键指标、常见故障）

## 接手测试结果

- 执行时间：
- 环境：
- 需求：
- 定位耗时：
- 追问次数：
- 结果：通过 / 失败
- 发现的文档缺口：
`],
    ['PROJECT_STATUS.md', `# 项目状态

最后更新：初始化
当前阶段：未开始

## 已完成

## 进行中

## 阻塞

## 下一步
`],
    ['CHANGELOG.md', `# 变更日志

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [Unreleased]

### Added
### Changed
### Fixed
`],
  ]
}

cli(main)
