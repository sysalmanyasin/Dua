// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = { receivedHeaders: vi.fn(), linesFor: vi.fn(), lineCosts: vi.fn() };
vi.mock('../../js/modules/str/data/api.js', () => api);
const { mountReceived } = await import('../../js/modules/str/ui/received.js');

const header = { direction: 'in', stage: 'received', dispatch_branch: 'WAREHOUSE', line_count: 1, str_id: 1, receive_date: '2026-12-11' };
const line = (price) => ({ str_id: 1, str_item_id: 1, str_qty: 10, dispatch_qty: 10, receive_qty: 10, product_price: price });

describe('Received from warehouse card, look (Task 3)', () => {
  let box;
  beforeEach(() => {
    box = document.createElement('div');
    api.receivedHeaders.mockResolvedValue([header]);
    api.linesFor.mockResolvedValue([line(100)]);
    api.lineCosts.mockResolvedValue([{ str_id: 1, str_item_id: 1, cost_price: 80 }]);
  });
  it('figure headings are right-aligned like their figures', async () => {
    await mountReceived(box, '2026-12-12');
    const heads = [...box.querySelectorAll('thead th')].map((t) => [t.textContent.trim(), t.classList.contains('num')]);
    expect(heads).toEqual([
      ['From', false],
      ['STRs', true],
      ['Retail', true],
      ['Cost', true],
    ]);
  });
  it('money is written the register way: a loss in brackets, never a minus sign', async () => {
    api.linesFor.mockResolvedValue([line(-100)]);
    api.lineCosts.mockResolvedValue([{ str_id: 1, str_item_id: 1, cost_price: -80 }]);
    await mountReceived(box, '2026-12-12');
    expect(box.querySelector('tfoot').textContent.replace(/\s+/g, ' ')).toContain('(1,000)');
    expect(box.textContent).not.toMatch(/[−-]\d/);
  });
  it('someone without cost permission sees no cost heading, figure or word', async () => {
    api.lineCosts.mockResolvedValue(null);
    await mountReceived(box, '2026-12-12');
    expect(box.querySelectorAll('thead th')).toHaveLength(3);
    expect(box.textContent).not.toMatch(/cost|800/i);
  });
});
