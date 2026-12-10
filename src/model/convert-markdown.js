/**
 * Deterministic Markdown -> scroll MDX conversion ("structured direct
 * conversion"). This is a text-level transform, not an AST rewrite: headings
 * become the scroll shell, unambiguous block shapes are upgraded to dense
 * components, and everything else stays faithful Markdown inside
 * ScrollProse. Semantic choices (kind, relations, callout tone) are left to
 * the agent-authored rewrite path; the converter only rearranges shapes and
 * never invents claims.
 */

const FENCE_OPEN = /^\s{0,3}(`{3,}|~{3,})(.*)$/;

/** Mirrors `slugify` in MDXComponents.jsx so generated ids match the shell. */
export function slugifyHeading(text) {
  return (
    String(text)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^\w\u4e00-\u9fa5-]/g, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'section'
  );
}

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Template-literal form of a string, with backslashes, backticks and `${` escaped. */
function templateLiteral(value) {
  return (
    '`' + String(value).replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${') + '`'
  );
}

/** Plain-text rendering of inline Markdown, for titles and length checks. */
function stripInlineMarkdown(text) {
  let output = String(text);
  output = output.replace(/(`+)([\s\S]*?)\1/g, '$2');
  output = output.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  output = output.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  output = output.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1');
  output = output.replace(/<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^<>\s]+)>/g, '$1');
  output = output.replace(
    /<([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)>/g,
    '$1'
  );
  output = output.replace(/<\/?[A-Za-z][^<>]*?>/g, '');
  output = output.replace(/(\*\*|__)([\s\S]*?)\1/g, '$2');
  output = output.replace(/(\*|_)([^*_]+?)\1/g, '$2');
  output = output.replace(/\\([\\`*{}[\]()#+\-.!<>])/g, '$1');
  return output.replace(/\s+/g, ' ').trim();
}

/**
 * Returns the plain text of a fragment when it can move into a string-valued
 * prop without losing formatting, or null when it cannot. String props are
 * rendered as React values, so surviving Markdown punctuation would show up
 * literally; bold markers are the one safe exception (their text survives).
 */
function plainTextOrNull(text) {
  const withoutBold = String(text)
    .replace(/\*\*([\s\S]*?)\*\*/g, '$1')
    .replace(/__([\s\S]*?)__/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!withoutBold) return null;
  if (/[`<>{[\]\\*]/.test(withoutBold)) return null;
  if (withoutBold.includes('://') || /(^|\s)www\./.test(withoutBold)) return null;
  if (withoutBold.includes('~~')) return null;
  return withoutBold;
}

/**
 * Checklist items render as plain strings too, but stripping inline-code
 * markers keeps their words (unlike links, whose URLs would be lost).
 */
function checklistTextOrNull(text) {
  return plainTextOrNull(String(text).replace(/(`+)([\s\S]*?)\1/g, '$2'));
}

function parseFrontmatter(source) {
  const lines = source.split('\n');
  if ((lines[0] || '').trim() !== '---') return { meta: {}, body: source };
  let close = -1;
  for (let i = 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed === '---' || trimmed === '...') {
      close = i;
      break;
    }
  }
  if (close < 0) return { meta: {}, body: source };
  const meta = {};
  for (const line of lines.slice(1, close)) {
    const match = line.match(/^([A-Za-z][\w-]*)\s*:\s*(.*)$/);
    if (!match) continue;
    const key = match[1].toLowerCase();
    if (!['title', 'summary', 'description'].includes(key)) continue;
    let value = match[2].trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    meta[key] = value;
  }
  return { meta, body: lines.slice(close + 1).join('\n') };
}

/**
 * Splits text into fenced-code and outside-fence segments so transforms can
 * leave code untouched. A fence closes on the same marker char with at
 * least the opening length.
 */
