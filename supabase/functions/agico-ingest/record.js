// One e-mail (body + the text of its PDFs) becomes the record that agico_ingest_email saves.
import { parseBody, parseDocument } from './parse.js';

export function toRecord(message, pdfTexts = []) {
  const address = String(message.sender ?? '').match(/<([^>]+)>\s*$/)?.[1] ?? String(message.sender ?? '').trim();
  const body = parseBody(message);
  const extracted = {};
  const numbers = new Set([body.claimNo].filter(Boolean));
  let letter = null;
  for (const { enhancement, ...doc } of pdfTexts.map(parseDocument)) {
    if (enhancement) letter = doc;
    if (doc.claimNo) numbers.add(doc.claimNo);
    for (const [key, value] of Object.entries(doc)) if (value !== null) extracted[key] = value;
  }
  const { kind, ...fromBody } = body;
  for (const [key, value] of Object.entries(fromBody)) if (value !== null) extracted[key] = value;
  // The body and the documents must agree on one claim number, otherwise a person decides.
  extracted.claimNo = numbers.size === 1 ? [...numbers][0] : null;

  // An enhancement letter without a readable Total goes to a person, not into the claim.
  const enhanced = letter && kind === 'gop';

  return {
    message_id: message.id,
    sender: address,
    subject: message.subject ?? '',
    sent_at: message.sentAt,
    kind: enhanced ? (letter.total === null ? 'unknown' : 'enhancement') : kind,
    extracted,
    documents: (message.attachments ?? []).map((a) => ({ file_name: a.name, mime_type: a.mime })),
  };
}
