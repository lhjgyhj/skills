# 测试代码与测试结果

**适用级别：T1 及以上（T0 只跑现有测试，不新增）。**

**核心判断：测试不是为了覆盖率，是为了让"改完还对不对"这个问题有确定答案。**

## 一、分层与目录

```text
tests/
├─ unit/          # 纯逻辑，毫秒级，无 IO，占比 ~70%
├─ integration/   # 跨层 + 真实 DB/HTTP（容器），占比 ~25%
├─ e2e/           # 用户路径，占比 ~5%
├─ fixtures/      # 固定输入（JSON、SQL、样例文件）
└─ factories/     # 造对象的函数，带默认值可覆盖
```

目录镜像 `src`：`tests/unit/domain/order.test.ts` 对应 `src/domain/order.ts`。

判断该放哪层：

| 想验证什么 | 用什么测试 |
|---|---|
| 一个纯函数的输入输出 | unit |
| 一个用例跨 DB + 业务逻辑 | integration |
| 用户能不能完成一件事 | e2e |
| 一个 bug 曾经出现过 | 能复现它的最低层 |

## 二、写法规范

```ts
describe('Order > 状态迁移', () => {
  it('当订单已支付时，取消应返回退款中', () => {
    // Arrange
    const order = orderFactory({ status: 'paid' })

    // Act
    const result = cancelOrder(order)

    // Assert
    expect(result.status).toBe('refunding')
  })
})
```

### 十条硬规则

1. **命名说人话**：`当X时，应Y`。测试名是唯一不读代码就能懂的部分。
2. **一个测试一个行为**，断言聚焦。不要一个 `it` 里塞十个 `expect`。
3. **AAA 分段**，空行隔开。
4. **表驱动覆盖边界**：空值、0、负数、超长、并发、权限不足。
5. **数据用 factory**：`orderFactory({ status: 'paid' })`，禁止复制 50 行 JSON。
6. **禁止测试间依赖**：每个测试独立可单跑，禁止共享可变状态、禁止依赖执行顺序。
7. **禁止真实时间 / 随机 / 网络**：用假时钟、固定种子、边界层 mock。
8. **只在边界 mock**：不要 mock 被测对象内部实现，否则测的是 mock。
9. **每个 bug 先写失败测试**，看着它红，再修到绿。
10. **禁止为通过而改断言**——这是最严重的一条。

### 表驱动示例

```ts
describe('validatePhone', () => {
  const cases: Array<[string, string, boolean]> = [
    ['空字符串', '', false],
    ['正常 11 位', '13800138000', true],
    ['少一位', '1380013800', false],
    ['含字母', '1380013800a', false],
    ['带 +86', '+8613800138000', true],
    ['超长', '1'.repeat(20), false],
  ]
  it.each(cases)('%s 应返回 %s', (_name, input, expected) => {
    expect(validatePhone(input)).toBe(expected)
  })
})
```

## 三、测试数据

- 小且脱敏 → `tests/fixtures/`，可提交
- 大或含真实数据 → `scratch/`，不提交
- **禁止把生产数据或含个人信息的样本提交进仓库**；必须脱敏或用生成器造
- fixture 优先用生成函数而不是静态大文件，改起来更省

## 四、测试结果怎么留证

"测试通过"是一句话，不是证据。结果必须落到 `docs/evidence/<issue-id>/test-report/`。

| 内容 | 为什么需要 |
|---|---|
| 完整命令 + 运行环境 + 时间 | 可复现 |
| commit sha + lockfile 校验 | 排除"不是这份代码" |
| 原始输出（通过数 / 失败明细） | 可核对 |
| 覆盖率报告（关键模块） | 可判断盲区 |
| E2E 截图 / Playwright trace / console 日志 | 前端必备 |
| API trace / 鉴权负面用例结果 | 后端必备 |

输入侧验收（前端/后端/数据库）清单见 `review.md` 的证据门部分。

### manifest 索引

`docs/evidence/<issue-id>/manifest.md`：

```markdown
## ISSUE-123 证据清单
| 验收项 | 证据文件 | 结论 |
|---|---|---|
| 空状态展示 | screenshots/empty.png | 通过 |
| 鉴权失败返回 401 | traces/auth-401.har | 通过 |
| 单元测试全绿 | test-report/junit.xml | 128 passed / 0 failed |
```

**原则：别人不看代码，只看这份 manifest 就能判断该不该合并。**

## 五、CI 里的测试门

```text
[ ] 全量测试通过（含 unit + integration）
[ ] 覆盖率不低于基线（不允许为了过门而降低阈值）
[ ] 无 .only / describe.skip / test.skip 残留
[ ] 报告作为 artifact 上传，路径固定
[ ] 测试时长超过基线的 X% 时告警（防止慢测试堆积）
```

## 六、常见坏味道

| 味道 | 说明 | 改法 |
|---|---|---|
| 一个测试 20 个断言 | 失败时不知道哪条坏了 | 拆成多个 it |
| 测试里 sleep(1000) | 慢且不稳定 | 用假时钟或事件等待 |
| 测试间共享数据库状态 | 单跑通过，全跑失败 | 每个测试独立 fixtures |
| mock 了被测算法的内部 | 测的是 mock 的实现 | 只在边界 mock |
| 断言写成 `toBeTruthy()` | 什么都通过 | 断言具体值 |
| 为了覆盖率补无意义测试 | 数字好看，保护力零 | 只测行为与边界 |
| 测试直接调用 private | 设计问题被掩盖 | 通过公开行为测 |

## 七、回归策略

- 每个线上 bug 必须沉淀为一条自动化测试，并在 PR 里标注"回归测试"
- 已修复但未覆盖的 bug 记入 `docs/tech-debt.md`，写明"缺回归测试"
- 删除测试必须说明理由，并在 PR 描述里单列

## 八、一句话总结

> 测试的价值不在它跑绿的那一刻，而在它**变红时能不能立刻指出哪里坏了**。
> 做不到这一点的测试，数量再多也只是心理安慰。
