// Pure salary and generic rules. The database functions (0104_mgmt_salary.sql) are the authority; this file repeats them for
// live previews and is tested against the SAME fixtures (tests/fixtures/manager-salary-cases.json, manager-generic-cases.json).
// Whole rupees, rounded exactly like JavaScript Math.round (halves go up, also for negatives): floor(x + 0.5).
import { fromPaisa, toPaisa } from './credit.js';

export function rup(x) {
  const r = Math.floor((toPaisa(x) + 50) / 100);
  return r === 0 ? 0 : r; // never -0
}

// Sum a list of rupee amounts exactly (in paisa), as rupees.
export const sumAmounts = (list) => fromPaisa(list.reduce((s, a) => s + toPaisa(a), 0));

// round(x * rate) in whole rupees. rate is a fraction with at most 5 decimals (0.045 = 4.5%). Integer maths, so 2,500 at 4.5%
// is exactly 112.5 -> 113 and a negative result is floored (like floor(x + 0.5) in the database), never truncated.
export function rupTimes(x, rate) {
  const units = BigInt(Math.round(Number(rate) * 100000));
  const num = BigInt(rup(x)) * units + 50000n;
  let q = num / 100000n;
  if (num < 0n && num % 100000n !== 0n) q -= 1n;
  return Number(q) === 0 ? 0 : Number(q);
}

export function genericRow({ sale, extra = 0, rate }) {
  const incentive = rupTimes(sale, rate);
  const fin = incentive + rup(extra);
  return { incentive, final: fin === 0 ? 0 : fin };
}

// extras: [{ sign: 1 | -1, amount }]. Every figure is rounded to a whole rupee on its own, then combined.
export function salaryNet({ ho, advance = 0, generic = 0, extras = [] }) {
  const customs = extras.reduce((s, c) => s + c.sign * rup(c.amount), 0);
  const net = rup(ho) - rup(advance) + rup(generic) + customs;
  return net === 0 ? 0 : net;
}

// What closing the month takes back from Staff Credit, and what carries forward (0115_mgmt_auto_recovery.sql repeats this).
//   owed = previous balance + this month's credit entries (the salary advance); recoverable = HO salary + generic + custom columns,
//   never below zero. recovered = the smaller of the two (never below zero). The generic goes first ("less generic"), the rest is
//   the salary deduction, and whatever is not recovered carries to next month. Same cases as the database: manager-recovery-cases.json.
export function salaryRecovery({ owed = 0, ho = 0, generic = 0, extras = [] }) {
  const owe = rup(owed);
  const gen = rup(generic);
  const can = Math.max(0, salaryNet({ ho, advance: 0, generic: gen, extras }));
  const recovered = Math.max(0, Math.min(owe, can));
  const lessGeneric = Math.min(recovered, Math.max(0, gen));
  const fix = (n) => (n === 0 ? 0 : n); // never -0
  return {
    owed: owe,
    recoverable: can,
    recovered: fix(recovered),
    lessGeneric: fix(lessGeneric),
    salaryDeduction: fix(recovered - lessGeneric),
    carry: fix(owe - recovered),
  };
}

// What to flag on screen (MGR-16): the saved figures of a closed month versus the live ones, and (closed month only) the
// deductions posted on Staff Credit versus what closing should have taken back. `plan` is salaryRecovery() of the row.
export function salaryFlags(row, plan = null) {
  const posted = rup(row.credit_deduction) + rup(row.generic_deduction ?? 0);
  return {
    advanceChanged: Boolean(row.closed) && rup(row.advance) !== rup(row.advance_live),
    genericChanged: Boolean(row.closed) && rup(row.generic) !== rup(row.generic_live),
    creditDiffers: Boolean(row.closed) && plan !== null && posted !== plan.recovered,
  };
}

export const percent = (rate) => `${Number((Number(rate) * 100).toFixed(3))}%`;
export const rateFromPercent = (pct) => Number((Number(pct) / 100).toFixed(5));
