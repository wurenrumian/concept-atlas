# Dense Explain 内容编写指南

Dense Explain 用语义化 MDX 描述知识结构、证据和关系，再把它们编译成交互式 HTML。内容作者只决定“这一块信息是什么”，渲染器负责布局、导航、主题和交互。

完整组件 API 见 [`skills/dense-explain/references/components.md`](../skills/dense-explain/references/components.md)；CLI 命令见 [`USAGE.md`](./USAGE.md)。

## 1. 先选页面外壳

自 5.0 起只有一个页面外壳：`scroll`。按顺序阅读论证、教程、过程或报告一律用 `ScrollDocument` + `ScrollHeader` + `ScrollSection`；探索概念、比较分支、追踪关系也用章节组织，需要关系图时使用 `RelationMap` / `RelationPath` / `<Mermaid>`。

| 读者任务 | 外壳 | 必要结构 |
| --- | --- | --- |
| 顺序阅读论证、教程、过程或报告 | `scroll` | `ScrollDocument` → `ScrollHeader` + `ScrollSection` |
| 探索概念、比较分支、追踪关系 | `scroll` | 章节（section）组织内容，关系用 `RelationMap` / `RelationPath` 表达 |
| 存量 atlas MDX（5.0 已移除） | 迁移到 `scroll` | 校验会报 `ATLAS_REMOVED`；`ExplainPage` 改为 `ScrollDocument` + `ScrollHeader`，每个 `ConceptNode` 平铺为一个 `ScrollSection`，删除图谱/引用行，内层共享组件原样保留 |

一个文件只使用 `scroll` 外壳。迁移存量文件时只转换外层结构，不重写内部语义组件。

现成的 Markdown 文档不必先手写成 MDX：CLI 的结构化直转（见 [`USAGE.md`](./USAGE.md)）会按标题与块形状生成 `scroll` 页面，形状不确定的块保真回落正文。

## 2. Scroll：连续阅读

Scroll 用章节组织阅读顺序，共享组件直接放在章节中。

```mdx
<ScrollDocument spacing="comfortable" fontSize="normal">
  <ScrollHeader title="如何做一次技术判断">
    先说明问题、背景和读者最终要带走的判断。
  </ScrollHeader>

  <ScrollSection title="先定义问题">
    <ScrollProse>解释范围、输入和关键约束。</ScrollProse>
    <Insight title="核心判断">把本节最重要的结论压缩成一句话。</Insight>
  </ScrollSection>

  <ScrollSection title="比较候选方案">
    <ScrollGrid columns="2">
      <MatrixModel
        title="影响 / 成本"
        xLabel="成本"
        yLabel="影响"
        cells={[
          {title: '优先投入', description: '高影响、低成本', tone: 'success'},
          {title: '审慎评估', description: '高影响、高成本', tone: 'warn'},
          {title: '快速验证', description: '低影响、低成本'},
          {title: '暂缓处理', description: '低影响、高成本', tone: 'danger'}
        ]}
      />
      <Callout type="info" title="判断方法">先验证高影响、低成本的选项。</Callout>
    </ScrollGrid>
  </ScrollSection>
</ScrollDocument>
```

`ScrollDocument` 支持：

- `spacing="compact|comfortable|airy"`：章节内垂直节奏，默认 `comfortable`。
- `fontSize="compact|normal|large|xlarge"`：正文大小，默认 `normal`。
- `scale` / `lineHeight`：可选的数值覆盖。
- `toc` / `progress`：目录与阅读进度，默认开启；布尔值使用裸 prop 或 `{false}`，不要写 `"false"`。

目录由章节标题自动生成，不要手工搭建。正文采用一条居中阅读柱，左边缘标签悬停或聚焦时展开目录面板。

## 3. 信息密度来自结构，不来自组件数量

信息密度不是减少字数，也不是把页面塞满，而是让每个区块承担不同的认知任务。

| 任务 | 优先组件 |
| --- | --- |
| 建立直觉 | `Overview`、`ScrollProse`、`Example` |
| 给出定义 | `Definition`、`Glossary` |
| 解释机制 | `Mechanism`、`Flow`、`Timeline`、`Mermaid` |
| 比较与决策 | `Compare`、`MatrixModel`、`DecisionMatrix`、`Tradeoff` |
| 压缩结论 | `Insight`、`Callout`、`NoteGrid` |
| 说明限制 | `Boundary`、`Counterexample`、`FailureMode` |
| 保留证据 | `Evidence`、`Invariant`、`Checklist`、`Details` |
| 教学推演 | `WorkedExample`、`Step`、`Quiz`、`KeyTakeaways` |
| 标注来源 | `Source`、`Confidence`、`LastReviewed`、`Cite` / `References` |
| 状态与分支 | `StateMachine`、`DecisionTree`、`FeedbackLoop` |
| 数据与改动 | `DataTable`、`PropertyList`、`Metric`、`Chart`、`CodeDiff` |
| 结构与引用 | `TreeView`、`Columns`、`Stack`、`Grid`、`Quote` |

