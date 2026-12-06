// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { one } from '../../js/shared/query.js';
import { initToasts, toast } from '../../js/shared/toast.js';
import { addDays } from '../../js/shared/format.js';
import { toast as salesToast } from '../../js/modules/sales/ui/parts.js';
import { toast as auditToast } from '../../js/modules/audit/ui/parts.js';
import { toast as managerToast } from '../../js/modules/manager/ui/parts.js';
import { toast as closingToast } from '../../js/modules/closing/ui/parts.js';
import { addDays as slotsAddDays } from '../../js/modules/closing/domain/slots.js';
import { addDays as candelaAddDays } from '../../js/modules/candela-sales/domain/summary.js';
import { addDays as attendanceAddDays } from '../../js/modules/manager/domain/attendance.js';

describe('one(): a database error is an exception, everywhere', () => {
  it('returns the data', async () => {
    expect(await one(Promise.resolve({ data: [1, 2], error: null }))).toEqual([1, 2]);
    expect(await one(Promise.resolve({ data: null, error: null }))).toBeNull();
  });
  it('throws the very error the database gave', async () => {
    const error = { code: '42501', message: 'not allowed' };
    await expect(one(Promise.resolve({ data: null, error }))).rejects.toBe(error);
  });
});

describe('toast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });
  afterEach(() => vi.useRealTimers());

  it('announces an error at once (role=alert) and an ordinary message politely', () => {
    toast('Saved');
    toast('Could not save', 'error');
    const [ok, bad] = document.querySelectorAll('#toasts > .toast');
    expect(document.getElementById('toasts').getAttribute('aria-live')).toBe('polite');
    expect(ok.getAttribute('role')).toBeNull();
    expect(bad.getAttribute('role')).toBe('alert');
    expect(bad.className).toBe('toast toast-error');
  });
  it('a message removes itself after 5 s; an error stays until it is dismissed', () => {
    toast('Saved');
    toast('Could not save', 'error');
    vi.advanceTimersByTime(5000);
    expect(document.querySelectorAll('.toast')).toHaveLength(1);
    vi.advanceTimersByTime(60_000);
    expect(document.querySelectorAll('.toast-error')).toHaveLength(1);
    document.querySelector('.toast-x').click();
    expect(document.querySelectorAll('.toast')).toHaveLength(0);
  });
  it('the dismiss button has a name, and only the three newest errors are kept', () => {
    for (let i = 1; i <= 4; i++) toast(`Problem ${i}`, 'error');
    const errors = [...document.querySelectorAll('.toast-error')];
    expect(errors).toHaveLength(3);
    expect(errors[0].querySelector('.toast-text').textContent).toBe('Problem 2');
    expect(errors[0].querySelector('.toast-x').getAttribute('aria-label')).toBe('Dismiss message');
  });
  it('the live region can exist before the first message', () => {
    initToasts();
    expect(document.getElementById('toasts').getAttribute('aria-live')).toBe('polite');
    expect(document.querySelectorAll('.toast')).toHaveLength(0);
  });
  it('is the same function in every module that used to keep its own copy (so Sales errors are announced too)', () => {
    for (const t of [salesToast, auditToast, managerToast, closingToast]) expect(t).toBe(toast);
  });
});

describe('addDays', () => {
  it('moves a calendar date across month, year and leap-day boundaries, with no time zone involved', () => {
    expect(addDays('2026-11-29', 1)).toBe('2026-11-30');
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-11-29', 0)).toBe('2026-11-29');
    expect(addDays('2026-11-29', -29)).toBe('2026-10-31');
  });
  it('is the same function the closing, candela and manager modules export', () => {
    expect(slotsAddDays).toBe(addDays);
    expect(candelaAddDays).toBe(addDays);
    expect(attendanceAddDays).toBe(addDays);
  });
});
