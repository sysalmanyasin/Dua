import { describe, expect, it } from 'vitest';
import { toRecord } from '../../supabase/functions/agico-ingest/record.js';

// Invented data only.
const message = {
  id: 'm1',
  sender: 'AGICO <info@agico.com.pk>',
  subject: 'GOP of TEST A - MR No',
  sentAt: '2026-09-02T05:00:00Z',
  body: 'Claim No 209901HI000001',
  attachments: [{ name: 'Letter.pdf', mime: 'application/pdf' }],
};
const letter = 'Amount Approved (PKR.) 4,070 GOP 209901HI000001 Folio No. 000002';

describe('AGICO record', () => {
  it('joins the e-mail and its letter', () => {
    expect(toRecord(message, [letter])).toMatchObject({
      sender: 'info@agico.com.pk',
      kind: 'gop',
      extracted: { claimNo: '209901HI000001', total: 407000, folio: '000002' },
      documents: [{ file_name: 'Letter.pdf' }],
    });
  });

  it('leaves the claim number empty when the letter names another claim', () => {
    expect(toRecord(message, [letter.replace('000001', '000009')]).extracted.claimNo).toBeNull();
  });
});
