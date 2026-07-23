import { execSync } from 'child_process';
import { rmSync, existsSync, unlinkSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);

console.log('Working dir:', process.cwd());

// Remove old .git if exists
if (existsSync(resolve(root, '.git'))) {
  rmSync(resolve(root, '.git'), { recursive: true, force: true });
  console.log('Removed old .git');
}

// Remove setup scripts
for (const f of ['_git-init.sh', '_setup-git.sh', '_run-tests.sh', '_do-git.mjs', '_cleanup.mjs']) {
  if (existsSync(resolve(root, f))) unlinkSync(resolve(root, f));
}
console.log('Cleaned temp files');

// Git init and commit
console.log('Running git init...');
execSync('git init', { stdio: 'inherit' });
console.log('Running git add...');
execSync('git add .', { stdio: 'inherit' });
console.log('Running git commit...');
execSync('git commit -m "feat: AIGateway v1.0 RC1"', { stdio: 'inherit' });
console.log('=== Git commit complete ===');
