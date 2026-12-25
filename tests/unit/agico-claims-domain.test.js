import { describe, expect, it } from 'vitest';
import { claimNumber, labelledCnic, parseBody, parseDocument } from '../../supabase/functions/agico-ingest/parse.js';

// Invented data only: this repository is public.
const subject = 'E-Health Card Facilitation - TEST PERSON - 001 - 001 - 000001';
const tail =
  '| *Claim No* | 209901HI000001 |\n| *Approval is valid for the Patient* | TEST PERSON - 001 - 001 |\n| *Approval will cover* |';
const first = parseBody({ subject, body: `OPD based treatment with slab PKR 1000/- ${tail}` });

describe('AGICO reading', () => {
  it('reads an approval', () => {
    expect(first).toMatchObject({ kind: 'approval', claimNo: '209901HI000001', folio: '000001', total: 100000 });
  });

  it('reads an enhancement', () => {
    const body = `an enhancement of PKR 250/- has been created. The previous approval was for PKR 1000/- bringing the total approved amount to PKR 1250/-. ${tail}`;
    expect(parseBody({ subject, body })).toMatchObject({ kind: 'enhancement', previous: 100000, added: 25000, total: 125000 });
  });

  it('refuses to choose between two claim numbers', () => {
    expect(claimNumber('209901HI000001 and 209901HI000002')).toBeNull();
  });

  it('keeps the two CNICs apart and leaves a blank one empty', () => {
    const text = 'Employee Name TEST PERSON Employee CNIC\nPatient CNIC 00000-0000000-1';
    expect(labelledCnic(text, 'Employee')).toBeNull();
    expect(labelledCnic(text, 'Patient')).toBe('00000-0000000-1');
  });

  it('reads the GOP letter', () => {
    const doc = parseDocument(
      'GOP Authority Code: 209901HI000002 Amount Approved (PKR.) 4,070 Folio No. 000002 Employee Name TEST A Employee CNIC\n Patient Name TEST A - 001 Relation with Employee Self',
    );
    expect(doc).toMatchObject({ folio: '000002', employee: 'TEST A', patient: 'TEST A - 001', total: 407000, employeeCnic: null });
  });

  it('treats a reply as not a claim', () => {
    expect(parseBody({ subject: 'Re: GOP of X', body: '209901HI000001' }).kind).toBe('reply');
  });
});

describe('AGICO verification form', () => {
  it('keeps the dashes that the PDF stores as soft hyphens', () => {
    const doc = parseDocument(
      'Patient Name: TEST PERSON \u00ad 001 \u00ad 001 Relation(F/M): Self Employee Name: TEST PERSON Folio No : 000001',
    );
    expect(doc).toMatchObject({ patient: 'TEST PERSON - 001 - 001', employee: 'TEST PERSON', folio: '000001' });
  });
});
