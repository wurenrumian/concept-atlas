# CLI 参考

仅在需要创建骨架、校验、编译、批量构建、外观或资源行为时查阅本参考；先搜索命令或参数，只读命中章节，不要通读。主流程见 `SKILL.md`。

## 运行入口

始终通过 `npx` 调用 CLI，可从任意目录运行：

```bash
npx dense-explain <args>
```

这是唯一的运行入口。不要查找本地二进制文件、仓库检出副本或已安装副本，也不要运行框架仓库自身的 `npm` 脚本。首次调用可能会从 npm 下载包；只需向用户说明一次，然后继续。参数不明确时使用 `npx dense-explain help`，诊断版本不匹配时使用 `--version`。

## 核心命令

```bash
# 可选骨架；会覆盖目标文件。
npx dense-explain create <file>.mdx

# 渲染前先校验。
npx dense-explain validate <file>.mdx
npx dense-explain validate <file>.mdx --json

# 编译；除非指定 -o，否则写入 MDX 旁。
npx dense-explain <file>.mdx [-o out.html]

# 现成的 Markdown 直接转（结构化直转；细节见下方“Markdown 直转”）。
npx dense-explain <file>.md [--plain] [--emit-mdx out.mdx]
npx dense-explain validate <file>.md

# 构建多个文档；-o 表示目录。MDX 与 Markdown 可混合输入。
npx dense-explain a.mdx b.mdx c.mdx -o dist [--concurrency 3]

# 局部预览：片段自动包进真实 ScrollDocument；--png 截整页
npx dense-explain preview part.mdx --png --json

# 只截某个章节或元素（隐含 --png）
npx dense-explain preview part.mdx --png-section "关键机制"
npx dense-explain preview part.mdx --png-selector "#preview"

# 指定截图路径（默认与 HTML 同名的 .png）
npx dense-explain preview part.mdx --png-output shots/hero.png

# 常驻预览：第一条命令后台起服务，之后 --live 只走热更新（毫秒级）
npx dense-explain preview part.mdx --live --json
npx dense-explain preview part.mdx --live --png --png-section "关键机制"
npx dense-explain serve --status
npx dense-explain serve --stop
```

## 局部预览与截图

`preview` 把一段不完整的 MDX 包进真实 `ScrollDocument`：没有 `<ScrollHeader>` 时补一个（标题取 frontmatter `title:` 或文件名），没有 `<ScrollSection>` 时再包一层 `<ScrollSection id="preview">`。因此看到的是真实阅读柱、主题和字体下的最终效果，而不是隔离的组件沙箱。完整文档原样构建；`.md` 走结构化直转。

- `--png` 截整页，高度自动贴合内容（不保留视口 min-height 的空白）；`--png-section "<标题>"` 只截标题匹配的章节；`--png-selector "<css>"` 只截匹配元素。裸片段用 `--png-selector "#preview"`。
- 截图调用本机已安装的 Chrome/Edge（不捆绑浏览器），并等待 React 挂载与首帧完成，字体则尽量等到就绪（上限 2.5s），避免 agent 常遇到的空白图。`--png-wait`（默认 5000ms）是页面等待上限；`--png-width` / `--png-height` 控制视口；`--png-pad` 给范围截图留白。
- 截图需要 Node 22+（全局 WebSocket）；其余命令 Node 18+ 可用。找不到浏览器时设 `CHROME_PATH` 或传 `--browser <path>`。
- `--json` 成功时返回 `output`、`png`、`bytes`、`pngBytes`、`ms`、`pngMs`、`fragment` 与 `diagnostics`；章节不存在时错误信息会列出可用章节标题。
- 预览默认输出到输入旁；仓库内 `npm run fixture` 是同一实现的别名，默认写到 `tmp/preview/`。

## 常驻预览（`preview --live` / `serve`）

`preview --live` 把同一个渲染器常驻在后台：一次 Vite 冷启动后，React、组件和样式的模块图留在内存里，改一次文档只重算它自己的 MDX。实测同一片段：一次性 `preview` 每次约 6s（含新进程与整页打包），`--live` 热后渲染约 4–30ms、取图约 2s（每次新起 Chrome）。第一条 `--live` 会自动启动后台服务，之后直接复用；不需要记端口，也不需要直接调用 HTTP。

推荐把它当作**全机共享的迭代层**：同一文档会改两次以上、多个 agent 并行修改/评审、或需要反复按章节看图时默认用 `--live`；一次性快照和最终交付仍走普通 `preview` / `build`。

