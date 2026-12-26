// Pure claim logic for the screens. Money is integer paisa.

export const STATUSES = ['approved', 'billed', 'paid', 'rejected'];
export const paisa = (amount) => (amount === null || amount === undefined ? 0 : Math.round(Number(amount) * 100));
export const total = (claims) => claims.reduce((sum, c) => sum + paisa(c.amount), 0);

// What the AGICO portal says, kept apart from our own status. Values are shown exactly as the checker saved them.
export const NOT_CHECKED = 'Not checked';
const PORTAL_KNOWN = ['UNDER PROCESS', 'CHEQUE GENERATED', 'REJECTED', 'Pending bill', 'Not found'];
export const portalStatus = (claim) => claim.portal?.portal_status ?? NOT_CHECKED;
export const isPortalProblem = (status) => ['REJECTED', 'NOT FOUND'].includes(status.toUpperCase());

export function withPortal(claims, rows) {
  const byNo = new Map(rows.map((r) => [r.claim_no, r]));
  return claims.map((c) => ({ ...c, portal: byNo.get(c.claim_no) ?? null }));
}

// The known values (always listed, so a zero is visible), then any other value seen, then not checked.
export function portalCounts(claims) {
  const counts = new Map(PORTAL_KNOWN.map((s) => [s, 0]));
  for (const c of claims) counts.set(portalStatus(c), (counts.get(portalStatus(c)) ?? 0) + 1);
  const unchecked = counts.get(NOT_CHECKED) ?? 0;
  counts.delete(NOT_CHECKED);
  return [...counts, [NOT_CHECKED, unchecked]].map(([status, count]) => ({ status, count }));
}

export function byMonth(claims) {
  const months = new Map();
  for (const c of claims) {
    const key = c.claim_date.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), c]);
  }
  return [...months].sort(([a], [b]) => b.localeCompare(a)).map(([month, list]) => ({ month, count: list.length, total: total(list) }));
}

// Only the portal statuses that have claims, with the money at each.
export const portalSummary = (claims) =>
  portalCounts(claims)
    .filter((x) => x.count)
    .map((x) => ({ ...x, total: total(claims.filter((c) => portalStatus(c) === x.status)) }));

// Patient CNIC is optional, so it is never "missing".
const WANTED = {
  amount: 'amount',
  folio: 'folio',
  employee_name: 'employee name',
  patient_name: 'patient name',
  employee_cnic: 'employee CNIC',
};
export const missing = (c) =>
  Object.keys(WANTED)
    .filter((k) => c[k] === null || c[k] === '')
    .map((k) => WANTED[k]);

export const WARNINGS = {
  enhancement_does_not_add_up: 'An enhancement does not add up',
  original_approval_missing: 'The first approval was not received',
  previous_amount_differs: 'An enhancement quotes a different previous amount',
  two_different_approvals: 'Two approvals give different amounts',
};
export const needsReview = (c) => !c.checked_at && (c.warnings.length > 0 || missing(c).length > 0);
export const isHeld = (e) => e.status === 'review' || e.status === 'failed';

// Why a claim is on the review page, in words.
export const reasons = (c) => [
  ...c.warnings.map((w) => WARNINGS[w] ?? w),
  ...(missing(c).length ? [`Missing: ${missing(c).join(', ')}`] : []),
];

// What a person should chase now. Anything with nothing to do is left out.
export function needsAction(claims, emails) {
  const onPortal = (key, label, wanted) => {
    const hits = claims.filter((c) => portalStatus(c).toUpperCase() === wanted);
    return { key, label, count: hits.length, portal: hits.length ? portalStatus(hits[0]) : null };
  };
  return [
    onPortal('rejected', 'Rejected on portal', 'REJECTED'),
    onPortal('notfound', 'Not found on portal', 'NOT FOUND'),
    { key: 'review', label: 'Missing details or a warning', count: claims.filter(needsReview).length },
    { key: 'emails', label: 'E-mails not processed', count: emails.filter(isHeld).length },
  ].filter((x) => x.count);
}

// Whole days since the last e-mail was saved; null when none has been.
export function importAge(emails, now = new Date()) {
  const latest = emails.reduce((max, e) => (e.created_at > max ? e.created_at : max), '');
  return latest ? { latest, days: Math.floor((now - new Date(latest)) / 86400000) } : null;
}

export function filterClaims(claims, { month = '', from = '', to = '', status = '', portal = '', text = '' } = {}) {
  const needle = text.trim().toLowerCase();
  return claims.filter(
    (c) =>
      (!month || c.claim_date.startsWith(month)) &&
      (!from || c.claim_date >= from) &&
      (!to || c.claim_date <= to) &&
      (!status || c.status === status) &&
      (!portal || portalStatus(c).toUpperCase() === portal.toUpperCase()) &&
      (!needle || [c.claim_no, c.folio, c.employee_name, c.patient_name].some((v) => v?.toLowerCase().includes(needle))),
  );
}

// An employee CNIC already on another claim of the same folio. Offered to the person, never filled in by itself.
export function cnicSuggestion(claim, claims) {
  if (claim.employee_cnic || !claim.folio || !claim.employee_name) return null;
  const found = new Set(
    claims.filter((c) => c.folio === claim.folio && c.employee_name === claim.employee_name && c.employee_cnic).map((c) => c.employee_cnic),
  );
  return found.size === 1 ? [...found][0] : null;
}

// What the correction form changed, ready for agico_claim_correct. Throws with words a person can act on.
export function changes(claim, form) {
  const out = {};
  for (const key of ['status', 'folio', 'employee_name', 'patient_name', 'employee_cnic', 'patient_cnic', 'amount']) {
    const text = String(form[key] ?? '').trim();
    let value = text === '' ? null : text;
    if (value !== null && key.endsWith('cnic')) {
      if (!/^\d{5}-?\d{7}-?\d$/.test(value)) throw new Error('A CNIC has 13 digits.');
      value = value.replace(/^(\d{5})-?(\d{7})-?(\d)$/, '$1-$2-$3');
    }
    if (value !== null && key === 'amount') {
      value = Number(value.replace(/,/g, ''));
      if (!Number.isFinite(value) || value < 0) throw new Error('The amount must be a number.');
    }
    const before = key === 'amount' && claim.amount !== null ? Number(claim.amount) : claim[key];
    if (value !== before) out[key] = value;
  }
  return out;
}

export const EXPORT_HEAD = [
  'Claim date',
  'Claim number',
  'Folio',
  'Employee',
  'Patient',
  'Employee CNIC',
  'Patient CNIC',
  'Amount (PKR)',
  'Status',
  'Last updated',
];
export const exportRows = (claims) =>
  claims.map((c) => [
    c.claim_date,
    c.claim_no,
    c.folio ?? '',
    c.employee_name ?? '',
    c.patient_name ?? '',
    c.employee_cnic ?? '',
    c.patient_cnic ?? '',
    paisa(c.amount) / 100,
    c.status,
    c.updated_at.slice(0, 10),
  ]);
