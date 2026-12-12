// Stock received from the warehouses on one day (the card shows yesterday). Pure.
// Quantities are loose units and product_price is the price of one loose unit, so a value is simply qty x price.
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

// { [strId]: { strs: 1, retail, cost } }. `costs` maps "strId:itemId" to unit cost.
function valueByStr(headers, lines, costs) {
  const out = new Map(headers.map((h) => [h.strId, { strs: 1, retail: 0, cost: 0 }]));
  for (const l of lines) {
    const v = out.get(l.strId);
    if (!v) continue;
    const n = l.receiveQty ?? 0;
    v.retail += n * l.productPrice;
    v.cost += n * (costs?.get(`${l.strId}:${l.itemId}`) ?? 0);
  }
  return out;
}

// received: STR headers received on `date`, split by the warehouse that sent them.
export function summarizeReceived({ date, received, lines, costs }) {
  const got = valueByStr(received, lines, costs);
  const total = empty();
  const bySource = new Map();
  for (const h of received) {
    if (!bySource.has(h.dispatchBranch)) bySource.set(h.dispatchBranch, { name: h.dispatchBranch, ...empty() });
    add(bySource.get(h.dispatchBranch), got.get(h.strId));
    add(total, got.get(h.strId));
  }
  return { date, total, sources: [...bySource.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}
