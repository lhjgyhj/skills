# 安装与使用

装完即可用。只需要两个命令，不需要手动改任何生成的文件。

## 一、安装 skill（一次性）

本 skill 位于本仓库的 `skills/ai-dev-harness/`。把它放到宿主平台的 Skills 目录：

| 平台 | 路径 |
|---|---|
| DeepSeek Harness（全局） | `~/.dsh/skills/ai-dev-harness/` |
| DeepSeek Harness（单项目） | `<项目>/.dsh/skills/ai-dev-harness/` |
| 其他 Agent Skills 宿主的通用位置 | `<项目>/.agents/skills/ai-dev-harness/` |

克隆本仓库后直接复制整个子目录即可，它自带全部脚本、参考资料和测试，不依赖仓库其他部分：

```bash
git clone https://github.com/lhjgyhj/skills
cp -r skills/skills/ai-dev-harness ~/.dsh/skills/
```

PowerShell：

```powershell
git clone https://github.com/lhjgyhj/skills
Copy-Item -Recurse skills\skills\ai-dev-harness "$env:USERPROFILE\.dsh\skills\"
```

重启会话后自动被发现。

## 二、装进项目（每个项目一次）

```bash
node ~/.dsh/skills/ai-dev-harness/scripts/init.mjs --root <你的项目>
```

Windows PowerShell：

```powershell
node "$env:USERPROFILE\.dsh\skills\ai-dev-harness\scripts\init.mjs" --root "D:\code\my-project"
```

会自动完成：

1. 探测技术栈（Node / Python / Go / Rust / Java）与现有 lint、test 命令
2. 生成规则入口（`AGENTS.md`，按需生成 Claude / Cursor / Copilot / Gemini / Windsurf 入口）
3. 复制检查脚本到 `.ai-harness/scripts/`
4. 复制规则细则到 `.ai-harness/guides/`
5. 建立 `docs/` 记录骨架（日志、追溯、踩坑、技术债、ADR、证据、检查清单、交接包）
6. 生成 `PROJECT_STATUS.md`、`CHANGELOG.md`
7. 可选：GitHub Actions 工作流、pre-commit Hook

**生成的内容已填好真实值，没有占位符。** 唯一需要你填的是 `AGENTS.md` 里的「项目一句话」——脚本猜不出这个，也不该猜。

常用参数：

```bash
--agents all       生成所有客户端入口
--agents none      只生成 AGENTS.md
--ci github        显式生成 GitHub Actions
--ci none          跳过 CI
--git-hook         安装 pre-commit
--audit            装完顺便跑一次全仓体检
--dry-run          只打印计划
--force            覆盖受管文件（用户改过的默认不动）
```

## 三、日常使用

```bash
node .ai-harness/scripts/tier.mjs     # 判定改动级别
node .ai-harness/scripts/check.mjs    # 提交前差异检查
```

### 两种检查模式

| 命令 | 回答的问题 | 何时用 |
|---|---|---|
| `check.mjs` | 这次改动有没有**新增**问题 | 每次提交前 |
| `check.mjs --audit` | 这个仓库现在**健康吗** | 接手老项目、每周定期扫描 |

差异模式拿 `before` 对比，历史遗留不会反复报警；审计模式扫描全部文件，能定位存量问题。
**两者都要有**——只有差异模式会看不见烂在哪，只有审计模式会让老项目一接入就被几百条告警劝退。

### 退出码

| 码 | 含义 |
|---|---|
| 0 | 通过（可能含 warn） |
| 1 | 有 error |
| 2 | 配置、基线或环境问题 |

### 常用组合

```bash
# 与主分支比较（最准确）
node .ai-harness/scripts/tier.mjs --base main
node .ai-harness/scripts/check.mjs --base main

# 只查暂存区（首次提交也能用）
node .ai-harness/scripts/check.mjs --staged

# 计划阶段：手动指定预计改动的文件
node .ai-harness/scripts/tier.mjs --files src/service.ts src/repo.ts --signal behavior

# 额外跑项目的 lint 与 test
node .ai-harness/scripts/check.mjs --verify

# 把所有提示升级为错误
node .ai-harness/scripts/check.mjs --strict

# CI 模式：从基线提交读规则，防止 PR 自己放行
node <基线目录>/.ai-harness/scripts/check.mjs --root . --base <sha> --head <sha> --trusted-base
```

### 人工信号

机器判不出业务语义，用 `--signal` 补充：

| 信号 | 何时用 |
|---|---|
| `behavior` | 有可观察的业务行为变化 → 至少 T2 |
| `hard-to-observe` | 失败只会在异步作业、状态推进或后续调用出现 → Q3 |
| `no-regression-test` | 关键改动缺可执行的回归验证 → Q3 |
| `contract` | 对外调用方、事件、数据结构或公开配置格式受影响 → T3 |
| `external-effect` | 包含实际部署、真实数据操作或其他高影响外部状态 → T3 |

## 四、调整规则

改 `.ai-harness/config.json`，不用改脚本：