- `preview <file> --live`：返回预览 URL（`--json` 里是 `url`），适合人打开或 agent 反复修改校验；支持透传 `--skin` / `--style` / `--default-mode` / `--plain` 按次生效，无需重启共享服务。
- `preview <file> --live --png [--png-section <标题>|--png-selector <css>] [--png-output <file>]`：返回 PNG 路径（`--json` 里是 `png`），其余截图参数与 `preview` 相同。
- `serve --status` / `serve --stop`：查看或关闭**这台机器共享的**后台服务；后台服务默认空闲 10 分钟后自退，改上限用 `serve --idle 30s|10m|0`。
- **多 agent 共享**：默认一台机器共用 `~/.dense-explain/server.json` 的同一后台实例；第一个 `--live` 冷启动，其他 agent/项目直接复用，不要为每个任务单独启动 `serve`。不同文档按路径隔离 session，可以并行；同一个文件被并发修改会互相覆盖，必须串行。协调者负责预热、`serve --status` / `--stop` 和启动参数，普通 worker **不要**运行 `serve --stop`；评审可能持续很久时，协调者在预热前用 `serve --detach --idle 0`（或较长值）启动实例，若已有实例需先 `serve --stop` 再按该参数重启（`--idle` 不能热改），避免 10 分钟无请求自退后旧 URL 失效。`--png` 每次新起 Chrome，集中验图宜错峰。
- `--root <dir>` 只是可选白名单；默认不限目录，任何本地 `.md/.mdx` 都按绝对路径读取。临时片段与截图写在用户目录下的 `.dense-explain/`，带相对图片的真实文档从原文件位置提供。
- 服务只绑 `127.0.0.1`，没有 token 或账号；`--live` 启动的是隐藏后台进程（`windowsHide`），不占终端、不弹控制台。不要把它暴露到局域网。
- 渲染器按文档自动取舍：纯文本页不加载 KaTeX/Pele；首次出现 `<Math>`/`<MathBlock>`/`<Mermaid>` 时模块图自动升级（一次性约 2s）。需要强制关闭或保留全部时，用 `serve --features text|full`（`preview --live` 不接收该参数）。
- `serve --port 0|N` 控制端口，默认 0 由系统分配（固定端口可能落在系统保留段，未必能绑）；`preview --live` 会自动读取共享实例地址，不需要传端口。
- 服务是迭代与验图形态；交付仍走不带 `--live` 的 `preview` / `build` 单文件产物。两者使用同一组件、CSS 和主题，但服务不内联字体/图片，也不压缩；共享 server 只加速 render 和截图，最终 `build` 仍是一次独立完整构建。

`serve` 还接受 `--root <dir>`、`--open <file>`、`--detach` 和 `--features` / `--idle` / `--port`；这些启动参数只属于 `serve`，`preview --live` 只负责自动起停并转发文档、外观与截图参数。

```bash
# 迭代：第一条起全机共享后台服务，之后每次只重算这一篇
npx dense-explain preview part.mdx --live --json
# 只截某个章节（支持 --skin/--style/--default-mode 按次生效）
npx dense-explain preview part.mdx --live --png --png-section "关键机制"
# 查看状态 / 全部结束后由协调者统一收尾（多 agent 中单个 worker 不要停）
npx dense-explain serve --status
npx dense-explain serve --stop
```

底层是本地 HTTP（`/render`、`/shot`、`/health`、`/close` 与 `GET /?doc=`），但只作为 CLI 的内部通道；文档与 agent 用法都走上面的命令。

## Markdown 直转

`.md` 输入在内存里确定性地转换成 `scroll` MDX，再走同一条校验与构建管线（构建时以同目录临时 `.mdx` 落盘、用完删除；相对图片与同目录链接据此不变）。一般用法直接出 HTML；中间 MDX 不是默认交付物，只有用户明确要留底或审计转换结果时才使用 `--emit-mdx`。存量 atlas 文件请按迁移说明平铺为章节。

- 映射：frontmatter 的 `title`/`summary`（或 `description`）与首个 H1 变成 `ScrollHeader` 标题，H2 变成 `ScrollSection`，H2 前正文放在章节外。首个 H1 之后再出现的 H1 降级为普通章节。无标题时用文件名。
- 结构升级（`--plain` 关闭）：单元格为纯文本的 GFM 表格升级为 `DataTable` 且所在章节 `wide` 突破阅读柱；有序短列表（纯文本项）变 `Flow`；任务列表变 `Checklist`；扁平平行短列表变 `ScrollGrid` 双列卡片；引用块变 `Quote`；代码围栏变 `CodeBlock`、语言标记为 mermaid 的围栏变 `<Mermaid>`；独立图片段（alt 非空）变 `Figure`；同一 H2 下相邻短小节（H3）并排成双列网格。判据不满足就保真回落 `ScrollProse`，不改写主张、不猜语义。
- 保真与清理：原文顺序与文字保留；围栏内代码与行内代码不动，围栏外花括号转义，HTML 注释删除，原始 HTML 标签全部剥除只留文字（自动链接保留为链接；`<img>` 标签与 `<key>` 这类占位符会被删除）。指向同目录 `.md` 的链接与引用定义改写为 `.html`。
- 未支持：Setext 标题、行内 `$…$` 与块级 `$$…$$` 公式升级为 `<Math>`、原生 HTML 渲染。表格含链接/代码等格式时保留为 Markdown 表格，由 GFM 与正文排版渲染。
- `--emit-mdx <file>` 只接受单个输入，把生成的 MDX 写到指定路径供检查或二次编辑；`.mdx` 输入则原样复制。

