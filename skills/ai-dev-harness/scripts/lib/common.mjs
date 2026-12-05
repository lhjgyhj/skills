// scripts/lib/common.mjs
//
// 参数解析、进程执行、路径安全校验。无第三方依赖。

import { readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

/** 安装目录名。所有装置文件都在这个目录下，便于识别与整体移除。 */
export const GUIDE_DIR = '.ai-harness'

export function parseArgs(args, { values = [], flags = [], lists = [] } = {}) {
  const options = {}
  for (let index = 0; index < args.length; index++) {
    const raw = args[index]
    if (!raw.startsWith('--')) throw new Error(`无法识别的参数 ${raw}`)
    const flag = raw.slice(2)
    if (flags.includes(flag)) {
      options[flag] = true
    } else if (values.includes(flag)) {
      const value = args[++index]
      if (!value || value.startsWith('--')) throw new Error(`${raw} 缺少参数值`)
      options[flag] = value
    } else if (lists.includes(flag)) {
      const items = []
      while (index + 1 < args.length && !args[index + 1].startsWith('--')) items.push(args[++index])
      if (items.length === 0) throw new Error(`${raw} 缺少参数值`)
      options[flag] = [...(options[flag] ?? []), ...items]
    } else {
      throw new Error(`无法识别的参数 ${raw}`)
    }
  }
  return options
}

export function entry(cwd, path) {
  try {
    return statSync(join(cwd, path))
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
    return undefined
  }
}

export function readOptional(path) {
  try {
    return readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return undefined
  }
}

export function parseJson(text, name) {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${name} 无法解析：${error.message}`, { cause: error })
  }
}

export function object(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function projectRoot(value = '.') {
  const root = resolve(value)
  if (!entry(root, '.')?.isDirectory()) throw new Error(`项目目录不存在：${root}`)
  return root
}

/** 只接受仓库内相对路径，拒绝盘符、反斜杠、空段与上跳。 */
export function validRelative(path, { dot = false } = {}) {
  if (dot && path === '.') return true
  return typeof path === 'string' && path.length > 0 && !/^[A-Za-z]:|[\\\x00]/.test(path)
    && path.split('/').every(part => part && part !== '.' && part !== '..')
}

export function execute(command, args, root) {
  return spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

export function json(value) {
  return JSON.stringify(value, null, 2) + '\n'
}

/**
 * 统一 CLI 入口：捕获异常，把退出码固定为 0 通过 / 1 检查失败 / 2 环境或配置问题。
 * @param run 返回 0、1 或 2 的函数
 */
export function cli(run, raw = process.argv.slice(2)) {
  try {
    process.exitCode = run(raw) ?? 0
  } catch (error) {
    if (raw.includes('--json')) {
      console.log(json({ status: 'error', message: error.message }).trimEnd())
    } else {
      console.error(`ai-dev-harness：${error.message}`)
    }
    process.exitCode = 2
  }
}
