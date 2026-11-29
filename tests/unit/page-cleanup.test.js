// @vitest-environment jsdom
// Pages hand the shell a clean-up function from mount(): leaving the page switches its timers and window listeners off at once,
// and showing a new screen inside the same page first ends the screen it replaces. Real pages, database layer replaced.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../js/modules/audit/ui/scanner.js', () => ({ openScanner: vi.fn(() => ({ close() {} })) }));
vi.mock('../../js/modules/audit/ui/scanEngine.js', () => ({ warmEngine: vi.fn(async () => 'native') }));
vi.mock('../../js/modules/audit/data/api.js', () => ({
  myAssignments: vi.fn(),
  myItems: vi.fn(),
  countBatch: vi.fn(async (_a, events) => ({ accepted: events.length, duplicates: 0 })),
  submitCount: vi.fn(async () => ({ revision: 1 })),
  scanBatch: vi.fn(async (events) => ({ saved: events.length, duplicates: 0, rejected: 0 })),
  barcodeMirrorPage: vi.fn(async () => []),
  listBarcodes: vi.fn(async () => []),
  barcodeProducts: vi.fn(async () => []),
}));
const api = await import('../../js/modules/audit/data/api.js');
const { mount: mountCount } = await import('../../js/modules/audit/ui/count.js');
const { mount: mountCenter } = await import('../../js/modules/audit/ui/barcode.js');
const { createMemoryStore, useStore } = await import('../../js/modules/audit/data/outboxStore.js');
const { createMemoryBarcodeStore, useBarcodeStore } = await import('../../js/modules/audit/data/barcodeStore.js');
const { setView } = await import('../../js/modules/audit/domain/nav.js');

const asg = {
  assignment_id: 'asg1',
  engagement_id: 'e1',
  engagement_name: 'Spring audit',
  round_id: 'r1',
  round_number: 1,
  round_suffix: null,
  round_state: 'counting',
  status: 'assigned',
  method: 'auto-company',
  template_name: null,
  items: 1,
  counted: 0,
  counting_method: 'hybrid',
};
const row = {
  round_item_id: 'i1',
  item_position: 1,
  code: 'A1',
  company: 'Acme',
  name: 'Alpha one',
  system_qty: 10,
  retail_price: 10,
  counted_qty: null,
  auto_matched: false,
  note: '',
  confirmed_same: false,
};
const COUNTER = { permissions: ['audit.count'] };
const ADMIN = { permissions: ['audit.barcode_admin'] };

let addSpy, removeSpy, setSpy, clearSpy;
beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  sessionStorage.clear();
  vi.clearAllMocks();
  useStore(createMemoryStore());
  useBarcodeStore(createMemoryBarcodeStore());
  setView({ assignment: 'asg1' });
  api.myAssignments.mockResolvedValue([asg]);
  api.myItems.mockResolvedValue([row]);
  addSpy = vi.spyOn(window, 'addEventListener');
  removeSpy = vi.spyOn(window, 'removeEventListener');
  setSpy = vi.spyOn(globalThis, 'setInterval');
  clearSpy = vi.spyOn(globalThis, 'clearInterval');
});
afterEach(() => vi.restoreAllMocks());

const root = () => document.getElementById('root');
const onlineAdds = () => addSpy.mock.calls.filter((c) => c[0] === 'online').map((c) => c[1]);
const onlineRemoves = () => removeSpy.mock.calls.filter((c) => c[0] === 'online').map((c) => c[1]);

describe('audit counting page', () => {
  it('returns a clean-up that stops its background sending: the online listener and the timer', async () => {
    const leave = await mountCount(root(), { ctx: COUNTER });
    expect(typeof leave).toBe('function');
    const [handler] = onlineAdds();
    const timer = setSpy.mock.results.at(-1).value;
    expect(onlineRemoves()).not.toContain(handler); // still on the page
    leave();
    expect(onlineRemoves()).toContain(handler);
    expect(clearSpy).toHaveBeenCalledWith(timer);
  });
  it('calling the clean-up twice is harmless', async () => {
    const leave = await mountCount(root(), { ctx: COUNTER });
    leave();
    expect(() => leave()).not.toThrow();
  });
  it('showing the screen again in the same page first ends the earlier screen (no stacked listeners or timers)', async () => {
    await mountCount(root(), { ctx: COUNTER });
    const [first] = onlineAdds();
    const firstTimer = setSpy.mock.results.at(-1).value;
    expect(onlineRemoves()).not.toContain(first);
    await mountCount(root(), { ctx: COUNTER });
    expect(onlineRemoves()).toContain(first);
    expect(clearSpy).toHaveBeenCalledWith(firstTimer);
  });
});

describe('audit Barcode Center page', () => {
  it('returns a clean-up that removes its online listener', async () => {
    setView({});
    const leave = await mountCenter(root(), { ctx: ADMIN });
    expect(typeof leave).toBe('function');
    const [handler] = onlineAdds();
    expect(handler).toBeTypeOf('function');
    leave();
    expect(onlineRemoves()).toContain(handler);
  });
});
