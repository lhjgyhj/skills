# 个人 Skill 仓库

集中维护 Codex Skills、每个 Skill 的支持文件，以及项目间共用的代码知识库。当前收录 11 个独立 Skill。后续新增 Skill 时，在 `skills/` 下增加自己的目录，并把目录登记到本文件。

## Skills 目录

| Skill | 状态 | 内容 | 入口 |
| --- | --- | --- | --- |
| `ai-dev-harness` | 使用中 | 按改动大小分级约束 AI 编码，附差异检查、全仓体检与一键接入脚本。 | [SKILL.md](skills/ai-dev-harness/SKILL.md) |
| `html-prototype-review` | 使用中 | 根据需求与参考材料制作 HTML 审核原型，用户确认后再进入正式开发。 | [SKILL.md](skills/html-prototype-review/SKILL.md) |
| `math-prototype-notes` | 使用中 | 按用户指定的章节和进度维护四份数学母题 Markdown 知识库。 | [SKILL.md](skills/math-prototype-notes/SKILL.md) |
| `design-taste-frontend` | 个人目录现有 | 前端视觉和实现指导。来源目录名为 `taste-skill`，已按入口名称整理。 | [SKILL.md](skills/design-taste-frontend/SKILL.md) |
| `impeccable` | 个人目录现有，外部来源 | 前端设计与界面评估 Skill，保留本机版本的支持文件和原始内容。 | [SKILL.md](skills/impeccable/SKILL.md) |
| `project-engineer` | 使用中 | 在审批下实施小步软件工程工作，维护项目资料与共享知识。 | [SKILL.md](skills/project-engineer/SKILL.md) |
| `project-coach` | 旧版，归档保留 | 按项目报告进行编程实战带教，保留为可单独调用的历史版本。 | [SKILL.md](skills/project-coach/SKILL.md) |
| `taskchain-workflow` | 使用中 | 设计和最小化修改讯飞星火智能体平台任务链，附带参考资料与离线工具。 | [SKILL.md](skills/taskchain-workflow/SKILL.md) |
| `task-workspace-sop` | 待部署 | 管理文件任务的对话隔离工作区、简洁记录与跨项目通用 SOP。 | [SKILL.md](skills/task-workspace-sop/SKILL.md) |
| `anti-over-defensive-coding` | 使用中 | 在真实边界校验，显性处理失败，控制代码改动范围与测试强度。 | [SKILL.md](skills/anti-over-defensive-coding/SKILL.md) |
| `minimalist-design-output` | 使用中 | 为前端页面提供极简设计规范和完整交付要求。 | [SKILL.md](skills/minimalist-design-output/SKILL.md) |

`project-engineer` 是 `project-coach` 仓库当前使用的入口。旧版带教 Skill 现在有独立目录，保留其原有方法和提示等级。两个 Skill 的目标和操作规则不同，选择一个调用即可。

`impeccable` 来自个人 Skills 目录，属于外部来源。仓库当前保持私有。若要公开仓库，先确认其中第三方 Skill 和资源的分发许可。

### ai-dev-harness 与其他 Skill 的分工

`ai-dev-harness` 与 `anti-over-defensive-coding`、`project-engineer` 覆盖不同层面，可以并存：

- `anti-over-defensive-coding` 约束**单处代码的防御强度**（每个 catch、每个校验是否值得存在）。
- `project-engineer` 约束**协作与审批流程**（谁批准、状态如何流转、记录放哪）。
- `ai-dev-harness` 约束**改动规模与验证证据**（这次改动多大、要交什么证据、用脚本怎么查）。

三者的交集是「不要写无谓的防御」「不要为了过测试改测试」，表述不同但不冲突。同时启用时，先加载 `project-engineer` 确定审批范围，再用 `ai-dev-harness` 判定本次改动的级别。

`ai-dev-harness` 自带可执行工具，安装后会在目标项目生成 `.ai-harness/` 目录，这是它与其他纯文档型 Skill 的主要区别。不安装也不影响 SKILL.md 里的规则生效。

## 共享知识库

唯一共享代码知识库位于仓库根目录 [`knowledge/`](knowledge/)，由 `project-engineer` 与 `project-coach` 共用。不要在 Skill 目录或业务项目中复制一份。

- [`knowledge/INDEX.md`](knowledge/INDEX.md) 是总索引。
- [`knowledge/PROTOCOL.md`](knowledge/PROTOCOL.md) 是官方资料核对、去重和入库协议。
- [`knowledge/_TEMPLATE.md`](knowledge/_TEMPLATE.md) 是新条目模板。

两个项目 Skill 的知识库路径都相对于各自 `SKILL.md` 指向 `../../knowledge/`。更新知识库时只维护根目录这份文件。

## 增加 Skill

1. 在 `skills/<skill-name>/` 新建一个独立目录，名称与 `SKILL.md` frontmatter 中的 `name` 一致。
2. 将 `SKILL.md`、`agents/openai.yaml`、脚本、参考资料和资产等该 Skill 必需的文件放在自己的目录中。
3. 在上面的目录表登记 Skill 名称、状态、用途和入口链接。
4. 如果新 Skill 需要使用共享知识库，在它的说明中引用仓库根目录的 `knowledge/`，不要另建副本。
5. 检查文件中的相对链接、隐私信息、第三方许可和 Skill frontmatter，再提交变更。

## 仓库结构

```text
.
├── README.md
├── knowledge/                 # project-engineer 与 project-coach 共用
└── skills/
    ├── ai-dev-harness/
    ├── anti-over-defensive-coding/
    ├── design-taste-frontend/
    ├── html-prototype-review/
    ├── impeccable/
    ├── math-prototype-notes/
    ├── minimalist-design-output/
    ├── project-coach/
    ├── project-engineer/
    ├── taskchain-workflow/
    └── task-workspace-sop/
```

## 安装与同步

本仓库是 Skills 的集中管理和版本历史来源。安装单个 Skill 时，将对应的 `skills/<skill-name>/` 目录放入宿主平台支持的 Skills 目录，并保留它所需的支持文件。`project-engineer` 和 `project-coach` 还依赖仓库根目录的共享 `knowledge/`，应从本仓库完整检出后使用，不能只复制 Skill 子目录。

在同一检出目录中更新后，通过 Git 提交和推送同步。添加或修改 Skill 时，更新本 README 的目录信息。

跨电脑安装并全局启用 task-workspace-sop 时，按 [全局安装提示](skills/task-workspace-sop/INSTALL_GLOBAL_PROMPT.md) 让目标电脑上的 AI 使用其 Harness 支持的全局配置方式。
