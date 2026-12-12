# Dense Explain

`dense-explain` 是一个面向 AI agent 的知识讲解 skill：它把主题组织成语义化 MDX，再编译为可独立打开的交互式 HTML。

它适合生成：

- 技术原理与系统架构讲解
- 概念关系、知识结构和分层教程
- 带流程、矩阵、时间线或关系图的交互式说明页
- 需要从总览逐层下钻的复杂主题

## 核心能力

- **语义优先**：内容只描述概念、层级、证据和关系，默认不直接编写 CSS、坐标或 SVG；只有用户明确要求手工布局时才使用自由定位 prop。
- **分层组织**：用章节与小节标题从全局概览、主要阶段、局部机制展开到实现细节和边界反例，目录面板自动生成章节导航。
- **单一页面外壳 `scroll`**：适合连续阅读的长文档；5.0 起 atlas 外壳与渲染层已移除，存量文件按迁移说明平铺为章节。
- **Markdown 直转**：现成的 `.md` 文件一条命令即可结构化直转为 `scroll` HTML——标题变章节、纯文本表格变整宽表、有序短列表变步骤条等形状确定的块自动升级为组件，其余块保真排版；加 `--plain` 只保真不升级。公式仍需在 MDX 中用 `<Math>` / `<MathBlock>`，`.md` 直转不会把 `$$` 升级为公式。
- **共享信息组件**：支持 `CodeBlock`（代码、命令与伪代码）、`Insight`、`Flow`、`FrameworkModel`、`MatrixModel`、`Mermaid`、`RelationMap`、`NoteGrid`、`Callout`、`Details`、`Quote`（引用块）、`Columns`、`Grid`、`Stack`、`Tabs`、`CodeTabs`（多段代码切换）、`AnnotatedCode`（行标注代码）、`PropertyList`（规格表）、`TreeView`（层级树）和 `Checklist`（验证清单）等组件。
- **学习闭环与溯源**：`LearningObjectives`/`KeyQuestion` 开场，`WorkedExample`/`Step` 逐步推演，`Quiz` 即时自测，`KeyTakeaways` 收束；`Source`/`Confidence` 标注来源类型与置信度，`Term` 提供行内术语释义。
- **数据与行为模型**：`DataTable`（中立表格）、`Metric`（头条数字）、`StateMachine`（状态迁移）、`DecisionTree`（分支决策）、`FeedbackLoop`（反馈回路）和 `CodeDiff`（改动对比）。
- **扩展能力**：`Math`/`MathBlock`（KaTeX 公式）、`Chart`（bar/line/pie 图表）、`Figure`/`FigureRef`（配图与自动图号）、`Cite`/`References`（引用与文献）、`LastReviewed`（审阅日期）。
- **阅读体验可配置**：`scroll` 把正文收进一条居中阅读柱，左边缘悬停即出目录面板，并自动生成阅读进度；`fontSize`/`scale`/`lineHeight` 可调正文大小。
- **外观系统**：读者可随时切换配色皮肤（`aurora` 极光冷调 / `ember` 炉火暖调 / `verdant` 苔原森林 / `sakura` 樱雾粉紫 / `noir` 墨白单色）× 明暗模式 × 组件风格（`manuscript` 手稿排版 / `classic` 经典卡片 / `shadcn` 极简界面 / `elastic` 观测面板），选择在 localStorage 持久化；CLI/环境变量可把默认外观烘焙进产物。
- **内容校验**：CLI 在构建前校验外壳、引用、数组形状和资源路径；旧 atlas 文件会报 `ATLAS_REMOVED` 错误并阻止构建。未知 prop 目前会被静默忽略，因此写作时必须查组件参考。
- **单文件 HTML**：JS/CSS 完全内联，可直接离线打开。字体可能从 Google Fonts 加载，离线时回退到系统字体；Pele 图表也内联进产物，不含图表时则剔除渲染器。本地图片默认外链，需与 `assets/` 一起分发；加 `--inline-assets` 可全部内联，单张图可用 `inline` prop 覆盖。实际体积主要取决于是否使用 KaTeX，以及内联了多少图片。

## 文档导航

- [内容编写指南](docs/FRAMEWORK.md)：页面结构、编写语义 MDX、使用组件。
- [CLI 与开发指南](docs/USAGE.md)：构建、资源、外观、仓库开发与发布。
- [完整文档索引](docs/README.md)。

## 安装与使用

使用 Skills CLI 安装：

```bash
npx skills add wurenrumian/dense-explain --skill dense-explain
```

也可以只生成一次性提示词：

```bash
npx skills use wurenrumian/dense-explain --skill dense-explain
```

skill 使用本项目提供的 CLI（npm 包 `dense-explain`）：

