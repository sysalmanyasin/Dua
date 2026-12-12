// Stock received from the warehouses over the last few days, and what is still on the way. Pure.
// Quantities are loose units and product_price is the price of one loose unit, so a value is simply qty x price.
import { addDays } from '../../../shared/format.js';

export const RECENT_DAYS = 3;

// Today and the days before it, newest first.
export const recentDates = (today, n = RECENT_DAYS) => Array.from({ length: n }, (_, i) => addDays(today, -i));

export const isFromWarehouse = (h) => h.direction === 'in' && /^warehouse/i.test(h.dispatchBranch.trim());

// Splits STRs into reads that stay under the database's 1,000-row answer limit, and under str_line_costs' 100 STRs a call.
export function lineBatches(headers, maxLines = 900, maxIds = 100) {
  const out = [];
  let ids = [];
  let count = 0;
  for (const h of headers) {
    if (ids.length && (ids.length >= maxIds || count + h.lineCount > maxLines)) {
      out.push(ids);
      ids = [];
      count = 0;
    }
    ids.push(h.strId);
    count += h.lineCount;
  }
  if (ids.length) out.push(ids);
  return out;
}

const empty = () => ({ strs: 0, retail: 0, cost: 0 });
const add = (into, v) => {
  into.strs += v.strs;
  into.retail += v.retail;
  into.cost += v.cost;
};

// { [strId]: { strs: 1, retail, cost } }. `qty` picks which quantity is valued; `costs` maps "strId:itemId" to unit cost.
function valueByStr(headers, lines, costs, qty) {
  const out = new Map(headers.map((h) => [h.strId, { strs: 1, retail: 0, cost: 0 }]));
  for (const l of lines) {
    const v = out.get(l.strId);
    if (!v) continue;
    const n = l[qty] ?? 0;
    v.retail += n * l.productPrice;
    v.cost += n * (costs?.get(`${l.strId}:${l.itemId}`) ?? 0);
  }
  return out;
}

// received: STR headers received on one of `dates`; awaiting: dispatched to us and not received yet.
export function summarizeReceived({ dates, received, awaiting, lines, costs }) {
  const got = valueByStr(received, lines, costs, 'receiveQty');
  const total = empty();
  const days = dates.map((date) => {
    const day = { date, ...empty(), sources: [] };
    const bySource = new Map();
    for (const h of received.filter((x) => x.receiveDate === date)) {
      if (!bySource.has(h.dispatchBranch)) bySource.set(h.dispatchBranch, { name: h.dispatchBranch, ...empty() });
      add(bySource.get(h.dispatchBranch), got.get(h.strId));
      add(day, got.get(h.strId));
    }
    day.sources = [...bySource.values()].sort((a, b) => a.name.localeCompare(b.name));
    add(total, day);
    return day;
  });
  const pending = empty();
  for (const v of valueByStr(awaiting, lines, costs, 'dispatchQty').values()) add(pending, v);
  return { days, total, awaiting: pending };
}