一个实用的论证节奏是：

```text
问题 → 定义 → 机制 → 证据 → 例子 → 边界 → 结论
```

不要把同一段文字同时放进 `Overview`、`Definition` 和 `Insight`。每个组件都应增加新信息；只有标题或摘要的节点应补充内容或合并掉。密度没有固定配额，不要为了凑数拆段或编造证据。

## 4. 常见语法陷阱

### 数组与对象

数组 prop 的形状互不通用，先查组件参考再写字段。

```mdx
<Flow steps={['输入', '处理', '输出']} />

<Timeline events={[
  {label: '第一阶段', time: '2026-01', content: '完成定义'},
  {label: '第二阶段', content: '完成验证'}
]} />

<DecisionMatrix
  title="方案比较"
  headers={['维度', '方案 A', '方案 B']}
  rows={[['成本', '低', '高'], ['风险', '中', '低']]}
/>
```

`Flow` 接受字符串或对象；`DecisionMatrix.rows` 是二维数组；`LearningObjectives` / `KeyTakeaways` 接受字符串数组。完整形状见组件参考。

### Math

MDX 会把子内容里的 `{}` 当作表达式。含花括号的 LaTeX 必须走 `formula` prop：

```mdx
<Overview>信息量约为 <Math formula="\log_2 N" /> 比特。</Overview>

<MathBlock
  title="香农信息量"
  formula="I(x) = -\log_2 p(x)"
  variables={[{symbol: 'p(x)', description: '事件发生的概率'}]}
/>
```

不含花括号的简单 LaTeX 可以写子内容，但统一使用 `formula` 更稳妥。

### Code

代码作为字符串传入，多行代码使用模板字符串，避免 MDX 解析花括号：

```mdx
<CodeBlock language="bash" title="校验与构建" lineNumbers>{`npx dense-explain validate article.mdx --mode scroll
npx dense-explain article.mdx --mode scroll`}</CodeBlock>
```

`Implementation` 用于节点内的实现语义；`CodeBlock` 是通用代码块。

### Figure 与引用

```mdx
<Figure
  id="flow"
  src="./assets/diagram.png"
  alt="数据从输入流经处理到输出"
  caption="处理流程"
/>
<Overview>如 <FigureRef id="flow" /> 所示，处理分为三步。</Overview>

<Overview>该结论依赖可追溯的证据<Cite id="tufte1983" />。</Overview>
<References items={[
  {id: 'tufte1983', authors: 'Tufte, E. R.', year: '1983', title: 'The Visual Display of Quantitative Information'}
]} />
```

- 始终提供 `alt`；`id` + `FigureRef` 自动生成图号，不要手写“图 1”。
- 本地图片默认外链；`--inline-assets` 或单图 `inline` 控制内联。外链 `src` 相对输出 HTML 解析，需把 `assets/` 放在 HTML 旁或调整路径。

### 布尔值与静默 prop

布尔值使用裸 prop 或 `{true}` / `{false}`：

```mdx
<ScrollDocument toc={false} progress>
  ...
</ScrollDocument>
```

不要写 `toc="false"` 或 `showValues="false"`；这些运行时布尔值会把字符串当作真。资源插件也能识别 `inline="false"`，但统一使用 `inline={false}` 更清楚。未知 prop 目前会被静默忽略，因此必须查组件参考，不能凭印象猜。

## 5. 阅读与交互

- Scroll 自动生成目录与阅读进度，正文保持居中阅读柱。
- 图片和 Mermaid 图支持全屏放大、拖拽平移、滚轮缩放和 `Esc` 关闭；双击在 1x / 2x 间切换，`0` 重置。
- 外观由读者切换，内容 MDX 不设置皮肤、主题或组件风格。

## 6. 校验与完整参考

CLI 会检查外壳、引用、数组形状和资源路径；旧 atlas 文件会报 `ATLAS_REMOVED` 错误。错误阻止构建；警告表示结构或可读性仍有改进空间。

完整诊断分类与修复动作见 [`references/diagnostics.md`](../skills/dense-explain/references/diagnostics.md)，完整组件 API 见 [`references/components.md`](../skills/dense-explain/references/components.md)。
