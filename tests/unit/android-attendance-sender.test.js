// The Android attendance sender and its queue, run for real on the desktop JVM with small stand-ins for the Android libraries
// (tests/fixtures/attendance-sender). Needs a JDK; skipped where there is none.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const JAVA = 'android-app/overlay/app/src/main/java/com/duapharma/dua';
const FIXTURE = 'tests/fixtures/attendance-sender';
const ENDPOINT = 'https://sdsynzsflubdxnelgthh.supabase.co/functions/v1/attendance-event';
const hasJdk = spawnSync('javac', ['-version']).status === 0;

const stubs = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? stubs(join(dir, e.name)) : [join(dir, e.name)]));

describe.skipIf(!hasJdk)('Android attendance sender', () => {
  let out;
  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), 'sender-'));
    const real = ['AttendanceSender.java', 'AttendanceStore.java', 'AttendanceLogic.java'].map((f) => join(JAVA, f));
    execFileSync('javac', ['-d', out, ...real, ...stubs(join(FIXTURE, 'stubs')), join(FIXTURE, 'SenderCheck.java')], { stdio: 'pipe' });
  }, 60_000);
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  const run = (scenario) => {
    const [received, left] = execFileSync('java', ['-cp', out, 'com.duapharma.dua.SenderCheck', scenario, ENDPOINT], { encoding: 'utf8' })
      .trim()
      .split('\n');
    return { received: received.split(','), left: Number(left) };
  };
  const ids = (n) => Array.from({ length: n }, (_, i) => `e${i}`);

  it('sends every waiting event once when two sends start together', () => {
    expect(run('overlap')).toEqual({ received: ids(3), left: 0 });
  }, 30_000);

  it('does not remove an unsent event when a new one arrives during a send and the queue is full', () => {
    expect(run('full')).toEqual({ received: ids(51), left: 0 });
  }, 30_000);
});
