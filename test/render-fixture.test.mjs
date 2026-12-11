import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  findBrowser,
  splitFrontmatter,
  wrapFixtureSource
} from '../packages/dense-explain/bin/preview.mjs';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(repoRoot, 'packages', 'dense-explain', 'bin', 'cli.mjs');

test('frontmatter title is read and removed from the body', () => {
  const { meta, body } = splitFrontmatter('---\ntitle: 我的片段\n---\n<Insight>x</Insight>\n');
  assert.equal(meta.title, '我的片段');
  assert.doesNotMatch(body, /title:/);
  assert.match(body, /<Insight>/);
});

test('a leading --- without key: value lines is not treated as frontmatter', () => {
  const source = '---\n\nSome prose.\n\n---\n\nMore prose.\n';
  const { meta, body } = splitFrontmatter(source);
  assert.deepEqual(meta, {});
  assert.equal(body, source);
});

test('a bare fragment is wrapped in the real scroll carrier', () => {
  const { source, title, fragment } = wrapFixtureSource('<Insight title="x">hello</Insight>', {
    fallbackTitle: 'spec'
  });
  assert.equal(fragment, true);
  assert.equal(title, 'spec');
  assert.match(source, /^<ScrollDocument>/);
  assert.match(source, /<ScrollHeader title="spec" \/>/);
  assert.match(source, /<ScrollSection id="preview">/);
  assert.match(source, /<Insight title="x">hello<\/Insight>/);
  assert.match(source, /<\/ScrollDocument>\s*$/);
});

test('frontmatter title names the generated header', () => {
  const { source, title } = wrapFixtureSource('---\ntitle: 局部效果\n---\n<Insight>x</Insight>');
  assert.equal(title, '局部效果');
  assert.match(source, /<ScrollHeader title="局部效果" \/>/);
});

test('a full document is built unchanged', () => {
  const document =
    '<ScrollDocument>\n  <ScrollHeader title="Doc" />\n  <ScrollSection title="A">x</ScrollSection>\n</ScrollDocument>\n';
  const { source, title, fragment } = wrapFixtureSource(document);
  assert.equal(fragment, false);
  assert.equal(title, 'Doc');
  assert.equal(source, document);
});

test('a fragment that already has sections is not wrapped in another section', () => {
  const { source } = wrapFixtureSource('<ScrollSection title="A">x</ScrollSection>');
  assert.equal((source.match(/<ScrollSection\b/g) || []).length, 1);
  assert.match(source, /<ScrollHeader title="Preview" \/>/);
});

test('a ScrollSection inside a code fence does not suppress the wrapper', () => {
  const { source } = wrapFixtureSource(
    '```mdx\n<ScrollSection title="sample">x</ScrollSection>\n```\n\n<Insight>x</Insight>'
  );
  assert.match(source, /<ScrollSection id="preview">/);
});

test('a fragment with its own header does not get a second one', () => {
  const { source } = wrapFixtureSource('<ScrollHeader title="Mine" />\n<Insight>x</Insight>');
  assert.equal((source.match(/<ScrollHeader\b/g) || []).length, 1);
});

/** Reads width/height from a PNG IHDR chunk. */
function pngSize(buffer) {
  assert.equal(buffer.subarray(1, 4).toString('latin1'), 'PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// The real build is the point of this command; keep it in CI, but skip on a
// plain local `npm test` so the fast suite stays fast (the build owns a Vite
// cold start). `npm run fixture -- <file>` exercises the same path on demand.
const buildEnabled =
  process.env.FIXTURE_BUILD === '1' || process.env.CI === 'true' || process.env.CI === '1';

test(
  'the CLI builds a fragment and captures a selected section',
  { skip: buildEnabled ? false : 'set FIXTURE_BUILD=1 (CI sets it) to run the real build' },
  async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'dense-explain-preview-'));
    try {
      const input = path.join(dir, 'fragment.mdx');
      const fullHtml = path.join(dir, 'full.html');
      const sectionHtml = path.join(dir, 'section.html');
      const sectionPng = path.join(dir, 'second.png');
      await writeFile(
        input,
        [
          '<ScrollSection title="First">',
          '  <Insight title="A">第一个片段</Insight>',
          '</ScrollSection>',
          '',
          '<ScrollSection title="Second">',
          '  <Insight title="B">第二个片段</Insight>',
          '</ScrollSection>',
          ''
        ].join('\n'),
        'utf8'
      );

      const browser = findBrowser();
      const base = [cli, 'preview', input, '--json'];
      // Also exercise the screenshot when a browser exists. The capture waits
      // for React, fonts and first paint, which is the whole point of --png.
      const fullArgs = [...base, '-o', fullHtml];
      if (browser) fullArgs.push('--png');
      const { stdout: fullStdout } = await execFileAsync(process.execPath, fullArgs, {
        cwd: repoRoot,
        timeout: 120000
      });
      const full = JSON.parse(fullStdout);
      assert.equal(full.ok, true);
      assert.equal(full.fragment, true);
      assert.equal(full.title, 'fragment');
      assert.equal(full.output, fullHtml);
      assert.ok(full.bytes > 1000, `expected HTML, got ${full.bytes} bytes`);

      const html = await readFile(fullHtml, 'utf8');
      assert.match(html, /continuous-document/);
      assert.match(html, /第二个片段/);

      if (!browser) return;

      assert.equal(full.png, fullHtml.replace(/\.html$/, '.png'));
      const fullSize = pngSize(await readFile(full.png));
      assert.ok(fullSize.height > 0);
      // The page shell is at least 100dvh tall; the full-page shot crops to
      // the content's natural bottom instead of keeping viewport blank space.
      assert.equal(fullSize.width, 1440);
      assert.ok(fullSize.height < 1000, `expected natural height, got ${fullSize.height}px`);

      const { stdout: sectionStdout } = await execFileAsync(
        process.execPath,
        [...base, '-o', sectionHtml, '--png-section', 'Second', '--png-output', sectionPng],
        { cwd: repoRoot, timeout: 120000 }
      );
      const section = JSON.parse(sectionStdout);
      assert.equal(section.ok, true);
      assert.equal(section.pngSection, 'Second');
      assert.equal(section.png, sectionPng);
      const sectionSize = pngSize(await readFile(section.png));

      // The range capture really is a range: shorter than the whole page and
      // no wider than it.
      assert.ok(
        sectionSize.height < fullSize.height,
        `section ${sectionSize.height}px should be shorter than page ${fullSize.height}px`
      );
      assert.ok(sectionSize.height > 40, 'section capture should not be empty');
      assert.ok(sectionSize.width <= fullSize.width);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
);
