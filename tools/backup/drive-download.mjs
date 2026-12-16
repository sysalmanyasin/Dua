// Downloads the NEWEST daily backup from Google Drive for the restore test (the mirror image of drive.mjs).
// Same narrow drive.file scope: it can only see files and folders the backup app created.
// Environment: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, OUT_DIR (receives the backup and download.json)
// Nothing here prints a token or a response body that could contain one.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { BACKUP_NAME } from './retention.mjs';

const API = 'https://www.googleapis.com/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';

// The newest file named like our backups (names carry the date, so the name order is the date order).
export const newestBackup = (files) =>
  files.filter((f) => BACKUP_NAME.test(f.name)).sort((a, b) => b.name.localeCompare(a.name))[0] ?? null;

export async function runDownload({ fetchFn = fetch, env = process.env, outDir = env.OUT_DIR } = {}) {
  for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN']) if (!env[k]) throw new Error(`${k} is not set`);
  if (!outDir) throw new Error('OUT_DIR is not set');

  const tokenRes = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  });
  if (!tokenRes.ok) throw new Error(`Google sign-in failed (${tokenRes.status}). The refresh token may have expired or been revoked.`);
  const access = (await tokenRes.json()).access_token;
  if (!access) throw new Error('Google sign-in returned no access token');
  const auth = { Authorization: `Bearer ${access}` };

  const call = async (url) => {
    const res = await fetchFn(url, { headers: auth });
    if (!res.ok) throw new Error(`Drive request failed (${res.status}) for GET ${new URL(url).pathname}`);
    return res;
  };
  const list = async (q) => {
    const url = `${API}/files?${new URLSearchParams({ q, fields: 'files(id,name,size,md5Checksum)', pageSize: '1000' })}`;
    return (await (await call(url)).json()).files ?? [];
  };

  const root = (await list(`name = 'Dua Backups' and mimeType = '${FOLDER}' and trashed = false`))[0];
  if (!root) throw new Error('The "Dua Backups" folder was not found in Drive');
  const daily = (await list(`name = 'daily' and mimeType = '${FOLDER}' and trashed = false and '${root.id}' in parents`))[0];
  if (!daily) throw new Error('The "daily" backup folder was not found in Drive');
  const pick = newestBackup(await list(`'${daily.id}' in parents and trashed = false`));
  if (!pick) throw new Error('No backup file was found in the daily folder');

  const bytes = Buffer.from(await (await call(`${API}/files/${pick.id}?alt=media`)).arrayBuffer());
  const md5 = createHash('md5').update(bytes).digest('hex');
  if (String(pick.size) !== String(bytes.length) || pick.md5Checksum !== md5)
    throw new Error('The downloaded backup does not match Drive (size or checksum)');

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, pick.name), bytes, { mode: 0o600 });
  const day = BACKUP_NAME.exec(pick.name)[1];
  // The sha256 identifies the backup that was tested; notify-push will not record a success without it.
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const summary = { file: pick.name, day, size_bytes: bytes.length, sha256 };
  writeFileSync(join(outDir, 'download.json'), JSON.stringify(summary));
  return summary;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runDownload()
    .then((s) => console.log(`drive ok: downloaded ${s.file} (${s.size_bytes} bytes)`))
    .catch((e) => {
      console.error(`drive failed: ${e.message}`);
      try {
        mkdirSync(process.env.OUT_DIR, { recursive: true });
        writeFileSync(join(process.env.OUT_DIR, 'error.txt'), `drive: ${e.message}`.slice(0, 300));
      } catch {
        // the failure is already printed; the report falls back to a generic line
      }
      process.exit(1);
    });
}
