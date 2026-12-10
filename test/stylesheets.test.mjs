import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stylesDir = path.join(repoRoot, 'src/styles');

/**
 * The stylesheet entry is a comment plus `@import` lines; nothing else in the
 * source imports the CSS. An entry that loses those imports still builds (the
 * page just ships unstyled), so guard the cascade by construction: every
 * stylesheet that exists must be imported.
 */
test('the stylesheet entry imports every stylesheet in src/styles', () => {
  const entry = readFileSync(path.join(stylesDir, 'concept-explain.css'), 'utf8');
  const imported = new Set(
    [...entry.matchAll(/@import\s+['"]\.\/([^'"]+)['"]/g)].map(match => match[1])
  );

  const expected = [
    ...readdirSync(stylesDir)
      .filter(name => name.endsWith('.css') && name !== 'concept-explain.css')
      .map(name => name),
    ...readdirSync(path.join(stylesDir, 'packs'))
      .filter(name => name.endsWith('.css'))
      .map(name => `packs/${name}`)
  ];

  assert.ok(expected.length > 0, 'expected stylesheets under src/styles');
  assert.deepEqual(
    [...imported].sort(),
    expected.sort(),
    'the entry must @import every stylesheet exactly once'
  );
  assert.match(entry, /^@charset "UTF-8";/, 'the entry keeps its UTF-8 charset declaration');
});
