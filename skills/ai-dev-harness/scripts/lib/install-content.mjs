// scripts/lib/install-content.mjs
//
// 安装器生成的文本内容：AGENTS.md 托管段、各客户端入口、CI 工作流、pre-commit。

import { GUIDE_DIR } from './common.mjs'

export const BEGIN = '<!-- ai-dev-harness:begin -->'
export const END = '<!-- ai-dev-harness:end -->'

/** 各 AI 客户端的规则入口。shared 表示用托管段写入已有文件，否则整文件归我们管。 */
export const CLIENTS = {
  claude: {
    detect: ['CLAUDE.md', '.claude'],
    path: 'CLAUDE.md',
    shared: true,
    content: '@AGENTS.md',
  },
  cursor: {
    detect: ['.cursor', '.cursorrules'],
    path: '.cursor/rules/ai-dev-harness.mdc',
    content: '---\ndescription: AI development workflow and repository checks\nalwaysApply: true\n---\n\n'
      + 'Read and follow [AGENTS.md](../../AGENTS.md) from the repository root before editing.',
  },
  copilot: {
    detect: ['.github/copilot-instructions.md', '.github/instructions'],
    path: '.github/copilot-instructions.md',
    shared: true,
    content: 'Before changing files, read and follow the repository-root `AGENTS.md`.',
  },
  gemini: {
    detect: ['GEMINI.md', '.gemini'],
    path: 'GEMINI.md',
    shared: true,
    content: '@./AGENTS.md',
  },
  windsurf: {
    detect: ['.windsurf', '.windsurfrules'],
    path: '.windsurf/rules/ai-dev-harness.md',
    content: '---\ntrigger: always_on\n---\n\nRead and follow the repository-root `AGENTS.md` before editing.',
  },
}

function commandLine(spec) {
  return spec ? `\`${[spec.command, ...spec.args].join(' ')}\`` : '未识别，按项目现有文档验证并说明缺口'
}

/**
 * 生成 AGENTS.md 的托管段。
 * 这是规则进入 AI 上下文的唯一通道，因此必须自包含：包含分级判据、必做动作、禁止事项。
 */
