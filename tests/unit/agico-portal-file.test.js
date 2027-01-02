// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { claimRows, portalRows } from '../../js/modules/agico-claims/domain/portalFile.js';
import { readWorksheet } from '../../js/modules/workspace/domain/xlsxRead.js';

// Invented data only.
const HEAD = ['CHQ NO', 'GOP / CLAIM NO', 'STATUS', 'CLAIM_STATUS', 'HPD_BILL_AMOUNT', 'HPD_PAID_AMOUNT', 'CHQ AMT', 'BUNCH_NO', 'PATIENT'];
const cells = (rows) => [HEAD, ...rows].map((row) => row.map((value) => ({ value })));
const one = '209901HI000001';
const two = '209901HI000002';
const claims = [{ claim_no: one }, { claim_no: two }];

describe('AGICO portal claim files', () => {
  it('adds up the cheques of one claim and takes no names', () => {
    const file = claimRows(
      cells([
        ['T1', one, 'CHEQUE RECEIVED', 'V', 100.5, 100, 90, 'B1', 'TEST'],
        ['T2', one, 'CHEQUE RECEIVED', 'V', 50, 50, 40, 'B1', 'TEST'],
      ]),
    );
    const { rows, notInFiles, notInSystem } = portalRows([file], claims);
    expect(rows).toEqual([
      {
        claim_no: one,
        portal_status: 'CHEQUE GENERATED',
        portal_list: 'completed',
        status_raw: 'CHEQUE RECEIVED',
        bill_status_raw: 'V',
        approved_amount: 150,
        bill_amount: 150.5,
        paid_amount: 130,
        cheque_no: 'T1, T2',
        bunch_no: 'B1',
      },
    ]);
    expect([notInFiles, notInSystem]).toEqual([1, 0]);
  });
  it('reads each state, and a claim in both files takes the furthest one', () => {
    const first = claimRows(
      cells([
        [null, one, null, 'A', 10],
        [null, two, 'KNOCK-OFF', 'V', 10, 10, null, 'B1'],
      ]),
    );
    const second = claimRows(
      cells([
        [null, one, 'REJECTED', 'V', 10, 0, null, 'B2'],
        [null, '209901HI000009', null, 'A', 10],
      ]),
    );
    const out = portalRows([first, second], claims);
    expect(out.rows.map((r) => [r.claim_no, r.portal_status])).toEqual([
      [one, 'REJECTED'],
      [two, 'UNDER PROCESS'],
    ]);
    expect(out.notInSystem).toBe(1);
    expect(portalRows([first], claims).rows[0].portal_status).toBe('Pending bill');
  });
  it('refuses another kind of file', () => {
    expect(() => claimRows([[{ value: 'Name' }]])).toThrow('not a portal claim file');
    expect(() => claimRows(cells([]))).toThrow('no claims');
  });
  it('can be given a higher row limit than a sheet has', () => {
    const xml = '<row r="20000"><c r="A20000"><v>1</v></c></row>';
    const options = { strings: [], dateXf: [], date1904: false, name: 'S' };
    expect(readWorksheet(xml, options).ok).toBe(false);
    expect(readWorksheet(xml, { ...options, maxRows: 30000 }).ok).toBe(true);
  });
});
