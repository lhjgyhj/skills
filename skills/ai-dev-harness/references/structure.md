# 文件结构、落位与写入顺序

**适用级别：T1 及以上，且仅在实际新建文件或目录时。** 改一行文案不需要读本文。

**核心判断：AI 不会"自动乖乖"，除非环境让它无处可乱。**
四个杠杆：**脚手架、模板、机器检查、开工回执**。

## 标准目录

```text
repo/
├─ AGENTS.md                  # 给 AI 的执行约束（入口）
├─ README.md                  # 给人和新 Agent 的入口
├─ PROJECT_STATUS.md          # 当前进度 / 下一步
├─ CHANGELOG.md
├─ docs/                      # 见 records.md
├─ src/
│  ├─ domain/                 # 纯业务：无 IO、无框架依赖
│  ├─ application/            # 用例编排：调 domain + infra
│  ├─ infra/                  # 数据库 / 外部 API / 文件系统
│  ├─ interfaces/             # HTTP / CLI / UI 入口
│  └─ shared/                 # 无业务语义的工具（尽量少）
├─ tests/
│  ├─ unit/ integration/ e2e/
│  ├─ fixtures/               # 固定输入数据
│  └─ factories/              # 造测试对象的函数
├─ scripts/
│  ├─ check-structure.mjs     # 结构与命名校验（安装器生成于 .ai-harness/scripts/）
│  └─ new-module.mjs          # 生成模块骨架
├─ scratch/                   # 临时区（gitignore）
└─ .github/workflows/ci.yml
```

依赖方向单向：`interfaces → application → domain`，`infra` 实现 `domain` 定义的端口。
把它写进 lint 规则（如 `import/no-restricted-paths`），在编辑器里就标红——这是最接近"自动"的手段。

## 根目录白名单

> 根目录只允许存在：`README.md`、`AGENTS.md`、`PROJECT_STATUS.md`、`CHANGELOG.md`、`LICENSE`、以及固定名的配置文件（`package.json`、`tsconfig.json`、`.gitignore` 等）。
> **禁止在根目录新建任何其他文件。**

这一条拦住大部分"根目录垃圾场"。

## 新文件落位判断树

```text
1. 它是纯业务规则吗？            → src/domain/
2. 它在编排一个流程/用例吗？      → src/application/
3. 它在碰外部世界（DB/HTTP/FS）？ → src/infra/
4. 它是入口（路由/命令/组件）？   → src/interfaces/
5. 它无业务语义且通用？          → src/shared/（先 grep 是否已存在）
6. 它是测试？                    → tests/ 对应层
7. 以上都不是                    → 停下来问，不要新建目录
```

新建目录需要人工批准。**目录一旦存在就会永久存在**，因为没人敢删。

## 写入顺序协议（固定，不许跳）

```text
① 数据模型 / schema
② 类型定义
③ 接口签名（空实现）
    ← 人工确认骨架
④ 实现
⑤ 测试
⑥ 文档
⑦ 证据
```

前三步是骨架。结构错了，实现越完整越难改。

## 硬性尺寸约束

| 对象 | 上限 | 判断依据 |
|---|---|---|
| 单文件 | ~300 行 | 超过说明承担了多个概念 |
| 单函数 | ~50 行 | 超过难以在一次上下文内完整审阅 |
| 参数个数 | 4 个 | 超过应传对象 |
| 目录深度 | 4 层 | 更深说明分层过碎 |
| 单次 PR | 一个概念 | 坏了能一眼定位 |

数字不是教条，作用是把"要不要拆"从审美判断变成可判定事实。
落地方式：eslint `max-lines`、`max-lines-per-function`、`max-params`。

## 命名规则

- 禁止无信息量命名：`data`、`info`、`temp`、`handle`、`process`、`utils2`
- 禁止魔法值：常量集中到一处
- 同一概念全库只有一个词（别一会儿 `user` 一会儿 `account` 一会儿 `member`）
- 文件名与默认导出名一致

理由：长期维护的本质动作是 grep。名字搜不动，代码就等于不存在。

## 禁止的命名与目录黑名单

```text
old/  backup/  v2/  temp/  misc/  tmp/  new/
utils2.ts  xxx copy.ts  test1.js  *.bak  *.orig  *~
新建文件夹/
```

出现即视为结构违规，脚本直接拦。这些目录一旦存在就永远没人敢删，最终变成第二个代码库。

## 机器检查脚本

安装器会把它放到 `.ai-harness/scripts/`，按变更自动检查：

```text
[ ] 根目录文件是否在白名单内
[ ] 文件名是否命中黑名单模式
[ ] 单文件行数 / 目录深度
[ ] 各分层目录是否有 README.md 说明职责
[ ] import 方向是否违规（含相对路径与 @/ 别名）
```

```bash
node .ai-harness/scripts/check.mjs            # 只查本次改动
node .ai-harness/scripts/check.mjs --audit    # 全仓体检
node .ai-harness/scripts/check-structure.mjs  # 只看结构维度
```

接进 `pre-commit` 与 CI。**报错信息必须写成"该怎么改"，而不是"你错了"**——AI 读到报错才知道下一步做什么。

示例报错写法：

```text
✗ src/infra/order-repo.ts 引用了 src/application/order-service.ts
  依赖方向违规：infra 不得引用 application。
  改法：在 src/domain 定义 OrderPort 接口，由 application 依赖该接口。
```

## 开工回执（成本最低、效果最好）

每次会话强制先输出落位计划表，确认后再写：

```markdown
| 文件 | 所在层 | 职责 | 依据规则 |
|---|---|---|---|
| src/domain/order.ts | domain | 订单状态机 | 纯业务，无 IO |
```

计划错了改计划成本为零。

## 空目录与 README

每个 `src/*/` 目录放一个 `README.md`，写三行：

```markdown
# domain
职责：纯业务规则与不变量，无 IO 依赖。
允许依赖：无（仅语言标准库）。
禁止：import infra / interfaces / application。
```
