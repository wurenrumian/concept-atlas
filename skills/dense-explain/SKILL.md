---
name: dense-explain
description: 把主题、source document 或现成的 Markdown 文件整理成语义化 MDX（或用 CLI 把 .md 结构化直转为 scroll 页面），并编译为 standalone HTML 交互式 Dense Explain 页面，支持公式、图表、配图和引用。适用于把材料做成交互式 HTML/MDX 讲解页、教程、技术深潜、报告页或分层教学页面，包括“把这份文档变成网页”“把这个 md 转成 HTML”“讲清楚一点并做成页面”等请求，也覆盖 讲解 / 深度长文 / 教程 / 技术文档 / 报告 / 概念图 / 知识地图 / 分层讲解 等说法。Not for 简短聊天回答、仅摘要、幻灯片或只交付 Word/PDF 的任务。
---

# Dense Explain

把主题或源文档整理成语义化 MDX，并使用 `dense-explain` CLI 编译。所需内容都在本文件和随附的 `references/` 中；不要阅读框架仓库或已安装包的实现文件，不要从 skill 目录复制实现文件，也不要重新创建 React/Vite 应用。

如果用户只需要方法说明或 MDX 文本，仍输出合法的 scroll MDX。只有在需要产出文件时，才需要进行 CLI 校验和编译。

## 运行规则

- 只通过 `npx` 使用 CLI。不要寻找其他运行方式，也不要运行框架仓库自己的脚本。
- 页面外壳为 `scroll`。保持 MDX 语义化：不要写 CSS、SVG、自定义 React 或臆造组件 API。只有用户明确要求手工布局时，才使用自由定位坐标。
- 保留源材料中的论断、引用、反例和不确定性。不要为了页面显得完整而编造证据、测量数据、参考文献或示例。
- 保护用户文件。`create`、`guide` 和编译产物会覆盖目标；`guide` 还会覆盖输出旁边的 `assets/`。请选择新路径，或在覆盖已有文件前询问用户。
- 不要预加载或通读 references。先搜索当前任务的关键词，只读命中章节；guide 也按组件名检索，不通读。只有在当前步骤需要时才打开对应文件。

## 工作流程

1. **确定交付物。** 识别源材料、目标读者、输出路径，以及用户只需要 MDX 还是要编译后的 HTML。只有在选择不明确或会覆盖用户文件时才提问。
2. **页面外壳固定为 scroll。** 如果已有 `.mdx` 文件，保留其结构，除非用户要求转换。输入是现成的 `.md` 文件且用户只想把它变成网页时，默认走 CLI 的结构化直转（见 `references/cli.md` 的 Markdown 直转一节），不要先通读原文再手写 MDX；只有需要重组论证、补关系或语义讲解时才按下方流程手写。若用户点名要 atlas 式概念图谱，说明该外壳已在 5.0 移除，改用章节 + `RelationMap`/`RelationPath` 组织关系。
3. **写标签前先查 API。** 在 `references/components.md` 中搜索组件名，只读对应的 props 行；若涉及数组 prop，再搜索 `Shapes and traps` 下的同名条目。未知 prop 会被静默忽略，因此不要猜测。需要组合示例时，默认在 `references/scroll-guide.mdx` 中搜索该组件名，不要通读 guide；`ScrollToc` 是内部组件，`Image` 是 `Figure` 的别名。
4. **起草语义化 MDX。** 需要时先从 `create` 开始，再应用下方写作约定。仅在需要文档转换、源材料映射或判断完成度时，读取 `references/authoring.md` 的对应章节；其他情况跳过。
5. **渲染前校验。**
   ```bash
   npx dense-explain validate <file>.mdx
   npx dense-explain validate <file>.mdx --json
   ```
   修复所有错误（error）后重新运行。成本不高时处理警告（warning）；用户要求干净的结构契约时使用 `--strict`。出现诊断代码时，只在 `references/diagnostics.md` 中搜索该代码并读取对应行；没有诊断时不要打开该文件。`.md` 输入用同一 validate，校验的是直转生成页。
6. **编译。** 只在需要确认输出、外观、批处理或资源行为时，搜索 `references/cli.md` 的对应命令或参数，只读命中章节，不要通读。
   ```bash
   npx dense-explain <file>.mdx [-o out.html]
   ```
   校验错误（error）会阻止构建。只有有明确理由时才使用 `--no-validate`。`.md` 一般直接编译出 HTML（`npx dense-explain <file>.md [-o out.html]`）；直转不保留中间 MDX 文件（构建时临时落盘后删除），只有用户明确要留底或审计转换结果时才加 `--emit-mdx <path>`，不要把它当默认交付物。
