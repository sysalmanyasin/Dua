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
  return { handler, call, saved: () => db.calls.filter((c) => c.name === 'agico_ingest_email').map((c) => c.args.p) };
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

describe('agico-ingest: request size', () => {
  const stream = (megabytes) => {
    let left = megabytes;
    return new ReadableStream({
      pull(c) {
        if (left-- > 0) c.enqueue(new Uint8Array(1_000_000).fill(32));
        else c.close();
      },
    });
  };

  it('applies the limit to a streamed body', async () => {
    const t = await setup();
    const req = new Request('https://example.test/fn', {
      method: 'POST',
      headers: { 'x-agico-key': KEY },
      body: stream(21),
      duplex: 'half',
    });
    expect((await t.handler(req)).status).toBe(413);
    expect(t.saved()).toEqual([]);
  });
});

describe('agico-ingest: the mail service verdict', () => {
  const good =
    'mx.google.com; dkim=pass header.i=@agico.com.pk; spf=pass smtp.mailfrom=a@agico.com.pk; dmarc=pass (p=QUARANTINE) header.from=agico.com.pk';
  const gop = { ...message, body: 'Claim 202609HI000001' };
  const save = async (authResults) => {
    const t = await setup();
    await t.call({ message: authResults === undefined ? gop : { ...gop, authResults } });
    return t.saved()[0];
  };

  it('saves a confirmed e-mail as usual', async () => {
    expect((await save(good)).kind).toBe('gop');
  });

  it('processes a message without the field as before', async () => {
    expect((await save(undefined)).kind).toBe('gop');
  });

  it('reads a verdict that is wrapped over several lines', async () => {
    expect((await save(good.replace(' header.from', '\r\n    header.from'))).kind).toBe('gop');
  });

  it.each([
    ['nothing', ''],
    ['a failure', good.replace('dmarc=pass', 'dmarc=fail')],
    ['another domain', good.replace('header.from=agico.com.pk', 'header.from=example.com')],
    ['a longer domain', good.replace('header.from=agico.com.pk', 'header.from=agico.com.pk.example.com')],
    ['another server', good.replace('mx.google.com', 'mx.example.com')],
    ['the result only inside quotes', 'mx.google.com; spf=pass smtp.mailfrom="x; dmarc=pass header.from=agico.com.pk"@example.com'],
  ])('holds for a person an e-mail with %s', async (_name, authResults) => {
    expect(await save(authResults)).toMatchObject({ kind: 'unknown', error: 'sender not verified' });
  });
});
