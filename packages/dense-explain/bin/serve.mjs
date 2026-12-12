#!/usr/bin/env node
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdir, open, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeMdxSource, countBySeverity } from '../template/src/model/validate-content.js';
import { normalizeSkin, normalizeStyle } from '../template/src/model/skins.js';
import { captureScreenshot, findBrowser, wrapFixtureSource } from './preview.mjs';
import { liveStateFile, liveStateRoot } from './live-state.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const templateRoot = path.join(packageRoot, 'template');
const SHELL_ENTRY_RE = /<script type="module" src="\/src\/main\.jsx"><\/script>/;

const VALUE_FLAGS = new Set([
  '--port',
  '--host',
  '--root',
  '--open',
  '--skin',
  '--style',
  '--default-mode',
  '--features',
  '--idle',
  '--browser'
]);
function printUsage() {
  console.log(`Usage: npx dense-explain serve [options]

Starts a local, long-lived preview server. The first page pays the Vite
pre-bundle cost; after that an edited document only costs its own MDX transform
(tens of milliseconds), instead of rebuilding the whole page (~5s per call).
Nothing leaves 127.0.0.1 and there is no token: same-user local tools are
trusted, and the server refuses non-loopback hosts and cross-site requests.

  --port <n>                   Port to listen on (default 0: the OS picks a free
                               high port; pass a number only to pin it)
  --host <addr>                Bind address (default 127.0.0.1; loopback only)
  --root <dir>                 Optional allowlist for document paths (default:
                               any local .md/.mdx; one server serves the machine)
  --open <file.md|file.mdx>    Initial document served at /
  --skin <id>                  Default palette baked into the shell
  --style <id>                 Default component style baked into the shell
  --default-mode <mode>        dark | light | system
  --features <auto|text|full>  Renderers to keep (auto detects per document; text
                               is fastest, full always bundles KaTeX and Pele)
  --idle <10m|30s|0>           Shut down after this much inactivity (0 disables)
  --browser <path>             Chrome/Edge binary for POST /shot
  --detach                     Start in the background (no terminal is kept),
                               write the state under the user's home
                               (~/.dense-explain/server.json), and reuse a
                               healthy machine-wide instance instead of another
  --stop                       Stop the shared background instance
  --status                     Report whether the shared background instance is alive
  --json                       Print a machine-readable ready line
  -h, --help                   Show this text

Endpoints:
  GET  /?doc=<path>            The real scroll page for a document (HMR enabled)
  POST /render {source|doc}    Wrap/validate a document; returns its preview URL
  POST /shot   {source|doc, selector?, section?}
                               Capture a PNG into the user state dir (shots/)
  GET  /health                 pid, uptime and served documents
  POST /close                  Shut the server down

Relative images keep working for GET /?doc= (the page is served from the real
file). POST /render writes fragments into the user state dir, so use it for
self-contained snippets. Screenshots need Node 22+.`);
}

function fail(message) {
  throw new Error(message);
}

function parseDuration(value, flag) {
  const match = /^(\d+)(ms|s|m|h)?$/.exec(String(value).trim());
  if (!match) fail(`${flag} needs a duration like 30s, 10m or 0, got: ${value}`);
  const unit = match[2] || 'ms';
  const factor = { ms: 1, s: 1000, m: 60000, h: 3600000 }[unit];
  return Number.parseInt(match[1], 10) * factor;
}