```bash
# 可选：生成可编译组件参考；会同时覆盖输出目录旁的 assets/
npx dense-explain guide -o scroll-guide.mdx

# 生成可交给 AI 改写的 MDX 起始模板
npx dense-explain create article.mdx

# 构建前校验内容结构（--json 输出机器可读结果，--strict 提升警告）
npx dense-explain validate article.mdx

# 编译为同目录下的独立 HTML（--skin/--default-mode/--style 可烘焙默认外观）
npx dense-explain article.mdx --skin ember --default-mode light --style manuscript

# 现成的 Markdown 直接转（结构化直转，只出 scroll；--plain 只保真排版）
npx dense-explain notes.md

# 局部预览：片段自动包进真实页面；--png 截图，--png-section 只截一个章节
npx dense-explain preview part.mdx --png --json
npx dense-explain preview part.mdx --png-section "关键机制"

# 常驻预览：第一条命令自动起后台服务，之后加 --live 只走热更新
# 端口由系统分配，不占终端；地址在 --json 的 url 里
npx dense-explain preview part.mdx --live --json
npx dense-explain preview part.mdx --live --png --png-section "关键机制"
npx dense-explain serve --stop

# 图表（<Mermaid>）由 Pele 内联渲染，不依赖图表 CDN；图片默认外链，需要时全部内联（单张图也可用 inline prop 覆盖）
npx dense-explain article.mdx --inline-assets
```

使用 `-o` 指定输出路径；已有输出会被直接覆盖，`guide` 还会覆盖输出目录旁的 `assets/`（`--force` 保留为兼容用的空操作）。校验未通过时构建会被阻止，可用 `--no-validate` 强制跳过。`preview` 的截图调用本机 Chrome/Edge（Node 22+），会等 React 挂载，并尽量等字体就绪（字体等待上限 2.5s）再截；`--png-selector` 可按 CSS 选择器截取任意元素。

`preview --live` 是同一渲染器的常驻形态：第一条命令在后台起一个全机共享的隐藏服务（`~/.dense-explain/server.json`），之后每次 `--live` 只重算该文档的 MDX（热后毫秒级），`--png` 约 2s 出图，且支持 `--skin`/`--style`/`--default-mode`/`--plain` 按次生效。服务只绑 `127.0.0.1`、没有 token，不同文档按路径自动隔离 session，适合单 agent 反复迭代或多 agent 并行共用（多 agent 时由协调者 `serve --stop` 收尾，或等后台服务按默认 10 分钟空闲自退）。交付仍用不带 `--live` 的 `build` / `preview` 单文件产物。

## 页面结构（scroll）

以 `ScrollDocument`、`ScrollHeader`、`ScrollSection`、`ScrollProse` 和 `ScrollGrid` 构成连续文档。适合教程、文章、研究笔记和需要顺序阅读的内容；需要比较分支或追踪关系时用章节组织正文，关系图用 `RelationMap` / `RelationPath` / `<Mermaid>` 表达。

5.0 起旧 `atlas` 外壳（`ExplainPage`/`ConceptGraph`/`ConceptNode` 概念图谱）与渲染层已移除。存量 atlas 文件校验会报 `ATLAS_REMOVED` 错误：把 `ExplainPage` 改为 `ScrollDocument` + `ScrollHeader`，每个 `ConceptNode` 平铺为一个 `ScrollSection`，删除图谱/引用行，内层共享组件原样保留即可。

## 最小示例

```mdx
<ScrollDocument>
  <ScrollHeader title="我的主题">
    一句话说明主题：这里描述主题的全局认知，先建立整体范围和阅读路径。
  </ScrollHeader>

  <ScrollSection title="核心机制">
    <ScrollProse>输入经过处理形成输出，并保持关键约束。</ScrollProse>
    <Mechanism>输入 → 处理 → 输出</Mechanism>
    <Invariant title="不变量">处理前后必须保持的约束。</Invariant>
  </ScrollSection>
</ScrollDocument>
```

## 编写原则

- 保持 MDX 语义化，让 agent 或作者专注于知识内容。
- 每个重要概念提供清晰的主张式标题、一句话摘要、证据或机制说明。
- 存量 `atlas` 文件迁移到 `scroll`：`ExplainPage` 改为 `ScrollDocument` + `ScrollHeader`，每个 `ConceptNode` 平铺为一个 `ScrollSection`，删除图谱/引用行，内层共享组件原样保留（校验会报 `ATLAS_REMOVED` 直到迁移完成）。
- 通过 `ScrollDocument` 的 `spacing="compact|comfortable|airy"` 调整整体节奏。
- 使用组件文档规定的数据结构，例如 `Flow.steps`、`Timeline.events`、表格行和模型数据。

更多组件参数和内容规范见 [docs/FRAMEWORK.md](docs/FRAMEWORK.md)、[docs/USAGE.md](docs/USAGE.md) 与 [docs/README.md](docs/README.md)。
