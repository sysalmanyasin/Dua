// The build and publish workflows: what they check, which refs may sign, and what goes on the site.
// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const workflow = (name) => readFileSync(join(root, '.github/workflows', name), 'utf8');
const script = join(root, 'tools/check-build-ref.sh');
// The text without comment lines, cut into its jobs and their steps.
const live = (name) => workflow(name).replace(/^\s*#.*\n/gm, '');
const jobs = (name) =>
  Object.fromEntries(
    live(name)
      .split(/^jobs:\n/m)[1]
      .split(/^(?= {2}[\w-]+:\n)/m)
      .map((j) => [j.trim().split(':')[0], j]),
  );
const steps = (job) => job.split(/^(?= {6}- )/m).slice(1);

describe('CI', () => {
  it('runs the Android shell check on every change', () => {
    expect(live('ci.yml')).toMatch(/run: node android-app\/scripts\/check-shell\.mjs/);
  });
});

describe('which refs may build with a signing key', () => {
  let repo;
  let onMain;
  let offMain;
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const run = (ref, sha) =>
    spawnSync('bash', [script], { cwd: repo, env: { PATH: process.env.PATH, GITHUB_REF: ref, GITHUB_SHA: sha } }).status;

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'ref-check-'));
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'test');
    git('commit', '-q', '--allow-empty', '-m', 'one');
    onMain = git('rev-parse', 'HEAD');
    git('commit', '-q', '--allow-empty', '-m', 'two');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '-q', '-b', 'other');
    git('commit', '-q', '--allow-empty', '-m', 'three');
    offMain = git('rev-parse', 'HEAD');
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it('allows main', () => expect(run('refs/heads/main', onMain)).toBe(0));
  it('allows a tag on a commit that is in main', () => expect(run('refs/tags/x-v1', onMain)).toBe(0));
  it('refuses a tag on a commit that is not in main', () => expect(run('refs/tags/x-v1', offMain)).not.toBe(0));
  it('refuses any other branch', () => expect(run('refs/heads/other', offMain)).not.toBe(0));
  it('refuses when it cannot tell', () => expect(run('refs/tags/x-v1', '')).not.toBe(0));

  it('keeps Unix line endings on the Windows runner', () => {
    const out = execFileSync('git', ['check-attr', 'eol', 'tools/check-build-ref.sh'], { cwd: root, encoding: 'utf8' });
    expect(out.trim()).toMatch(/eol: lf$/);
  });

  it.each(['android-build.yml', 'inventory-lookup-build.yml', 'windows-release.yml'])(
    '%s checks the ref, in the same job, before it reads a signing secret',
    (name) => {
      const signing = Object.values(jobs(name)).filter((job) => /secrets\.(ANDROID_|TAURI_)/.test(job));
      expect(signing.length).toBeGreaterThan(0);
      for (const job of signing) {
        const list = steps(job);
        const check = list.findIndex((s) => s.includes('run: bash tools/check-build-ref.sh'));
        expect(check).toBeGreaterThan(-1);
        expect(check).toBeLessThan(list.findIndex((s) => s.includes('secrets.')));
        expect(list[check]).not.toMatch(/continue-on-error/);
        // The only run allowed to skip the check is a pull request, which gets no signing secret.
        for (const [, cond] of list[check].matchAll(/\bif: (.+)/g)) expect(cond).toBe("github.event_name != 'pull_request'");
        expect(list[0]).toMatch(/fetch-depth: 0/);
      }
    },
  );
});

describe('Inventory Lookup workflow', () => {
  const text = workflow('inventory-lookup-build.yml');
  it('signs on pushes to main only, not on every branch', () => {
    expect(text).toMatch(/push:\s+branches: \[main\]/);
  });
  it('gives a pull request analysis only, with no secret', () => {
    const { check, apk } = jobs('inventory-lookup-build.yml');
    expect(check).toMatch(/if: github\.event_name == 'pull_request'/);
    expect(check).not.toMatch(/secrets\./);
    expect(apk).toMatch(/if: github\.event_name != 'pull_request'/);
  });
  it('builds from the committed lock file only', () => {
    expect(existsSync(join(root, 'inventory-lookup/pubspec.lock'))).toBe(true);
    const ignored = spawnSync('git', ['check-ignore', '--no-index', '-q', 'inventory-lookup/pubspec.lock'], { cwd: root });
    expect(ignored.status).toBe(1);
    for (const name of ['check', 'apk'])
      expect(jobs('inventory-lookup-build.yml')[name]).toMatch(/run: flutter pub get --enforce-lockfile\n/);
  });
  it('pins the third-party action to a commit', () => {
    for (const [, ref] of text.matchAll(/uses: subosito\/flutter-action@(\S+)/g)) expect(ref).toMatch(/^[0-9a-f]{40}$/);
    expect(text).toMatch(/uses: subosito\/flutter-action@/);
  });
});

describe('the published site', () => {
  it('leaves key store files out', () => {
    const step = workflow('pages.yml').match(/- name: Leave key stores out of the site\n\s+run: (.+)\n/)?.[1];
    expect(step).toBeTruthy();
    const dir = mkdtempSync(join(tmpdir(), 'site-'));
    mkdirSync(join(dir, 'a/keystore'), { recursive: true });
    for (const f of ['a/keystore/x.jks', 'y.keystore', 'z.p12', 'index.html']) writeFileSync(join(dir, f), 'x');
    execFileSync('bash', ['-c', step], { cwd: dir });
    expect(['a/keystore/x.jks', 'y.keystore', 'z.p12'].filter((f) => existsSync(join(dir, f)))).toEqual([]);
    expect(existsSync(join(dir, 'index.html'))).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
  it('removes them before the site is uploaded', () => {
    const text = workflow('pages.yml');
    const step = text.indexOf('Leave key stores out of the site');
    expect(step).toBeGreaterThan(-1);
    expect(step).toBeLessThan(text.indexOf('actions/upload-pages-artifact'));
  });
});