```json
{
  "version": 3,
  "sourceRoots": ["src"],
  "layers": ["shared", "domain", "application", "infra", "interfaces"],
  "aliases": ["@/", "~/"],
  "multiFileThreshold": 2,
  "limits": { "maxFileLines": 300, "maxDirDepth": 4 },
  "rootWhitelistExtra": ["Makefile.local"],
  "riskPaths": ["(^|/)contracts/"],
  "severity": {
    "fileLines": "error",
    "rootWhitelist": "off",
    "layerReadme": "warn"
  },
  "commands": {
    "test": { "command": "npm", "args": ["run", "test"] },
    "lint": { "command": "npm", "args": ["run", "lint"] }
  }
}
```

| 字段 | 作用 |
|---|---|
| `sourceRoots` | 源码根候选，按顺序取第一个存在的 |
| `layers` | 分层顺序，靠前的层不得依赖靠后的层。只检查实际出现的层 |
| `aliases` | 别名前缀，映射到源码根（`@/interfaces/api` → `src/interfaces/api`） |
| `multiFileThreshold` | Q1 阈值，默认 2（改 3 个文件才升 T2） |
| `limits` | 文件行数、目录深度上限 |
| `rootWhitelistExtra` | 额外允许出现在根目录的文件名 |
| `riskPaths` | 额外的敏感路径正则，命中升 T3 |
| `severity` | 每条规则的级别：`error` / `warn` / `off` |
| `commands` | `--verify` 要执行的 lint 与 test 命令 |

**不适用某条规则就设成 `"off"`**，不要删脚本。

## 五、接进 CI 与 Hook

### GitHub Actions（安装器已生成）

`--ci github` 会生成 `.github/workflows/ai-dev-harness.yml`，包含两个 job：

- **PR**：用基线提交里的运行器检查差异，防止 PR 改 `severity` 自行放行
- **每周一定时**：全仓体检

首次需要先让 `.ai-harness/` 和规则入口进入受信任分支，然后把 `Harness diff gate` 设为必需检查。

### pre-commit

```bash
node ~/.dsh/skills/ai-dev-harness/scripts/init.mjs --root . --git-hook
```

已有 Hook 或自定义 `core.hooksPath` 时不会覆盖，会报告实际状态。

### 其他 CI

```bash
node .ai-harness/scripts/check.mjs --base origin/main --head HEAD
node .ai-harness/scripts/check.mjs --audit
```

## 六、给 AI 用（不需要额外配置）

项目根有 `AGENTS.md` 后主流工具会自动读取。生成的内容已包含：

- 分级判据与四级必做动作
- 依赖方向、文件落位、代码约束
- 错误处理规则（禁止吞异常遮蔽）
- 测试规则（禁止改断言）
- 禁止事项与人工批准清单
- 收尾要求与汇报格式

**不要手动编辑托管段**（`<!-- ai-dev-harness:begin -->` 与 `end` 之间）。你的规则写在标记外面，重装不会覆盖。

## 七、升级

用新版 skill 重跑 install 即可：

```bash
node <新skill>/scripts/init.mjs --root <项目>
```

- 受管文件按 `install.json` 的哈希判断是否被本地改过，改过的会跳过并提示
- `AGENTS.md` 托管段原地替换，标记外的内容保留
- `config.json` 若你自定义过，保留

要强制同步：

```bash
node <新skill>/scripts/init.mjs --root <项目> --force
```

## 八、卸载

```bash
rm -rf .ai-harness
rm -f AGENTS.md harness.config.json
# docs/ 下你自己写的内容不会被删
```

`CLAUDE.md` / `GEMINI.md` / `.cursor/` / `.windsurf/` / `.github/` 里的入口需要手动删。
`package.json` 里的 scripts 需要手动去掉。

## 九、自测

包内自带回归测试，覆盖安装幂等、分级阈值、差异基线、Python 异常、别名导入等 19 项：

```bash
cd skills/ai-dev-harness
node --test tests/smoke.test.mjs
```

## 十、常见问题

**Q：项目已有自己的 AGENTS.md，会冲突吗？**
不会。安装器用托管标记插入，标记外的内容原样保留。重复运行不会重复插入。

**Q：检查脚本报了很多历史遗留问题怎么办？**
用 `--audit` 单独跑体检看全貌，日常提交用默认的差异模式——历史问题不会干扰。
确实需要长期容忍的，把对应规则设为 `"warn"` 或 `"off"`。
**一次全开等于全关**——规则一旦被长期忽略，就再也不会被遵守。

**Q：目录结构不是标准分层，能改吗？**
改 `config.json` 的 `layers`，写成项目实际的层名与顺序。`layers` 为空时跳过依赖方向检查。

**Q：为什么要同时有差异检查和全仓体检？**
差异检查防止新增问题，全仓体检回答"这本账现在什么样"。
只有前者会看不见存量腐化，只有后者会让老项目无法接入。

**Q：tier 判定不准怎么办？**
用 `--base <分支>` 指定基线，或 `--files` 手动指定，或直接 `--signal` 补充。
脚本只是建议，最终由人确认；拿不准往上取一级。

**Q：Q3 为什么不自动判断？**
因为失败是否"一眼可见"取决于业务语义，机器看不出来。脚本会在输出里持续提醒你人工确认这一条。
