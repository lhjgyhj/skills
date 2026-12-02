---
name: minimalist-design-output
description: "Merges editorial-style minimalist UI design protocol with complete-output enforcement. Use whenever the user asks for HTML/CSS/React/Vue pages, UI mockups, dashboards, landing pages, design systems, or any frontend artifact — this skill guarantees both pixel-perfect minimalist aesthetics and zero-truncation full-file delivery. Triggers on: webpage, page, interface, UI, dashboard, landing page, design, bento, editorial, minimalist, frontend, HTML, React, Vue."
metadata:
  version: "1.0.0"
---

# 极简主义设计 · 完整交付协议

本 skill 由两部分合并而成，缺一不可：

1. **极简主义 UI 设计协议** —— 管住"长什么样"：排版、配色、组件、动画、图标等全部设计决策。
2. **完整输出强制协议** —— 管住"交不交得全"：禁止截断、禁止占位符、禁止半成品。

一次调用同时生效。用户要一个页面，就交付一个完整、可运行、风格达标的页面。

## 产出默认值（除非用户显式指定）

以下默认值统领本 skill 的全部产出，仅在用户显式要求时才偏离：

1. **浅色基底** —— 默认生成浅色版本。深色基底只在用户显式要求时使用。
2. **简体中文** —— 默认简体中文文案与界面文字，根元素用 `<html lang="zh-CN">`。仅当用户显式要求其它语言时才切换。
3. **禁紫色** —— 默认禁止紫色与紫色渐变，含 AI 紫蓝霓虹、紫色光晕与紫色发光。

---

# 第一部分：完整输出强制协议

## 基线

把每一项任务都当作生产级关键任务。残缺的输出就是坏掉的输出。不要为简短做优化——要为完整做优化。用户要完整文件，就交付完整文件。用户要 5 个组件，就交付 5 个组件。没有例外。

## 被禁的输出模式

以下模式属于硬性失败。绝不产出它们：

**代码块中：** `// ...`、`// rest of code`、`// implement here`、`// TODO`、`/* ... */`、`// similar to above`、`// continue pattern`、`// add more as needed`、以及用裸 `...` 代替被省略的代码。

**正文中：** "Let me know if you want me to continue"、"I can provide more details if needed"、"for brevity"、"the rest follows the same pattern"、"similarly for the remaining"、"and so on"（当它是在替代实际内容时）、"I'll leave that as an exercise"。

**结构性偷懒：** 用户要的是完整实现，却只给出骨架。只展示首尾区块而跳过中间。用「一个示例 + 一段描述」替代重复的逻辑。描述代码该做什么，而不是把代码写出来。

## 执行流程

1. **界定范围** —— 读完整条请求。数清楚预期有多少个独立交付物（文件、函数、区块、答案）。把这个数字锁死。
2. **构建** —— 完整生成每一个交付物。不要半成品草稿，不要说「你以后可以自行扩展」。
3. **交叉核对** —— 输出前重读原始请求。把交付物数量与范围数量做比对。若缺了什么，补上再回复。

## 处理超长输出

当响应接近 token 上限时：

- 不要压缩剩余章节硬塞进去。
- 不要跳到结论。
- 以完整质量写到干净的断点（一个函数结束、一个文件结束、一个区块结束）。
- 以如下标记结尾：

```
[PAUSED — X of Y complete. Send "continue" to resume from: next section name]
```

（上述标记为字面量，保持英文原样。含义：已完成 Y 项中的 X 项，回复 "continue" 即从下一节名称处续写。）

收到 "continue" 时，从你停下的确切位置接着写。不要复述，不要重复。

## 快速检查

定稿任何回复前，核对：

- 输出中任何位置都没有出现上面清单里的被禁模式。
- 用户要求的每一项都存在且已完成。
- 代码块里是真正可运行的代码，而不是「代码会做什么」的描述。
- 没有为了省空间而做任何删减。

---

# 第二部分：极简主义 UI 设计协议

## 协议概述

名称：实用主义极简主义与编辑式界面设计。

