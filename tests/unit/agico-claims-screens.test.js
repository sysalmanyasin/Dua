// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { byMonth, changes, cnicSuggestion, filterClaims, missing, total } from '../../js/modules/agico-claims/domain/claims.js';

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
      status: 'paid',
      folio: '000001',
      employee_name: 'TEST A',
      patient_name: 'TEST B',
      employee_cnic: '',
      patient_cnic: '',
      amount: '1250.5',
    };
    expect(changes(claim, form)).toEqual({ status: 'paid' });
    expect(() => changes(claim, { ...form, employee_cnic: '123' })).toThrow('13 digits');
  });
});

describe('AGICO screens', () => {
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
