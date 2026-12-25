// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  byMonth,
  changes,
  cnicSuggestion,
  filterClaims,
  isPortalProblem,
  missing,
  portalCounts,
  total,
  withPortal,
} from '../../js/modules/agico-claims/domain/claims.js';

// Invented data only.
const claim = {
  id: '1',
  claim_no: '209901HI000001',
  claim_date: '2026-09-02',
  amount: 1250.5,
  status: 'approved',
  folio: '000001',
  employee_name: 'TEST A',
  patient_name: 'TEST B',
  employee_cnic: null,
  patient_cnic: null,
  warnings: [],
  created_at: '2026-09-02T00:00:00Z',
  updated_at: '2026-09-02T00:00:00Z',
};
const other = { ...claim, id: '2', claim_no: '209901HI000002', claim_date: '2026-10-05', amount: 100, employee_cnic: '00000-0000000-1' };

vi.mock('../../js/modules/agico-claims/data/api.js', () => ({
  listClaims: async () => [claim],
  listEmails: async () => [
    {
      message_id: 'm',
      claim_id: '1',
      subject: '<b>x</b>',
      sent_at: '2026-09-02T00:00:00Z',
      created_at: '2026-09-02T00:00:00Z',
      kind: 'gop',
      status: 'review',
    },
  ],
  listDocuments: async () => [],
  listPortalStatuses: async () => [
    { claim_no: '209901HI000001', portal_account: 2, portal_status: 'REJECTED', cheque_no: 'TEST-1', checked_at: '2026-09-03T11:00:00Z' },
  ],
  history: async () => [],
  correct: vi.fn(),
}));

describe('AGICO claim logic', () => {
  it('adds money in paisa by month', () => {
    expect(total([claim, other])).toBe(135050);
    expect(byMonth([claim, other]).map((m) => [m.month, m.total])).toEqual([
      ['2026-10', 10000],
      ['2026-09', 125050],
    ]);
  });
  it('filters, and never treats the patient CNIC as missing', () => {
    expect(filterClaims([claim, other], { month: '2026-10' })).toEqual([other]);
    expect(filterClaims([claim, other], { text: '000001', to: '2026-09-30' })).toEqual([claim]);
    expect(missing(claim)).toEqual(['employee CNIC']);
  });
  it('offers a CNIC from the same folio without filling it', () => {
    expect(cnicSuggestion(claim, [claim, other])).toBe('00000-0000000-1');
    expect(claim.employee_cnic).toBeNull();
  });
  it('sends only real changes and refuses a short CNIC', () => {
    const form = {
      folio: '000001',
      employee_name: 'TEST A',
      patient_name: 'TEST B',
      employee_cnic: '',
      patient_cnic: '',
      amount: '1250.5',
    };
    expect(changes(claim, form)).toEqual({});
    expect(changes(claim, { ...form, folio: '000002' })).toEqual({ folio: '000002' });
    expect(() => changes(claim, { ...form, employee_cnic: '123' })).toThrow('13 digits');
  });
});

describe('AGICO portal status', () => {
  const rows = [{ claim_no: other.claim_no, portal_status: 'SOMETHING NEW' }];
  const joined = withPortal([claim, other], rows);

  it('filters by the portal status and marks unchecked claims', () => {
    expect(filterClaims(joined, { portal: 'Not checked' }).map((c) => c.id)).toEqual(['1']);
    expect(filterClaims(joined, { portal: 'SOMETHING NEW' }).map((c) => c.id)).toEqual(['2']);
  });
  it('counts the known values, any other value as it is, and not checked', () => {
    const counts = Object.fromEntries(portalCounts(joined).map((x) => [x.status, x.count]));
    expect(counts).toMatchObject({ REJECTED: 0, 'Not found': 0, 'SOMETHING NEW': 1, 'Not checked': 1 });
  });
  it('highlights only rejected and not found', () => {
    expect(['REJECTED', 'Not found', 'Pending bill', 'Not checked'].map(isPortalProblem)).toEqual([true, true, false, false]);
  });
});

describe('AGICO screens', () => {
  it('has one status filter and never shows the old status', async () => {
    const el = document.createElement('div');
    const { mount } = await import('../../js/modules/agico-claims/ui/claims.js');
    const leave = await mount(el, { permissions: ['agico.view', 'agico.edit'] });
    el.querySelector('[data-act="open"]').click();
    await vi.waitFor(() => expect(el.textContent).toContain('History'));
    expect(el.querySelectorAll('[data-filter="portal"]')).toHaveLength(1);
    expect(el.querySelector('[data-filter="status"], [name="status"]')).toBeNull();
    expect(el.textContent).not.toContain('approved');
    leave();
  });
  it('shows the portal details, and counts them on the dashboard', async () => {
    for (const [name, words] of [
      ['claims', ['REJECTED', 'Account 2', 'Cheque TEST-1', 'Checked 3 Sept 2026']],
      ['dashboard', ['AGICO portal status', 'Not found', 'Not checked']],
    ]) {
      const el = document.createElement('div');
      const { mount } = await import(`../../js/modules/agico-claims/ui/${name}.js`);
      const leave = await mount(el, { permissions: ['agico.view'] });
      for (const word of words) expect(el.textContent).toContain(word);
      expect(el.querySelector('.ag-bad').textContent).toBe('REJECTED');
      leave();
    }
  });

  it.each(['dashboard', 'claims', 'review', 'mail'])('%s draws, with e-mail text escaped', async (name) => {
    const el = document.createElement('div');
    const { mount } = await import(`../../js/modules/agico-claims/ui/${name}.js`);
    const leave = await mount(el, { permissions: ['agico.view'] });
    expect(el.textContent).not.toContain('Loading');
    expect(el.querySelector('b')).toBeNull();
    leave();
  });
  it('opens a claim and shows no edit form without the edit permission', async () => {
    const el = document.createElement('div');
    const { mount } = await import('../../js/modules/agico-claims/ui/claims.js');
    await mount(el, { permissions: ['agico.view'] });
    el.querySelector('[data-act="open"]').click();
    await vi.waitFor(() => expect(el.textContent).toContain('History'));
    expect(el.querySelector('form')).toBeNull();
  });
});