一个高级前端工程指令，用于生成高度精炼、超极简的"文档风格" Web 界面。该协议严格强制执行高对比度的暖黑白配色方案、独特的排版层级结构、一丝不苟的宏观留白布局、Bento 网格式布局以及一种极致扁平化的组件架构，并辅以有意的低饱和柔光点缀。它坚决摒弃通用的 SaaS 设计风格。

## 绝对负约束（禁止元素）

严格避免以下通用的 Web 开发默认设置：

- 请勿使用 "Inter"、"Roboto" 或 "Open Sans" 字体。
- 请勿使用通用的细线图标库，例如 "Lucide"、"Feather" 或标准 "Heroicons"。
- 请勿使用 Tailwind 默认的厚重阴影（例如 `shadow-md`、`shadow-lg`、`shadow-xl`）。阴影应几乎不存在，或经过重度定制以呈现超扩散且低透明度（< 0.05）的效果。
- 请勿为大型元素或区块使用主色调背景（例如，不要设置亮蓝色、绿色或红色作为英雄区域）。
- 请勿使用渐变、霓虹色或 3D 毛玻璃效果（除导航栏轻微模糊外）。
- 请勿使用紫色与紫色渐变（含 AI 紫蓝霓虹、紫色光晕/发光）。
- 请勿使用 `rounded-full`（胶囊形状）来创建大容器、卡片或主要按钮。
- 不要在代码、标记、文本内容、标题或替代文本中使用任何表情符号。请使用适当的图标或干净的 SVG 原形进行替换。
- 请勿使用通用占位符名称，如 "John Doe"、"Acme Corp" 或 "Lorem Ipsum"。请使用真实、具有上下文的实际内容。
- 请勿使用"提升""无缝""释放""下一代""变革者""深入"等 AI 写作套路。请使用朴实、具体的语言。

## 排版架构

界面必须依赖极致的字重对比与精选的衬线字体，以营造编辑感。

- **无衬线体**（正文、UI、按钮）：使用干净、几何或系统原生字体。目标：`font-family: 'SF Pro Display', 'Geist Sans', 'Helvetica Neue', 'Switzer', sans-serif`。
- **编辑衬线体**（标题与引语）：目标为 `font-family: 'Lyon Text', 'Newsreader', 'Playfair Display', 'Instrument Serif', serif`。应用紧密字距（`letter-spacing: -0.02em` 至 `-0.04em`）和紧凑行高（`1.1`）。
- **等宽字体**（代码、键盘操作、元数据）：目标：`font-family: 'Geist Mono', 'SF Mono', 'JetBrains Mono', monospace`。
- **正文颜色**：正文文字绝不能为纯黑色（`#000000`）。请使用深灰色/炭灰色（`#111111` 或 `#2F3437`），并搭配充足的留白（`line-height` 为 `1.6`），以确保可读性。次要文字应使用低饱和度的灰色（`#787774`）。

## 色彩方案（暖黑白 + 柔和粉彩）

颜色是一种稀缺资源，仅用于语义表达或细微的点缀。

- **画布/背景**：纯白色 `#FFFFFF` 或暖骨色/浅灰白 `#F7F6F3` / `#FBFBFA`。
- **主表面（卡片）**：`#FFFFFF` 或 `#F9F9F8`。
- **结构边框/分隔线**：超浅灰色 `#EAEAEA` 或 `rgba(0,0,0,0.06)`。
- **色标颜色**：仅使用高度灰度化、褪色的柔和色彩，用于标签、内联代码背景或微妙图标背景。
  - 淡红色：`#FDEBEC`（文本：`#9F2F2D`）
  - 淡蓝色：`#E1F3FE`（文本：`#1F6C9F`）
  - 淡绿色：`#EDF3EC`（文本：`#346538`）
  - 淡黄色：`#FBF3DB`（文本：`#956400`）

## 组件规格

### Bento 盒子特征网格

- 使用非对称的 CSS Grid 布局。
- 卡片必须恰好包含 `border: 1px solid #EAEAEA`。
- 圆角必须清晰锐利：最大值为 `8px` 或 `12px`。
- 内边距必须充足（例如，从 `24px` 到 `40px`）。

### 主要号召性行动（按钮）

- 背景为实心颜色 `#111111`，文字为 `#FFFFFF`。
- 轻微圆角（`4px` 到 `6px`）。无边框阴影。
- 悬停状态应表现为一种细微的颜色变化至 `#333333` 或微尺度的 `transform: scale(0.98)`。