export function agentsSection({ stack, config, projectName }) {
  const tierRows = [
    ['T0', '文案、注释、格式、日志文字', '一句话确认意图 → 改 → 验证', '一句话'],
    ['T1', '单文件单函数，不改签名', '说明 → 改 → 跑该模块测试', '三行'],
    ['T2', '多文件 / 改行为 / 加内部接口', '落位计划 → 实现 → 测试 → 自检 → log → 单审查', '六段'],
    ['T3', 'schema / 鉴权 / 支付 / 并发 / 删数据 / 加依赖', 'T2 全套 + 人工批准 + 回滚方案 + ADR + 双审查', '六段'],
  ].map(([tier, scene, must, report]) => `| ${tier} | ${scene} | ${must} | ${report} |`).join('\n')

  const layers = config.layers.length >= 2
    ? config.layers.map((layer, index) => `${index + 1}. \`${layer}\``).join(' → ')
    : '（未配置分层，跳过依赖方向检查）'

  return `## 项目一句话

${projectName}：（在此补一句这个项目做什么、服务谁）

## 技术栈

${stack}

## 第零步：先给改动分级

**默认陷阱：把所有改动都当大事。** 一个文案修改走完整流程，代价不是"慢"，是让人学会绕过规则。

五个判据，任一"是"即至少 T2：

\`\`\`
Q1  改动文件数 > ${config.multiFileThreshold}？
Q2  改变对外契约（函数签名 / API / DB schema / 事件 / 配置格式）？
Q3  失败时无法一眼看出？
Q4  数据不可逆（删除、迁移、资金）？
Q5  涉及权限、钱、并发？
\`\`\`

| 级别 | 典型场景 | 必做 | 汇报 |
|---|---|---|---|
${tierRows}

机器可自动判定 Q1 / Q2 / Q4 / Q5，Q3 需要人判断。拿不准就往上取一级。

\`\`\`bash
node ${GUIDE_DIR}/scripts/tier.mjs                 # 判定当前改动
node ${GUIDE_DIR}/scripts/tier.mjs --base main     # 与主分支比较
node ${GUIDE_DIR}/scripts/tier.mjs --files a.ts    # 计划阶段
\`\`\`

## 三条主线

1. **澄清优先**：意图有歧义时先问。"保存改成删除"可能是改显示文案，也可能是改按钮行为——差两个数量级。
2. **按爆炸半径裁剪**：流程成本必须低于出错成本。裁剪不是妥协，是正确决策。
3. **完成 = 有可检查证据**：不能只凭"我认为"。

冲突裁决顺序：**意图澄清 > 不可逆操作保护 > 证据要求 > 分级裁剪**。

## 两条绝对禁令（任何级别）

- 禁止为通过测试而修改测试断言、跳过用例、加 try-catch 吞异常
- 禁止编造 API、伪造命令输出、声称"已测试通过"而无实际输出

违反即视为未完成，不论改动多小。

## 依赖方向（硬性）

${layers}

- 靠前的层不得引用靠后的层
- 外部依赖（时间、随机、网络、持久化）用小接口显式表达，由外层注入
- 修改任何导出函数的签名前，先全局搜索调用点并列出清单

## 文件落位

\`\`\`
src/domain/       纯业务规则，无 IO
src/application/  用例编排
src/infra/        数据库、外部 API、文件系统
src/interfaces/   HTTP、CLI、UI 入口
src/shared/       无业务语义的工具（尽量少）
tests/            unit / integration / e2e / fixtures / factories
docs/             记录与文档，见 docs/INDEX.md
scratch/          临时区，不提交
\`\`\`

根目录只允许固定名配置文件与顶层 \`.md\`。**禁止在根目录新建其他文件。**

## 代码约束

- 单文件 ≤ ${config.limits.maxFileLines} 行，单函数 ≤ ${config.limits.maxFunctionLines} 行，参数 ≤ ${config.limits.maxParams} 个
- 禁止无信息量命名：\`data\`、\`info\`、\`temp\`、\`handle\`、\`process\`
- 禁止魔法值，常量集中
- 注释只写"为什么"：非显然的约束、踩过的坑、决策来源。禁止复述代码在做什么
- 改代码时同步检查该文件注释是否还成立，过期就删

## 错误处理（硬性）

| 情况 | 处理 |
|---|---|
| 可预期失败（用户不存在、余额不足） | 返回值表达，**不要抛** |
| 不可预期故障（连接断、超时） | 抛出，让上层决定重试 / 降级 / 报警 |
| 编程错误（越界、类型不符） | 直接崩 |
| 边界输入（外部数据格式错） | 边界层校验并拒绝 |

- 业务逻辑层禁止 catch 后继续执行
- **禁止**：空 catch、catch 后只打日志、catch 返回默认值、\`.catch(() => {})\`
- 每个 catch 必须能回答"**谁最终知道这里出过错**"，答不出来就删掉
- 错误信息包含：在哪、对什么、期望什么、实际什么；用 \`Error.cause\` 保留堆栈
- 不要用 try-catch 代替参数校验或做流程控制

## 测试

- 先写行为测试，再写实现
- **补测试与改业务代码必须是两个独立提交**
- 禁止修改断言、跳过用例、加 try-catch 来让测试变绿
- 每个 bug 修复先补一个能复现的失败测试
- 命名：\`当X时，应Y\`
- 禁止测试间依赖顺序与共享可变状态
- 禁止真实时间 / 随机 / 网络；只在边界 mock

## 禁止事项

- 禁止为通过测试而修改断言
- 禁止在一次提交里同时补测试和改业务代码
- 禁止未经评估引入新依赖
- 禁止在信息不足时猜测并继续，必须停下提问
- 禁止"顺手改"：范围外的文件一律不动

## 信息不足时

- 允许并鼓励说"不知道"
- 同一问题连续两次尝试仍失败：停止试错，输出
  \`现象 / 已排除的可能 / 当前假设 / 需要什么信息\`

## 需要人工批准的操作

\`\`\`
- 删改数据库结构 / schema / migration
- 改动鉴权、权限、加密、密钥处理
- 新增或升级依赖
- 修改 CI / 构建 / 部署配置
- 删除文件或目录
- 改动支付、计费、账务
- 强制推送、改写历史、删除分支
\`\`\`

## 收尾（T2 以上）

1. 写 \`docs/log/YYYY-MM-DD-<ISSUE>.md\`（用 \`docs/templates/log-entry.md\`）并登记 \`docs/log/INDEX.md\`
2. 更新 \`docs/traceability.md\` 对应行
3. 非显然问题写 \`docs/pitfalls.md\`，必须写「已固化到」
4. 重大决策写 \`docs/decisions/ADR-NNNN-*.md\`
5. 更新 \`PROJECT_STATUS.md\`、\`docs/tech-debt.md\`

## 提交前自检

\`\`\`bash
node ${GUIDE_DIR}/scripts/check.mjs          # 差异检查
node ${GUIDE_DIR}/scripts/check.mjs --audit  # 全仓体检（接手或定期扫描时）
node ${GUIDE_DIR}/scripts/check.mjs --verify # 额外跑 lint 与 test
\`\`\`

- lint：${commandLine(config.commands?.lint)}
- test：${commandLine(config.commands?.test)}

贴原始输出，不能只说"通过"。

## 汇报格式

- T0：一句话
- T1：三行（改了什么 / 为什么 / 验证）
- T2/T3：六段（做了什么 / 落位 / 决策与代价 / 验证 / 遗留 / 记录已更新）
`
}

