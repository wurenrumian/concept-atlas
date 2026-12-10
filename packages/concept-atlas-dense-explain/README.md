# concept-atlas-dense-explain

Compile semantic MDX into a standalone, interactive Concept Atlas HTML page. The
same workflow ships as an AI-agent skill, so an agent can generate, validate and
render a "dense explainer" without hand-writing any layout.

Two page shells share one component library:

- `scroll` — continuous document with an auto-built table of contents (the default and recommended shell for new documents)
- `atlas` — concept graph with node navigation (`ExplainPage` → `ConceptGraph` → `ConceptNode`); deprecated, planned for removal in 5.0, kept only for existing files

## CLI

```bash
# Optional: learn from a compilable reference; also overwrites assets/ beside the output
npx concept-atlas-dense-explain guide --mode atlas -o atlas-guide.mdx
npx concept-atlas-dense-explain guide --mode scroll -o scroll-guide.mdx

# Scaffold a document skeleton
npx concept-atlas-dense-explain create article.mdx --mode scroll

# Validate structure before building
npx concept-atlas-dense-explain validate article.mdx --mode scroll

# Compile to a standalone HTML file beside the MDX
npx concept-atlas-dense-explain article.mdx --mode scroll

# Convert an existing Markdown file directly (structured, scroll only)
npx concept-atlas-dense-explain notes.md
```

Existing outputs are overwritten, and `guide` also overwrites `assets/` beside
its output. `--force` is accepted for compatibility and is a no-op. `create` and
`guide` default to `scroll`; validation and builds detect the MDX shell when
`--mode` is omitted. Use `-o` to choose the output path (a directory when passing
several inputs). Validation errors abort the build; `--no-validate` forces a
knowingly broken build.

`.md` inputs are converted in memory to a structured `scroll` page (headings
become sections; unambiguous blocks — plain-text tables, ordered steps, task
lists, code fences — become dense components; everything else stays faithful
prose) and built through the same pipeline. `--plain` skips the structured
upgrades; `--emit-mdx <file>` also writes the generated MDX. The `atlas` shell
is deprecated and planned for removal in 5.0; new documents should use
`scroll`.

Mermaid-syntax diagrams are rendered by Pele, which ships inline: diagrams need
no chart CDN, and a document without `<Mermaid>` drops the renderer entirely.
Fonts may still load from Google Fonts and fall back to system fonts offline.
Appearance defaults can be baked with `--skin`, `--default-mode` and `--style`;
readers can still switch in the UI. Local figures link by default (small HTML,
ship `assets/` beside the output); `--inline-assets` bakes them in as base64 for
a self-contained file, and a per-figure `inline={true|false}` overrides that choice.

Run `npx concept-atlas-dense-explain help` for the full flag list.

## Links

- Repository: https://github.com/wurenrumian/concept-atlas
- Documentation index: [`docs/README.md`](https://github.com/wurenrumian/concept-atlas/blob/master/docs/README.md)
- Framework guide: [`docs/FRAMEWORK.md`](https://github.com/wurenrumian/concept-atlas/blob/master/docs/FRAMEWORK.md)
- Usage recipes: [`docs/USAGE.md`](https://github.com/wurenrumian/concept-atlas/blob/master/docs/USAGE.md)

## License

MIT
