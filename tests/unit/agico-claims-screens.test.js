// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  byMonth,
  changes,
  cnicSuggestion,
  filterClaims,
  importAge,
  isPortalProblem,
  missing,
  needsAction,
  portalCounts,
  portalSummary,
  reasons,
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
  savePortalRows: vi.fn(async () => ({ saved: 1, kept: 0 })),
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

describe('AGICO what needs action', () => {
  const rows = [{ claim_no: claim.claim_no, portal_status: 'REJECTED' }];
  const joined = withPortal([claim, other], rows);

  it('lists only the things that have something to do', () => {
    const list = needsAction(joined, [{ status: 'failed' }, { status: 'saved' }]);
    expect(list.map((x) => [x.key, x.count])).toEqual([
      ['rejected', 1],
      ['review', 1],
      ['emails', 1],
    ]);
    expect(list[0].portal).toBe('REJECTED');
    expect(needsAction([], [])).toEqual([]);
  });
  it('adds the money at each portal status and drops empty ones', () => {
    expect(portalSummary(joined)).toEqual([
      { status: 'REJECTED', count: 1, total: 125050 },
      { status: 'Not checked', count: 1, total: 10000 },
    ]);
  });
  it('says in words why a claim needs review', () => {
    expect(reasons({ ...claim, warnings: ['two_different_approvals'] })).toEqual([
      'Two approvals give different amounts',
      'Missing: employee CNIC',
    ]);
  });
  it('counts whole days since the last e-mail was saved', () => {
    const now = new Date('2026-09-06T01:00:00Z');
    expect(importAge([{ created_at: '2026-09-02T00:00:00Z' }], now)).toEqual({ latest: '2026-09-02T00:00:00Z', days: 4 });
    expect(importAge([], now)).toBeNull();
  });
});

const draw = async (name, permissions = ['agico.view']) => {
  const el = document.createElement('div');
  const { mount } = await import(`../../js/modules/agico-claims/ui/${name}.js`);
  const leave = await mount(el, { ctx: { permissions } });
  return { el, leave };
};

describe('AGICO screens', () => {
  it('starts the overview with what needs action and where the money is', async () => {
    const { el, leave } = await draw('dashboard');
    for (const words of ['Needs action', 'Rejected on portal', 'On the AGICO portal', '₨ 1,251']) expect(el.textContent).toContain(words);
    expect(el.querySelector('.ag-bad').textContent).toBe('REJECTED');
    leave();
  });
  it('reads a chosen claim file, shows what it says, then saves it', async () => {
    const { toXlsx } = await import('../../js/shared/xlsx.js');
    const { savePortalRows } = await import('../../js/modules/agico-claims/data/api.js');
    const table = [
      ['CHQ NO', 'GOP / CLAIM NO', 'STATUS', 'CLAIM_STATUS', 'HPD_BILL_AMOUNT', 'HPD_PAID_AMOUNT', 'CHQ AMT', 'BUNCH_NO'],
      ['TEST-9', '209901HI000001', 'CHEQUE RECEIVED', 'V', 10, 10, 10, 'B1'],
    ];
    const bytes = toXlsx([{ name: 'Hospital payments', table }]);
    const viewer = await draw('dashboard');
    expect(viewer.el.querySelector('#ag-files')).toBeNull();
    viewer.leave();
    const { el, leave } = await draw('dashboard', ['agico.view', 'agico.edit']);
    document.body.append(el);
    Object.defineProperty(el.querySelector('#ag-files'), 'files', {
      value: [{ name: 'claims.xlsx', arrayBuffer: async () => bytes.slice().buffer }],
    });
    el.querySelector('[data-act="portalRead"]').click();
    await vi.waitFor(() => expect(el.textContent).toContain('1 of your claims are in the files'));
    el.querySelector('[data-act="portalSave"]').click();
    await vi.waitFor(() => expect(savePortalRows).toHaveBeenCalledWith([expect.objectContaining({ cheque_no: 'TEST-9' })]));
    leave();
    el.remove();
  });
  it('hands the chosen portal status to the claims page once', async () => {
    const first = await draw('dashboard');
    first.el.querySelector('[data-act="goPortal"]').click();
    expect(location.hash).toBe('#/agico/claims');
    first.leave();
    const second = await draw('claims');
    expect(second.el.querySelector('[data-act="portal"][aria-pressed="true"]').dataset.portal).toBe('REJECTED');
    second.leave();
    const third = await draw('claims');
    expect(third.el.querySelector('[data-act="portal"][aria-pressed="true"]').dataset.portal).toBe('');
    third.leave();
  });
  it('shows one portal status on a row, and the account and cheque once opened', async () => {
    const { el, leave } = await draw('claims');
    const row = el.querySelector('[data-act="open"]');
    expect(row.textContent).toContain('REJECTED');
    expect(row.textContent).not.toContain('Cheque');
    row.click();
    await vi.waitFor(() => expect(el.textContent).toContain('History'));
    for (const words of ['Account 2', 'Cheque TEST-1', 'Updated 3 Sept 2026']) expect(el.textContent).toContain(words);
    expect(el.querySelector('form')).toBeNull();
    leave();
  });
  it('has one status switch and never shows the old status', async () => {
    const { el, leave } = await draw('claims', ['agico.view', 'agico.edit']);
    el.querySelector('[data-act="open"]').click();
    await vi.waitFor(() => expect(el.textContent).toContain('History'));
    expect(el.querySelectorAll('[role="group"][aria-label="Status"]')).toHaveLength(1);
    expect(el.querySelector('[data-filter="status"], [name="status"]')).toBeNull();
    expect(el.textContent).not.toContain('approved');
    leave();
  });
  it('keeps the correction form folded until asked for', async () => {
    const { el, leave } = await draw('claims', ['agico.view', 'agico.edit']);
    el.querySelector('[data-act="open"]').click();
    await vi.waitFor(() => expect(el.textContent).toContain('History'));
    const fold = el.querySelector('form').closest('details');
    expect(fold.open).toBe(false);
    expect(fold.querySelector('summary').textContent).toBe('Correct details');
    leave();
  });
  it('offers mark all as reviewed only with the edit permission', async () => {
    const viewer = await draw('review');
    expect(viewer.el.querySelector('[data-act="markAll"]')).toBeNull();
    viewer.leave();
    const editor = await draw('review', ['agico.view', 'agico.edit']);
    expect(editor.el.querySelector('[data-act="markAll"]')).not.toBeNull();
    editor.leave();
  });
  it('says why a claim is on the review page', async () => {
    const { el, leave } = await draw('review');
    expect(el.textContent).toContain('Missing: employee CNIC');
    leave();
  });

  it.each(['dashboard', 'claims', 'review', 'mail'])('%s draws, with e-mail text escaped', async (name) => {
    const { el, leave } = await draw(name);
    expect(el.textContent).not.toContain('Loading');
    expect(el.querySelector('b')).toBeNull();
    expect(el.querySelector('h1')).not.toBeNull();
    leave();
  });
});
