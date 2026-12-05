# 错误处理：禁止让异常遮蔽真正的错误态

**适用级别：全部（T0 改文案不涉及）。写任何 catch 之前都要读。**

**核心判断：`try/catch` 不是安全网，是信息销毁器。**

AI 最爱做的事：发现某处会抛错，就包一层 `try/catch`，catch 里打条日志或返回默认值，然后继续跑。
表面"更健壮"了，实际上**真正的失败被翻译成了一个看起来正常的状态**，故障点从"立刻崩"变成"三天后数据不对"。

这是 AI 生成代码里最难排查的一类缺陷，因为：
- 它让测试变绿（错误被吞了）
- 它让日志变多（但都是无上下文的"出错了"）
- 它让调用方失去判断依据（拿到 `null` 不知道该重试还是该报警）

## 一、先分清四种情况（处理方式完全不同）

| 情况 | 例子 | 正确处理 |
|---|---|---|
| **可预期的失败** | 用户不存在、余额不足、参数非法 | 返回值表达（Result / 显式错误类型），**不要抛** |
| **不可预期的故障** | 数据库连接断了、磁盘满、第三方超时 | 抛出，让上层决定重试 / 降级 / 报警 |
| **编程错误** | 数组越界、类型不符、不变量被破坏 | 直接崩，越早越好（fail fast） |
| **边界输入** | 外部数据格式不对 | 在边界层校验并拒绝，**不要往下传** |

**关键区分：可预期的失败用返回值，不可预期的故障用异常。**
AI 把它们混在一起，全部 try-catch，就是这个问题的根源。

## 二、七条硬规则

### 1. 内部函数只抛不吞

> 业务逻辑层不得捕获异常后继续执行。捕获只允许发生在**能真正处理**的地方。

"能真正处理"的定义：有明确的恢复动作（重试、降级到缓存、返回用户可读提示），而不是"记录一下继续跑"。

### 2. 错误在边界层统一转换

```text
infra（驱动错误：ECONNREFUSED / SQLSTATE）
  ↓ 转换
domain（业务错误：OrderNotFound / InsufficientBalance）
  ↓ 转换
interfaces（用户可读提示 + HTTP 状态码）
```

每一层只认识自己那层的错误类型。**禁止把 `SQLITE_BUSY` 直接抛到 UI 层**，那等于把实现细节泄漏给用户。

### 3. 禁止空 catch，禁止"catch 后只打日志继续执行"

```ts
// 全部禁止
try { doSomething() } catch {}
try { doSomething() } catch (e) { console.log(e) }
try { doSomething() } catch { return null }
try { doSomething() } catch { return [] }
try { doSomething() } catch { /* 忽略 */ }
```

理由：这四种写法在语义上等价于"假装没发生"。如果确实可以忽略，必须**写清为什么可以忽略**：

```ts
// 允许：明确说明可忽略的条件与后果
try {
  await cleanupTempFile(path)
} catch (error) {
  // 临时文件清理失败不影响主流程；下次启动会覆盖同名文件。
  // 若这里反复失败会在磁盘上留下残留，已记录到监控指标 temp_cleanup_failed。
  metrics.increment('temp_cleanup_failed')
}
```

### 4. catch 里必须带上下文

错误信息必须回答：**在哪、对什么、期望什么、实际什么**。

```ts
// 坏：丢了全部信息
throw new Error('failed')

// 好：可定位、可检索
throw new OrderError(`create order failed: user=${userId} items=${items.length}`, { cause: error })
```

用 `Error.cause` 保留原始堆栈，不要 `throw new Error(String(e))`——那会把堆栈打断。

### 5. 禁止用默认值代替失败

```ts
// 坏：空配置被当成默认配置，问题延后爆发
const config = loadConfig() ?? {}

// 好：缺配置是启动期致命错误，立刻失败
const config = loadConfig()
if (config === undefined) throw new Error('config missing: check CONFIG_PATH')
```

**默认值是给"可选"用的，不是给"读失败"用的。**