`create`、`guide` 和编译后的 HTML 输出会覆盖现有文件。`guide` 还会把示例资源复制到输出旁的 `assets/`，并覆盖同名文件。除非确实要覆盖，否则不要将其指向包含用户工作的路径；应选择新路径或先询问。

只有当用户需要一份项目本地、可编译的内置示例副本时，才需要使用 `guide`。已安装的技能已包含 `references/scroll-guide.mdx`；不要为了解组件而再生成一份副本。

## 参数（flags）

| 参数 | 含义 |
| --- | --- |
| `--plain` | `.md` 直转只保真排版，关闭表格/列表/围栏等结构升级。 |
| `--emit-mdx <path>` | 单个输入时把生成的 MDX 写到指定路径。 |
| `--strict` | 将警告提升为校验错误。 |
| `--json` | 机器可读的校验输出。 |
| `--no-validate` | 跳过校验，并允许构建出损坏的页面。仅在理由明确时使用。 |
| `--inline-assets` | 将每张本地图片内联为 base64。 |
| `--link-assets` | 默认图片外链行为的显式别名；与 `--inline-assets` 互斥。 |
| `--concurrency <N>` | 多个输入的并行构建上限；默认为 2，最高为 4。 |
| `--skin <id>` | 内置默认配色。 |
| `--default-mode dark\|light\|system` | 内置默认明暗模式。 |
| `--style <id>` | 内置默认组件风格。 |
| `--force` | 兼容性空操作；输出本来就会被覆盖。 |
| `--png` | `preview`：截图整页，写到 HTML 旁的 `.png`。 |
| `--png-selector <css>` | `preview`：只截匹配的元素；隐含 `--png`。 |
| `--png-section <title>` | `preview`：只截标题匹配的章节；隐含 `--png`。 |
| `--png-output <file>` | `preview`：指定截图路径（默认写到 HTML 旁的 `.png`）；隐含 `--png`。 |
| `--png-pad <px>` | 范围截图四周留白。 |
| `--png-width <px>` / `--png-height <px>` | 截图视口宽 / 高（默认 1440 × 1000）。 |
| `--png-wait <ms>` | 等待 React、字体与首帧的上限（默认 5000ms）。 |
| `--browser <path>` | 指定 Chrome/Edge 路径；默认读 `CHROME_PATH` 或常见安装位置。 |
| `--out-dir <dir>` | `preview` 未给 `-o` 时的输出目录。 |

## 外观

页面提供面向读者的外观菜单：配色（`aurora` 靛蓝、`ember` 金色、`verdant` 森林绿、`sakura` 粉紫、`noir` 墨黑）、深色/浅色模式，以及组件风格（`manuscript` 社论式旁注、`classic` 方框卡片、`shadcn` 细边框极简界面、`elastic` 带边框的可观测性面板）。随附的默认值为 aurora × manuscript × 跟随系统，选择会持久保存在 localStorage 中。

仅在用户要求时内置不同的默认值：

```bash
npx dense-explain article.mdx \
  --skin ember --default-mode dark --style classic
```

`--default-mode system` 跟随操作系统深浅色，页面打开期间系统变化时自动切换；未指定 `--default-mode` 时默认就是 system。用户在页面里手动切换后以手动选择为准（localStorage 记住），内容 MDX 从不设置外观。

## 资源与离线行为

- `<Mermaid>` 图表由 Pele 渲染并内联，因此不需要图表 CDN。不含 `<Mermaid>` 的页面会完全移除渲染器。
- 字体可能在运行时从 Google Fonts 加载，离线时回退到系统字体栈。
- 本地图片默认保持相对链接。请将 `assets/` 目录放在 HTML 旁，或使用 `--inline-assets`。
- 单图的 `inline={true}` / `inline={false}` 会覆盖该图片的全局参数。
- 远程图片保持链接，需要网络访问。
- 切勿为了启用渲染器而添加无意义的 `<Math>` 或 `<Mermaid>` 组件；构建只包含内容实际用到的部分。

## 版本不匹配

技能文档与 npm `latest` CLI 分别发布。如果 `npx` 获取 `latest` 后，文档中的组件被拒绝并报 `UNKNOWN_COMPONENT`，请报告可能的版本不匹配以及涉及的版本。不要把包实现文件复制到技能中，不要编造替代 API，也不要静默降级页面。
