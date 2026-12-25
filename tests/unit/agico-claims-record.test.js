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

  const topUp =
    'Request Status ENHANCEMENT GOP 209901HI000001 Amount Approved (PKR.) 417 Initial Approval 3,600 Enhancement 417 Total 4,017 Folio No. 000002';

  it('takes the Total of an enhancement letter, not the increase', () => {
    expect(toRecord(message, [topUp])).toMatchObject({
      kind: 'enhancement',
      extracted: { total: 401700, added: 41700, previous: 360000 },
    });
  });

  it('holds an enhancement letter without a Total for a person', () => {
    expect(toRecord(message, [topUp.replace('Total 4,017', '')]).kind).toBe('unknown');
  });

  it('does not let the empty lines of the verification form replace real values', () => {
    const filled = `${letter} Employee Name TEST EMPLOYEE Folio No. 000002`;
    const blank = 'Patient Name: ________ Relation (F/M) : ___ Employee Name: __________________ Folio No ______';
    expect(toRecord(message, [filled, blank]).extracted).toMatchObject({ employee: 'TEST EMPLOYEE' });
    expect(toRecord(message, [blank]).extracted).not.toHaveProperty('employee');
  });

  it('leaves the claim number empty when the letter names another claim', () => {
    expect(toRecord(message, [letter.replace('000001', '000009')]).extracted.claimNo).toBeNull();
  });
});