### 6. 不要在循环里吞异常继续下一轮

```ts
// 坏：100 条里失败 30 条，最后报告"处理完成"
for (const item of items) {
  try { await process(item) } catch { /* skip */ }
}

// 好：收集失败，最后显式报告部分成功
const failures = []
for (const item of items) {
  try { await process(item) } catch (e) { failures.push({ id: item.id, error: e }) }
}
if (failures.length > 0) throw new BatchError(`${failures.length}/${items.length} failed`, failures)
```

批量操作必须能回答"成功了几条、失败了几条、失败的是哪些"。

### 7. 不要用 try-catch 代替参数校验

```ts
// 坏：用异常做流程控制
let user
try { user = users[id] } catch { user = null }
if (user === null) return 'not found'

// 好：失败是返回值的一部分
const user = await users.find(id)
if (user === undefined) return { ok: false, reason: 'not_found' }
```

异常用于**意外**，不用于**分支**。用异常做流程控制会让所有 catch 都变得不可信。

## 三、TypeScript 的推荐形状

```ts
// 1. 可预期失败：显式结果类型
type Result<T, E = DomainError> =
  | { ok: true; value: T }
  | { ok: false; error: E }

// 2. 领域错误：带类型、带上下文
class DomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly context: Record<string, unknown> = {},
    options?: { cause?: unknown },
  ) {
    super(message, options)
    this.name = 'DomainError'
  }
}

// 3. 边界层统一转换（只在这里 catch）
function toHttpResponse(error: unknown): Response {
  if (error instanceof DomainError) {
    return json({ code: error.code, message: error.message }, statusOf(error.code))
  }
  // 未预期错误：记录完整堆栈，返回通用提示，绝不泄漏内部细节
  logger.error('unhandled error', { error })
  return json({ code: 'internal_error' }, 500)
}
```

## 四、审查时怎么发现异常遮蔽

在 diff 里搜这些模式，命中即质询：

```text
catch {}                          → 空捕获
catch (e) { console.log           → 只打日志
catch → return null / [] / {}     → 默认值替代失败
catch → continue                  → 静默跳过
?? {}  ?? []  ?? null             → 可能是失败被默认值
as any                            → 类型问题被压制
.catch(() => {})                  → 静默吞掉 Promise 拒绝
```

质询话术：

> 这个 catch 之后，调用方怎么知道这里失败了？
> 如果这里静默失败，三天后会出现什么现象？谁能发现？
> 这个默认值在"读失败"和"本来就是空"两种情况下，语义一样吗？

**判据：每个 catch 都必须能回答"谁最终知道这里出过错"。答不出来就是遮蔽。**

## 五、日志不是兜底

常见误区："我打了日志就算处理了。"

打日志只解决"事后能查"，不解决"当下该怎么做"。如果调用方拿到的是 `null`，它无法区分：

- 数据真的不存在
- 查询失败了
- 超时了

这三种在业务上要执行完全不同的动作。所以**返回结构必须携带失败原因**，日志是补充，不是替代。

## 六、AI 提示词片段（可直接用）

```text
错误处理要求：
- 先区分：可预期失败用返回值，不可预期故障才抛异常，编程错误直接崩
- 业务逻辑层禁止 catch 后继续执行
- 禁止空 catch、禁止 catch 后只打日志、禁止返回默认值掩盖失败
- catch 必须在边界层（API/UI 入口）统一转换为用户可读错误
- 每个 catch 都要能回答"谁最终知道这里出过错"，答不出来就删掉
- 错误信息必须包含：在哪、对什么、期望什么、实际什么，并用 Error.cause 保留原始堆栈
- 不要用 try-catch 代替参数校验或做流程控制

写完请自查：diff 里每一个 try/catch，逐条说明捕获后调用方如何得知失败。
```

## 七、一句话总结

> 错误处理的目标是**让失败可见且可定位**，不是让程序不崩。
> 一个会崩的系统是可修的；一个把错误吞掉假装正常的系统，会在最贵的时刻才暴露。