7. **验证结果。** 确认 HTML 文件存在。需要看局部最终效果、或没有浏览器工具时，用 `preview` 校验并截图（等待 React 挂载并尽量等字体，比自行截屏可靠）。同一文档要反复改、反复看，或由多个 agent 轮流修改/评审时，用 `preview <file> --live [--png] [--png-section <标题>]`（`--json` 返回 `url`/`png`）；它复用全机共享的预览 server，规则见下节。交付前仍用不带 `--live` 的 `preview`/build 确认单文件产物。有浏览器工具时也可打开页面，检查标题、目录导航与每个图表、流程图、配图、标签页和引用，修复空白或损坏的交互；否则说明未验证范围。
8. **报告结果。** 说明 HTML 路径、校验结果、重构/合并/删除的源材料，以及实际适用的限制；手写流程再给出 MDX 路径，直转流程只有在显式使用 `--emit-mdx` 时才提中间 MDX 路径。图表不依赖图表 CDN（diagrams need no chart CDN），但字体可能远程加载，本地图片除非内联否则仍为链接。不要声称验证过未实际检查的交互。

## 迭代与多 agent：共用预览 server

`preview --live` 不是每个 agent 各起一个预览器，而是全机共享一个后台实例：

- 第一次 `--live` 冷启动，状态在 `~/.dense-explain/server.json`；之后任何 agent、任何项目直接复用，热后 render 约 4–30ms、截图约 2s。不要为每个任务单独启动 `serve`。
- 不同文档按绝对路径隔离 session，可以并行；同一个文件被并发修改会互相覆盖，必须串行。
- 协调者负责预热、`serve --status` / `serve --stop` 和启动参数；普通 worker 不要执行 `serve --stop`。
- 评审可能持续很久时，协调者在预热前用 `serve --detach --idle 0`（或较长值）启动实例；若已有实例，`--idle` 不会热改，需要先 `serve --stop` 再按该参数重启。否则默认 10 分钟无请求会自退、旧 URL 失效。
- `--live` 只加速 render 和截图，不产出单文件 HTML；最终交付仍用非 live 的 `preview` / `build`，它不会被共享 server 加速。

## 页面组织

页面外壳固定为 scroll：`ScrollDocument` → `ScrollHeader` + `ScrollSection`，章节内使用共享内容组件。按顺序阅读论证、教程、流程或报告是默认形态；探索概念、比较分支、追踪关系时仍用章节组织正文，关系用 `RelationMap` / `RelationPath` / `<Mermaid>` 表达。现成的 `.md` 文件默认走 CLI 结构化直转（见 `references/cli.md`）。页面根据章节标题自动生成目录和阅读进度，不要手工构建导航。用章节与小节标题的层级表达认知深度（总览→阶段→机制→细节→边界）。为 `ScrollHeader title` 提供真实的静态字符串，因为它会成为编译产物的浏览器标签页标题。

## 写作约定

- 每个重要概念使用主张式标题；在页眉（`ScrollHeader`）提供一句话摘要；正文必须增加新信息。合并空壳，而不是填充内容。
- 密度意味着信息增益，不是配额。覆盖概念是什么、为什么/如何工作、证据或示例（如有）、边界或权衡（如相关）；读者的问题得到回答后就停止。
- 机制类内容应包含 `Invariant` 或 `Evidence`；失效类内容应使用结构化的 `FailureMode`。
- `RelationMap` 的关系类型用于跨章节语义，不用于表达父子层级；每条关系都应有面向读者的说明（`note`）。
- 需要数组 prop 时，只在 `components.md` 的 `Shapes and traps` 中搜索同名组件。按文档规定的字符串/模板字面量形式传递 LaTeX 和代码，避免 MDX 将它们解析为表达式。
- 始终设置配图 `alt`；使用 `id` + `FigureRef` 自动编号。`Cite` 与 `References` 可放在文档任意位置并自动对应编号。
- 阅读节奏等在 `ScrollDocument` 上配置，不要使用手工 CSS。

## 参考文件路由

| 需求 | 文件 | 加载方式 |
| --- | --- | --- |
| 组件 props、默认值、数组形状、别名和陷阱 | `references/components.md` | 搜索组件名；只读 props 行和同名陷阱条目 |
| 文档转换、源材料保真、密度和停止条件 | `references/authoring.md` | 仅在转换或完成度检查时读取对应章节 |
| 命令、参数、外观、批处理、资源、局部预览与截图 | `references/cli.md` | 搜索命令或参数；只读命中章节 |
| 诊断含义和修复动作 | `references/diagnostics.md` | 搜索诊断代码；只读对应行 |
| 可编译的组合示例 | `references/scroll-guide.mdx` | 搜索组件名；只读附近示例 |

## 失败恢复

- 如果 `npx` 无法访问 npm registry，报告阻塞；不要切换到仓库构建或复制实现文件。
- 如果校验报 `ATLAS_REMOVED`，说明文件还是已移除的 atlas 外壳：把存量节点平铺迁移为章节（方法见 `references/authoring.md`）；不要新建 atlas 文件。
- 如果 CLI 拒绝当前 skill 文档中的组件，检查 `--version`，报告可能的 skill/CLI 版本不一致，不要臆造变通方案。
- 如果按文档修复后仍校验失败，报告剩余诊断和文件位置，不要静默使用 `--no-validate`。
