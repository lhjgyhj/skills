# 星火智能体 OpenAPI 对接经验

> 适用对象：讯飞星火智能体平台（`flames.iflytek.com:2443`）的 OpenAPI 调用
> 记录方式：全部结论来自实测，不含推测；无法验证的部分单独标注
> 敏感信息：凭据一律用 `<appId>:<appSecret>` 占位

---

## 一、鉴权

| 项 | 结论 |
|---|---|
| 正确写法 | `Authorization: Bearer <appId>:<appSecret>` |
| 分隔符 | 英文冒号，两侧无空格 |
| 错误写法 | 只带 appId / 只带 secret / 缺 `Bearer` / 用 `X-Appid` 等 → **一律 404** |
| 与文档不符 | 文档写「401 appId/secret 不正确」，**实际返回 nginx 404** |

**避坑**：看到 404 不要怀疑 URL，先查鉴权头。

---

## 二、网关的两种「找不到」

| 返回 | 含义 | 排查方向 |
|---|---|---|
| 404 + nginx HTML | 鉴权失败，网关直接隐藏路由 | Authorization 头 |
| 503 + JSON `No static resource ...` | 鉴权通过，路径不存在 | URL 路径 |
| 200 | 正常 | — |

---

## 三、文件上传

### 3.1 接口

```http
POST https://flames.iflytek.com:2443/openapi/flames/api/v3/files
Authorization: Bearer <appId>:<appSecret>
Origin: https://flames.iflytek.com:2443
Content-Type: multipart/form-data
```

### 3.2 关键点

| 项 | 结论 |
|---|---|
| **必须带 `Origin` 头** | 缺这个头**一律 404**；加上立刻 200 |
| 表单字段 | `bodyId`、`file`、`sessionId`（自建 UUID） |
| 返回 | `payload.file_id`（格式 `"<sessionId>:<fileName>"`）、`payload.session_id` |
| 组件限制 | 「接口调用」组件不支持 multipart，必须用脚本节点或服务端代码 |

### 3.3 已知故障

| 现象 | 说明 |
|---|---|
| `No space left on device: /tmp/...` | 平台侧磁盘满，重试即可 |
| 偶发 404 | 网关抖动，重试即可 |

---

## 四、附件挂载与智能体能力

### 4.1 附件挂载

带 `attachments: [{"file_id": "..."}]` 调用后，文件挂载到沙箱：

```text
/mnt/data/uploads/<fileName>
```

### 4.2 工具可用性

| 观察 | 说明 |
|---|---|
| 不带附件时 | 智能体回复「没有文件工具，只有 load_skill」——**这是没有文件可读，不是能力缺失** |
| 带附件后 | 自动启用 `shell` 工具，可 `ls` / `cat` / 执行 python |
| `shell` 联网 | **具备外网访问能力**（实测 curl 外部 PDF 成功） |

因此「让智能体自己按 URL 下载文件」也成立，可省掉上传步骤。

### 4.3 工具事件

请求体加 `"include_agent_events": true`，流里会出现：

```json
{"type":"tool_call","tool_call_id":"call_xxx","name":"shell","args":{"command":"..."}}
{"type":"tool_result","tool_call_id":"call_xxx","name":"shell","result":"...","truncated":false}
```

这些帧的 `choices[0].delta` 是空对象，拼文本时要跳过。

---

## 五、对话接口与流式解析

### 5.1 接口

```http
POST https://flames.iflytek.com:2443/openapi/flames/api/v3/chat/completions
Authorization: Bearer <appId>:<appSecret>
Content-Type: application/json
```

```json
{
  "bodyId": "7068",
  "stream": true,
  "sessionId": "<自建 UUID>",
  "attachments": [{"file_id": "<上传返回的 file_id>"}],
  "messages": [{"role": "user", "content": "..."}]
}
```

### 5.2 响应特征

| 项 | 结论 |
|---|---|
| `stream` | 必须 `true`，不传走不通 |
| 帧格式 | `data:{json}`，`data:` 后**无空格** |
| 首帧 | 只有 `{"role":"assistant"}`，**没有 content** |
| 结束 | 先 `finish_reason:"stop"`，再 `data:[DONE]` |
| `[DONE]` | **会出现两次**，收到第一次就停 |
| 错误帧 | HTTP 仍 200，body 为 `data:{"error":{...}}`，**调用方不会自动报错** |
| `usage` | 不返回 |
| `model` | 返回形如 `agent:624` |

### 5.3 会话

| 项 | 结论 |
|---|---|
| 服务端是否回传 sessionId | **不回传**，需调用方自己生成并复用 |
| 多轮对话 | 同一 sessionId 连续调用即可 |
| 平台 UI 的 sessionId | **不能用于 OpenAPI**，实测 404（两套存储） |

---

## 六、产出文件与下载链接

### 6.1 智能体产出的位置

智能体把结果写到 `/mnt/data/`，回复里给的是伪协议链接：

```text
[文件名.docx](sandbox:/mnt/data/文件名.docx)
```

### 6.2 真实下载地址

```text
https://flames.iflytek.com:2443/proxyApi/ontology-os-svc/api/conversations/sessions/{sessionId}/sandbox-files/download?file_path={相对路径}
```

| 参数 | 来源 |
|---|---|
| `sessionId` | 调用 chat 时传入的那个 |
| `相对路径` | 绝对路径去掉 `/mnt/data/` 前缀，需 URL 编码 |
| 鉴权 | **平台登录态（Cookie）**，`Bearer` 在此路径无效 |

### 6.3 限制

该链接未登录会 302 跳转 `/uap-server/login`，因此：

- ✅ 可在浏览器中直接下载（登录状态下）
- ❌ 不能交给程序/HTTP 下载节点自动抓取

---

## 七、性能与超时

| 场景 | 实测耗时 |
|---|---|
| 简单对话 | 15 ~ 55 秒 |
| 仅下载文件 | 21 秒 |
| 「一条命令」快速排版 | 17 秒 |
| 完整公文排版（9 类格式要求） | **241 ~ 575 秒** |

| 节点类型 | 上限 | 超时报错 |
|---|---|---|
| 接口调用（HTTP） | 约 90 秒 | `Error while extracting response for type [java.lang.String] and content type [text/event-stream]` |
| 接口调用（SSE） | 约 90 秒 | `Socket closed` |
| 脚本执行 | 无此限制 | — |

**结论**：重活放脚本节点，不要让接口调用节点承担长任务。

---

## 八、提示词要点

1. 明确「只执行一条命令，不要分步、不要解释」
2. 明确「python-docx 已安装」，否则它会反复 `pip install`
3. **强制最后一行只输出绝对路径**，禁止 markdown 链接——否则脚本抓不到
4. 没拿到路径时，用同一 sessionId 追问一次，不要新建会话

---

## 九、稳定性

| 现象 | 性质 | 处理 |
|---|---|---|
| `llm_provider_error`：LLM 服务未返回响应（疑似上游网关 hang） | 平台上游模型故障 | 等待或换模型，带 `request_id` 报障 |
| 回复只输出一句就 `stop` | 计划调用不存在的工具，流程被截断 | 补齐前置条件；压缩提示词 |
| 上传 500 磁盘满 | 平台侧容量问题 | 重试 |
| 偶发 404 | 网关抖动 | 重试 |

---

## 十、最终可用形态

```text
脚本执行节点（Python）
  → 调用 chat/completions，把文件 URL 交给智能体自己下载处理
  → 流式拼帧得到全文
  → 正则提取 /mnt/data/*.docx
  → 拼接 sandbox-files 下载链接
  → 返回 {"url": url}
```
