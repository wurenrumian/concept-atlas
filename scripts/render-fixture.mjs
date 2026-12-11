#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { previewCommand } from '../packages/dense-explain/bin/preview.mjs';

// Repository convenience alias: same implementation as `dense-explain preview`,
// with preview artifacts defaulting to the git-ignored tmp/preview/ directory.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = ['--out-dir', path.join(repoRoot, 'tmp', 'preview'), ...process.argv.slice(2)];
process.exit(await previewCommand(args));
