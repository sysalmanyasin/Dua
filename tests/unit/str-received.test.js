// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isFromWarehouse, lineBatches, recentDates, summarizeReceived } from '../../js/modules/str/domain/received.js';

const row = (o) => ({ direction: 'in', stage: 'received', dispatch_branch: 'WAREHOUSE', line_count: 1, ...o });
const api = {
  receivedHeaders: vi.fn(),
  linesFor: vi.fn(),
  lineCosts: vi.fn(),
};
vi.mock('../../js/modules/str/data/api.js', () => api);
const { mountReceived } = await import('../../js/modules/str/ui/received.js');
const { toHeader } = await import('../../js/modules/str/domain/mapping.js');

const line = (strId, qty, price) => ({
  str_id: strId,
  str_item_id: 1,
  str_qty: qty,
  dispatch_qty: qty,
  receive_qty: qty,
  product_price: price,
});

describe('received-from-warehouse maths', () => {
  it('takes today and the two days before, across a month end', () => {
    expect(recentDates('2026-12-01')).toEqual(['2026-12-01', '2026-11-30', '2026-11-29']);
  });
  it('counts only incoming transfers from a warehouse', () => {
    const h = (dispatchBranch, direction = 'in') => ({ dispatchBranch, direction });
    expect(isFromWarehouse(h('WAREHOUSE-2'))).toBe(true);
    expect(isFromWarehouse(h('Due & Return'))).toBe(false);
    expect(isFromWarehouse(h('WAREHOUSE', 'out'))).toBe(false);
  });
  it('keeps each read under the line and STR limits', () => {
    const hs = [1, 2, 3].map((strId) => ({ strId, lineCount: 500 }));
    expect(lineBatches(hs)).toEqual([[1], [2], [3]]);
    expect(
      lineBatches(
        hs.map((h) => ({ ...h, lineCount: 1 })),
        900,
        2,
      ),
    ).toEqual([[1, 2], [3]]);
    expect(lineBatches([])).toEqual([]);
  });
  it('shows an empty day as zero and treats a missing quantity as nothing', () => {
    const out = summarizeReceived({
      dates: ['2026-12-12'],
      received: [],
      awaiting: [{ strId: 1 }],
      lines: [{ strId: 1, itemId: 1, dispatchQty: null, productPrice: 9 }],
      costs: null,
    });
    expect(out.days[0]).toMatchObject({ strs: 0, retail: 0, sources: [] });
    expect(out.awaiting).toMatchObject({ strs: 1, retail: 0 });
  });
});

describe('received-from-warehouse card', () => {
  let box;
  const feed = [
    row({ str_id: 9, stage: 'dispatched' }),
    row({ str_id: 8, stage: 'awaited' }),
    row({ str_id: 7, stage: 'dispatched', dispatch_branch: 'Due & Return' }),
  ].map(toHeader);
  beforeEach(() => {
    box = document.createElement('div');
    api.receivedHeaders.mockResolvedValue([
      row({ str_id: 1, receive_date: '2026-12-11' }),
      row({ str_id: 2, receive_date: '2026-12-11', dispatch_branch: 'WAREHOUSE-2' }),
      row({ str_id: 3, receive_date: '2026-12-10' }),
    ]);
    api.linesFor.mockResolvedValue([line(1, 10, 100), line(2, 2, 50), line(3, 1, 500), line(9, 3, 1000)]);
    api.lineCosts.mockResolvedValue([
      { str_id: 1, str_item_id: 1, cost_price: 80 },
      { str_id: 9, str_item_id: 1, cost_price: 700 },
    ]);
  });
  const text = (sel) => [...box.querySelectorAll(sel)].map((r) => r.textContent.replace(/\s+/g, ' ').trim());

  it('totals each day, each warehouse, three days, and what is still awaited', async () => {
    await mountReceived(box, feed, '2026-12-12');
    expect(api.receivedHeaders).toHaveBeenCalledWith({ from: '2026-12-10', to: '2026-12-12' });
    expect(text('.str-group')).toEqual(['Today 12 Dec 0 0 0', 'Fri 11 Dec 2 1,100 800', 'Thu 10 Dec 1 500 0']);
    expect(text('tbody tr:not(.str-group)')).toContain('WAREHOUSE-2 1 100 0');
    expect(text('tfoot tr')).toEqual(['3-day total 3 1,600 800']);
    expect(box.textContent.replace(/\s+/g, ' ')).toContain('1 STR, retail ₨3,000, cost ₨2,100.');
  });
  it('leaves cost out for someone who may not see it', async () => {
    api.lineCosts.mockResolvedValue(null);
    await mountReceived(box, feed, '2026-12-12');
    expect(box.textContent).not.toMatch(/cost/i);
    expect(text('tfoot tr')).toEqual(['3-day total 3 1,600']);
  });
  it('says so when it cannot load', async () => {
    api.receivedHeaders.mockRejectedValue(new Error('down'));
    await mountReceived(box, feed, '2026-12-12');
    expect(box.textContent).toMatch(/Could not load the warehouse receipts/);
  });
});