function parseArgs(argv) {
  const options = {
    port: 0,
    host: '127.0.0.1',
    root: null,
    open: null,
    skin: null,
    style: null,
    defaultMode: null,
    features: 'auto',
    idle: 10 * 60 * 1000,
    browser: null,
    detach: false,
    stop: false,
    status: false,
    json: false,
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
    if (arg === '--json') {
      options.json = true;
      continue;
    }
    if (arg === '--detach') {
      options.detach = true;
      continue;
    }
    if (arg === '--stop') {
      options.stop = true;
      continue;
    }
    if (arg === '--status') {
      options.status = true;
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || (value.startsWith('-') && value.length > 1)) {
        fail(`Missing value for ${arg}`);
      }
      i += 1;
      if (arg === '--port') options.port = Number.parseInt(value, 10);
      else if (arg === '--host') options.host = value;
      else if (arg === '--root') options.root = value;
      else if (arg === '--open') options.open = value;
      else if (arg === '--skin') options.skin = value;
      else if (arg === '--style') options.style = value;
      else if (arg === '--default-mode') options.defaultMode = value;
      else if (arg === '--features') options.features = value;
      else if (arg === '--idle') options.idle = parseDuration(value, arg);
      else if (arg === '--browser') options.browser = value;
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) fail(`Unknown flag: ${arg}`);
    // The only positional form is a document path, mirroring `preview <file>`.
    if (options.open) fail('Provide one initial document; use --open <file>.');
    options.open = arg;
  }
  if (!Number.isFinite(options.port) || options.port < 0 || options.port > 65535) {
    fail(`--port must be 0-65535, got: ${options.port}`);
  }
  if (options.host !== '127.0.0.1' && options.host !== 'localhost' && options.host !== '::1') {
    fail('serve is local-only: --host must be 127.0.0.1, localhost or ::1');
  }
  if (options.skin !== null && !normalizeSkin(options.skin)) fail(`Unknown skin: ${options.skin}`);
  if (options.style !== null && !normalizeStyle(options.style)) {
    fail(`Unknown component style: ${options.style}`);
  }
  if (options.defaultMode !== null && !['dark', 'light', 'system'].includes(options.defaultMode)) {
    fail(`Invalid --default-mode: ${options.defaultMode} (use dark, light or system)`);
  }
  if (!['auto', 'text', 'full'].includes(options.features)) {
    fail(`Invalid --features: ${options.features} (use auto, text or full)`);
  }
  return options;
}

const MAX_BODY = 4 * 1024 * 1024;

/** A client-facing error carrying the status the HTTP layer should return. */
class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function reject(status, message) {
  throw new RequestError(status, message);
}

function json(res, status, payload) {
  const body = `${JSON.stringify(payload, null, 2)}\n`;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(413, `Request body exceeds ${MAX_BODY} bytes.`);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text.trim()) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(400, 'Request body must be JSON.');
      }
    });
    req.on('error', reject);
  });
}

function assertDocument(file) {
  const ext = path.extname(file).toLowerCase();
  if (!['.mdx', '.md'].includes(ext)) reject(400, `Not an .mdx or .md file: ${file}`);
  try {
    statSync(file);
  } catch {
    reject(404, `Input does not exist: ${file}`);
  }
  return ext;
}

/** Session ids become file names, so keep them to a safe alphabet. */
function sessionName(value) {
  return /^[A-Za-z0-9_-]{1,40}$/.test(value || '') ? value : 'default';
}

function docUrlFor(file) {
  return `/@fs/${encodeURI(file.split(path.sep).join('/').replace(/^\/+/, ''))}`;
}

function hostAllowed(hostHeader, port) {
  if (!hostHeader) return false;
  const allowed = new Set([
    `127.0.0.1:${port}`,
    `localhost:${port}`,
    `[::1]:${port}`,
    '127.0.0.1',
    'localhost',
    '[::1]'
  ]);
  return allowed.has(hostHeader.toLowerCase());
}

const cliPath = path.join(packageRoot, 'bin', 'cli.mjs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function readServerState(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

/** True when the advertised instance answers /health (reuse instead of respawn). */
async function serverAlive(url, timeoutMs = 800) {
  if (!url) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${url.replace(/\/$/, '')}/health`, {
      signal: controller.signal
    });
    if (!response.ok) return false;
    const body = await response.json();
    return body?.ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function printServerState(state, json) {
  if (json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          url: state.url,
          port: state.port,
          pid: state.pid,
          root: state.root,
          detached: true
        },
        null,
        2
      )}\n`
    );
    return;
  }
  console.log(`Live preview: ${state.url}  (pid ${state.pid}, detached)`);
}

