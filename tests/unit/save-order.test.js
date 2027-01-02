// Screens that load by month or date, and what can be typed while a save is on its way. Data layers are mocked.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = Object.fromEntries(
  [
    'genericMonth',
    'genericSave',
    'ratesList',
    'salaryMonth',
    'salaryColumns',
    'salarySave',
    'pettyMonth',
    'pettySave',
    'incentiveMonth',
    'incentiveSave',
    'creditMonth',
    'inboxMonths',
    'tallyAccounts',
    'tallyGet',
    'tallyList',
    'tallySave',
    'creditAdd',
    'sheetClose',
    'pettyCopy',
  ].map((n) => [n, vi.fn()]),
);
vi.mock('../../js/modules/manager/data/api.js', () => api);
const desk = { listProducts: vi.fn(), saveInvoice: vi.fn(), getInvoice: vi.fn() };
vi.mock('../../js/modules/invoice-desk/data/api.js', () => desk);

const tick = () => new Promise((r) => setTimeout(r, 15));
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
const type = (node, value) => {
  node.value = value;
  node.dispatchEvent(new Event('input', { bubbles: true }));
};
const ctx = { ctx: { permissions: ['mgmt.salary', 'mgmt.petty_cash', 'mgmt.incentive', 'credit.view'] } };
let el;
const $ = (s) => el.querySelector(s);
const click = async (s) => {
  $(s).dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await tick();
};
const open = async (screen) => {
  const { mount } = await import(`../../js/modules/manager/ui/${screen}.js`);
  mount(el, ctx);
  await tick();
};
const who = { staff_id: 's1', full_name: 'Test Person', staff_code: 'E1', active: true, closed: false, has_row: true };

// Each screen: its loader, the reply for a figure, and where that figure shows.
const SCREENS = {
  generic: {
    loader: 'genericMonth',
    save: 'genericSave',
    reply: (n) => [{ ...who, generic_sale: n, extra: 0, rate: 1 }],
    field: '[data-g="sale"]',
  },
  salary: {
    loader: 'salaryMonth',
    save: 'salarySave',
    reply: (n) => [{ ...who, ho_salary: n, days: 30, extras: {}, advance: 0, generic: 0, prev_balance: 0, entries: [] }],
    field: '[data-s="ho"]',
  },
  petty: {
    loader: 'pettyMonth',
    save: 'pettySave',
    reply: (n) => [{ group_key: 'g', title: String(n), closed: false, lines: [{ description: 'tea', amount: 5 }] }],
    field: '[data-t="0"]',
  },
  incentive: {
    loader: 'incentiveMonth',
    save: 'incentiveSave',
    reply: (n) => ({ sale: n, closed: false, has_row: true, rate_sale_commission: 0.01, rate_generic_pool: 0.1, rate_owner_share: 0.5 }),
    field: '[data-i="sale"]',
  },
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-12T08:00:00Z'));
  Object.values(api).forEach((f) => f.mockReset());
  Object.values(desk).forEach((f) => f.mockReset());
  api.ratesList.mockResolvedValue([]);
  api.salaryColumns.mockResolvedValue([]);
  api.inboxMonths.mockResolvedValue([]);
  document.body.innerHTML = '<div id="page"></div>';
  el = document.getElementById('page');
});

describe('a late reply for an earlier month', () => {
  it.each(Object.keys(SCREENS))('%s keeps the month now shown', async (name) => {
    const s = SCREENS[name];
    const first = await (async () => {
      const field = () => $(s.field);
      api[s.loader].mockResolvedValueOnce(s.reply(100));
      await open(name);
      return field;
    })();
    const slow = deferred();
    api[s.loader].mockReturnValueOnce(slow.promise).mockResolvedValueOnce(s.reply(300));
    await click('[data-act="prev"]');
    await click('[data-act="prev"]');
    const shown = first().value;
    slow.resolve(s.reply(200));
    await tick();
    expect(first().value).toBe(shown);
    expect(first().value).not.toBe('200');
  });

  it('credit keeps the month now shown', async () => {
    const reply = (name) => [
      { ...who, full_name: name, prev_balance: 0, entries: [], entries_total: 0, salary_deduction: 0, generic_deduction: 0, net: 0 },
    ];
    api.creditMonth.mockResolvedValueOnce(reply('First'));
    await open('credit');
    const slow = deferred();
    api.creditMonth.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(reply('Newest'));
    await click('[data-act="prev"]');
    await click('[data-act="prev"]');
    slow.resolve(reply('Older'));
    await tick();
    expect(el.textContent).toContain('Newest');
    expect(el.textContent).not.toContain('Older');
  });
});

describe('while a sheet is being saved', () => {
  it.each(Object.keys(SCREENS))('%s takes no typing or month change', async (name) => {
    const s = SCREENS[name];
    api[s.loader].mockResolvedValue(s.reply(100));
    await open(name);
    const reply = deferred();
    api[s.save].mockReturnValueOnce(reply.promise);
    type($(s.field), '150');
    await click('[data-act="save"]');
    expect(api[s.save]).toHaveBeenCalledTimes(1);
    expect(el.hasAttribute('inert')).toBe(true);
    reply.resolve({ error: { message: 'no' } });
    await tick();
    expect(el.hasAttribute('inert')).toBe(false);
    expect($(s.field).value).toBe('150');
  });
});

