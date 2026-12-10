import { spawn } from 'node:child_process';

/**
 * Runs the verification tasks concurrently: they read disjoint inputs (tests,
 * lint and format only read; only `build` writes, to dist/), so the wall
 * clock is the slowest task rather than the sum. Output is buffered per task
 * and printed in a fixed order; the exit code is non-zero if any task fails.
 * `--quick` skips the build.
 */
const quick = process.argv.includes('--quick');
const tasks = ['test', 'lint', 'format:check', 'check:sync', ...(quick ? [] : ['build'])];

function runTask(name) {
  return new Promise(resolve => {
    const started = Date.now();
    const child = spawn(`npm run ${name}`, { shell: true, env: process.env });
    let output = '';
    child.stdout.on('data', chunk => (output += chunk));
    child.stderr.on('data', chunk => (output += chunk));
    child.on('error', error => {
      output += String(error);
      resolve({ name, code: 1, output, seconds: (Date.now() - started) / 1000 });
    });
    child.on('close', code => {
      resolve({ name, code: code ?? 1, output, seconds: (Date.now() - started) / 1000 });
    });
  });
}

const started = Date.now();
const results = await Promise.all(tasks.map(runTask));

let failed = 0;
for (const result of results) {
  const status = result.code === 0 ? 'OK' : 'FAIL';
  if (result.code !== 0) failed += 1;
  console.log(`\n== ${result.name} (${result.seconds.toFixed(1)}s) ${status} ==`);
  process.stdout.write(result.output.endsWith('\n') ? result.output : `${result.output}\n`);
}
console.log(
  `\nverify${quick ? ':quick' : ''}: ${results.length - failed}/${results.length} passed in ${((Date.now() - started) / 1000).toFixed(1)}s` +
    (failed ? ` — ${failed} FAILED` : '')
);
process.exit(failed ? 1 : 0);
