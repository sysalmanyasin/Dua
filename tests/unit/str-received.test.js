// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lineBatches, summarizeReceived } from '../../js/modules/str/domain/received.js';

const row = (o) => ({ direction: 'in', stage: 'received', dispatch_branch: 'WAREHOUSE', line_count: 1, ...o });
const api = {
  receivedHeaders: vi.fn(),
  linesFor: vi.fn(),
  lineCosts: vi.fn(),
};
vi.mock('../../js/modules/str/data/api.js', () => api);
const { mountReceived } = await import('../../js/modules/str/ui/received.js');

const line = (strId, qty, price) => ({
  str_id: strId,
  str_item_id: 1,
  str_qty: qty,
  dispatch_qty: qty,
  receive_qty: qty,
  product_price: price,
});

describe('received-from-warehouse maths', () => {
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
  it('treats a missing quantity as nothing', () => {
    const out = summarizeReceived({
      date: '2026-12-11',
      received: [{ strId: 1, dispatchBranch: 'WAREHOUSE' }],
      lines: [{ strId: 1, itemId: 1, receiveQty: null, productPrice: 9 }],
      costs: null,
    });
    expect(out.total).toMatchObject({ strs: 1, retail: 0 });
  });
});

describe('received-from-warehouse card', () => {
  let box;
  beforeEach(() => {
    box = document.createElement('div');
    api.receivedHeaders.mockResolvedValue([
      row({ str_id: 1, receive_date: '2026-12-11' }),
      row({ str_id: 2, receive_date: '2026-12-11', dispatch_branch: 'WAREHOUSE-2' }),
    ]);
    api.linesFor.mockResolvedValue([line(1, 10, 100), line(2, 2, 50)]);
    api.lineCosts.mockResolvedValue([{ str_id: 1, str_item_id: 1, cost_price: 80 }]);
  });
  const text = (sel) => [...box.querySelectorAll(sel)].map((r) => r.textContent.replace(/\s+/g, ' ').trim());

  it('totals yesterday by warehouse', async () => {
    await mountReceived(box, '2026-12-12');
    expect(api.receivedHeaders).toHaveBeenCalledWith({ from: '2026-12-11', to: '2026-12-11' });
    expect(box.textContent).toContain('Yesterday, Fri 11 Dec.');
    expect(text('tbody tr')).toEqual(['WAREHOUSE 1 1,000 800', 'WAREHOUSE-2 1 100 0']);
    expect(text('tfoot tr')).toEqual(['Total 2 1,100 800']);
    expect(box.textContent).not.toMatch(/awaiting/i);
  });
  it('leaves cost out for someone who may not see it', async () => {
    api.lineCosts.mockResolvedValue(null);
    await mountReceived(box, '2026-12-12');
    expect(box.textContent).not.toMatch(/cost/i);
    expect(text('tfoot tr')).toEqual(['Total 2 1,100']);
  });
  it('says so when nothing was received yesterday', async () => {
    api.receivedHeaders.mockResolvedValue([]);
    await mountReceived(box, '2026-12-12');
    expect(box.querySelector('table')).toBeNull();
    expect(box.textContent).toMatch(/Nothing was received from a warehouse yesterday/);
  });
  it('says so when it cannot load', async () => {
    api.receivedHeaders.mockRejectedValue(new Error('down'));
    await mountReceived(box, '2026-12-12');
    expect(box.textContent).toMatch(/Could not load the warehouse receipts/);
  });
});
