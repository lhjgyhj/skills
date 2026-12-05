// scripts/lib/tiering.mjs
//
// 改动分级。机器能判的自动判，判不了的明确交给人。
// 分级判据：Q1 文件数 / Q2 对外契约 / Q3 失败可观测性 / Q4 不可逆 / Q5 敏感域。

import { isDeepStrictEqual } from 'node:util'
import { object, parseJson } from './common.mjs'

const doc = /\.(?:md|txt|rst|adoc)$/i
const staticCode = /\.(?:[mc]?[jt]sx?|vue|svelte|py|go|rs|java|kt|cs)$/i
const moduleFile = /\.(?:[mc]?[jt]sx?)$/i
const typed = ['.ts', '.tsx', '.mts', '.cts']

export const SIGNALS = ['behavior', 'hard-to-observe', 'no-regression-test', 'contract', 'external-effect']

const ACTIONS = {
  NONE: ['没有改动可判定', '需要判定分级时指定 --base / --staged / --files'],
  T0: [
    '一句话确认意图：只改显示，还是连行为一起改',
    '只改该改的那一处，禁止顺手改动其他文件',
    '跑相关测试或肉眼确认（启动看一眼 / 截图）',
    '一句话汇报',
  ],
  T1: [
    '说明改什么、为什么（三行内）',
    '只改目标文件；发现需要改第二个文件就升级',
    '跑该模块测试并贴原始输出',
    '三行汇报',
    '理由非显然时在 log 里补一行',
  ],
  T2: [
    '输出落位计划表（文件 / 所在层 / 职责）并等确认',
    '涉及新类型或新接口时先交骨架，等确认',
    '实现，范围外文件一律不动',
    '补测试（与实现分开提交）',
    '自检：check + lint + 全量测试，贴原始输出',
    '记录：docs/log 一份 + traceability 对应行',
    '收尾：中间态清理、证据归档',
    '单审查（非实现者）',
    '六段汇报',
  ],
  T3: [
    'T2 全套',
    '开写前获得人工批准，不可逆操作必须单独确认',
    '先写回滚方案并实测',
    'ADR 记录背景 / 备选 / 决定 / 代价',
    '双审查（不同角度）',
    '证据门全项',
  ],
}

const LABELS = {
  T0: '文本级',
  T1: '单点修复',
  T2: '常规功能',
  T3: '高风险',
  NONE: '无改动',
  AUDIT: '全仓体检（不适用分级）',
}

/** 纯文本/文案资源：单个文件才可能是 T0。 */
const TEXT_PATH = /(^|\/)(i18n|locales?|lang|translations?|messages|strings)\//i
const TEXT_EXT = /\.(?:md|txt|rst|adoc|css|scss|less|sass|html)$/i

function isTextLevelPath(path) {
  return TEXT_PATH.test(path) || TEXT_EXT.test(path)
}

function packageManifest(text, file) {
  if (text === undefined) return {}
  const value = parseJson(text.replace(/^\uFEFF/, ''), file)
  if (!object(value)) throw new Error(`${file} 的根应为对象`)
  return value
}

const PACKAGE_FIELDS = [
  'dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies',
  'overrides', 'resolutions', 'engines', 'packageManager', 'exports', 'imports',
  'main', 'module', 'bin', 'types', 'typings', 'workspaces', 'type', 'name',
]

function packageChanged(change, read) {
  if (change.status !== 'M') return true
  const before = packageManifest(read(change, 'before'), change.path)
  const after = packageManifest(read(change, 'after'), change.path)
  return PACKAGE_FIELDS.some(field => !isDeepStrictEqual(before[field], after[field]))
}

function normalizeSignature(signature) {
  return signature.replace(/\s+/g, ' ').replace(/\s*([,:=()<>])\s*/g, '$1').trim()
}

/** 提取导出的函数签名与类型声明，用于判断对外契约是否变化。 */
function signatures(text, path) {
  if (text === undefined) return []
  const patterns = moduleFile.test(path)
    ? [
        /^\s*export\s+(?:default\s+)?(?:declare\s+)?(?:async\s+)?function\s*\*?\s*[\w$]*\s*(?:<[^;{}\n]+>)?\s*\([^)]*\)\s*(?::\s*[^;{\n]+)?/gm,
        /^\s*export\s+(?:declare\s+)?(?:const|let)\s+[\w$]+\s*(?::\s*[^=;\n]+)?\s*=\s*(?:async\s+)?(?:\([^)]*\)|[\w$]+)\s*(?::\s*[^=\n]+)?\s*=>/gm,
        /^\s*export\s+(?:type\s+)?\{[^}]+\}\s*(?:from\s*['"][^'"]+['"])?/gm,
        /^\s*export\s+\*(?:\s+as\s+[\w$]+)?\s+from\s+['"][^'"]+['"]/gm,
        /^\s*module\.exports\s*=\s*\{[^}]+\}/gm,
      ]
    : path.endsWith('.go') ? [/^func\s+(?:\([^)]*\)\s+)?[A-Z]\w*\s*(?:\[[^\]]*\])?\s*\([^)]*\)\s*[^\n{]*/gm]
      : path.endsWith('.rs') ? [/^\s*pub\s+(?:async\s+)?(?:unsafe\s+)?fn\s+\w+\s*(?:<[^>]*>)?\s*\([^)]*\)\s*(?:->\s*[^\n{]+)?/gm]
        : path.endsWith('.py') ? [/^(?:async\s+)?def\s+(?!_)\w+\s*\([^)]*\)\s*(?:->\s*[^:\n]+)?/gm] : []
  if (typed.some(extension => path.endsWith(extension))) {
    patterns.push(/^\s*export\s+(?:default\s+)?(?:interface|type|enum)\s+[\w$]+[^\n;{]*(?:\{[^}]*\})?/gm)
  }
  return patterns.flatMap(pattern => [...text.matchAll(pattern)].map(match => normalizeSignature(match[0]))).sort()
}

