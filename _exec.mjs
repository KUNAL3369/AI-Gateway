import { execSync } from 'child_process';
import { unlinkSync, existsSync } from 'fs';

const cmd = process.argv[2];
if (!cmd) { console.error('Usage: node _exec.mjs <command>'); process.exit(1); }

try {
  const result = execSync(cmd, { encoding: 'utf-8', stdio: 'pipe', timeout: 120000 });
  console.log(result);
} catch (e) {
  if (e.stdout) console.log(e.stdout);
  if (e.stderr) console.error(e.stderr);
  process.exit(e.status || 1);
}