function splitOutsideFences(text) {
  const segments = [];
  let buffer = [];
  let fence = null;
  const flush = type => {
    if (buffer.length) segments.push({ type, text: buffer.join('\n') });
    buffer = [];
  };
  for (const line of String(text).split('\n')) {
    if (!fence) {
      const open = line.match(FENCE_OPEN);
      if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
        flush('text');
        fence = { marker: open[1][0], length: open[1].length };
        buffer.push(line);
        continue;
      }
      buffer.push(line);
    } else {
      buffer.push(line);
      const close = line.match(FENCE_OPEN);
      if (
        close &&
        close[1][0] === fence.marker &&
        close[1].length >= fence.length &&
        close[2].trim() === ''
      ) {
        flush('fence');
        fence = null;
      }
    }
  }
  flush(fence ? 'fence' : 'text');
  return segments;
}

function rewriteMarkdownTarget(rawTarget) {
  const angle = rawTarget.startsWith('<') && rawTarget.endsWith('>');
  const url = angle ? rawTarget.slice(1, -1) : rawTarget;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(url) || url.startsWith('//') || url.startsWith('/')) {
    return rawTarget;
  }
  const rewritten = url.replace(/\.md(?=(?:[?#]|$))/i, '.html');
  return angle ? `<${rewritten}>` : rewritten;
}

/**
 * Sanitizes outside-fence Markdown for MDX: inline code and autolinks are
 * masked, HTML comments and tags are stripped (inner text stays), bare
 * braces are escaped, and links to sibling .md files point at the .html
 * built beside them. Autolinks become Markdown links, which MDX parses
 * reliably where raw `<scheme:…>` would be read as a JSX tag.
 */
function sanitizeText(text) {
  const masked = [];
  const mask = value => {
    const token = `__ATLAS_MASK_${masked.length}__`;
    masked.push(value);
    return token;
  };
  let output = String(text);
  output = output.replace(/(`+)([\s\S]*?)\1/g, match => mask(match));
  output = output.replace(/<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^<>\s]+)>/g, (match, url) =>
    mask(`[${url}](${url})`)
  );
  output = output.replace(
    /<([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)>/g,
    (match, email) => mask(`[${email}](mailto:${email})`)
  );
  output = output.replace(/<!--[\s\S]*?-->/g, '');
  output = output.replace(/<\?[\s\S]*?\?>/g, '');
  output = output.replace(/<![^<>]*?>/g, '');
  output = output.replace(/<\/?[A-Za-z][^<>]*?>/g, '');
  output = output.replace(/(?<!\\)\{/g, '\\{').replace(/(?<!\\)\}/g, '\\}');
  output = output.replace(/\]\((<[^<>\s]+>|[^\s)]+)\)/g, (match, target) => {
    return `](${rewriteMarkdownTarget(target)})`;
  });
  output = output.replace(
    /^([ \t]{0,3}\[[^\]\n]+\]:[ \t]*)(<[^<>\s]+>|\S+)/gm,
    (match, prefix, target) => `${prefix}${rewriteMarkdownTarget(target)}`
  );
  return output.replace(/__ATLAS_MASK_(\d+)__/g, (match, index) => masked[Number(index)]);
}

function splitTableRow(line) {
  const trimmed = line.trim().replace(/\\\|/g, '__ATLAS_PIPE__');
  const body = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return body.split('|').map(cell => cell.replace(/__ATLAS_PIPE__/g, '|').trim());
}

function isTableSeparator(line) {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every(cell => /^:?-{1,}:?$/.test(cell));
}

/** Returns { headers, rows } of plain-text cells, or null when not a plain table. */
function plainTable(block) {
  const lines = block.split('\n').filter(line => line.trim() !== '');
  if (lines.length < 2 || !lines[0].includes('|') || !isTableSeparator(lines[1])) return null;
  const headers = splitTableRow(lines[0]);
  if (headers.length < 2 || headers.length !== splitTableRow(lines[1]).length) return null;
  const rows = [];
  for (const line of lines.slice(2)) {
    if (!line.includes('|')) return null;
    const cells = splitTableRow(line);
    if (cells.length !== headers.length) return null;
    rows.push(cells);
  }
  const plainHeaders = headers.map(plainTextOrNull);
  const plainRows = rows.map(row => row.map(plainTextOrNull));
  if (plainHeaders.includes(null) || plainRows.flat().includes(null)) return null;
  return { headers: plainHeaders, rows: plainRows };
}

function flowStep(rawItem) {
  const plain = plainTextOrNull(rawItem.replace(/\s+/g, ' '));
  if (!plain) return null;
  let title = plain;
  let description = '';
  // Fullwidth colons commonly carry no following space; ASCII colons require
  // one so times like 12:30 do not split.
  const colon = plain.match(/^(.{2,24}?)\s*：\s*(.+)$/) || plain.match(/^(.{2,24}?)\s*:\s+(.+)$/);
  const sentence = plain.match(/^(.{8,}?)(。)(\S.*)$/);
  if (colon) {
    title = colon[1].trim();
    description = colon[2].trim();
  } else if (sentence) {
    title = sentence[1].trim();
    description = sentence[3].trim();
  }
  if (stripInlineMarkdown(title).length > 48) return null;
  return description ? { title, description } : { title };
}

/**
 * Turns one sanitized body (outside-fence text already cleaned) into rendered
 * entries: merged prose runs plus upgraded component blocks. `flags` reports
 * whether a wide table landed in the section.
 */
function transformBlocks(body, { plain }) {
  const entries = [];
  const flags = { hasDataTable: false };
  const pushExpression = chunk => {
    const last = entries[entries.length - 1];
    if (last && last.prose) last.text += `\n\n${chunk}`;
    else entries.push({ prose: true, text: chunk });
  };

  for (const segment of splitOutsideFences(body)) {
    if (segment.type === 'fence') {
      const lines = segment.text.split('\n');
      const open = lines[0].match(FENCE_OPEN);
      const language = (open?.[2] || '').trim().split(/\s+/)[0] || '';
      const code = lines.slice(1, -1).join('\n');
      if (plain) {
        pushExpression(segment.text.trim());
      } else if (language.toLowerCase() === 'mermaid') {
        entries.push({
          prose: false,
          jsx: `<Mermaid chart={${templateLiteral(code)}} />`
        });
      } else {
        const langAttr = /^[A-Za-z0-9_+-]+$/.test(language) ? ` language="${language}"` : '';
        entries.push({
          prose: false,
          jsx: `<CodeBlock${langAttr} code={${templateLiteral(code)}} />`
        });
      }
      continue;
    }

    const blocks = sanitizeText(segment.text)
      .split(/\n[ \t]*\n/)
      .map(block => block.replace(/^\n+|\n+$/g, ''))
      .filter(block => block.trim() !== '');

    for (const block of blocks) {
      const trimmed = block.trim();
      const lines = trimmed.split('\n');
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(trimmed)) continue;

      const image = trimmed.match(/^!\[([^\]]+)\]\((<[^>]+>|[^\s)]+)(?:\s+["'][^"']*["'])?\)$/);
      if (!plain && image && image[1].trim()) {
        const src = image[2].startsWith('<') ? image[2].slice(1, -1) : image[2];
        entries.push({
          prose: false,
          jsx: `<Figure src="${escapeAttr(src)}" alt="${escapeAttr(image[1].trim())}" />`
        });
        continue;
      }

      if (!plain) {
        const table = plainTable(trimmed);
        if (table) {
          flags.hasDataTable = true;
          entries.push({
            prose: false,
            jsx: `<DataTable headers={${JSON.stringify(table.headers)}} rows={${JSON.stringify(table.rows)}} />`
          });
          continue;
        }
        const taskItems = lines.map(line => line.match(/^\s{0,3}[-*+]\s+\[([ xX])\]\s+(.*)$/));
        if (
          taskItems.length >= 1 &&
          taskItems.every(Boolean) &&
          taskItems.every(item => checklistTextOrNull(item[2]))
        ) {
          const items = taskItems.map(item => ({
            text: checklistTextOrNull(item[2]),
            status: item[1].toLowerCase() === 'x' ? 'pass' : 'todo'
          }));
          entries.push({ prose: false, jsx: `<Checklist items={${JSON.stringify(items)}} />` });
          continue;
        }
        const ordered = lines.map(line => line.match(/^\s{0,3}\d+[.)]\s+(.*)$/));
        if (ordered.length >= 2 && ordered.length <= 8 && ordered.every(Boolean)) {
          const steps = ordered.map(item => flowStep(item[1]));
          if (steps.every(Boolean)) {
            entries.push({ prose: false, jsx: `<Flow steps={${JSON.stringify(steps)}} />` });
            continue;
          }
        }
        if (lines.length >= 2 && lines.length <= 6) {
          const items = lines.map(line => line.match(/^[-*+]\s+(.*)$/));
          if (
            items.every(Boolean) &&
            items.every(item => item[1].trim() && stripInlineMarkdown(item[1]).length <= 120) &&
            // Task items that failed the Checklist plainness check must not
            // degrade into cards showing literal [x] markers; they fall
            // back to prose, where GFM renders real checkboxes.
            items.every(item => !/^\[[ xX]\]\s/.test(item[1].trim()))
          ) {
            const cards = items
              .map(item => `<Definition>${item[1].trim()}</Definition>`)
              .join('\n');
            entries.push({
              prose: false,
              jsx: `<ScrollGrid columns="2">\n${cards}\n</ScrollGrid>`
            });
            continue;
          }
        }
        if (lines.every(line => /^\s{0,3}>\s?/.test(line))) {
          const content = lines
            .map(line => line.replace(/^\s{0,3}>\s?/, ''))
            .join('\n')
            .trim();
          if (content) {
            entries.push({ prose: false, jsx: `<Quote>\n${content}\n</Quote>` });
            continue;
          }
        }
      }
      pushExpression(trimmed);
    }
  }
  return { entries, flags };
}

function renderEntries(entries, { unwrapProse = false } = {}) {
  return entries
    .map(entry => {
      if (!entry.prose) return entry.jsx;
      return unwrapProse ? entry.text : `<ScrollProse>\n${entry.text}\n</ScrollProse>`;
    })
    .join('\n');
}

/**
 * Splits a section body on H3 headings (outside fences). Each segment keeps
 * its heading line so ungrouped segments render in place; short sibling
 * segments are grouped side by side by the caller.
 */
function splitH3Segments(body) {
  const segments = [];
  let current = { heading: null, lines: [] };
  let fence = null;
  for (const line of String(body).split('\n')) {
    const fenceMatch = line.match(FENCE_OPEN);
    if (!fence && fenceMatch && !(fenceMatch[1][0] === '`' && fenceMatch[2].includes('`'))) {
      fence = { marker: fenceMatch[1][0], length: fenceMatch[1].length };
    } else if (
      fence &&
      fenceMatch &&
      fenceMatch[1][0] === fence.marker &&
      fenceMatch[1].length >= fence.length &&
      fenceMatch[2].trim() === ''
    ) {
      fence = null;
    }
    if (!fence && /^#{3,6}\s+/.test(line)) {
      segments.push(current);
      current = { heading: line.trim(), lines: [] };
      continue;
    }
    current.lines.push(line);
  }
  segments.push(current);
  return segments.map(segment => ({
    heading: segment.heading,
    body: segment.lines.join('\n').replace(/^\n+|\n+$/g, '')
  }));
}

function renderSectionBody(body, { plain }) {
  const segments = splitH3Segments(body);
  const rendered = segments.map(segment => {
    const { entries, flags } = transformBlocks(segment.body, { plain });
    return { ...segment, entries, flags };
  });
  const parts = [];
  let wide = rendered.some(segment => segment.flags.hasDataTable);

  const renderPlainSegment = segment => {
    const entries = segment.entries.map(entry => ({ ...entry }));
    if (segment.heading) {
      const firstProse = entries.find(entry => entry.prose);
      if (firstProse) firstProse.text = `${segment.heading}\n\n${firstProse.text}`;
      else entries.unshift({ prose: true, text: segment.heading });
    }
    return renderEntries(entries);
  };

  let index = 0;
  while (index < rendered.length) {
    const segment = rendered[index];
    const isShort = segment =>
      Boolean(segment.heading) &&
      segment.entries.length > 0 &&
      segment.entries.length <= 4 &&
      segment.body.trim().length > 0 &&
      segment.body.trim().length <= 900;
    if (!plain && isShort(segment)) {
      const run = [];
      while (index < rendered.length && isShort(rendered[index])) {
        run.push(rendered[index]);
        index += 1;
      }
      if (run.length >= 2) {
        const cards = run
          .map(item => {
            const inner = renderEntries(item.entries);
            return `<Stack>\n${item.heading}\n${inner}\n</Stack>`;
          })
          .join('\n');
        parts.push(`<ScrollGrid columns="2">\n${cards}\n</ScrollGrid>`);
        continue;
      }
      parts.push(renderPlainSegment(run[0]));
      continue;
    }
    parts.push(renderPlainSegment(segment));
    index += 1;
  }
  return { jsx: parts.filter(part => part.trim() !== '').join('\n'), wide };
}

/**
 * Converts a Markdown document to a scroll MDX document.
 *
 * options.fallbackTitle: used when neither frontmatter nor an H1 names the
 *   document (the CLI passes the file stem).
 * options.plain: skip structured upgrades and keep every block as prose.
 */
export function convertMarkdownToScroll(source, options = {}) {
  const { meta, body } = parseFrontmatter(
    String(source)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n/g, '\n')
  );

  // Split on H1/H2 outside fences. The first H1 names the document; later
  // H1s demote to ordinary sections so the page keeps a single h1.
  const sections = [{ title: null, lines: [] }];
  let docTitle = null;
  let fence = null;
  for (const line of body.split('\n')) {
    const fenceMatch = line.match(FENCE_OPEN);
    if (!fence && fenceMatch && !(fenceMatch[1][0] === '`' && fenceMatch[2].includes('`'))) {
      fence = { marker: fenceMatch[1][0], length: fenceMatch[1].length };
    } else if (
      fence &&
      fenceMatch &&
      fenceMatch[1][0] === fence.marker &&
      fenceMatch[1].length >= fence.length &&
      fenceMatch[2].trim() === ''
    ) {
      fence = null;
    }
    const heading = !fence ? line.match(/^(#{1,2})\s+(.*?)\s*#*\s*$/) : null;
    if (heading && heading[1] === '#' && !docTitle) {
      docTitle = stripInlineMarkdown(heading[2]) || null;
      continue;
    }
    if (heading) {
      sections.push({ title: stripInlineMarkdown(heading[2]), lines: [] });
      continue;
    }
    sections[sections.length - 1].lines.push(line);
  }

  const title = meta.title || docTitle || options.fallbackTitle || 'Untitled';
  const summary = (meta.summary || meta.description || '').trim();
  const plain = Boolean(options.plain);

  const out = ['<ScrollDocument>'];
  out.push(
    summary
      ? `  <ScrollHeader title="${escapeAttr(title)}">${sanitizeText(summary)}</ScrollHeader>`
      : `  <ScrollHeader title="${escapeAttr(title)}" />`
  );

  const slugCounts = new Map();
  const uniqueSlug = headingTitle => {
    const base = slugifyHeading(headingTitle);
    const seen = slugCounts.get(base) || 0;
    slugCounts.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen}`;
  };

  for (const section of sections) {
    const sectionBody = section.lines.join('\n').replace(/^\n+|\n+$/g, '');
    if (section.title === null) {
      if (!sectionBody.trim()) continue;
      const { jsx } = renderSectionBody(sectionBody, { plain });
      if (jsx.trim()) out.push(jsx);
      continue;
    }
    const { jsx, wide } = renderSectionBody(sectionBody, { plain });
    const attrs = `title="${escapeAttr(section.title)}" id="${escapeAttr(uniqueSlug(section.title))}"${wide ? ' wide' : ''}`;
    out.push(
      jsx.trim()
        ? `<ScrollSection ${attrs}>\n${jsx}\n</ScrollSection>`
        : `<ScrollSection ${attrs} />`
    );
  }

  out.push('</ScrollDocument>');
  return `${out.join('\n')}\n`;
}
