// Receives AGICO e-mails from the mailbox script (integrations/agico-gmail) and saves them.
// No user JWT: the script proves itself with the AGICO_INGEST_KEY secret. E-mail text is never logged.
import { pdfText, serviceDb } from './deps.ts';
import { toRecord } from './record.js';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const MAX_BYTES = 20_000_000;

// The size limit applies to declared and streamed bodies alike.
async function readCapped(req: Request): Promise<string | null> {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return null;
  const decoder = new TextDecoder();
  let text = '';
  let total = 0;
  for await (const chunk of req.body ?? []) {
    total += chunk.byteLength;
    if (total > MAX_BYTES) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

// Gmail's own verdict on the message (the script sends the header Gmail added). Only its result fields are read:
// comments and quoted text are ignored.
function confirmed(authResults: unknown) {
  const clean = String(authResults).replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/\([^()]*\)/g, ' ').replace(/\s+/g, ' ');
  const [server, ...results] = clean.split(';').map((part) => part.trim());
  const dmarc = results.filter((part) => /^dmarc=/i.test(part));
  return server === 'mx.google.com' && dmarc.length === 1 && /^dmarc=pass\s(?:.*\s)?header\.from=agico\.com\.pk(?:\s|$)/i.test(dmarc[0]);
}

async function sameKey(given: string, wanted: string) {
  const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([hash(given), hash(wanted)]);
  return a.every((x, i) => x === b[i]);
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const key = Deno.env.get('AGICO_INGEST_KEY') ?? '';
  if (key.length < 24) return json(503, { error: 'AGICO_INGEST_KEY is not set (24 characters or more)' });
  if (!(await sameKey(req.headers.get('x-agico-key') ?? '', key))) return json(401, { error: 'wrong key' });

  const text = await readCapped(req);
  if (text === null) return json(413, { error: 'too large' });

  const db = serviceDb();
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    input = null;
  }

  // Which of these e-mails need no further try? A failed one is retried up to 5 times, then stays listed as failed.
  if (Array.isArray(input?.ids)) {
    const { data, error } = await db.from('agico_emails').select('message_id,status,attempts').in('message_id', input.ids.slice(0, 100));
    if (error) return json(500, { error: 'lookup failed' });
    return json(200, { done: data.filter((r) => r.status !== 'failed' || r.attempts >= 5).map((r) => r.message_id) });
  }

  const message = input?.message;
  if (!message?.id || !message?.sentAt) return json(400, { error: 'message.id and message.sentAt are required' });

  let record: Record<string, unknown>;
  try {
    const texts: string[] = [];
    for (const a of message.attachments ?? []) if (a.data && /\.pdf$/i.test(a.name)) texts.push(await pdfText(a.data));
    record = toRecord(message, texts);
  } catch (e) {
    record = { ...toRecord({ ...message, body: '', subject: '' }), subject: message.subject, kind: 'failed', error: (e as Error).name };
  }
  // A message without this field is processed as before. A held e-mail waits for a person.
  if (message.authResults !== undefined && record.kind !== 'failed' && record.kind !== 'reply' && !confirmed(message.authResults)) {
    record = { ...record, kind: 'unknown', error: 'sender not verified' };
  }
  const { error } = await db.rpc('agico_ingest_email', { p: record });
  if (error) return json(error.code === '22023' ? 422 : 500, { error: error.code });
  return json(200, { ok: true });
});
