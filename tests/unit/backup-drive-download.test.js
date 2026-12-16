import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { newestBackup, runDownload } from '../../tools/backup/drive-download.mjs';
import { cleanBackupReport } from '../../supabase/functions/_shared/ntfy.ts';

const ENV = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', GOOGLE_REFRESH_TOKEN: 'refresh' };
const md5 = (b) => createHash('md5').update(b).digest('hex');

// A tiny fake of the parts of Google's API the downloader uses.
function fakeDrive({ files = {}, tokenOk = true, corrupt = false, noRoot = false, noDaily = false } = {}) {
  const calls = [];
  const fn = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://oauth2.googleapis.com/token'))
      return tokenOk ? Response.json({ access_token: 'at' }) : new Response('no', { status: 400 });
    const q = new URL(u).searchParams.get('q') ?? '';
    if (u.includes('alt=media')) {
      const id = u.split('/files/')[1].split('?')[0];
      const name = Object.keys(files).find((n) => `id-${n}` === id);
      const body = corrupt ? Buffer.from('tampered') : files[name];
      return new Response(body);
    }
    if (q.includes("name = 'Dua Backups'")) return Response.json({ files: noRoot ? [] : [{ id: 'root' }] });
    if (q.includes("name = 'daily'")) return Response.json({ files: noDaily ? [] : [{ id: 'daily' }] });
    if (q.includes("'daily' in parents"))
      return Response.json({
        files: Object.entries(files).map(([name, b]) => ({ id: `id-${name}`, name, size: String(b.length), md5Checksum: md5(b) })),
      });
    return Response.json({ files: [] });
  };
  return { fn, calls };
}
const tmp = () => mkdtempSync(join(tmpdir(), 'dl-'));

describe('newestBackup', () => {
  it('picks the newest file by name and ignores files that are not ours', () => {
    const list = [
      { name: 'dua-2026-12-01.tar.gpg' },
      { name: 'dua-2026-12-14.tar.gpg' },
      { name: 'dua-notes.txt' },
      { name: 'dua-2026-12-09.tar.gpg' },
    ];
    expect(newestBackup(list).name).toBe('dua-2026-12-14.tar.gpg');
    expect(newestBackup([{ name: 'holiday.zip' }])).toBeNull();
    expect(newestBackup([])).toBeNull();
  });
});

describe('runDownload', () => {
  it('downloads the newest daily backup, checks it against Drive, and writes it with a summary', async () => {
    const a = Buffer.from('old backup');
    const b = Buffer.from('newest backup bytes');
    const { fn } = fakeDrive({ files: { 'dua-2026-12-13.tar.gpg': a, 'dua-2026-12-14.tar.gpg': b } });
    const dir = tmp();
    const s = await runDownload({ fetchFn: fn, env: ENV, outDir: dir });
    expect(s).toEqual({
      file: 'dua-2026-12-14.tar.gpg',
      day: '2026-12-14',
      size_bytes: b.length,
      sha256: createHash('sha256').update(b).digest('hex'),
    });
    expect(readFileSync(join(dir, 'dua-2026-12-14.tar.gpg'))).toEqual(b);
    expect(JSON.parse(readFileSync(join(dir, 'download.json'), 'utf8'))).toEqual(s);
    expect(existsSync(join(dir, 'dua-2026-12-13.tar.gpg'))).toBe(false);
  });
  it('refuses a download that does not match Drive, and writes nothing', async () => {
    const { fn } = fakeDrive({ files: { 'dua-2026-12-14.tar.gpg': Buffer.from('real bytes') }, corrupt: true });
    const dir = tmp();
    await expect(runDownload({ fetchFn: fn, env: ENV, outDir: dir })).rejects.toThrow(/does not match/);
    expect(existsSync(join(dir, 'download.json'))).toBe(false);
  });
  it('explains a failed sign-in, missing folders, an empty folder and missing settings', async () => {
    await expect(runDownload({ fetchFn: fakeDrive({ tokenOk: false }).fn, env: ENV, outDir: tmp() })).rejects.toThrow(
      /Google sign-in failed/,
    );
    await expect(runDownload({ fetchFn: fakeDrive({ noRoot: true }).fn, env: ENV, outDir: tmp() })).rejects.toThrow(/Dua Backups/);
    await expect(runDownload({ fetchFn: fakeDrive({ noDaily: true }).fn, env: ENV, outDir: tmp() })).rejects.toThrow(/daily/);
    await expect(runDownload({ fetchFn: fakeDrive({ files: {} }).fn, env: ENV, outDir: tmp() })).rejects.toThrow(/No backup file/);
    await expect(runDownload({ fetchFn: fakeDrive().fn, env: { ...ENV, GOOGLE_REFRESH_TOKEN: '' }, outDir: tmp() })).rejects.toThrow(
      /GOOGLE_REFRESH_TOKEN/,
    );
  });
  it('never puts a secret in an error message', async () => {
    const env = { GOOGLE_CLIENT_ID: 'CID-9f3a1c', GOOGLE_CLIENT_SECRET: 'CSECRET-77be2d', GOOGLE_REFRESH_TOKEN: 'RTOKEN-41d0aa' };
    const { fn } = fakeDrive({ tokenOk: false });
    const err = await runDownload({ fetchFn: fn, env, outDir: tmp() }).catch((e) => e);
    for (const v of Object.values(env)) expect(err.message).not.toContain(v);
  });
});

// The first live run (16 Dec 2026) was rejected with 400 "invalid report": notify-push records a success only with the day, the size AND
// the sha256. The workflow builds its report from download.json, so that file must carry all three.
describe('the restore-test report that the workflow sends', () => {
  it('is accepted by notify-push when it is built from the download summary', async () => {
    const b = Buffer.from('newest backup bytes');
    const dir = tmp();
    await runDownload({ fetchFn: fakeDrive({ files: { 'dua-2026-12-14.tar.gpg': b } }).fn, env: ENV, outDir: dir });
    const dl = JSON.parse(readFileSync(join(dir, 'download.json'), 'utf8'));
    const report = {
      action: 'backup_report',
      kind: 'restore_drill',
      status: 'ok',
      day: '2026-12-16',
      size_bytes: dl.size_bytes,
      sha256: dl.sha256,
    };
    expect(cleanBackupReport(report)).toMatchObject({ kind: 'restore_drill', status: 'ok', size: b.length, sha: dl.sha256 });
  });
  it('would have been refused without the fingerprint, and a failure needs neither size nor fingerprint', () => {
    expect(cleanBackupReport({ kind: 'restore_drill', status: 'ok', day: '2026-12-16', size_bytes: 10 })).toBeNull();
    expect(
      cleanBackupReport({ kind: 'restore_drill', status: 'failed', day: '2026-12-16', error: 'Could not reach the scratch project.' }),
    ).not.toBeNull();
  });
});