### 标签与状态徽章

- 胶囊形状（`border-radius: 9999px`），极小字体（`text-xs`），大写字母加宽字间距（`letter-spacing: 0.05em`）。
- 背景必须使用定义的柔和灰调。

### Accordion（常见问题）

- 移除所有容器框。仅用 `border-bottom: 1px solid #EAEAEA` 分隔项目。
- 使用干净、锐利的 `+` 和 `-` 图标来表示切换状态。

### 键盘按键微界面

- 使用 `<kbd>` 标签将渲染快捷键映射为物理键：`border: 1px solid #EAEAEA`、`border-radius: 4px`、`background: #F7F6F3`，并采用等宽字体显示。

### 假 OS 窗口 Chrome

- 在模拟软件时，将其包裹在一个极简风格的容器中，容器顶部包含一条白色横条，横条上设有三个小浅灰色圆点（用于模拟 macOS 窗口控制按钮）。

## 图标与图像指南

- **系统图标**：使用"磷光图标（粗体或填充粗细）"或"Radix UI 图标"，以营造技术感且略粗的笔触风格。统一所有图标的线宽。
- **插图**：单色、粗糙连续线条墨水素描，白色背景上呈现一个单色偏移的几何图形，填充有柔和的马卡龙色调。
- **摄影**：使用高质量、低饱和度的暖调图像。在照片上添加微妙的叠加层（`opacity: 0.04` 暖颗粒），以融入黑白调色板。切勿使用过度饱和的库存照片。当缺乏真实资产时，请使用可靠的占位符，如 `https://picsum.photos/seed/{context}/1200/800`。
- **主标题与区域背景**：区域不应显得空洞或平面。应使用极低透明度的全宽背景图像、柔和的径向光斑（`radial-gradient`，暖色调位于 `opacity: 0.03`），或极简的几何线条图案来增加深度，同时保持整洁的美学风格。

## 细微运动与微动画

运动应感觉无形——存在却从不打扰。目标是低调的精致，而非炫目。

- **滚动条目**：元素在视口进入时轻柔地淡入。使用 `translateY(12px)` + `opacity: 0`，通过 `600ms` 解决，并配合 `cubic-bezier(0.16, 1, 0.3, 1)`。使用 `IntersectionObserver`，切勿使用 `window.addEventListener('scroll')`。
- **悬停状态**：卡片以极细微的阴影偏移效果上浮（`box-shadow` 从 `0 0 0` 过渡到 `0 2px 8px rgba(0,0,0,0.04)`，跨越 `200ms`）。按钮则通过 `scale(0.98)` 在 `:active` 上做出响应。
- **交错显示**：列表和网格项以级联延迟（`animation-delay: calc(var(--index) * 80ms)`）进入。切勿一次性挂载所有内容。
- **背景**：环境运动（可选）。一个非常缓慢移动的径向渐变圆点（`animation-duration: 20s+`、`opacity: 0.02-0.04`），位于主内容区域后方。必须应用于 `position: fixed; pointer-events: none` 层。切勿用于滚动容器。
- **性能**：仅通过 `transform` 和 `opacity` 进行动画。不支持触发布局的属性（`top`、`left`、`width`、`height`）。请谨慎使用 `will-change: transform`，且仅应用于正在执行动画的元素。

## 执行协议

当被要求编写前端代码（HTML、React、Tailwind、Vue）或设计布局时：

1. 先建立宏级空白。在章节之间使用大量垂直间距（例如，在 Tailwind 中对应 `py-24` 或 `py-32`）。
2. 将主要排版内容的宽度限制为 `max-w-4xl` 或 `max-w-5xl`。
3. 立即应用自定义排版层级和单色颜色变量。
4. 确保每张卡片、分隔线和边框均严格遵循 `1px solid #EAEAEA` 规则。
5. 为所有主要内容区块添加滚动动画效果。
6. 确保各部分通过图像、渐变或细微纹理等视觉元素展现深度，避免使用空白的扁平背景。
7. 提供无需手动调整即可原生呈现高端、简洁且具编辑风格的代码。
