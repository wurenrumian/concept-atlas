import { RELATION_TYPES } from './relation-types.js';

/**
 * Single source of truth for the semantic component registry.
 *
 * The CLI validator uses this list to flag unknown component names before
 * rendering.
 */
export const KNOWN_COMPONENTS = [
  // Page shell
  'ScrollDocument',
  'ScrollHeader',
  'ScrollSection',
  'ScrollProse',
  'ScrollPair',
  'ScrollGrid',
  // Node content semantics
  'Overview',
  'Definition',
  'Mechanism',
  'Implementation',
  'CodeBlock',
  'Boundary',
  'Example',
  'Counterexample',
  'Prerequisite',
  'Input',
  'Output',
  'Glossary',
  // Argument and evidence
  'Evidence',
  'Invariant',
  'FailureMode',
  'Tradeoff',
  'Checklist',
  'LearningObjectives',
  'KeyQuestion',
  'WorkedExample',
  'Step',
  'Quiz',
  'KeyTakeaways',
  // Provenance and inline aids
  'Source',
  'Confidence',
  'LastReviewed',
  'Term',
  // Data and behaviour models
  'DataTable',
  'StateMachine',
  'DecisionTree',
  'FeedbackLoop',
  'Metric',
  'CodeDiff',
  // Information models
  'Compare',
  'DecisionMatrix',
  'Flow',
  'Timeline',
  'FrameworkModel',
  'MatrixModel',
  'FormulaModel',
  'PyramidModel',
  'FunnelModel',
  // Reading and layout
  'Insight',
  'Callout',
  'Details',
  'Quote',
  'NoteGrid',
  'Tabs',
  'Columns',
  'Stack',
  'Grid',
  'Split',
  'ScrollToc',
  // Graphics and extension blocks
  'Mermaid',
  'RelationMap',
  'RelationPath',
  'Math',
  'MathBlock',
  'Chart',
  'Figure',
  'Image',
  'FigureRef',
  'Cite',
  'References',
  // Structure and code extensions
  'PropertyList',
  'TreeView',
  'CodeTabs',
  'AnnotatedCode'
];

export const KNOWN_COMPONENT_SET = new Set(KNOWN_COMPONENTS);

export const RELATION_TYPE_NAMES = Object.keys(RELATION_TYPES).filter(
  name => !RELATION_TYPES[name].isTree
);
export const RELATION_TYPE_SET = new Set(RELATION_TYPE_NAMES);

/** Inlined images above this size are reported: base64 inflates the HTML ~33%. */
export const LARGE_ASSET_BYTES = 512 * 1024;

/** Props that must be arrays, mapped to the component that owns them. */
export const ARRAY_PROPS = {
  Flow: ['steps'],
  Timeline: ['events'],
  ScrollToc: ['items'],
  FrameworkModel: ['elements'],
  MatrixModel: ['cells'],
  FormulaModel: ['variables'],
  MathBlock: ['variables'],
  PyramidModel: ['levels'],
  FunnelModel: ['steps'],
  DecisionMatrix: ['headers', 'rows'],
  Compare: ['items'],
  NoteGrid: ['notes'],
  Checklist: ['items'],
  CodeTabs: ['items'],
  AnnotatedCode: ['notes'],
  PropertyList: ['items'],
  TreeView: ['items'],
  Tabs: ['items'],
  LearningObjectives: ['items'],
  Tradeoff: ['options'],
  RelationMap: ['items'],
  RelationPath: ['steps'],
  References: ['items'],
  Chart: ['data', 'series', 'labels'],
  DataTable: ['headers', 'rows'],
  StateMachine: ['states', 'transitions'],
  KeyTakeaways: ['items'],
  DecisionTree: ['branches'],
  FeedbackLoop: ['nodes']
};