function contractChanged(change, read) {
  if (/(^|\/)package\.json$/i.test(change.path)) return packageChanged(change, read)
  if (change.status !== 'M' || !staticCode.test(change.path)) return false
  return !isDeepStrictEqual(signatures(read(change, 'before'), change.path), signatures(read(change, 'after'), change.path))
}

function onlyTextLevel(change, read) {
  // 纯文档或文案资源：整个文件都算文本级
  if (doc.test(change.path) || isTextLevelPath(change.path)) return true
  // JS 模块：只有注释/空行变化才算文本级
  if (change.status !== 'M' || !moduleFile.test(change.path)) return false
  const strip = text => (text ?? '').split(/\r?\n/)
    .filter(line => !/^\s*(?:\/\/|# |\/\*.*\*\/\s*$)/.test(line))
    .join('\n')
  return strip(read(change, 'before')) === strip(read(change, 'after'))
}

/** 集合级别判定：全部改动都属文本级才算 T0；空集不算（没有可判定的改动）。 */
function onlyTextLevelChanges(changes, read) {
  if (changes.length === 0) return false
  return changes.every(change => onlyTextLevel(change, read))
}

/**
 * 判定改动级别。
 * @param set changeSet 的结果
 * @param read 读取器
 * @param config 配置
 * @param signals 人工提供的额外信号
 */
export function classify(set, read, config, signals = []) {
  if (set.state !== 'ready') {
    return {
      tier: 'UNKNOWN', state: set.state, source: set.source, message: set.reason,
      actions: [], files: [], reasons: [], criteria: {},
    }
  }

  // 审计模式没有"本次改动"可言，分级不适用——强判会得出误导性的 T3。
  if (set.source === 'audit' || set.source === 'audit-no-git') {
    return {
      tier: 'AUDIT',
      label: '全仓体检（不适用分级）',
      state: set.state,
      source: set.source,
      degraded: set.degraded === true,
      files: [...new Set(set.changes.map(item => item.path))].sort(),
      deleted: [],
      protectedFiles: [],
      criteria: {},
      reasons: [],
      actions: [],
      note: '审计模式回答"仓库现在健康吗"，不回答"这次改动风险多大"。要判分级请用 --base / --staged。',
    }
  }

  const files = [...new Set(set.changes.map(item => item.path))].sort()
  const riskPatterns = config.riskPaths.map(pattern => new RegExp(pattern, 'i'))

  const removed = set.changes.filter(item => item.status === 'D').map(item => item.path)
  const migrated = files.filter(file => /(^|\/)migrations?\//i.test(file) || /\.sql$/i.test(file))
  const sensitive = files.filter(file => riskPatterns.some(pattern => pattern.test(file)))
  const contract = set.changes.filter(change => contractChanged(change, read)).map(item => item.path)
  const tooling = files.filter(file => /^\.(?:github|gitlab)\/|(^|\/)\.ai-harness\//.test(file))

  const reasons = []
  const add = (code, message, paths) => {
    if (paths.length > 0) reasons.push({ code, message, files: [...new Set(paths)].sort() })
  }

  const q1 = files.length > config.multiFileThreshold
  const q2 = contract.length > 0 || signals.includes('contract')
  const q3 = signals.includes('hard-to-observe') || signals.includes('no-regression-test')
  const q4 = removed.length > 0 || migrated.length > 0
  const q5 = sensitive.length > 0 || signals.includes('external-effect')

  add('Q1', `涉及 ${files.length} 个文件，超过阈值 ${config.multiFileThreshold}`, q1 ? files : [])
  add('Q2', '依赖或可识别的公开签名发生变化', [...contract, ...(signals.includes('contract') ? files : [])])
  add('Q3', '关键行为难观测或缺回归证据', q3 ? files : [])
  add('Q4', '包含删除或迁移，需核对范围与恢复方式', [...removed, ...migrated])
  add('Q5', '涉及敏感路径或高影响外部操作', sensitive)
  add('POLICY', '涉及规则、工具入口或 CI 配置', tooling)

  const tier = files.length === 0
    ? 'NONE'
    : (q2 || q4 || q5 || tooling.length > 0)
      ? 'T3'
      : (q1 || q3 || signals.includes('behavior'))
        ? 'T2'
        : onlyTextLevelChanges(set.changes, read)
          ? 'T0'
          : 'T1'

  if (files.length === 0) {
    reasons.push({ code: '-', message: '没有检测到改动', files: [] })
  }

  return {
    tier,
    label: LABELS[tier],
    state: set.state,
    source: set.source,
    degraded: set.degraded === true,
    files,
    deleted: [...new Set(removed)].sort(),
    protectedFiles: tooling,
    criteria: {
      Q1: q1,
      Q2: q2,
      Q3: q3 ? 'elevated' : 'assessment-needed',
      Q4: q4,
      Q5: q5,
    },
    reasons,
    actions: ACTIONS[tier],
    note: q3 ? undefined : 'Q3 需人工确认：失败时能否一眼看出？若不能，至少 T2。',
  }
}

export function tierActions(tier) {
  return ACTIONS[tier] ?? []
}
