/**
 * Cross-platform test runner.
 *
 * Node's --test flag supports glob patterns on Unix but not on Windows
 * (cmd.exe doesn't expand ** globs and treats single quotes literally).
 *
 * This script uses fs.globSync (Node 22+) to find test files and spawns
 * node --test with an array of arguments, bypassing OS command line limits.
 */
import { globSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const testPatterns = [
  'libs/core/dist/**/*.test.js',
  'apps/gateway/dist/**/*.test.js',
];

const files = testPatterns.flatMap((pattern) =>
  globSync(pattern, { cwd: process.cwd() })
);

if (files.length === 0) {
  console.error('No test files found. Did you run `npm run build` first?');
  process.exit(1);
}

console.log(`Found ${files.length} test files`);

const result = spawnSync('node', ['--test', ...files], {
  stdio: 'inherit',
  cwd: process.cwd(),
});

process.exit(result.status ?? 1);