describe('the daily count', () => {
  const snap = (amount) => ({
    has_snapshot: false,
    accounts: [{ account_id: 'a', amount }],
    app_total: 0,
    live_ledger_balance: 0,
    ledger_balance: 0,
  });
  const start = async () => {
    api.tallyAccounts.mockResolvedValue([{ account_id: 'a', name: 'Till' }]);
    api.tallyList.mockResolvedValue([]);
    api.tallyGet.mockResolvedValueOnce(snap(100));
    const { mountTally } = await import('../../js/modules/manager/ui/tally.js');
    await mountTally(el);
  };
  const pickDate = async (value) => {
    $('[data-date]').value = value;
    $('[data-date]').dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
  };

  it('has no Save for the old figures while another date is loading', async () => {
    await start();
    const slow = deferred();
    api.tallyGet.mockReturnValueOnce(slow.promise);
    await pickDate('2026-11-10');
    expect($('[data-act="save"]')).toBeNull();
    slow.resolve(snap(200));
    await tick();
    expect($('[data-acc]').value).toBe('200');
    expect($('[data-act="save"]')).not.toBeNull();
  });

  it('keeps the date chosen last when replies arrive out of order', async () => {
    await start();
    const slow = deferred();
    api.tallyGet.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(snap(300));
    await pickDate('2026-11-10');
    await pickDate('2026-11-09');
    slow.resolve(snap(200));
    await tick();
    expect($('[data-acc]').value).toBe('300');
  });

  it('takes no typing while saving', async () => {
    await start();
    const reply = deferred();
    api.tallySave.mockReturnValueOnce(reply.promise);
    type($('[data-acc]'), '150');
    await click('[data-act="save"]');
    expect(el.hasAttribute('inert')).toBe(true);
    reply.resolve({ error: { message: 'no' } });
    await tick();
    expect(el.hasAttribute('inert')).toBe(false);
    expect($('[data-acc]').value).toBe('150');
  });
});

describe('invoice while saving', () => {
  it('takes no changes until the reply arrives', async () => {
    desk.listProducts.mockResolvedValue([]);
    const reply = deferred();
    desk.saveInvoice.mockReturnValueOnce(reply.promise);
    const { mount } = await import('../../js/modules/invoice-desk/ui/create.js');
    await mount(el);
    type($('#invoice-number'), '001');
    type($('[data-field="description"]'), 'Item');
    type($('[data-field="unitPrice"]'), '10');
    await click('[data-act="save"]');
    expect(desk.saveInvoice).toHaveBeenCalledTimes(1);
    expect(el.hasAttribute('inert')).toBe(true);
    reply.resolve({ error: new Error('no') });
    await tick();
    expect(el.hasAttribute('inert')).toBe(false);
    expect($('[data-field="unitPrice"]').value).toBe('10');
  });
});

describe('other writes that reload the page', () => {
  const pending = (fn) => {
    const reply = deferred();
    api[fn].mockReturnValueOnce(reply.promise);
    return async () => {
      reply.resolve({ error: { message: 'no' } });
      await tick();
      expect(el.hasAttribute('inert')).toBe(false);
    };
  };

  it('copying last month’s vouchers locks the page', async () => {
    api.pettyMonth.mockResolvedValue([]);
    await open('petty');
    const done = pending('pettyCopy');
    await click('[data-act="copy"]');
    expect(el.hasAttribute('inert')).toBe(true);
    await done();
  });

  it('adding a credit entry locks the page', async () => {
    api.creditMonth.mockResolvedValue([
      { ...who, prev_balance: 0, entries: [], entries_total: 0, salary_deduction: 0, generic_deduction: 0, net: 0 },
    ]);
    const { mount } = await import('../../js/modules/manager/ui/credit.js');
    mount(el, { ctx: { permissions: ['mgmt.credit_manage'] } });
    await tick();
    await click('[data-act="toggle"]');
    type($('[data-form="amount"]'), '500');
    const done = pending('creditAdd');
    await click('[data-act="add"]');
    expect(el.hasAttribute('inert')).toBe(true);
    await done();
    expect($('[data-form="amount"]').value).toBe('500');
  });

  it('saving the daily count locks the Jazz Cash tabs too', async () => {
    api.tallyAccounts.mockResolvedValue([{ account_id: 'a', name: 'Till' }]);
    api.tallyList.mockResolvedValue([]);
    api.tallyGet.mockResolvedValue({ has_snapshot: false, accounts: [], app_total: 0, live_ledger_balance: 0, ledger_balance: 0 });
    const { mountTally } = await import('../../js/modules/manager/ui/tally.js');
    el.innerHTML = '<div id="panel"></div>';
    await mountTally($('#panel'), el);
    const done = pending('tallySave');
    await click('[data-act="save"]');
    expect(el.hasAttribute('inert')).toBe(true);
    await done();
  });
});
