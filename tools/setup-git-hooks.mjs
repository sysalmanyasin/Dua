import { spawnSync } from 'node:child_process';

const existing = spawnSync('git', ['config', '--get', 'core.hooksPath'], { encoding: 'utf8' });
if (existing.error) throw existing.error;

if (existing.status === 0 && existing.stdout.trim() !== '.githooks') {
  console.warn(`Leaving existing Git hooks path unchanged: ${existing.stdout.trim()}`);
  process.exit(0);
}
if (existing.status !== 0 && existing.status !== 1) {
  process.stderr.write(existing.stderr);
  process.exit(existing.status ?? 1);
}

const configured = spawnSync('git', ['config', '--local', 'core.hooksPath', '.githooks'], { stdio: 'inherit' });
if (configured.error) throw configured.error;
if (configured.status !== 0) process.exit(configured.status ?? 1);
