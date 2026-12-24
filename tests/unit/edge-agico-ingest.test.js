// Handler tests for agico-ingest: only the mailbox script's key gets in, and a broken PDF is kept as a failure. Invented data only.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { fakeDb, loadHandler, post } from '../helpers/edgeHarness.js';

const DEPS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../supabase/functions/agico-ingest/deps.ts');
const KEY = 'k'.repeat(32);
const message = { id: 'm1', sender: 'info@agico.com.pk', subject: 'GOP of X - MR No', sentAt: '2026-09-02T05:00:00Z' };

async function setup({ rows = [], pdf = async () => '', env = { AGICO_INGEST_KEY: KEY } } = {}) {
  const db = fakeDb();
  db.from = () => ({ select: () => ({ in: async () => ({ data: rows, error: null }) }) });
  vi.doMock(DEPS, () => ({ serviceDb: () => db, pdfText: pdf }));
  const handler = await loadHandler('agico-ingest', { env });
  const call = async (body, key = KEY) => {
    const res = await handler(post(body, { 'x-agico-key': key }));
    return { status: res.status, body: await res.json() };
  };
  return { call, saved: () => db.calls.filter((c) => c.name === 'agico_ingest_email').map((c) => c.args.p) };
}

describe('agico-ingest', () => {
  it('refuses a wrong key, and refuses everything while no key is set', async () => {
    const t = await setup();
    expect((await t.call({ message }, 'x'.repeat(32))).status).toBe(401);
    expect(t.saved()).toEqual([]);
    expect((await (await setup({ env: {} })).call({ message })).status).toBe(503);
  });

  it('asks for a retry only of failed e-mails with tries left', async () => {
    const rows = [
      { message_id: 'ok', status: 'processed', attempts: 1 },
      { message_id: 'again', status: 'failed', attempts: 2 },
      { message_id: 'gave-up', status: 'failed', attempts: 5 },
    ];
    expect((await (await setup({ rows })).call({ ids: ['ok', 'again', 'gave-up'] })).body.done).toEqual(['ok', 'gave-up']);
  });

  it('keeps an e-mail whose PDF cannot be read, marked as failed', async () => {
    const t = await setup({
      pdf: async () => {
        throw new TypeError('bad pdf');
      },
    });
    await t.call({ message: { ...message, attachments: [{ name: 'a.pdf', data: 'AA==' }] } });
    expect(t.saved()[0]).toMatchObject({ message_id: 'm1', kind: 'failed', error: 'TypeError' });
  });
});
