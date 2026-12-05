// scripts/lib/rules.mjs
//
// 规则引擎。每个文件产出若干 finding。
// diff 模式下与 before 基线做差集，只报本次新增；audit 模式下全量报告。

import { posix } from 'node:path'
import { entry, GUIDE_DIR } from './common.mjs'
import {
  isRootFile, isTestFile, isToolingFile, NAME_BLACKLIST, rootAllowed,
} from './config.mjs'

const jsLike = /\.(?:[cm]?[jt]sx?|vue|svelte)$/i
const sourceLike = /\.(?:[cm]?[jt]sx?|vue|svelte|py|go|rs|java|kt|cs|rb|php|swift)$/i
const scratchDirs = new Set(['scratch', '.local', 'tmp'])

// ---- 文本预处理：区分代码与注释/字符串，避免把注释里的示例误判 ----

function stripComments(text) {
  return text.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g,
    value => (value.startsWith('/') ? value.replace(/[^\r\n]/g, ' ') : value),
  )
}

function stripStrings(text) {
  return text.replace(
    /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g,
    value => value.replace(/[^\r\n]/g, ' '),
  )
}

/** Python 注释与三引号字符串。简化处理，够用且不会破坏行号。 */
function stripPython(text) {
  return text.replace(/"""[\s\S]*?"""|'''[\s\S]*?'''|#[^\n]*/g, value => value.replace(/[^\r\n]/g, ' '))
}

function lineAt(text, index) {
  return text.slice(0, index).split('\n').length
}

function addMatches(findings, text, rule, pattern, message) {
  for (const match of text.matchAll(pattern)) {
    findings.push({
      rule,
      line: lineAt(text, match.index),
      detail: match[0].trim().replace(/\s+/g, ' ').slice(0, 100),
      message,
    })
  }
}

// ---- 结构规则 ----

function checkStructure(text, path, config, findings, shape) {
  const normalized = path.replace(/\\/g, '/')
  const parts = normalized.split('/')
  const lines = text.split('\n').length - Number(text.endsWith('\n'))

  if (sourceLike.test(path) && lines > config.limits.maxFileLines) {
    findings.push({
      rule: 'fileLines', line: 0, detail: String(lines),
      message: `${lines} 行，超过建议值 ${config.limits.maxFileLines}；超限通常说明它承担了多个概念`,
    })
  }
  if (parts.length - 1 > config.limits.maxDirDepth) {
    findings.push({
      rule: 'dirDepth', line: 0, detail: '',
      message: `目录深度 ${parts.length - 1} 超过建议值 ${config.limits.maxDirDepth}`,
    })
  }
  for (const part of parts) {
    if (NAME_BLACKLIST.some(pattern => pattern.test(part))) {
      findings.push({
        rule: 'nameBlacklist', line: 0, detail: part,
        message: `「${part}」是备份或临时副本命名；这类名字一旦存在就没人敢删`,
      })
      break
    }
  }

  const { sourceRoot, layers } = shape
  if (layers.length < 2 || !sourceLike.test(path) || sourceRoot === undefined) return
  if (!normalized.startsWith(sourceRoot + '/')) return

  const relativePath = normalized.slice(sourceRoot.length + 1)
  const fromLayer = relativePath.split('/')[0]
  const fromRank = layers.indexOf(fromLayer)
  if (fromRank < 0) return

  const importCall = /(?:^\s*(?:import|export)\b[^"'`]*?\bfrom\s*|^\s*import\s*|\b(?:require|import)\s*\(\s*)["']([^"']+)["']/gm
  const code = jsLike.test(path) ? stripComments(text) : stripPython(text)
  for (const match of code.matchAll(importCall)) {
    const spec = match[1]
    const target = resolveImport(spec, normalized, config, sourceRoot)
    if (target === undefined) continue
    const toLayer = target.split('/')[0]
    const toRank = layers.indexOf(toLayer)
    if (toRank < 0 || toRank === fromRank) continue
    if (toRank > fromRank) {
      findings.push({
        rule: 'layerDirection', line: lineAt(text, match.index), detail: spec,
        message: `${fromLayer} 引用了外层 ${toLayer}（${spec}）。在该层定义接口，由外层实现并注入`,
      })
    }
  }
}

/** 把导入说明符解析成相对源码根的路径，支持相对路径与别名。 */
function resolveImport(spec, fromPath, config, sourceRoot) {
  if (spec.startsWith('.')) {
    const resolved = posix.normalize(posix.join(posix.dirname(fromPath), spec)).replace(/^\.\//, '')
    return resolved.startsWith(sourceRoot + '/') ? resolved.slice(sourceRoot.length + 1) : undefined
  }
  for (const alias of config.aliases) {
    if (spec.startsWith(alias)) return spec.slice(alias.length)
  }
  if (spec === sourceRoot || spec.startsWith(sourceRoot + '/')) return spec.slice(sourceRoot.length + 1)
  return undefined
}

// ---- 收尾规则 ----

const PY_SWALLOW = [
  {
    re: /^[ \t]*except[^:\n]*:[ \t]*(?:#[^\n]*)?\n(?:[ \t]*(?:#[^\n]*)?\n)*?[ \t]*pass[ \t]*(?:#[^\n]*)?$/gm,
    name: '空 except',
    fix: '删除空的 except，或写明为什么可以忽略、失败会留下什么后果',
  },
  {
    re: /^[ \t]*except[^:\n]*:[ \t]*(?:#[^\n]*)?\n(?:[ \t]*(?:#[^\n]*)?\n)*?[ \t]*return[ \t]+(?:None|False|0|\[\]|\{\})[ \t]*$/gm,
    name: 'except 返回默认值',
    fix: '默认值会掩盖失败。改为 raise，或在边界层转换为显式错误结果',
  },
  {
    re: /^[ \t]*except[^:\n]*:[ \t]*(?:#[^\n]*)?\n(?:[ \t]*(?:#[^\n]*)?\n)*?[ \t]*(?:print|logging\.[a-z]+)\([^\n]*\)[ \t]*$/gm,
    name: 'except 只打印',
    fix: '打印不等于处理。要么抛出，要么有明确恢复动作，并让调用方能区分失败类型',
  },
]

function checkClean(text, path, config, findings) {
  const normalized = path.replace(/\\/g, '/')
  const top = normalized.split('/')[0]
  if (scratchDirs.has(top)) {
    findings.push({
      rule: 'scratchTracked', line: 0, detail: '',
      message: '临时区文件进入了版本控制或改动集合；从索引移除并加入忽略规则',
    })
  }
  if (isToolingFile(normalized)) return
  if (!sourceLike.test(path)) return

  const isJs = jsLike.test(path)
  const code = isJs ? stripStrings(stripComments(text)) : text

  if (isTestFile(normalized, config)) {
    if (isJs) {
      addMatches(findings, code, 'focusedTest',
        /\b(?:describe|it|test|suite)(?:\.(?:concurrent|serial))*\.only(?:\.each)?\s*[`(]|\b(?:fdescribe|fit)\s*\(/g,
        '聚焦测试会跳过其他用例，请恢复完整执行')
      addMatches(findings, code, 'skippedTest',
        /\b(?:describe|it|test|suite)(?:\.(?:concurrent|serial))*\.skip(?:\.each)?\s*[`(]|\b(?:xdescribe|xit|xtest)\s*\(/g,
        '新增用例被跳过，请检查是否掩盖回归')
    } else if (path.endsWith('.py')) {
      addMatches(findings, code, 'skippedTest',
        /^\s*@(?:pytest\.mark\.(?:skip|skipif)|unittest\.skip(?:If|Unless)?)\b.*|^\s*(?:pytest\.skip|self\.skipTest)\s*\(/gm,
        '新增 Python 测试跳过')
    } else if (path.endsWith('.go')) {
      addMatches(findings, code, 'skippedTest', /^\s*\w+\.Skip(?:f|Now)?\s*\(/gm, '新增 Go 测试跳过')
    } else if (path.endsWith('.rs')) {
      addMatches(findings, code, 'skippedTest', /^\s*#\[ignore\b.*$/gm, '新增 Rust 测试忽略')
    }
  }

  if (isJs) {
    addMatches(findings, code, 'errorSwallow',
      /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}|\.catch\s*\(\s*(?:\(\s*\)|[\w$]+)\s*=>\s*\{\s*\}\s*\)/g,
      '空捕获：调用方无法区分失败')
    addMatches(findings, code, 'errorSwallow',
      /\bcatch\s*(?:\([^)]*\))?\s*\{\s*(?:\/\/[^\n]*\n\s*)*return\s+(?:null|undefined|false|0|\[\s*\]|\{\s*\})\s*;?\s*\}/g,
      '捕获异常后返回默认值：失败被翻译成了正常状态')
    addMatches(findings, code, 'errorSwallow',
      /\bcatch\s*(?:\([^)]*\))?\s*\{\s*(?:console\.(?:log|warn|error)|logger\.[\w$]+)\([^)]*\)\s*;?\s*\}/g,
      '捕获后仅写日志：调用方仍不知道失败')
    addMatches(findings, code, 'debugResidue', /^\s*debugger\b|\bconsole\.(?:log|debug|dir|trace)\s*\(/gm,
      '调试输出残留')
  } else if (path.endsWith('.py')) {
    const clean = stripPython(code)
    for (const rule of PY_SWALLOW) {
      addMatches(findings, clean, 'errorSwallow', rule.re, `${rule.name}：${rule.fix}`)
    }
  } else if (path.endsWith('.go')) {
    addMatches(findings, code, 'errorSwallow', /\b_\s*=\s*[\w.]+\s*\(|if\s+err\s*!=\s*nil\s*\{\s*\}/g,
      '错误被丢弃或空处理：调用方无法区分失败')
  }

  if (isJs) {
    addMatches(findings, text, 'bareTodo',
      /(?:\/\/|\/\*)[ \t]*(?:TODO|FIXME|HACK)\b(?![ \t]*\(#\d+\))[^\n]*/g,
      '补充可定位的任务号或删除已处理的标记')
  } else if (path.endsWith('.py') || path.endsWith('.rb') || path.endsWith('.sh')) {
    addMatches(findings, text, 'bareTodo',
      /^[ \t]*#[ \t]*(?:TODO|FIXME|HACK)\b(?![ \t]*\(#\d+\))[^\n]*/gm,
      '补充可定位的任务号或删除已处理的标记')
  }
}

// ---- 断言删改 ----

function assertions(text, path, config) {
  if (text === undefined || !isTestFile(path, config)) return []
  const lines = jsLike.test(path) ? stripComments(text) : text
  return lines.split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => /^(?:await\s+)?(?:expect\s*\(|assert\b|require\.\w+\(|\w+\.assert\w+\s*\(|assert(?:_eq|_ne)?!\s*\(|self\.assert\w+\s*\()/.test(line))
}

function reviewAssertions(before, after, path, config) {
  const pending = assertions(after, path, config)
  const removed = assertions(before, path, config).filter(assertion => {
    const index = pending.indexOf(assertion)
    if (index < 0) return true
    pending.splice(index, 1)
    return false
  })
  return removed.length > 0
    ? [{
      rule: 'weakenedTest', line: 0, detail: String(removed.length),
      message: `${removed.length} 条断言被删改，请核对行为契约与覆盖是否保持`,
    }]
    : []
}

// ---- 汇总 ----

function scan(text, path, config, shape, subset) {
  if (text === undefined || text.includes('\0')) return []
  const findings = []
  if (subset !== 'clean') checkStructure(text, path, config, findings, shape)
  if (subset !== 'structure') checkClean(text, path, config, findings)
  return findings
}

/**
 * 计算一组变更的发现。
 * diff 模式以 before 为基线只报新增；audit 模式 before 为空，全量报告。
 */
export function findingsFor(set, read, config, { strict = false, subset, shape } = {}) {
  const findings = []
  const seen = new Set()
  const audit = set.source === 'audit' || set.source === 'audit-no-git'

  const push = (finding, path, source) => {
    const severity = config.severity[finding.rule]
    if (severity === 'off') return
    const key = JSON.stringify([path, finding.rule, finding.detail, finding.line])
    if (seen.has(key)) return
    seen.add(key)
    findings.push({
      ...finding,
      path,
      source,
      severity: strict ? 'error' : severity,
    })
  }

  for (const change of set.changes) {
    const normalized = change.path.replace(/\\/g, '/')
    const isScratch = scratchDirs.has(normalized.split('/')[0])
    const hasSource = sourceLike.test(change.path)

    // 根目录白名单：对任何类型的文件都检查，不限于源码
    if (subset !== 'clean' && change.status !== 'D' && isRootFile(normalized) && !rootAllowed(normalized, config)) {
      push({
        rule: 'rootWhitelist', line: 0, detail: normalized,
        message: '根目录只应放固定名配置文件与顶层文档；把它移到源码 / 测试 / 文档目录，或加入 config 的 rootWhitelistExtra',
      }, change.path, change.source)
    }

    if (!hasSource && !isScratch) continue

    const before = hasSource ? read(change, 'before') : change.status !== 'A' ? '' : undefined
    const after = hasSource ? read(change, 'after') : change.status !== 'D' ? '' : undefined

    const baseline = scan(before, change.path, config, shape, subset)
      .map(item => `${item.rule}\0${item.detail}`)
    const candidates = scan(after, change.path, config, shape, subset).filter(item => {
      const index = baseline.indexOf(`${item.rule}\0${item.detail}`)
      if (index < 0) return true
      baseline.splice(index, 1)
      return false
    })
    if (subset !== 'structure' && !audit) {
      candidates.push(...reviewAssertions(before, after, change.path, config))
    }
    for (const finding of candidates) push(finding, change.path, change.source)
  }
  return findings
}

/** 分层 README 不在文件内容里，需要单独遍历目录。 */
export function directoryFindings(root, config, sourceRoot) {
  const findings = []
  if (sourceRoot === undefined) return findings
  for (const layer of config.layers) {
    const layerPath = `${sourceRoot}/${layer}`
    if (entry(root, layerPath)?.isDirectory() !== true) continue
    if (entry(root, `${layerPath}/README.md`) !== undefined) continue
    findings.push({
      rule: 'layerReadme',
      line: 0,
      detail: layer,
      path: layerPath,
      source: 'audit',
      message: '分层目录缺少 README.md：三行内写清职责 / 允许依赖 / 禁止依赖',
      severity: config.severity.layerReadme,
    })
  }
  return findings
}