function maskIgnored(source) {
  const mask = text => text.replace(/[^\n]/g, ' ');
  let out = source;
  // Fenced code blocks (``` ... ```) may contain MDX-looking samples; hide them
  // while preserving offsets so reported line numbers stay accurate.
  out = out.replace(/^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*$/gm, mask);
  out = out.replace(/\{\/\*[\s\S]*?\*\/\}/g, mask);
  // Inline code spans may also contain sample tags. Skip a backtick that opens
  // a JS template literal inside a JSX expression (`={...}`), which is where
  // multi-line chart strings live.
  out = out.replace(/([^{])`[^`\n]*`/g, match => match[0] + mask(match.slice(1)));
  return out;
}

function computeLineStarts(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i += 1) {
    if (source[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function locate(offset, lineStarts) {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (lineStarts[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return { line: low + 1, column: offset - lineStarts[low] + 1 };
}

function skipString(source, index) {
  const quote = source[index];
  let i = index + 1;
  while (i < source.length) {
    if (source[i] === '\\') {
      i += 2;
      continue;
    }
    if (source[i] === quote) return i + 1;
    i += 1;
  }
  return -1;
}

function findMatchingBrace(source, open) {
  let depth = 0;
  let i = open;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      i = skipString(source, i);
      if (i < 0) return -1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i);
      i = nl < 0 ? source.length : nl;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function parseTag(source, start) {
  let i = start + 1;
  const closing = source[i] === '/';
  if (closing) i += 1;
  const nameMatch = /^[A-Za-z][\w.:-]*/.exec(source.slice(i));
  if (!nameMatch) return null;
  const name = nameMatch[0];
  i += name.length;

  if (closing) {
    const gt = source.indexOf('>', i);
    return gt < 0 ? null : { kind: 'close', name, attrs: [], start, end: gt + 1 };
  }

  const attrs = [];
  while (i < source.length) {
    while (i < source.length && /\s/.test(source[i])) i += 1;
    if (source[i] === '>') return { kind: 'open', name, attrs, start, end: i + 1 };
    if (source[i] === '/' && source[i + 1] === '>')
      return { kind: 'self', name, attrs, start, end: i + 2 };
    const attrMatch = /^[A-Za-z_][\w:.-]*/.exec(source.slice(i));
    if (!attrMatch) {
      i += 1;
      continue;
    }
    const attrName = attrMatch[0];
    i += attrName.length;
    while (i < source.length && /\s/.test(source[i])) i += 1;
    const attr = { name: attrName, value: null, expr: null, quoted: false, hasValue: false };
    if (source[i] === '=') {
      i += 1;
      while (i < source.length && /\s/.test(source[i])) i += 1;
      const ch = source[i];
      if (ch === '"' || ch === "'") {
        const close = source.indexOf(ch, i + 1);
        if (close < 0) return null;
        attr.value = source.slice(i + 1, close);
        attr.quoted = true;
        i = close + 1;
      } else if (ch === '{') {
        const close = findMatchingBrace(source, i);
        if (close < 0) return null;
        attr.expr = source.slice(i + 1, close);
        attr.value = attr.expr;
        i = close + 1;
      } else {
        let j = i;
        while (j < source.length && !/[\s>]/.test(source[j])) j += 1;
        attr.value = source.slice(i, j);
        i = j;
      }
      attr.hasValue = true;
    }
    attrs.push(attr);
  }
  return null;
}

function tokenize(source) {
  const tags = [];
  let i = 0;
  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt < 0) break;
    const next = source[lt + 1];
    if (next === '/' || /[A-Za-z]/.test(next || '')) {
      const parsed = parseTag(source, lt);
      if (parsed) {
        tags.push(parsed);
        i = parsed.end;
        continue;
      }
    }
    i = lt + 1;
  }
  return tags;
}

/** Blank out tag ranges, preserving offsets and newlines, so only text remains. */
function textRegions(source, tags) {
  const ranges = tags.map(tag => [tag.start, tag.end]).sort((a, b) => a[0] - b[0]);
  const pieces = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start < cursor) continue;
    pieces.push(source.slice(cursor, start));
    pieces.push(source.slice(start, end).replace(/[^\n]/g, ' '));
    cursor = end;
  }
  pieces.push(source.slice(cursor));
  return pieces.join('');
}

function attrsToMap(attrs) {
  const map = {};
  for (const attr of attrs) map[attr.name] = attr;
  return map;
}

function attrValue(map, name) {
  const attr = map[name];
  if (!attr || !attr.hasValue) return null;
  return attr.value;
}

/** Matches the build-time asset plugin's boolean prop handling. */
function attrTruthy(attr) {
  if (!attr) return false;
  if (!attr.hasValue) return true;
  const value = String(attr.value).trim();
  return value !== 'false' && value !== '0';
}

/** JSX string literals decode these five entities; a single pass avoids
 * double-decoding sequences like `&amp;lt;`. */
const ENTITY_MAP = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const decodeEntities = text =>
  text.replace(/&(amp|lt|gt|quot|#39);/g, (_, entity) => ENTITY_MAP[entity]);

/**
 * Statically analyze a Dense Explain MDX document without rendering React:
 * diagnostics, the tab title and the optional-renderer flags, all from the
 * one tokenize pass the validator already performs. The CLI build path used
 * to re-run mask+tokenize twice more via `extractPageTitle`/`detectFeatures`;
 * those helpers remain for callers that need only one piece, and must agree
 * with the values computed here.
 * Works in Node (CLI) and in the browser (registry only).
 *
 * @param {string} source MDX source text
 * @param {object} [options]
 * @param {string|null} [options.filePath] Absolute path, used for asset checks
 * @param {'scroll'|null} [options.mode] Expected carrier
 * @param {boolean} [options.strict] Accepted for compatibility; no warnings are promoted
 * @param {(file:string)=>boolean} [options.assetExists] Asset existence probe
 * @param {(file:string)=>number|null} [options.assetSize] Asset size probe (bytes)
 * @param {boolean} [options.inlineAssets] Whether the build inlines local images
 * @returns {{diagnostics:object[], stats:object, carrier:string|null, title:string|null, features:{math:boolean, pele:boolean}}}
 */
export function analyzeMdxSource(source, options = {}) {
  const {
    filePath = null,
    mode = null,
    assetExists = null,
    assetSize = null,
    inlineAssets = false
  } = options;
  const lineStarts = computeLineStarts(source);
  const masked = maskIgnored(source);
  const tags = tokenize(masked);
  const diagnostics = [];
  const add = (severity, code, message, offset, target) => {
    const at = locate(offset, lineStarts);
    diagnostics.push({
      severity,
      code,
      message,
      line: at.line,
      column: at.column,
      target: target || null
    });
  };

  const figureIds = new Map();
  const figureRefs = [];
  const usedComponents = new Map();
  // Mirrors extractPageTitle: only the first <ScrollHeader> is consulted.
  let title = null;
  let titleSeen = false;

  for (const tag of tags) {
    if (tag.kind === 'open' || tag.kind === 'self') {
      if (!usedComponents.has(tag.name)) usedComponents.set(tag.name, tag.start);
      if (!titleSeen && tag.name === 'ScrollHeader') {
        titleSeen = true;
        const attr = attrsToMap(tag.attrs).title;
        if (attr && attr.hasValue && attr.quoted && attr.value.trim()) {
          title = decodeEntities(attr.value).trim();
        }
      }
    }
    if (tag.name === 'Figure' || tag.name === 'Image') {
      const map = attrsToMap(tag.attrs);
      const src = attrValue(map, 'src');
      const quoted = map.src ? map.src.quoted : false;
      const inlineRequested = map.inline ? attrTruthy(map.inline) : inlineAssets;
      const figureId = attrValue(map, 'id');
      if (figureId) {
        if (figureIds.has(figureId))
          add('warning', 'FIGURE_DUPLICATE_ID', `重复的图片 id：${figureId}`, tag.start, figureId);
        else figureIds.set(figureId, tag.start);
      }
      if (!src) add('warning', 'FIGURE_MISSING_SRC', 'Figure 缺少 src', tag.start, tag.name);
      else if (quoted && /^https?:/i.test(src)) {
        add(
          'warning',
          'ASSET_REMOTE',
          `远程图片需要联网，离线打开时不可见：${src}`,
          tag.start,
          src
        );
      } else if (quoted && !/^(data:|\/)/i.test(src) && filePath && assetExists) {
        const resolved = src.startsWith('.') ? src : `./${src}`;
        if (!assetExists(resolved)) {
          add('warning', 'ASSET_MISSING', `找不到图片文件：${src}（将显示占位符）`, tag.start, src);
        } else if (inlineRequested && assetSize) {
          const bytes = assetSize(resolved);
          if (typeof bytes === 'number' && bytes > LARGE_ASSET_BYTES) {
            add(
              'warning',
              'ASSET_LARGE',
              `图片约 ${Math.round(bytes / 1024)}KB，内联会显著增大 HTML；可用 inline={false} 或改为外链：${src}`,
              tag.start,
              src
            );
          }
        }
      }
    }

    if (tag.name === 'FigureRef' && tag.kind !== 'close') {
      figureRefs.push({ id: attrValue(attrsToMap(tag.attrs), 'id'), offset: tag.start });
    }
  }

  // Unknown component names catch typos before they crash the browser.
  for (const [name, offset] of usedComponents) {
    if (!/^[A-Z]/.test(name)) continue;
    if (!KNOWN_COMPONENT_SET.has(name)) {
      add('error', 'UNKNOWN_COMPONENT', `未知组件 <${name}>，名称可能拼错或未导出`, offset, name);
    }
  }

  // <FigureRef> must point at a <Figure id="..."> in the same document.
  for (const ref of figureRefs) {
    if (!ref.id)
      add('warning', 'FIGURE_REF_MISSING_ID', 'FigureRef 缺少 id', ref.offset, 'FigureRef');
    else if (!figureIds.has(ref.id))
      add(
        'warning',
        'FIGURE_REF_UNRESOLVED',
        `FigureRef 指向不存在的图片 id：${ref.id}`,
        ref.offset,
        ref.id
      );
  }

  // `{` inside <Math> children is parsed by MDX as an expression, not LaTeX.
  for (const match of masked.matchAll(/<Math(?![^>]*\/>)[^>]*>([\s\S]*?)<\/Math>/g)) {
    if (match[1].includes('{')) {
      add(
        'warning',
        'MATH_CHILDREN_BRACES',
        'Math 子内容包含 {，MDX 会当作表达式；请改用 formula="..."',
        match.index,
        'Math'
      );
    }
  }

  // MDX evaluates `{ ... }` in prose as a JavaScript expression. Authors often
  // write data shapes like `{label, value}` in a sentence, which crashes the
  // page with "label is not defined".
  const text = textRegions(masked, tags);
  for (const match of text.matchAll(/\{([^{}]*)\}/g)) {
    const expression = match[1].trim();
    if (!expression || expression.startsWith('/*')) continue;
    if (/^[A-Za-z_$][\w$]*\s*(,[\s\S]*)?$/.test(expression)) {
      add(
        'warning',
        'PROSE_EXPRESSION',
        `正文中的 {${expression}} 会被 MDX 当作表达式并导致运行时报错；请改成行内代码 \`{${expression}}\``,
        match.index,
        expression
      );
    }
  }

  // MDX has no frontmatter support by default: a leading `---` block renders as
  // a stray rule and text at the top of the page.
  if (/^---\r?\n[\s\S]*?\r?\n---(\r?\n|$)/.test(source)) {
    add(
      'warning',
      'FRONTMATTER_UNSUPPORTED',
      '文件以 --- 开头，但 MDX 不解析 frontmatter，它会被渲染成正文；请删除',
      0,
      null
    );
  }

  const carrier = usedComponents.has('ScrollDocument') ? 'scroll' : null;
  const atlasShellOffset =
    usedComponents.get('ExplainPage') ?? usedComponents.get('ConceptGraph') ?? null;

  if (atlasShellOffset !== null) {
    add(
      'error',
      'ATLAS_REMOVED',
      'atlas 外壳已在 5.0 移除；请把 ExplainPage/ConceptGraph/ConceptNode 树平铺迁移为 ScrollDocument/ScrollSection',
      atlasShellOffset,
      'atlas'
    );
  }
  if (!carrier && atlasShellOffset === null) {
    add('error', 'CARRIER_MISSING', '找不到页面外壳：需要 ScrollDocument', 0, null);
  }
  if (mode && carrier && mode !== carrier) {
    add(
      'error',
      'CARRIER_MODE_MISMATCH',
      `指定 --mode ${mode}，但文件是 ${carrier} 载体`,
      0,
      carrier
    );
  }

  // RelationMap items carry their own `type`; check them against the
  // relation-type whitelist so example maps can't invent types silently.
  for (const tag of tags) {
    if (tag.name !== 'RelationMap' || tag.kind === 'close') continue;
    const map = attrsToMap(tag.attrs);
    const items = map.items;
    if (!items || !items.hasValue || items.quoted || !items.expr) continue;
    for (const match of items.expr.matchAll(/\btype\s*:\s*(['"])([^'"]+)\1/g)) {
      if (!RELATION_TYPE_SET.has(match[2])) {
        add(
          'warning',
          'UNKNOWN_RELATION_TYPE',
          `RelationMap 含未知关系类型：${match[2]}（可选：${RELATION_TYPE_NAMES.join('、')}）`,
          tag.start,
          match[2]
        );
      }
    }
  }

  // A self-closing <FailureMode /> with no fields carries no information; an
  // open tag with children is left to the author.
  for (const tag of tags) {
    if (tag.name !== 'FailureMode' || tag.kind !== 'self') continue;
    const map = attrsToMap(tag.attrs);
    const hasField = ['symptom', 'cause', 'evidence', 'remedy'].some(field =>
      attrValue(map, field)
    );
    if (!hasField) {
      add(
        'warning',
        'FAILURE_MODE_EMPTY',
        'FailureMode 缺少 symptom/cause/evidence/remedy，也没有子内容',
        tag.start,
        'FailureMode'
      );
    }
  }

  // Array-prop sanity: catches `steps="foo"` and `steps={obj}` early.
  for (const tag of tags) {
    const props = ARRAY_PROPS[tag.name];
    if (!props || tag.kind === 'close') continue;
    const map = attrsToMap(tag.attrs);
    for (const prop of props) {
      const attr = map[prop];
      if (!attr || !attr.hasValue) continue;
      if (attr.quoted) {
        add(
          'warning',
          'PROP_EXPECTS_ARRAY',
          `${tag.name} 的 ${prop} 应为数组，却收到字符串`,
          tag.start,
          `${tag.name}.${prop}`
        );
      } else if (attr.expr && !attr.expr.trim().startsWith('[')) {
        add(
          'warning',
          'PROP_EXPECTS_ARRAY',
          `${tag.name} 的 ${prop} 应为数组字面量 [...]`,
          tag.start,
          `${tag.name}.${prop}`
        );
      }
    }
  }

  return {
    carrier,
    stats: {
      nodes: 0,
      relations: 0,
      refs: 0,
      components: usedComponents.size
    },
    diagnostics,
    title,
    // Same rule as detectFeatures: an open/self tag instantiates the renderer.
    features: {
      math: usedComponents.has('Math') || usedComponents.has('MathBlock'),
      pele: usedComponents.has('Mermaid')
    }
  };
}

/**
 * Diagnostics-only view of `analyzeMdxSource`; the return shape is the
 * long-standing `{ carrier, stats, diagnostics }` the CLI prints as JSON.
 */
export function validateMdxSource(source, options = {}) {
  const { carrier, stats, diagnostics } = analyzeMdxSource(source, options);
  return { carrier, stats, diagnostics };
}

export function countBySeverity(diagnostics) {
  return diagnostics.reduce(
    (acc, item) => {
      acc[item.severity] = (acc[item.severity] || 0) + 1;
      return acc;
    },
    { error: 0, warning: 0 }
  );
}

/**
 * Optional renderers a document actually instantiates.
 *
 * KaTeX (plus the ~1.4 MB of woff2 fonts its stylesheet inlines) is heavy
 * enough that bundling it into a page which never renders a formula dominates
 * both build time and output size; Pele, the renderer behind <Mermaid>, is
 * smaller but still worth dropping from a page with no diagram. The build reads
 * these flags and swaps unused renderers for stubs.
 *
 * Detection runs on the masked source, so `<Math>` inside a fenced block or an
 * inline code span does not count as usage.
 */
export function detectFeatures(source) {
  const used = new Set();
  for (const tag of tokenize(maskIgnored(source))) {
    if (tag.kind !== 'close') used.add(tag.name);
  }
  return {
    math: used.has('Math') || used.has('MathBlock'),
    pele: used.has('Mermaid')
  };
}

/**
 * Reads the browser-tab title from the MDX source without rendering: the
 * scroll shell declares it on <ScrollHeader title="...">. Only quoted
 * string props count — a `{...`
 * expression title cannot be known at build time. Returns null when no static
 * title exists, so the build keeps the carrier's default <title>.
 */
export function extractPageTitle(source) {
  const tags = tokenize(maskIgnored(source));
  for (const shell of ['ScrollHeader']) {
    const tag = tags.find(item => item.name === shell && item.kind !== 'close');
    if (!tag) continue;
    const attr = attrsToMap(tag.attrs).title;
    if (attr && attr.hasValue && attr.quoted && attr.value.trim()) {
      return decodeEntities(attr.value).trim();
    }
  }
  return null;
}
