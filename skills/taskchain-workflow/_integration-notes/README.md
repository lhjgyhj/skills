# _integration-notes

**本目录是存档区，不是 taskchain-workflow skill 的组成部分。**

## 执行时默认不可见

- 未被 `SKILL.md` 引用
- 不在 `references/` 下
- 不存在于任何组件知识层
- 加载并执行本 skill 时，**不得主动扫描或读取本目录**

## 何时才读

仅当用户在对话中**明确要求**查看本目录时才读取，例如：

- 「看一下 `_integration-notes` 目录」
- 「读一下 OpenAPI 对接经验那份文档」

## 内容

| 文件 | 说明 |
|---|---|
| `星火智能体OpenAPI对接经验.md` | 调用 `flames.iflytek.com:2443` OpenAPI 的实测结论：鉴权、上传、SSE 解析、超时、下载链接拼接 |

该文档是**外部接口对接记录**，不包含任何任务链组件设计规则，与 skill 的组件选择、节点配置方法论无关。
