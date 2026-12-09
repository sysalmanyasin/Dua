// Pure rules for "Ask Candela": form checks, freshness and how each report's rows are laid out. The database checks everything again.
export const ONLINE_MS = 120_000; // the poller checks in every few seconds, every minute; two minutes is also how long a request waits
export const STALE_MS = 5 * 60_000; // an answer older than this is no longer "now"
export const GIVE_UP_MS = 150_000;

export const isOnline = (lastSeenAt, now = Date.now()) => Boolean(lastSeenAt) && now - Date.parse(lastSeenAt) < ONLINE_MS;
export const isStale = (extractedAt, now = Date.now()) => now - Date.parse(extractedAt) > STALE_MS;

// A computer that got a new token leaves an old switched-off entry with the same name. Hide it while a working one exists.
export const visibleDevices = (devices) => (devices ?? []).filter((d) => d.enabled || !devices.some((o) => o.enabled && o.name === d.name));

// An empty value in a text column (for example a return reason nobody typed) shows as a dash.
export const textCell = (value) => (value === null || value === undefined || String(value).trim() === '' ? '—' : value);

export function ago(iso, now = Date.now()) {
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.floor(h / 24)} days ago`;
}

// Returns { params } or { error } for the chosen report.
export function buildParams(report, form, today) {
  const params = {};
  if (report.params.code) {
    const code = String(form.code ?? '').trim();
    if (!code) return { error: 'Enter the product code.' };
    params.code = code;
  }
  const { from, to } = form;
  if (!from || !to) return { error: 'Choose both dates.' };
  if (to < from) return { error: 'The end date is before the start date.' };
  if (to > today) return { error: 'The end date is in the future.' };
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (report.max_days && days > report.max_days) return { error: `Choose at most ${report.max_days} days for this report.` };
  return { params: { ...params, from, to } };
}

// kind: text | day | money | qty. `sum` columns are totalled under the table.
export const COLUMNS = {
  sales_range: [
    ['saleDay', 'Day', 'day'],
    ['totalSale', 'Total', 'money', 'sum'],
    ['cashSale', 'Cash', 'money', 'sum'],
    ['cardSale', 'Card', 'money', 'sum'],
    ['creditSale', 'Credit', 'money', 'sum'],
    ['receipts', 'Receipts', 'qty', 'sum'],
  ],
  returns_by_date: [
    ['returnedAt', 'Time', 'text'],
    ['productName', 'Product', 'text'],
    ['qty', 'Qty', 'qty', 'sum'],
    ['value', 'Value', 'money', 'sum'],
    ['invoiceNo', 'Invoice', 'text'],
    ['userName', 'User', 'text'],
    ['reason', 'Reason', 'text'],
  ],
  product_ledger: [
    ['movedAt', 'Time', 'text'],
    ['moveType', 'Type', 'text'],
    ['change', 'Change', 'qty'],
    ['balance', 'Balance', 'qty'],
    ['refNo', 'Ref', 'text'],
    ['branch', 'Branch', 'text'],
    ['comments', 'Comments', 'text'],
  ],
};

export const totals = (columns, rows) =>
  Object.fromEntries(columns.filter((c) => c[3] === 'sum').map(([key]) => [key, rows.reduce((n, r) => n + (Number(r[key]) || 0), 0)]));