/** Stops the background instance advertised by server.json. */
async function stopLiveServer(json) {
  const stateFile = liveStateFile();
  const state = await readServerState(stateFile);
  if (!state) {
    if (json) process.stdout.write(`${JSON.stringify({ ok: true, running: false }, null, 2)}\n`);
    else console.log('No running preview server.');
    return 0;
  }
  try {
    await fetch(`${state.url.replace(/\/$/, '')}/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
  } catch {
    // The process may already be gone.
  }
  for (let i = 0; i < 50; i += 1) {
    if (!(await serverAlive(state.url))) break;
    await delay(100);
  }
  await rm(stateFile, { force: true }).catch(() => {});
  if (json) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, stopped: true, pid: state.pid }, null, 2)}\n`
    );
  } else {
    console.log(`Stopped preview server (pid ${state.pid}).`);
  }
  return 0;
}

async function reportLiveServer(json) {
  const state = await readServerState(liveStateFile());
  if (!state) {
    if (json) process.stdout.write(`${JSON.stringify({ ok: true, running: false }, null, 2)}\n`);
    else console.log('No running preview server.');
    return 0;
  }
  const running = await serverAlive(state.url);
  if (json) {
    process.stdout.write(
      `${JSON.stringify(
        { ok: true, running, url: state.url, pid: state.pid, root: state.root },
        null,
        2
      )}\n`
    );
  } else {
    console.log(
      running
        ? `Running: ${state.url}  (pid ${state.pid})`
        : `Stale server.json for ${state.url} (pid ${state.pid}); run serve --stop.`
    );
  }
  return running ? 0 : 1;
}

/**
 * Starts the server in its own hidden process so an agent does not hold a
 * terminal open. The child writes the state under the user's home; a second
 * agent that finds a healthy instance reuses it instead of starting another.
 * A lock file serializes concurrent cold starts so two agents do not race.
 */
async function startDetached(argv, options) {
  const stateDir = liveStateRoot();
  const stateFile = liveStateFile();
  const lockFile = path.join(stateDir, 'server.lock');
  const existing = await readServerState(stateFile);
  if (existing && (await serverAlive(existing.url))) {
    printServerState(existing, options.json);
    return 0;
  }

  await mkdir(stateDir, { recursive: true });
  let lockHandle = null;
  const lockDeadline = Date.now() + 35000;
  while (!lockHandle && Date.now() < lockDeadline) {
    try {
      lockHandle = await open(lockFile, 'wx');
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const alive = await readServerState(stateFile);
      if (alive && (await serverAlive(alive.url))) {
        printServerState(alive, options.json);
        return 0;
      }
      // Clear stale locks left by a crashed starter.
      const info = await stat(lockFile).catch(() => null);
      if (info && Date.now() - info.mtimeMs > 35000) {
        await rm(lockFile, { force: true }).catch(() => {});
      }
      await delay(100);
    }
  }
  if (!lockHandle) reject(500, `Timed out waiting for preview server lock (${lockFile}).`);

  try {
    const raced = await readServerState(stateFile);
    if (raced && (await serverAlive(raced.url))) {
      printServerState(raced, options.json);
      return 0;
    }

    const args = argv.filter(arg => arg !== '--detach');
    const child = spawn(process.execPath, [cliPath, 'serve', ...args], {
      cwd: process.cwd(),
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, DENSE_EXPLAIN_DETACHED: '1' }
    });
    child.unref();

    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const state = await readServerState(stateFile);
      if (state && (await serverAlive(state.url))) {
        printServerState(state, options.json);
        return 0;
      }
      await delay(150);
    }
    reject(500, `Detached server did not become ready within 30s (state: ${stateFile}).`);
  } finally {
    await lockHandle.close().catch(() => {});
    await rm(lockFile, { force: true }).catch(() => {});
  }
}