export const PRE_COMMIT_HOOK = [
  '#!/bin/sh',
  '# Installed by ai-dev-harness. 检查暂存区差异。',
  'set -eu',
  'root=$(git rev-parse --show-toplevel)',
  'cd "$root"',
  `exec node ${GUIDE_DIR}/scripts/check.mjs --staged`,
  '',
].join('\n')

export const GITHUB_WORKFLOW = [
  'name: AI development harness',
  '',
  'on:',
  '  pull_request:',
  '  schedule:',
  '    - cron: "0 3 * * 1"',
  '',
  'permissions:',
  '  contents: read',
  '',
  'jobs:',
  '  diff:',
  '    name: Harness diff gate',
  '    if: github.event_name == \'pull_request\'',
  '    runs-on: ubuntu-latest',
  '    steps:',
  '      - uses: actions/checkout@v4',
  '        with:',
  '          fetch-depth: 0',
  '          persist-credentials: false',
  '      - uses: actions/setup-node@v4',
  '        with:',
  '          node-version: \'22\'',
  '      - name: 用基线规则检查 PR',
  '        shell: bash',
  '        env:',
  '          BASE_SHA: ${{ github.event.pull_request.base.sha }}',
  '          HEAD_SHA: ${{ github.event.pull_request.head.sha }}',
  '        run: |',
  '          set -euo pipefail',
  '          trusted_dir=$(mktemp -d)',
  `          git archive "$BASE_SHA" ${GUIDE_DIR}/scripts | tar -x -C "$trusted_dir"`,
  `          node "$trusted_dir/${GUIDE_DIR}/scripts/check.mjs" --root "$GITHUB_WORKSPACE" --base "$BASE_SHA" --head "$HEAD_SHA"`,
  '',
  '  audit:',
  '    name: Harness full audit',
  '    if: github.event_name == \'schedule\' || github.event_name == \'workflow_dispatch\'',
  '    runs-on: ubuntu-latest',
  '    steps:',
  '      - uses: actions/checkout@v4',
  '        with:',
  '          persist-credentials: false',
  '      - uses: actions/setup-node@v4',
  '        with:',
  '          node-version: \'22\'',
  '      - name: 全仓体检',
  '        run: node ' + `${GUIDE_DIR}/scripts/check.mjs` + ' --audit',
  '',
].join('\n')
