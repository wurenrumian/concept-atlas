# 校验诊断

只在出现诊断代码时搜索该代码并读取对应行，不要通读。面向人的诊断采用 `error|warn line:column CODE message` 格式；`--json` 返回结构化对象。构建前修复所有错误。警告通常表示页面仍可渲染，但会损失结构、来源信息或读者理解的清晰度；修复成本较低时应处理警告，若要求结果无警告，请使用 `--strict`。

## Errors — fix before building（错误：构建前修复）

| 代码 | 含义 | 处理方式 |
| --- | --- | --- |
| `UNKNOWN_COMPONENT` | 标签未注册。 | 替换为 `components.md` 中的组件；不要发明别名，但允许用 `Image` 作为 `Figure` 的别名。 |
| `CARRIER_MISSING` | 未找到页面外壳。 | 只添加一个 `ScrollDocument` 页面外壳。 |
| `CARRIER_MODE_MISMATCH` | 文件所用页面外壳与 `--mode` 不一致。 | 传入 `--mode scroll`，或转换文件外壳。 |
| `ATLAS_REMOVED` | 文件仍在用已移除的 atlas 外壳（`ExplainPage`/`ConceptGraph`）。自 5.0 起 atlas 不再受支持。 | 平铺迁移：`ExplainPage` 改为 `ScrollDocument` + `ScrollHeader`（title/summary 照搬），每个 `ConceptNode` 改为一个 `ScrollSection`（title 照搬、summary 并入正文首段），删除 `ConceptGraph` 与 `Children`/`ConceptRef`/`Relation` 行，内层共享组件原样保留。 |

## Warnings — fix when cheap（警告：成本较低时修复）

| 代码 | 含义 | 处理方式 |
| --- | --- | --- |
| `FAILURE_MODE_EMPTY` | 自闭合的 `FailureMode` 没有字段或子内容。 | 至少提供一个失效字段或解释性子内容。 |
| `UNKNOWN_RELATION_TYPE` | `RelationMap` 关系项的类型不在白名单中。 | 使用 `components.md` 中的关系类型。 |
| `PROP_EXPECTS_ARRAY` | 数组 prop 收到字符串或非数组表达式。 | 传入数组字面量，例如 `steps={[...]}`；数组项的形状请查阅 `components.md`。 |
| `MATH_CHILDREN_BRACES` | 子内容中的 LaTeX 包含 MDX 表达式语法。 | 将公式移到 `formula="..."` 中，或改用模板字面量。 |
| `PROSE_EXPRESSION` | 说明文字被解析为 JavaScript 表达式。 | 转义或重写花括号；若需原样展示语法，请使用代码块。 |
| `FRONTMATTER_UNSUPPORTED` | MDX frontmatter 使用了渲染器不会读取的字段。 | 移除不支持的字段；将编写元数据保留在页面外壳之外。 |
| `FIGURE_MISSING_SRC` | `Figure` 没有图片来源。 | 添加有效的本地路径或远程 URL。 |
| `ASSET_MISSING` | 相对图片路径不存在。 | 更正相对于 MDX 文件的路径。 |
| `ASSET_REMOTE` | 图片使用 `http(s)` URL。 | 仅在可以接受远程加载时保留；否则改用本地资源。 |
| `ASSET_LARGE` | 超过 512KB 的资源会被 `--inline-assets` 或单图的 `inline` prop 内联。 | 压缩该资源、改为链接，或为该图设置 `inline={false}`。 |
| `FIGURE_REF_UNRESOLVED` | `FigureRef` 指向不存在的图 id。 | 添加匹配的 `id`，或更正引用。 |
| `FIGURE_REF_MISSING_ID` | `FigureRef` 没有 id。 | 添加目标图 id。 |
| `FIGURE_DUPLICATE_ID` | 两个图共用一个 id。 | 重命名其中一个，并更新其引用。 |

## Promoted by `--strict`（严格模式升级为错误）

当前没有警告会经 `--strict` 升级为错误；结构性的旧 atlas 问题已改为硬错误处理（见上表）。
