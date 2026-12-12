#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { analyzeMdxSource, countBySeverity } from '../template/src/model/validate-content.js';
import { normalizeSkin, normalizeStyle } from '../template/src/model/skins.js';
import { liveStateFile } from './live-state.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(packageRoot, 'bin', 'cli.mjs');

// Same shape the CLI expects for .md sources: frontmatter is metadata, not
// page content. MDX itself has no frontmatter, so a leading block would render
// as a stray rule and text — a fragment author naturally writes it anyway.
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

const VALUE_FLAGS = new Set([
  '-o',
  '--output',
  '--out-dir',
  '--skin',
  '--style',
  '--default-mode',
  '--browser',
  '--png-width',
  '--png-height',
  '--png-wait',
  '--png-pad',
  '--png-selector',
  '--png-section',
  '--png-output'
]);
const BOOLEAN_FLAGS = new Set([
  '--json',
  '--open',
  '--keep',
  '--plain',
  '--live',
  '--no-validate',
  '--link-assets',
  '--inline-assets',
  '--png',
  '--help',
  '-h',
  '--version',
  '-v'
]);

const execFileAsync = promisify(execFile);

/**
 * Splits a leading YAML-ish frontmatter block from the body. Only blocks that
 * actually contain `key: value` lines are treated as frontmatter, so a
 * document starting with a `---` thematic break is left alone.
 */
