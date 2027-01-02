// The claim files downloaded from the AGICO portal ("hospital-claims.xlsx", one per portal account). Pure: no DOM, no network.
// Rows are the typed cells of workspace/domain/xlsxRead.js. Only claim numbers, states and money are taken: no names.

const NEEDED = ['GOP / CLAIM NO', 'CHQ NO', 'STATUS', 'CLAIM_STATUS', 'HPD_BILL_AMOUNT', 'HPD_PAID_AMOUNT', 'CHQ AMT', 'BUNCH_NO'];
const RANK = { 'Pending bill': 1, 'UNDER PROCESS': 2, REJECTED: 3, 'CHEQUE GENERATED': 4 };

const text = (cell) => (cell?.value === null || cell?.value === undefined ? '' : String(cell.value).trim());
const sum = (values) => {
  const numbers = values.filter((v) => v !== '').map((v) => Number(v.replace(/,/g, '')));
  return numbers.length && numbers.every(Number.isFinite) ? Math.round(numbers.reduce((a, b) => a + b, 0) * 100) / 100 : null;
};
const joined = (values) => [...new Set(values.filter(Boolean))].join(', ') || null;

// One file -> Map of claim number -> its rows. Throws with words a person can act on.
export function claimRows(rows) {
  const head = (rows[0] ?? []).map((cell) => text(cell).toUpperCase());
  const missing = NEEDED.filter((name) => !head.includes(name));
  if (missing.length) throw new Error(`This is not a portal claim file. Missing column: ${missing.join(', ')}.`);
  const out = new Map();
  for (const row of rows.slice(1)) {
    const record = Object.fromEntries(NEEDED.map((name) => [name, text(row[head.indexOf(name)])]));
    const claim = record['GOP / CLAIM NO'].toUpperCase();
    if (!claim) continue;
    if (!out.has(claim)) out.set(claim, []);
    out.get(claim).push(record);
  }
  if (!out.size) throw new Error('This file has no claims.');
  return out;
}

const statusOf = (records) => {
  if (records.some((r) => r['CHQ NO'])) return 'CHEQUE GENERATED';
  if (records.some((r) => r.STATUS.toUpperCase() === 'REJECTED')) return 'REJECTED';
  return records.some((r) => r.BUNCH_NO) ? 'UNDER PROCESS' : 'Pending bill';
};

// A claim can have several rows (separate cheques): their amounts add up.
const saved = (claim, records) => {
  const status = statusOf(records);
  return {
    claim_no: claim,
    portal_status: status,
    portal_list: status === 'Pending bill' ? 'pending' : 'completed',
    status_raw: joined(records.map((r) => r.STATUS)),
    bill_status_raw: joined(records.map((r) => r.CLAIM_STATUS)),
    approved_amount: sum(records.map((r) => r.HPD_PAID_AMOUNT)),
    bill_amount: sum(records.map((r) => r.HPD_BILL_AMOUNT)),
    paid_amount: sum(records.map((r) => r['CHQ AMT'])),
    cheque_no: joined(records.map((r) => r['CHQ NO'])),
    bunch_no: joined(records.map((r) => r.BUNCH_NO)),
  };
};

// Several files -> one row per claim we hold. A claim in both accounts' files takes the one that has gone furthest.
export function portalRows(files, claims) {
  const ours = new Set(claims.map((c) => c.claim_no));
  const best = new Map();
  const inFiles = new Set();
  for (const file of files) {
    for (const [claim, records] of file) {
      inFiles.add(claim);
      if (!ours.has(claim)) continue;
      const row = saved(claim, records);
      if (!best.has(claim) || RANK[row.portal_status] > RANK[best.get(claim).portal_status]) best.set(claim, row);
    }
  }
  const rows = [...best.values()];
  const counts = new Map();
  for (const row of rows) counts.set(row.portal_status, (counts.get(row.portal_status) ?? 0) + 1);
  return {
    rows,
    counts: [...counts],
    notInFiles: [...ours].filter((claim) => claim && !best.has(claim)).length,
    notInSystem: [...inFiles].filter((claim) => !ours.has(claim)).length,
  };
}