export async function serveCommand(argv) {
  try {
    return await runServe(argv);
  } catch (error) {
    console.error(`❌ ${error.message}`);
    return 1;
  }
}

async function runServe(argv) {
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

  const baseDir = process.cwd();
  const root = options.root ? path.resolve(options.root) : null;
  const openDoc = options.open ? path.resolve(baseDir, options.open) : null;
  if (options.stop) return stopLiveServer(options.json);
  if (options.status) return reportLiveServer(options.json);
  if (options.detach && !process.env.DENSE_EXPLAIN_DETACHED) {
    return startDetached(argv, options);
  }
  const stateDir = liveStateRoot();
  const stateFile = liveStateFile();
  const sessionDir = path.join(stateDir, 'sessions');
  const shotDir = path.join(stateDir, 'shots');

  /** Absolute path for a document; `--root`, when set, is an allowlist. */
  function resolveDoc(input) {
    const absolute = path.resolve(baseDir, input);
    if (!root) return absolute;
    const relative = path.relative(root, absolute);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      reject(403, `Path is outside --root: ${input}`);
    }
    return absolute;
  }
  const created = new Set();
  const served = new Map();
  let lastActivity = Date.now();
  let closing = false;

  const { createServer } = await import('vite');
  const { convertMarkdownToScroll } = await import('../template/src/model/convert-markdown.js');

  const httpServer = http.createServer();

  let vite = null;
  let readyResolve;
  const ready = new Promise(resolve => (readyResolve = resolve));

  const cleanup = async () => {
    if (closing) return;
    closing = true;
    await new Promise(resolve => {
      httpServer.close(resolve);
      // Keep-alive sockets from a /close caller would otherwise hold shutdown
      // until they time out, delaying server.json removal.
      httpServer.closeAllConnections?.();
    });
    // Remove the discovery file before the slower Vite shutdown so a caller
    // that just posted /close does not see a stale instance.
    const state = await readServerState(stateFile);
    if (!state || state.pid === process.pid) await rm(stateFile, { force: true }).catch(() => {});
    if (vite) await Promise.race([vite.close().catch(() => {}), delay(2000)]);
    for (const file of created) await rm(file, { force: true }).catch(() => {});
    // Keep screenshots (they are the agent's output); drop only our temp
    // session files and the directories that become empty.
    await rmdir(sessionDir).catch(() => {});
    await rmdir(stateDir).catch(() => {});
  };

  /**
   * Writes a source to a real file so Vite can serve it (and so relative image
   * paths keep resolving from a predictable directory) and returns its path.
   */
  async function materialize(source, { session = 'default' } = {}) {
    const safeSession = sessionName(session);
    await mkdir(sessionDir, { recursive: true });
    const file = path.join(sessionDir, `${safeSession}.mdx`);
    await writeFile(file, source, 'utf8');
    created.add(file);
    return file;
  }

  /** Reads a document (or converts .md) and returns the source Vite should serve. */
  async function prepareDocument(input, { fallbackTitle, plain = false } = {}) {
    const ext = assertDocument(input);
    const raw = await readFile(input, 'utf8');
    if (ext === '.md') {
      const source = convertMarkdownToScroll(raw, {
        fallbackTitle: fallbackTitle || path.basename(input, ext),
        plain: Boolean(plain)
      });
      return {
        source,
        fragment: false,
        original: input,
        ext,
        analysis: analyzeMdxSource(source, { filePath: input })
      };
    }
    const wrapped = wrapFixtureSource(raw, {
      fallbackTitle: fallbackTitle || path.basename(input, ext)
    });
    return {
      source: wrapped.source,
      fragment: wrapped.fragment,
      original: input,
      ext,
      analysis: analyzeMdxSource(wrapped.source, { filePath: input })
    };
  }

  function resolveAppearance(input = {}) {
    const skin = input.skin ? normalizeSkin(input.skin) : null;
    if (input.skin && !skin) reject(400, `Unknown skin: ${input.skin}`);
    const style = input.style ? normalizeStyle(input.style) : null;
    if (input.style && !style) reject(400, `Unknown component style: ${input.style}`);
    const mode = input.defaultMode || input.mode || null;
    if (mode && !['dark', 'light', 'system'].includes(mode)) {
      reject(400, `Invalid defaultMode: ${mode} (use dark, light or system)`);
    }
    return {
      skin: skin || (options.skin ? normalizeSkin(options.skin) : null),
      style: style || (options.style ? normalizeStyle(options.style) : null),
      defaultMode: mode || options.defaultMode || null
    };
  }

  async function shellFor(docPath, diagnostics = [], appearance = {}) {
    let html = await readFile(path.join(templateRoot, 'index.html'), 'utf8');
    const encoded = Buffer.from(docUrlFor(docPath), 'utf8').toString('base64url');
    html = html.replace(
      SHELL_ENTRY_RE,
      `<script type="module" src="/src/app/boot.jsx?d=${encoded}"></script>`
    );
    const skin = appearance.skin || (options.skin ? normalizeSkin(options.skin) : null);
    const style = appearance.style || (options.style ? normalizeStyle(options.style) : null);
    const defaultMode = appearance.defaultMode || options.defaultMode || null;
    if (skin) html = html.split('__ATLAS_DEFAULT_SKIN__').join(skin);
    if (style) html = html.split('__ATLAS_DEFAULT_STYLE__').join(style);
    if (defaultMode) html = html.split('__ATLAS_DEFAULT_MODE__').join(defaultMode);
    html = await vite.transformIndexHtml('/', html);
    if (diagnostics.length) {
      const errors = countBySeverity(diagnostics).error;
      if (errors)
        html = html.replace('<head>', `<head>\n    <!-- ${errors} validation error(s) -->`);
    }
    return html;
  }

  /** Turns a request target (doc path or inline source) into a servable file. */
  async function fileForRequest(payload) {
    if (payload.doc) {
      const file = resolveDoc(payload.doc);
      const label = path.relative(baseDir, file);
      const docLabel = label.startsWith('..') ? file : label.split(path.sep).join('/');
      const prepared = await prepareDocument(file, {
        fallbackTitle: payload.title,
        plain: Boolean(payload.plain)
      });
      // A full document is served in place (relative images keep working). A
      // fragment or a converted .md still needs the wrapper, so it is written
      // out instead.
      if (prepared.ext === '.mdx' && !prepared.fragment) return { file, doc: docLabel };
      return {
        file: await materialize(prepared.source, { session: payload.session }),
        doc: docLabel
      };
    }
    if (typeof payload.source === 'string') {
      const wrapped = wrapFixtureSource(payload.source, {
        fallbackTitle: payload.title || 'Preview'
      });
      return {
        file: await materialize(wrapped.source, { session: payload.session }),
        doc: null
      };
    }
    reject(400, 'Provide either "doc" (a path) or "source" (MDX text).');
  }

  /** Preview URL for a servable file: in-place docs by path, temp ones by session. */
  function previewUrlFor(file, session, appearance = {}) {
    const portNow = httpServer.address().port;
    const underState = file.startsWith(`${stateDir}${path.sep}`);
    const params = new URLSearchParams();
    if (underState) params.set('state', sessionName(session));
    else params.set('doc', file);
    if (appearance.skin) params.set('skin', appearance.skin);
    if (appearance.style) params.set('style', appearance.style);
    if (appearance.defaultMode) params.set('mode', appearance.defaultMode);
    return `http://127.0.0.1:${portNow}/?${params.toString()}`;
  }

  /** Invalidates a document module so a reload always re-transforms it. */
  async function invalidate(file) {
    try {
      const url = docUrlFor(file);
      const module = await vite.moduleGraph.getModuleByUrl(url);
      if (module) vite.moduleGraph.invalidateModule(module);
    } catch {
      // The module may not have been requested yet.
    }
  }

  async function handle(req, res) {
    lastActivity = Date.now();
    const address = httpServer.address();
    const port = address && typeof address === 'object' ? address.port : options.port;
    // Local-only posture: reject a hostile Host header (DNS rebinding) and
    // never advertise CORS. A JSON content type on POST also forces a
    // preflight that a cross-site page cannot satisfy.
    if (!hostAllowed(req.headers.host, port)) {
      return json(res, 403, { ok: false, error: 'Host not allowed (local-only server).' });
    }
    if (
      req.headers.origin &&
      !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|$)/.test(req.headers.origin)
    ) {
      return json(res, 403, { ok: false, error: 'Cross-origin request refused.' });
    }

    let url;
    try {
      url = new URL(req.url, `http://127.0.0.1:${port}`);
    } catch {
      return json(res, 400, { ok: false, error: 'Bad request URL.' });
    }

    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        return json(res, 200, {
          ok: true,
          pid: process.pid,
          root,
          uptimeMs: Math.round(process.uptime() * 1000),
          documents: served.size
        });
      }

      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/preview')) {
        const docParam = url.searchParams.get('doc');
        const stateParam = url.searchParams.get('state');
        const appearance = resolveAppearance({
          skin: url.searchParams.get('skin'),
          style: url.searchParams.get('style'),
          mode: url.searchParams.get('mode')
        });
        let file = openDoc;
        if (stateParam) file = path.join(sessionDir, `${sessionName(stateParam)}.mdx`);
        else if (docParam) file = resolveDoc(docParam);
        if (!file) {
          const scope = root
            ? `path inside ${root.replace(/&/g, '&amp;')}`
            : 'local .md or .mdx path';
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store'
          });
          res.end(
            `<!doctype html><meta charset="utf-8"><title>dense-explain serve</title>
<body style="font:15px/1.6 system-ui;padding:2rem;max-width:44rem">
<h1>dense-explain serve</h1>
<p>Ready. Open <code>/?doc=&lt;${scope}&gt;</code>, or POST a fragment to <code>/render</code>.</p>
<ul><li><code>POST /render {"source":"## Hi"}</code> → preview URL</li>
<li><code>POST /shot {"source":"## Hi"}</code> → PNG path</li>
<li><code>POST /close</code> → stop</li></ul></body>`
          );
          return;
        }
        assertDocument(file);
        const prepared = await prepareDocument(file);
        await ensureServer(prepared.analysis.features);
        if (prepared.ext === '.md' || prepared.fragment) {
          const materialized = await materialize(prepared.source, {
            session: url.searchParams.get('session') || 'default'
          });
          served.set(materialized, file);
          file = materialized;
        }
        await invalidate(file);
        const html = await shellFor(file, prepared.analysis.diagnostics, appearance);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store'
        });
        res.end(html);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/render') {
        if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
          return json(res, 415, { ok: false, error: 'Content-Type must be application/json.' });
        }
        const payload = await readBody(req);
        const appearance = resolveAppearance(payload);
        const { file, doc } = await fileForRequest(payload);
        const source = await readFile(file, 'utf8');
        const analysis = analyzeMdxSource(source, { filePath: file });
        const { error, warning } = countBySeverity(analysis.diagnostics);
        if (error) {
          return json(res, 422, {
            ok: false,
            file,
            diagnostics: analysis.diagnostics,
            error: `${error} validation error(s).`
          });
        }
        await ensureServer(analysis.features);
        await invalidate(file);
        return json(res, 200, {
          ok: true,
          url: previewUrlFor(file, payload.session, appearance),
          doc,
          file,
          diagnostics: analysis.diagnostics,
          warnings: warning
        });
      }

      if (req.method === 'POST' && url.pathname === '/shot') {
        if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
          return json(res, 415, { ok: false, error: 'Content-Type must be application/json.' });
        }
        const payload = await readBody(req);
        const appearance = resolveAppearance(payload);
        const { file } = await fileForRequest(payload);
        const analysis = analyzeMdxSource(await readFile(file, 'utf8'), { filePath: file });
        const { error } = countBySeverity(analysis.diagnostics);
        if (error) {
          return json(res, 422, {
            ok: false,
            file,
            diagnostics: analysis.diagnostics,
            error: `${error} validation error(s).`
          });
        }
        const browser = findBrowser(options.browser);
        if (!browser) {
          return json(res, 500, {
            ok: false,
            error: 'No Chrome/Edge found. Install one, set CHROME_PATH, or pass --browser.'
          });
        }
        await ensureServer(analysis.features);
        await invalidate(file);
        const pageUrl = previewUrlFor(file, payload.session, appearance);
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const png = payload.output
          ? path.resolve(baseDir, payload.output)
          : path.join(shotDir, `${payload.session || 'default'}-${stamp}.png`);
        await mkdir(path.dirname(png), { recursive: true });
        const started = Date.now();
        const bytes = await captureScreenshot({
          browser,
          html: pageUrl,
          png,
          width: payload.width || 1440,
          height: payload.height || 1000,
          waitMs: payload.wait || 5000,
          selector: payload.selector || null,
          section: payload.section || null,
          pad: payload.pad || 0
        });
        return json(res, 200, { ok: true, png, bytes, ms: Date.now() - started, url: pageUrl });
      }

      if (req.method === 'POST' && url.pathname === '/close') {
        json(res, 200, { ok: true, closing: true });
        setTimeout(() => cleanup().then(() => process.exit(0)), 20);
        return;
      }

      // Everything else is a Vite asset/module request (boot.jsx, /@fs/ docs,
      // CSS, HMR client). In middleware mode Vite does not own the socket, so
      // it must be handed the request explicitly.
      return vite.middlewares(req, res, () => {
        json(res, 404, { ok: false, error: `No route for ${req.method} ${url.pathname}` });
      });
    } catch (error) {
      return json(res, error.status || 500, { ok: false, error: error.message });
    }
  }

  httpServer.on('request', async (req, res) => {
    await ready;
    if (closing) return;
    try {
      await handle(req, res);
    } catch (error) {
      if (!res.headersSent) json(res, error.status || 500, { ok: false, error: error.message });
    }
  });

  await new Promise((resolve, rej) => {
    httpServer.once('error', error => {
      if (error.code === 'EADDRINUSE' || error.code === 'EACCES') {
        rej(
          new RequestError(
            409,
            `Cannot listen on ${options.host}:${options.port} (${error.code}). ` +
              'Use --port 0 to let the OS pick a free port.'
          )
        );
        return;
      }
      rej(error);
    });
    httpServer.listen(options.port, options.host, resolve);
  });
  const port = httpServer.address().port;

  // Optional renderers are resolved per document by the build CLI; a dev
  // server has one module graph, so the trick is to start with the smallest
  // set (text only) and upgrade the graph in place the first time a document
  // actually needs KaTeX or Pele. Starting with both costs ~20s on the first
  // page load because every component module drags in the full renderer.
  const featureMode = options.features;
  let serverFeatures = { math: false, pele: false };
  if (featureMode === 'full') serverFeatures = { math: true, pele: true };

  const resolveFeatures = features =>
    featureMode === 'full'
      ? { math: true, pele: true }
      : featureMode === 'text'
        ? { math: false, pele: false }
        : { math: Boolean(features?.math), pele: Boolean(features?.pele) };

  const startVite = features =>
    createServer({
      root: templateRoot,
      configFile: path.join(templateRoot, 'vite.config.js'),
      define: { __ATLAS_FEATURES__: JSON.stringify(features) },
      logLevel: 'error',
      optimizeDeps: { entries: ['src/app/boot.jsx'] },
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
        fs: root ? { allow: [root, stateDir, templateRoot] } : { strict: false }
      },
      appType: 'custom'
    });

  let restartChain = Promise.resolve();
  /**
   * Upgrades the module graph when a document needs a renderer that was
   * stripped. Requests that do not need an upgrade return immediately; rare
   * upgrades are serialized so two documents cannot race the restart.
   */
  async function ensureServer(requested) {
    const wanted = resolveFeatures(requested);
    const missing = ['math', 'pele'].filter(key => wanted[key] && !serverFeatures[key]);
    if (!missing.length || !vite) return;
    restartChain = restartChain.then(async () => {
      const stillMissing = ['math', 'pele'].filter(key => wanted[key] && !serverFeatures[key]);
      if (!stillMissing.length) return;
      const next = { ...serverFeatures };
      for (const key of stillMissing) next[key] = true;
      const previous = vite;
      vite = await startVite(next);
      serverFeatures = next;
      if (previous) await previous.close().catch(() => {});
    });
    await restartChain;
  }

  // If --open names a document, start with exactly what it needs.
  if (openDoc) {
    try {
      const analysis = (await prepareDocument(openDoc)).analysis;
      serverFeatures = resolveFeatures(analysis.features);
    } catch {
      // The GET handler reports the real error.
    }
  }

  vite = await startVite(serverFeatures);
  readyResolve();

  const url = `http://127.0.0.1:${port}/`;
  // The detached parent (and any later agent) reads this file to find or reuse
  // the instance; it is written only after the listener and Vite are ready.
  await mkdir(stateDir, { recursive: true });
  await writeFile(
    stateFile,
    `${JSON.stringify(
      { ok: true, url, port, pid: process.pid, root, startedAt: new Date().toISOString() },
      null,
      2
    )}\n`,
    'utf8'
  );

  if (options.json) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, url, port, pid: process.pid, root }, null, 2)}\n`
    );
  } else {
    console.log(`Dense Explain live preview: ${url}`);
    console.log(`  root: ${root || '(any local path)'}`);
    console.log(`  doc:  ${url}?doc=<${root ? 'path inside root' : 'local path'}>`);
    console.log(`  stop: POST /close, or Ctrl+C`);
  }

  // Warm the dependency graph and the shell in the background so the first
  // real document does not pay for React/components being optimized.
  const warmDir = path.join(stateDir, 'sessions');
  mkdir(warmDir, { recursive: true })
    .then(() => {
      const warm = path.join(warmDir, 'warmup.mdx');
      created.add(warm);
      return writeFile(
        warm,
        '<ScrollDocument>\n  <ScrollHeader title="preview" />\n  <ScrollSection id="preview">\n\nready\n\n  </ScrollSection>\n</ScrollDocument>\n',
        'utf8'
      );
    })
    .then(() => shellFor(path.join(warmDir, 'warmup.mdx')))
    .then(() => vite.transformRequest(docUrlFor(path.join(warmDir, 'warmup.mdx'))))
    .catch(() => {});

  if (openDoc) {
    const openUrl = `${url}?doc=${encodeURIComponent(openDoc)}`;
    const [command, args] =
      process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', openUrl]]
        : process.platform === 'darwin'
          ? ['open', [openUrl]]
          : ['xdg-open', [openUrl]];
    spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }

  if (options.idle > 0) {
    const timer = setInterval(
      () => {
        if (Date.now() - lastActivity >= options.idle) {
          clearInterval(timer);
          console.log(`Idle for ${Math.round(options.idle / 1000)}s; shutting down.`);
          cleanup().then(() => process.exit(0));
        }
      },
      Math.min(30000, Math.max(1000, options.idle / 2))
    );
    timer.unref();
  }

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      cleanup().then(() => process.exit(0));
    });
  }

  // Keep the command alive until /close or a signal.
  return new Promise(() => {});
}
