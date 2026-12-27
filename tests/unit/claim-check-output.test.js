// The claim check job runs in a public repository: its log carries counts and error types only. Invented data only.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NUMBER = '209901HI000001';

// A stand-in browser whose first step fails.
function run(env) {
  const dir = mkdtempSync(path.join(tmpdir(), 'claim-check-'));
  mkdirSync(path.join(dir, 'playwright'));
  writeFileSync(path.join(dir, 'playwright', '__init__.py'), '');
  writeFileSync(
    path.join(dir, 'playwright', 'sync_api.py'),
    `import os\ndef sync_playwright():\n    raise RuntimeError('fill("${NUMBER}") timed out')\n`,
  );
  const event = path.join(dir, 'event.json');
  writeFileSync(event, JSON.stringify({ inputs: { claims: NUMBER } }));
  return spawnSync('python3', [path.join(root, 'portal-check/claim_check.py')], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, PYTHONPATH: dir, GITHUB_EVENT_PATH: event, ...env },
  });
}

describe('claim check output', () => {
  it('reads the run form itself', () => {
    const workflow = readFileSync(path.join(root, '.github/workflows/claim-check.yml'), 'utf8');
    expect(workflow).not.toMatch(/inputs\.claims/);
    expect(run({}).stdout).toContain('Claims to check: 1');
  });

  it('prints only the error type when the run stops', () => {
    const result = run({ CLAIMS: NUMBER });
    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toContain('RuntimeError');
    expect(result.stdout + result.stderr).not.toContain(NUMBER);
  });
});
