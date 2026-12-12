# dense-explain

Compile semantic MDX into a standalone, interactive Dense Explain HTML page. The
same workflow ships as an AI-agent skill, so an agent can generate, validate and
render a "dense explainer" without hand-writing any layout.

There is a single page shell:

- `scroll` — continuous document with an auto-built table of contents

## CLI

```bash
# Optional: learn from a compilable reference; also overwrites assets/ beside the output
npx dense-explain guide -o scroll-guide.mdx

# Scaffold a document skeleton
npx dense-explain create article.mdx

# Validate structure before building
npx dense-explain validate article.mdx

# Compile to a standalone HTML file beside the MDX
npx dense-explain article.mdx

# Convert an existing Markdown file directly (structured, scroll only)
npx dense-explain notes.md

# Preview a fragment: auto-wrap it in a real page; --png captures it
npx dense-explain preview part.mdx --png --json

# Capture just one section or element (implies --png)
npx dense-explain preview part.mdx --png-section "Key mechanism"
npx dense-explain preview part.mdx --png-selector "#preview"

# Choose the image path (default: beside the HTML, same stem)
npx dense-explain preview part.mdx --png-output shots/hero.png

# Iterate on one document: the first call starts a hidden background server
npx dense-explain preview part.mdx --live --json
npx dense-explain preview part.mdx --live --png --png-section "Key mechanism"
npx dense-explain serve --stop
```

Existing outputs are overwritten, and `guide` also overwrites `assets/` beside
its output. `--force` is accepted for compatibility and is a no-op. Use `-o` to choose the output path (a directory when passing
several inputs). Validation errors abort the build; `--no-validate` forces a
knowingly broken build.

`.md` inputs are converted in memory to a structured `scroll` page (headings
become sections; unambiguous blocks — plain-text tables, ordered steps, task
lists, code fences — become dense components; everything else stays faithful
prose) and built through the same pipeline. `--plain` skips the structured
upgrades; `--emit-mdx <file>` also writes the generated MDX.

`preview` builds a fragment or full document and, with `--png`, screenshots it
with an installed Chrome/Edge. Captures wait for React and first paint, and make
a best effort on webfonts (capped at 2.5s), so they are not blank; `--png-section`
/ `--png-selector` clip to one section or element. Screenshots need Node 22+
(global WebSocket); the rest of the CLI runs on Node 18+.

`preview --live` keeps the same renderer in memory for repeated edits: the first
call starts one shared machine-wide hidden background server (state in
`~/.dense-explain/server.json`), then only the edited MDX is re-transformed
(milliseconds). It binds `127.0.0.1` only and has no token; `--skin`,
`--style`, `--default-mode` and `--plain` apply per request, and sessions are
isolated per document path so multiple agents can share one server safely
(individual workers should not run `serve --stop`; let the coordinator stop it
or rely on `--idle 10m`). Delivery still uses the non-live `build`/`preview`,
which emit the self-contained single-file HTML.

Mermaid-syntax diagrams are rendered by Pele, which ships inline: diagrams need
no chart CDN, and a document without `<Mermaid>` drops the renderer entirely.
Fonts may still load from Google Fonts and fall back to system fonts offline.
Appearance defaults can be baked with `--skin`, `--default-mode` and `--style`;
readers can still switch in the UI. Local figures link by default (small HTML,
ship `assets/` beside the output); `--inline-assets` bakes them in as base64 for
a self-contained file, and a per-figure `inline={true|false}` overrides that choice.

Run `npx dense-explain help` for the full flag list.

## Links

- Repository: https://github.com/wurenrumian/dense-explain
- Documentation index: [`docs/README.md`](https://github.com/wurenrumian/dense-explain/blob/master/docs/README.md)
- Framework guide: [`docs/FRAMEWORK.md`](https://github.com/wurenrumian/dense-explain/blob/master/docs/FRAMEWORK.md)
- Usage recipes: [`docs/USAGE.md`](https://github.com/wurenrumian/dense-explain/blob/master/docs/USAGE.md)

## License

MIT