export function splitFrontmatter(source) {
  const text = source.replace(/^\uFEFF/, '');
  const match = text.match(FRONTMATTER_RE);
  if (!match) return { meta: {}, body: text };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (pair) meta[pair[1]] = pair[2].replace(/^["']|["']$/g, '').trim();
  }
  if (!Object.keys(meta).length) return { meta: {}, body: text };
  return { meta, body: text.slice(match[0].length) };
}

/**
 * Blank out fenced code blocks for tag detection, so a documented sample
 * (`<ScrollSection>` inside a fence) does not change the wrapper choice.
 */
function maskFencedBlocks(source) {
  let fence = null;
  return source
    .split('\n')
    .map(line => {
      const marker = line.match(/^\s*(`{3,}|~{3,})/);
      if (fence) {
        if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
        return '';
      }
      if (marker) {
        fence = marker[1];
        return '';
      }
      return line;
    })
    .join('\n');
}

function escapeAttr(value) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/**
 * Wraps an arbitrary fragment in the real scroll carrier.
 *
 * A full `<ScrollDocument>` is returned untouched. A fragment of bare
 * components or prose gets a header (unless it already has one) and, unless it
 * already starts sections of its own, a plain `ScrollSection` with id
 * `preview` (a stable range for `--png-selector "#preview"`). The point is to
 * keep the fragment inside the same reading column, section rhythm and theme
 * as a real page — an isolated component sandbox would lie about the final
 * look.
 *
 * The header title comes from frontmatter `title:`, then the fragment's own
 * `<ScrollHeader>`, then the file name.
 */
export function wrapFixtureSource(source, { fallbackTitle = 'Preview' } = {}) {
  const { meta, body } = splitFrontmatter(source);
  const trimmed = body.trim();
  const fallback = (meta.title || '').trim() || fallbackTitle;

  const analysis = analyzeMdxSource(trimmed);
  if (analysis.carrier === 'scroll') {
    return {
      source: `${trimmed}\n`,
      title: analysis.title || fallback,
      fragment: false
    };
  }

  const visible = maskFencedBlocks(trimmed);
  const hasHeader = /<ScrollHeader\b/.test(visible);
  const hasSection = /<ScrollSection\b/.test(visible);
  const header = hasHeader ? '' : `  <ScrollHeader title="${escapeAttr(fallback)}" />\n`;
  const content = hasSection
    ? `\n${trimmed}\n`
    : `  <ScrollSection id="preview">\n\n${trimmed}\n\n  </ScrollSection>\n`;
  return {
    source: `<ScrollDocument>\n${header}${content}</ScrollDocument>\n`,
    title: fallback,
    fragment: true
  };
}

function printUsage() {
  console.log(`Usage: npx dense-explain preview <input.mdx|input.md> [options]

Builds a fragment or document through the real scroll pipeline and writes a
single-file preview. Without -o it lands beside the input.

  -o, --output <file|dir>      Output HTML file, or a directory
  --out-dir <dir>              Output directory when -o is omitted
  --json                       Print a machine-readable result on stdout
  --live                       Iterate against the shared background preview
                               server: reuse or start it, print its URL, and
                               skip the single-file build (combine with --png)
  --png                        Screenshot the whole page (height fits content)
  --png-selector <css>         Capture only the element matching this selector
  --png-section <title>        Capture the section whose heading matches
  --png-output <file>          Screenshot path (default: <output>.png); implies --png
  --png-pad <px>               Padding around a selector/section capture
  --png-width <px>             Viewport width (default 1440)
  --png-height <px>            Viewport height for layout; full-page height is automatic
  --png-wait <ms>              Max wait for React/fonts (default 5000)
  --browser <path>             Chrome/Edge binary (else CHROME_PATH or a standard install)
  --skin <id>                  Bake a palette (same ids as the CLI)
  --style <id>                 Bake a component style
  --default-mode <mode>        dark | light | system
  --inline-assets              Inline local images (default for previews)
  --link-assets                Keep local images relative; ship assets yourself
  --open                       Open the result in the default browser
  --keep                       Keep the temporary wrapped .mdx beside the input
  --plain                      Convert .md without structured upgrades
  --no-validate                Build even when the fragment has validation errors
  -h, --help                   Show this text

A bare fragment is wrapped in <ScrollDocument> + <ScrollHeader> and, when it
does not already contain sections, a <ScrollSection id="preview">. A full
document is built unchanged. Frontmatter title: (or the file name) names the
header.

Screenshots use an installed Chrome/Edge (no bundled browser) and wait for
React and first paint, with a best-effort webfont wait (capped at 2.5s), so the
image is not blank.
Node 22+ is required for screenshots (global WebSocket).`);
}

function fail(message) {
  throw new Error(message);
}

function parsePositiveInt(value, flag) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0)
    fail(`${flag} needs a positive integer, got: ${value}`);
  return parsed;
}

function parseArgs(argv) {
  const options = {
    input: null,
    output: null,
    outDir: null,
    json: false,
    open: false,
    keep: false,
    plain: false,
    live: false,
    validate: true,
    inline: true,
    skin: null,
    style: null,
    defaultMode: null,
    png: false,
    pngWidth: 1440,
    pngHeight: 1000,
    pngWait: 5000,
    pngPad: 0,
    pngSelector: null,
    pngSection: null,
    pngOutput: null,
    browser: null,
    help: false,
    version: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--version' || arg === '-v') {
      options.version = true;
      continue;
    }
    if (arg === '--mode') {
      fail(
        '`--mode` was removed in 6.0: the only shell is scroll, so just drop the flag. (Atlas documents: migrate to ScrollDocument/ScrollSection.)'
      );
    }
    if (BOOLEAN_FLAGS.has(arg)) {
      if (arg === '--json') options.json = true;
      else if (arg === '--open') options.open = true;
      else if (arg === '--keep') options.keep = true;
      else if (arg === '--plain') options.plain = true;
      else if (arg === '--live') options.live = true;
      else if (arg === '--no-validate') options.validate = false;
      else if (arg === '--inline-assets') options.inline = true;
      else if (arg === '--link-assets') options.inline = false;
      else if (arg === '--png') options.png = true;
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || (value.startsWith('-') && value.length > 1)) {
        fail(`Missing value for ${arg}`);
      }
      i += 1;
      if (arg === '-o' || arg === '--output') options.output = value;
      else if (arg === '--out-dir') options.outDir = value;
      else if (arg === '--skin') options.skin = value;
      else if (arg === '--style') options.style = value;
      else if (arg === '--default-mode') options.defaultMode = value;
      else if (arg === '--browser') options.browser = value;
      else if (arg === '--png-width') options.pngWidth = parsePositiveInt(value, arg);
      else if (arg === '--png-height') options.pngHeight = parsePositiveInt(value, arg);
      else if (arg === '--png-wait') options.pngWait = parsePositiveInt(value, arg);
      else if (arg === '--png-pad') options.pngPad = parsePositiveInt(value, arg);
      else if (arg === '--png-selector') options.pngSelector = value;
      else if (arg === '--png-section') options.pngSection = value;
      else if (arg === '--png-output') options.pngOutput = value;
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) fail(`Unknown flag: ${arg}`);
    if (options.input) fail('Provide one input file; batch previews are not supported.');
    options.input = arg;
  }
  if (options.pngSelector || options.pngSection || options.pngOutput) options.png = true;
  return options;
}

function resolveOutput(options, input) {
  const stem = path.basename(input, path.extname(input));
  if (options.output) {
    const target = path.resolve(options.output);
    if (path.extname(target).toLowerCase() === '.html') return target;
    return path.join(target, `${stem}.html`);
  }
  if (options.outDir) return path.join(path.resolve(options.outDir), `${stem}.html`);
  return path.join(path.dirname(input), `${stem}.html`);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Runs the packaged CLI (this same package) and buffers its output. */
function runCli(cliArgs) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [cliPath, ...cliArgs], {
      cwd: packageRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    let output = '';
    child.stdout.on('data', chunk => (output += chunk));
    child.stderr.on('data', chunk => (output += chunk));
    child.on('error', error => resolve({ code: 1, output: String(error) }));
    child.on('close', code => resolve({ code: code ?? 1, output }));
  });
}

function openInBrowser(file) {
  const [command, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', file]]
      : process.platform === 'darwin'
        ? ['open', [file]]
        : ['xdg-open', [file]];
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
}

function printDiagnostics(diagnostics) {
  for (const item of diagnostics) {
    const severity = item.severity === 'error' ? 'error' : 'warn ';
    console.error(`${severity} ${item.line}:${item.column}  ${item.code}  ${item.message}`);
  }
}

async function readLiveState() {
  try {
    return JSON.parse(await readFile(liveStateFile(), 'utf8'));
  } catch {
    return null;
  }
}

async function liveAlive(url) {
  try {
    const response = await fetch(`${url.replace(/\/$/, '')}/health`);
    if (!response.ok) return false;
    const body = await response.json();
    return body?.ok === true;
  } catch {
    return false;
  }
}

/**
 * Reuses the machine's background server, or starts one with `serve --detach`.
 * The CLI owns both sides, so callers never need to know the port or speak
 * HTTP themselves.
 */
async function ensureLiveServer(options) {
  const existing = await readLiveState();
  if (existing?.url && (await liveAlive(existing.url))) return existing;

  const args = [cliPath, 'serve', '--detach', '--json'];
  for (const [flag, value] of [
    ['--skin', options.skin],
    ['--style', options.style],
    ['--default-mode', options.defaultMode],
    ['--browser', options.browser]
  ]) {
    if (value) args.push(flag, value);
  }
  try {
    const { stdout } = await execFileAsync(process.execPath, args, {
      cwd: process.cwd(),
      timeout: 60000,
      windowsHide: true
    });
    return JSON.parse(stdout);
  } catch (error) {
    fail(
      `Could not start the live preview server: ${String(error.stderr || error.message).trim()}`
    );
  }
}

async function postLive(url, route, body) {
  const response = await fetch(`${url.replace(/\/$/, '')}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const result = await response.json().catch(() => ({}));
  return { response, result };
}

/**
 * `--live` path: ask the warm server to render or capture this document.
 * Output is a URL / PNG path, not a single-file HTML; delivery still uses the
 * non-live path.
 */
async function runLive(options, input) {
  if (options.output || options.outDir) {
    fail('--live returns a preview URL; drop -o/--out-dir, or omit --live to build HTML.');
  }
  const cwd = process.cwd();
  const relative = path.relative(cwd, input);
  const label = relative.startsWith('..') ? input : relative.split(path.sep).join('/');
  // One session per document: a shared machine-wide server keeps each agent's
  // temporary wrapped source apart.
  const session = createHash('sha1').update(input).digest('hex').slice(0, 12);

  const state = await ensureLiveServer(options);
  const body = { doc: input, session };
  if (options.skin) body.skin = options.skin;
  if (options.style) body.style = options.style;
  if (options.defaultMode) body.defaultMode = options.defaultMode;
  if (options.plain) body.plain = true;
  if (options.pngSelector) body.selector = options.pngSelector;
  if (options.pngSection) body.section = options.pngSection;
  if (options.pngPad) body.pad = options.pngPad;
  if (options.pngOutput) body.output = path.resolve(options.pngOutput);
  if (options.png) {
    body.width = options.pngWidth;
    body.height = options.pngHeight;
    body.wait = options.pngWait;
  }

  const started = Date.now();
  const { response, result } = await postLive(state.url, options.png ? '/shot' : '/render', body);
  if (!response.ok || !result.ok) {
    if (result.diagnostics) printDiagnostics(result.diagnostics);
    console.error(result.error || `Live preview failed (HTTP ${response.status}).`);
    return 1;
  }

  const ms = Date.now() - started;
  const url = result.url || state.url;
  if (options.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          live: true,
          input,
          doc: label,
          url,
          ...(options.png ? { png: result.png, pngBytes: result.bytes, pngMs: result.ms } : {}),
          ms,
          diagnostics: result.diagnostics || []
        },
        null,
        2
      )}\n`
    );
  } else {
    console.log(`Live preview: ${url}  (${ms}ms)`);
    if (options.png) {
      console.log(
        `Live image: ${result.png}  (${formatBytes(result.bytes)}, ${(result.ms / 1000).toFixed(1)}s)`
      );
    }
  }
  if (options.open) openInBrowser(url);
  return 0;
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Locates an installed Chrome/Edge. No browser is bundled: the command uses an
 * explicit `--browser`, `CHROME_PATH`, or the standard install locations.
 */
export function findBrowser(explicit = null) {
  const candidates = [];
  if (explicit) candidates.push(path.resolve(explicit));
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  const env = process.env;
  if (process.platform === 'win32') {
    const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
    for (const root of roots) {
      candidates.push(path.join(root, 'Google/Chrome/Application/chrome.exe'));
      candidates.push(path.join(root, 'Microsoft/Edge/Application/msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    candidates.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    const names = [
      'google-chrome',
      'google-chrome-stable',
      'chromium',
      'chromium-browser',
      'microsoft-edge'
    ];
    for (const dir of (env.PATH || '').split(path.delimiter)) {
      for (const name of names) candidates.push(path.join(dir, name));
    }
  }
  return candidates.find(file => file && existsSync(file)) || null;
}

/**
 * Minimal Chrome DevTools Protocol client over the standard WebSocket. It is
 * only used for screenshots; no browser-control dependency is installed.
 */
class CdpConnection {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 0;
    this.pending = new Map();
    this.waiters = [];
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
        return;
      }
      if (!message.method) return;
      for (const waiter of [...this.waiters]) {
        if (waiter.method !== message.method) continue;
        if (waiter.sessionId && waiter.sessionId !== message.sessionId) continue;
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        waiter.resolve(message.params);
      }
    });
    socket.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        pending.reject(new Error('CDP connection closed'));
      }
      this.pending.clear();
    });
  }

  static async connect(url, timeoutMs = 10000) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP connection timed out')), timeoutMs);
      socket.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
      socket.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error('CDP connection failed'));
        },
        { once: true }
      );
    });
    return new CdpConnection(socket);
  }

  send(method, params = {}, sessionId) {
    const id = (this.nextId += 1);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 30000);
      this.pending.set(id, {
        resolve: value => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: error => {
          clearTimeout(timer);
          reject(error);
        }
      });
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      this.socket.send(JSON.stringify(payload));
    });
  }

  waitFor(method, sessionId, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const waiter = { method, sessionId, resolve };
      this.waiters.push(waiter);
      setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) {
          this.waiters.splice(index, 1);
          reject(new Error(`Timed out waiting for ${method}`));
        }
      }, timeoutMs);
    });
  }

  close() {
    this.socket.close();
  }
}

/** Polls the profile's DevToolsActivePort file until Chrome is listening. */
async function waitForDevTools(profile, child, timeoutMs = 10000) {
  const portFile = path.join(profile, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null)
      throw new Error('Chrome exited before exposing its debugging port');
    try {
      const lines = (await readFile(portFile, 'utf8')).trim().split('\n');
      if (lines[0] && lines[1]) return { port: Number(lines[0]), wsPath: lines[1] };
    } catch {
      // Not written yet.
    }
    await delay(50);
  }
  throw new Error('Chrome did not expose its debugging port');
}

async function evaluate(cdp, sessionId, expression, awaitPromise = false) {
  const { result, exceptionDetails } = await cdp.send(
    'Runtime.evaluate',
    { expression, awaitPromise, returnByValue: true },
    sessionId
  );
  if (exceptionDetails) throw new Error(exceptionDetails.text || 'Page evaluation failed');
  return result.value;
}

/** The JS expression that resolves the capture target (page, selector, section). */
function targetExpression(section, selector) {
  if (section) {
    const wanted = JSON.stringify(section);
    return `(() => {
      const sections = Array.from(document.querySelectorAll('.continuous-section'));
      const heading = node => node.querySelector('h2');
      return sections.find(node => heading(node) && heading(node).textContent.trim() === ${wanted})
        || sections.find(node => heading(node) && heading(node).textContent.trim().includes(${wanted}))
        || null;
    })()`;
  }
  if (selector) return `document.querySelector(${JSON.stringify(selector)})`;
  return 'document.documentElement';
}

/**
 * Waits until the page has actually mounted before measuring/capturing.
 *
 * This is the part an agent's own screenshot usually gets wrong: the HTML shell
 * exists immediately, React mounts after the script runs, and webfonts settle
 * later still. Waiting on `.continuous-document` plus `document.fonts.ready`
 * turns "sometimes blank" into a deterministic image.
 */
async function waitForRender(cdp, sessionId, waitMs, section, selector) {
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    if (await evaluate(cdp, sessionId, "Boolean(document.querySelector('.continuous-document'))")) {
      break;
    }
    await delay(100);
  }
  const mounted = await evaluate(
    cdp,
    sessionId,
    "Boolean(document.querySelector('.continuous-document'))"
  );
  if (!mounted) throw new Error(`Page did not render within ${waitMs}ms`);

  await Promise.race([
    evaluate(cdp, sessionId, 'document.fonts.ready.then(() => true)', true).catch(() => {}),
    // Cap the font wait: a blocked font CDN must not add the full --png-wait
    // to every capture. The fallback stack is already painted by then.
    delay(Math.min(waitMs, 2500))
  ]);

  if (section || selector) {
    const target = targetExpression(section, selector);
    const targetDeadline = Date.now() + waitMs;
    while (Date.now() < targetDeadline) {
      if (await evaluate(cdp, sessionId, `Boolean(${target})`)) break;
      await delay(100);
    }
  }

  // Two frames flush layout, paint and the entry animations before the shot.
  await evaluate(
    cdp,
    sessionId,
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
    true
  );
}

async function readMetrics(cdp, sessionId, { section, selector, pad }) {
  return evaluate(
    cdp,
    sessionId,
    `(() => {
      const target = ${targetExpression(section, selector)};
      if (!target) return { missing: true };
      const rect = target.getBoundingClientRect();
      const wholePage = target === document.documentElement;
      const viewportWidth = window.innerWidth;
      const pageHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
      // The shell's .continuous-page has min-height:100dvh, so scrollHeight is
      // the viewport height even for a short fragment. Crop the full-page shot
      // to the document's real bottom plus the page's bottom padding instead,
      // so agents get the natural size without tuning --png-height.
      let naturalHeight = pageHeight;
      const documentNode = document.querySelector('.continuous-document');
      const pageNode = document.querySelector('.continuous-page');
      if (documentNode && pageNode) {
        const paddingBottom = Number.parseFloat(getComputedStyle(pageNode).paddingBottom) || 0;
        const bottom =
          documentNode.getBoundingClientRect().bottom + window.scrollY + paddingBottom;
        naturalHeight = Math.min(pageHeight, Math.max(1, Math.ceil(bottom)));
      }
      return {
        x: wholePage ? 0 : Math.max(0, Math.floor(rect.left + window.scrollX) - ${pad}),
        y: wholePage ? 0 : Math.max(0, Math.floor(rect.top + window.scrollY) - ${pad}),
        width: wholePage ? viewportWidth : Math.ceil(rect.width) + ${pad} * 2,
        height: wholePage ? naturalHeight : Math.ceil(rect.height) + ${pad} * 2
      };
    })()`
  );
}

/**
 * Screenshots the built page with headless Chrome/Edge via CDP.
 *
 * The default captures the whole page (auto height); `--png-selector` and
 * `--png-section` clip to one element, which is what an agent wants when it
 * only needs to inspect a single component or section.
 */
export async function captureScreenshot({
  browser,
  html,
  png,
  width,
  height,
  waitMs,
  selector,
  section,
  pad
}) {
  // `html` is either a built file (preview) or a live http URL (serve).
  const target = /^https?:/i.test(html) ? html : pathToFileURL(html).href;
  if (typeof WebSocket !== 'function') {
    throw new Error(
      `Screenshots need Node 22+ (global WebSocket); this process is Node ${process.versions.node}.`
    );
  }
  const profile = await mkdtemp(path.join(os.tmpdir(), 'dense-explain-preview-'));
  const child = spawn(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank'
    ],
    { stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true }
  );

  let cdp = null;
  try {
    const { port, wsPath } = await waitForDevTools(profile, child);
    cdp = await CdpConnection.connect(`ws://127.0.0.1:${port}${wsPath}`);

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    // New headless ignores --window-size for the page viewport; set it
    // explicitly so --png-width/--png-height (and media queries) are reliable.
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false },
      sessionId
    );

    // Wait for the navigation to commit (the new JS context exists) but not for
    // Page.loadEventFired: that waits for every subresource, including a remote
    // webfont stylesheet, which can stall for many seconds while React has
    // already mounted.
    const navigated = cdp.waitFor('Page.frameNavigated', sessionId, 20000);
    await cdp.send('Page.navigate', { url: target }, sessionId);
    await navigated.catch(() => {});
    await waitForRender(cdp, sessionId, waitMs, section, selector);
    const metrics = await readMetrics(cdp, sessionId, { section, selector, pad });
    if (metrics.missing) {
      if (section) {
        const titles = await evaluate(
          cdp,
          sessionId,
          "Array.from(document.querySelectorAll('.continuous-section h2')).map(node => node.textContent.trim())"
        );
        throw new Error(
          `No section titled "${section}". Sections: ${
            titles.length ? titles.join(' / ') : '(none; use --png-selector "#preview")'
          }`
        );
      }
      throw new Error(`No element matches selector "${selector}"`);
    }
    if (metrics.height > 16000) {
      throw new Error(
        `Screenshot would be ${metrics.height}px tall (limit 16000); use --png-section or --png-selector to capture a range`
      );
    }

    const { data } = await cdp.send(
      'Page.captureScreenshot',
      {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: metrics.x, y: metrics.y, width: metrics.width, height: metrics.height, scale: 1 }
      },
      sessionId
    );
    await mkdir(path.dirname(png), { recursive: true });
    await writeFile(png, Buffer.from(data, 'base64'));
    return statSync(png).size;
  } finally {
    try {
      if (cdp) await cdp.send('Browser.close');
    } catch {
      // Chrome may already be gone.
    }
    if (cdp) cdp.close();
    child.kill();
    await delay(100);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

async function runPreview(argv) {
  const options = parseArgs(argv);
  if (options.version) {
    const pkg = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'));
    console.log(pkg.version);
    return 0;
  }
  if (options.help) {
    printUsage();
    return 0;
  }
  if (!options.input) {
    printUsage();
    fail('Provide an existing .mdx or .md file.');
  }

  const input = path.resolve(options.input);
  const ext = path.extname(input).toLowerCase();
  if (!['.mdx', '.md'].includes(ext)) fail(`Not an .mdx or .md file: ${input}`);
  try {
    statSync(input);
  } catch {
    fail(`Input does not exist: ${input}`);
  }

  const skin = options.skin === null ? null : normalizeSkin(options.skin);
  if (options.skin !== null && !skin) fail(`Unknown skin: ${options.skin}`);
  const style = options.style === null ? null : normalizeStyle(options.style);
  if (options.style !== null && !style) fail(`Unknown component style: ${options.style}`);
  if (options.defaultMode !== null && !['dark', 'light', 'system'].includes(options.defaultMode)) {
    fail(`Invalid --default-mode: ${options.defaultMode} (use dark, light or system)`);
  }

  if (options.live) {
    return runLive({ ...options, skin, style }, input);
  }

  const raw = await readFile(input, 'utf8');
  let source = raw;
  let title = null;
  let fragment = false;

  if (ext === '.md') {
    // The converter always emits a full ScrollDocument, so no wrapper is needed.
    const { convertMarkdownToScroll } = await import('../template/src/model/convert-markdown.js');
    source = convertMarkdownToScroll(raw, {
      fallbackTitle: path.basename(input, ext),
      plain: options.plain
    });
  } else {
    const wrapped = wrapFixtureSource(raw, { fallbackTitle: path.basename(input, ext) });
    source = wrapped.source;
    title = wrapped.title;
    fragment = wrapped.fragment;
  }

  const output = resolveOutput(options, input);
  const inputDir = path.dirname(input);
  const analysis = analyzeMdxSource(source, {
    filePath: input,
    inlineAssets: options.inline,
    assetExists: spec => {
      try {
        statSync(path.resolve(inputDir, spec));
        return true;
      } catch {
        return false;
      }
    },
    assetSize: spec => {
      try {
        return statSync(path.resolve(inputDir, spec)).size;
      } catch {
        return null;
      }
    }
  });
  const { error: errorCount, warning: warningCount } = countBySeverity(analysis.diagnostics);
  if (!title) title = analysis.title;

  if (errorCount && options.validate) {
    printDiagnostics(analysis.diagnostics);
    if (options.json) {
      process.stdout.write(
        `${JSON.stringify(
          {
            ok: false,
            input,
            output,
            title,
            fragment,
            diagnostics: analysis.diagnostics
          },
          null,
          2
        )}\n`
      );
    }
    console.error(
      `Preview validation failed: ${errorCount} error(s), ${warningCount} warning(s). Fix them, or pass --no-validate to build anyway.`
    );
    return 1;
  }

  await mkdir(path.dirname(output), { recursive: true });
  const tempContent = path.join(
    inputDir,
    `.dense-explain-preview-${process.pid}-${Date.now()}.mdx`
  );
  await writeFile(tempContent, source, 'utf8');

  const cliArgs = [
    tempContent,
    '-o',
    output,
    '--json',
    '--no-validate',
    options.inline ? '--inline-assets' : '--link-assets'
  ];
  if (skin) cliArgs.push('--skin', skin);
  if (style) cliArgs.push('--style', style);
  if (options.defaultMode) cliArgs.push('--default-mode', options.defaultMode);

  const started = Date.now();
  let build;
  try {
    build = await runCli(cliArgs);
  } finally {
    if (!options.keep) await rm(tempContent, { force: true });
    else console.error(`Kept wrapped preview source: ${tempContent}`);
  }
  const ms = Date.now() - started;

  if (build.code !== 0) {
    if (options.json) {
      process.stdout.write(
        `${JSON.stringify(
          {
            ok: false,
            input,
            output,
            title,
            fragment,
            diagnostics: analysis.diagnostics,
            buildLog: build.output
          },
          null,
          2
        )}\n`
      );
    }
    console.error(build.output.trim());
    console.error(`Preview build failed (exit ${build.code}).`);
    return 1;
  }

  const bytes = (await stat(output)).size;
  const png = options.png
    ? options.pngOutput
      ? path.resolve(options.pngOutput)
      : output.replace(/\.html?$/i, '.png')
    : null;
  let pngBytes = null;
  let pngMs = null;

  if (png) {
    const browser = findBrowser(options.browser);
    if (!browser) {
      const message =
        'No Chrome/Edge found for --png. Install one, set CHROME_PATH, or pass --browser <path>.';
      if (options.json) {
        process.stdout.write(
          `${JSON.stringify(
            { ok: false, input, output, title, fragment, bytes, ms, png: null, pngError: message },
            null,
            2
          )}\n`
        );
      }
      console.error(`Image capture failed: ${message}`);
      return 1;
    }
    const pngStarted = Date.now();
    try {
      pngBytes = await captureScreenshot({
        browser,
        html: output,
        png,
        width: options.pngWidth,
        height: options.pngHeight,
        waitMs: options.pngWait,
        selector: options.pngSelector,
        section: options.pngSection,
        pad: options.pngPad
      });
      pngMs = Date.now() - pngStarted;
    } catch (error) {
      if (options.json) {
        process.stdout.write(
          `${JSON.stringify(
            {
              ok: false,
              input,
              output,
              title,
              fragment,
              bytes,
              ms,
              png: null,
              pngError: error.message
            },
            null,
            2
          )}\n`
        );
      }
      console.error(`Image capture failed: ${error.message}`);
      return 1;
    }
  }

  if (options.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          input,
          output,
          title,
          fragment,
          bytes,
          ms,
          ...(png
            ? {
                png,
                pngBytes,
                pngMs,
                ...(options.pngSelector ? { pngSelector: options.pngSelector } : {}),
                ...(options.pngSection ? { pngSection: options.pngSection } : {})
              }
            : {}),
          diagnostics: analysis.diagnostics
        },
        null,
        2
      )}\n`
    );
  } else {
    if (warningCount) printDiagnostics(analysis.diagnostics);
    console.log(
      `${fragment ? 'Fragment' : 'Document'} preview: ${output}  (${formatBytes(bytes)}, ${(ms / 1000).toFixed(1)}s${errorCount ? `, ${errorCount} validation error(s) ignored` : ''})`
    );
    console.log(`file:///${output.replace(/\\/g, '/')}`);
    if (png) {
      const range = options.pngSection
        ? ` section "${options.pngSection}"`
        : options.pngSelector
          ? ` selector "${options.pngSelector}"`
          : ' full page';
      console.log(
        `Preview image${range}: ${png}  (${formatBytes(pngBytes)}, ${(pngMs / 1000).toFixed(1)}s)`
      );
    }
  }
  if (options.open) openInBrowser(output);
  return 0;
}

/**
 * Entry point used by `dense-explain preview` (and the repo's npm script).
 * Never throws: usage/IO errors become a message and exit code 1.
 */
export async function previewCommand(argv) {
  try {
    return await runPreview(argv);
  } catch (error) {
    if (argv.includes('--json')) {
      process.stdout.write(`${JSON.stringify({ ok: false, error: error.message }, null, 2)}\n`);
    }
    console.error(`❌ ${error.message}`);
    return 1;
  }
}
