import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { liveStateFile } from '../packages/dense-explain/bin/live-state.mjs';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(repoRoot, 'packages', 'dense-explain', 'bin', 'cli.mjs');

// Keep the machine-wide state (and any server a test spawns) out of the real
// ~/.dense-explain: children inherit this env var.
const testStateRoot = await mkdtemp(path.join(os.tmpdir(), 'dense-explain-state-'));
process.env.DENSE_EXPLAIN_STATE_DIR = testStateRoot;
test.after(async () => {
  await rm(testStateRoot, { recursive: true, force: true, maxRetries: 20 }).catch(() => {});
});

test('serve --help documents the local endpoints without starting Vite', async () => {
  const { stdout } = await execFileAsync(process.execPath, [cli, 'serve', '--help'], {
    cwd: repoRoot,
    timeout: 30000
  });
  assert.match(stdout, /POST \/render/);
  assert.match(stdout, /POST \/shot/);
  assert.match(stdout, /127\.0\.0\.1/);
});

// A real dev server is the point of the command, so keep it in CI and behind
// FIXTURE_BUILD=1 like the render smoke test; it owns a Vite cold start.
const serverEnabled =
  process.env.FIXTURE_BUILD === '1' || process.env.CI === 'true' || process.env.CI === '1';

test(
  'the live server renders a fragment and refuses what it should',
  { skip: serverEnabled ? false : 'set FIXTURE_BUILD=1 (CI sets it) to run the live server' },
  async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'dense-explain-serve-'));
    const child = spawn(process.execPath, [cli, 'serve', '--port', '0', '--json', '--idle', '0'], {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stderr = '';
    child.stderr.on('data', chunk => (stderr += chunk));
    try {
      const ready = await new Promise((resolve, reject) => {
        let out = '';
        const timer = setTimeout(() => reject(new Error(`no ready line: ${stderr}`)), 60000);
        child.stdout.on('data', chunk => {
          out += chunk;
          if (!/\}\s*$/.test(out)) return;
          try {
            clearTimeout(timer);
            resolve(JSON.parse(out.trim()));
          } catch {
            // Keep buffering until the JSON object is complete.
          }
        });
        child.once('exit', code => reject(new Error(`server exited ${code}: ${stderr}`)));
      });
      const base = ready.url.replace(/\/$/, '');
      const post = (route, body, headers = { 'Content-Type': 'application/json' }) =>
        fetch(base + route, { method: 'POST', headers, body: JSON.stringify(body) });

      const health = await (await fetch(`${base}/health`)).json();
      assert.equal(health.ok, true);

      // GET / with no --root or --open must render the landing page, not 500.
      const landing = await fetch(`${base}/`);
      assert.equal(landing.status, 200);
      assert.match(await landing.text(), /dense-explain serve/);

      const rendered = await (await post('/render', { source: '## 你好\n\n正文。' })).json();
      assert.equal(rendered.ok, true);
      assert.match(rendered.file, /\.mdx$/);
      assert.match(rendered.url, /\?state=/);

      const page = await (await fetch(rendered.url)).text();
      assert.match(page, /\/src\/app\/boot\.jsx\?d=/);

      // Per-request appearance overrides work on an already-running server.
      const styled = await (
        await post('/render', {
          source: '## 主题\n\n正文。',
          skin: 'ember',
          style: 'classic',
          defaultMode: 'dark'
        })
      ).json();
      assert.equal(styled.ok, true);
      const styledHtml = await (await fetch(styled.url)).text();
      assert.match(styledHtml, /var skin = 'ember'/);
      assert.match(styledHtml, /var style = 'classic'/);
      assert.match(styledHtml, /var mode = 'dark'/);

      // A cross-site simple request (non-JSON content type) is refused.
      const plain = await post('/render', { source: '## x' }, { 'Content-Type': 'text/plain' });
      assert.equal(plain.status, 415);

      // A non-document path is refused by the extension check.
      const refused = await post('/render', { doc: '../../etc/passwd' });
      assert.equal(refused.status, 400);

      // A full document served in place keeps its path and relative images.
      const docPath = path.join(root, 'page.mdx');
      await writeFile(
        docPath,
        '<ScrollDocument>\n  <ScrollHeader title="Page" />\n  <ScrollSection id="preview">\n\n正文\n\n  </ScrollSection>\n</ScrollDocument>\n',
        'utf8'
      );
      const byDoc = await (await post('/render', { doc: docPath })).json();
      assert.equal(byDoc.ok, true);
      assert.match(byDoc.doc, /page\.mdx$/);

      await post('/close', {});
      await new Promise(resolve => child.once('exit', resolve));
    } finally {
      child.kill();
      await rm(root, { recursive: true, force: true });
    }
  }
);

test(
  'serve --detach reuses one hidden background instance',
  { skip: serverEnabled ? false : 'set FIXTURE_BUILD=1 (CI sets it) to run the live server' },
  async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'dense-explain-detach-'));
    const stateFile = liveStateFile();
    const run = async () => {
      const { stdout } = await execFileAsync(
        process.execPath,
        [cli, 'serve', '--detach', '--json', '--port', '0', '--idle', '2m'],
        { cwd: repoRoot, timeout: 60000 }
      );
      return JSON.parse(stdout);
    };
    let ready = null;
    try {
      ready = await run();
      assert.equal(ready.detached, true);
      assert.match(ready.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
      assert.equal(JSON.parse(await readFile(stateFile, 'utf8')).pid, ready.pid);

      const [reusedA, reusedB] = await Promise.all([run(), run()]);
      assert.equal(reusedA.pid, ready.pid);
      assert.equal(reusedB.pid, ready.pid);
      assert.equal(reusedA.url, ready.url);

      const health = await (await fetch(`${ready.url}health`)).json();
      assert.equal(health.ok, true);
    } finally {
      if (ready?.url) {
        await fetch(`${ready.url}close`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}'
        }).catch(() => {});
      }
      // The detached child may still hold the directory for a moment while it
      // shuts down; retry instead of failing the assertions above.
      await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }).catch(
        () => {}
      );
    }
  }
);

test(
  'preview --live reuses a background server and serve --stop closes it',
  { skip: serverEnabled ? false : 'set FIXTURE_BUILD=1 (CI sets it) to run the live server' },
  async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'dense-explain-live-'));
    const doc = path.join(root, 'part.mdx');
    await writeFile(
      doc,
      '## 第一版\n\n这段正文用来确认热更新。\n\n<Invariant>只重算这一段 MDX。</Invariant>\n',
      'utf8'
    );
    const run = async args => {
      const { stdout } = await execFileAsync(process.execPath, [cli, ...args], {
        cwd: repoRoot,
        timeout: 120000
      });
      return JSON.parse(stdout);
    };
    try {
      const first = await run(['preview', doc, '--live', '--json']);
      assert.equal(first.ok, true);
      assert.equal(first.live, true);
      assert.match(first.url, /^http:\/\/127\.0\.0\.1:\d+\//);

      const second = await run(['preview', doc, '--live', '--json']);
      assert.equal(second.ok, true);
      assert.match(second.doc, /part\.mdx$/);

      const status = await run(['serve', '--status', '--json']);
      assert.equal(status.running, true);

      const stopped = await run(['serve', '--stop', '--json']);
      assert.equal(stopped.stopped, true);

      const after = await run(['serve', '--status', '--json']);
      assert.equal(after.running, false);
    } finally {
      await execFileAsync(process.execPath, [cli, 'serve', '--stop', '--json'], {
        cwd: repoRoot,
        timeout: 60000
      }).catch(() => {});
      await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }).catch(
        () => {}
      );
    }
  }
);
