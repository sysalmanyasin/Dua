// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LAYOUT } from '../../js/shared/navLayout.js';

const load = vi.fn();
const save = vi.fn();
vi.mock('../../js/modules/tools/data/api.js', () => ({
  loadMenuLayout: (...a) => load(...a),
  saveMenuLayout: (...a) => save(...a),
  toolsOverview: async () => null,
  ackNotification: async () => {},
}));
const { mountMenuLayout } = await import('../../js/modules/tools/ui/menuLayout.js');

const route = (path, title) => ({ path, title, load: async () => ({}) });
const mod = (id, title, order, routes, extra = {}) => ({ id, title, nav: { order }, routes, ...extra });
const modules = [
  mod('home', 'Home', 0, [route('/home')]),
  mod('sales', 'Sales', 10, [
    route('/sales/dashboard', 'Dashboard'),
    route('/sales/entry', 'Add Entry'),
    route('/sales/targets', 'Targets'),
  ]),
  mod('ebill', 'Emergency Billing', 20, [route('/ebill', 'Emergency Billing')]),
  mod('inventory', 'Inventory', 40, [route('/inventory', 'Overview')]),
  mod('newmod', 'Brand New', 95, [route('/newmod', 'Brand New')]),
];

const tick = () => new Promise((r) => setTimeout(r, 0));
let host;
let stop;
const open = async (layout = DEFAULT_LAYOUT) => {
  load.mockResolvedValue(layout);
  stop = mountMenuLayout(host, { modules });
  await tick();
};
const change = (el, value) => {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const click = (selector) => host.querySelector(selector).click();
const q = (selector) => host.querySelector(selector);
const groupNames = () => [...host.querySelectorAll('[data-act="group-name"]')].map((i) => i.value);
const rowsOf = (groupInput) => [...groupInput.closest('.tl-group').querySelectorAll('.tl-title')].map((e) => e.textContent);

beforeEach(() => {
  stop?.();
  document.body.innerHTML = '<div id="h"></div>';
  host = document.getElementById('h');
  load.mockReset();
  save.mockReset();
  save.mockResolvedValue(undefined);
});

describe('menu layout editor', () => {
  it('shows the saved groups with the modules this person can open, and a preview', async () => {
    await open();
    expect(groupNames()).toEqual(['Today', 'Sell', 'Stock', 'Money & People', 'Admin & Tools']);
    expect(rowsOf(q('[data-id="sell"]'))).toEqual(['Sales', 'Emergency Billing']);
    expect(host.querySelector('.tl-preview').textContent).toContain('Sell Sales, Emergency Billing');
    expect(host.querySelector('.tl-preview').textContent).toContain('Phone bar Home, Sales, Inventory, Emergency Billing, More');
  });

  it('lists a module the layout does not mention under More, so it can be placed', async () => {
    await open();
    expect(host.textContent).toContain('More (modules in no group)');
    expect(host.querySelector('[data-act="mod-move"][data-id="newmod"]').value).toBe('');
  });

  it('offers no save until something is changed', async () => {
    await open();
    expect(q('[data-act="save"]').disabled).toBe(true);
    change(q('[data-act="group-name"][data-id="sell"]'), 'Counter');
    expect(q('[data-act="save"]').disabled).toBe(false);
    expect(host.textContent).toContain('not saved yet');
  });

  it('renames a group, shows the name as text, and saves with a reason', async () => {
    await open();
    change(q('[data-act="group-name"][data-id="sell"]'), '<b>Counter</b>');
    expect(host.querySelector('.tl-name[data-id="sell"]').value).toBe('<b>Counter</b>');
    expect(host.querySelector('.tl-preview b')).toBeNull();
    const reason = q('[data-act="reason"]');
    reason.value = 'Staff asked for it';
    reason.dispatchEvent(new Event('input', { bubbles: true }));
    click('[data-act="save"]');
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
    const [layout, why] = save.mock.calls[0];
    expect(layout.groups[1].name).toBe('<b>Counter</b>');
    expect(why).toBe('Staff asked for it');
    expect(q('[data-act="save"]').disabled).toBe(true);
  });

  it('asks for a reason of a few words before saving', async () => {
    await open();
    change(q('[data-act="group-name"][data-id="sell"]'), 'Counter');
    const reason = q('[data-act="reason"]');
    reason.value = ' ';
    reason.dispatchEvent(new Event('input', { bubbles: true }));
    click('[data-act="save"]');
    await tick();
    expect(save).not.toHaveBeenCalled();
    expect(q('.note-error').textContent).toContain('Say why');
  });

  it('keeps the edits and says so when saving fails', async () => {
    await open();
    save.mockRejectedValue(new Error('network'));
    change(q('[data-act="group-name"][data-id="sell"]'), 'Counter');
    click('[data-act="save"]');
    await tick();
    expect(q('[data-act="group-name"][data-id="sell"]').value).toBe('Counter');
    expect(q('.note-error').textContent).toContain('Your changes are still here');
    expect(q('[data-act="save"]').disabled).toBe(false);
  });

  it('moves a module to another group with its group list', async () => {
    await open();
    change(q('[data-act="mod-move"][data-id="sales"]'), 'stock');
    expect(rowsOf(q('[data-id="sell"]'))).toEqual(['Emergency Billing']);
    expect(rowsOf(q('[data-id="stock"]'))).toEqual(['Inventory', 'Sales']);
  });

  it('moves a module up and down inside its group', async () => {
    await open();
    click('[data-act="mod-up"][data-id="ebill"]');
    expect(rowsOf(q('[data-id="sell"]'))).toEqual(['Emergency Billing', 'Sales']);
    click('[data-act="mod-down"][data-id="ebill"]');
    expect(rowsOf(q('[data-id="sell"]'))).toEqual(['Sales', 'Emergency Billing']);
  });

  it('steps over a module this person cannot see when moving', async () => {
    const layout = { ...structuredClone(DEFAULT_LAYOUT), groups: [{ id: 'g', name: 'All', modules: ['sales', 'ghost', 'ebill'] }] };
    await open(layout);
    click('[data-act="mod-up"][data-id="ebill"]');
    expect(rowsOf(q('[data-id="g"]'))).toEqual(['Emergency Billing', 'Sales']);
  });

  it('adds a group from the box, and clears the box', async () => {
    await open();
    const box = q('[data-act="group-new"]');
    box.value = 'Back office';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    click('[data-act="group-add"]');
    expect(groupNames().at(-1)).toBe('Back office');
    expect(q('[data-act="group-new"]').value).toBe('');
  });

  it('stops adding groups at eight', async () => {
    await open();
    for (let i = 0; i < 6 && q('[data-act="group-add"]'); i++) {
      q('[data-act="group-new"]').value = `G${i}`;
      q('[data-act="group-new"]').dispatchEvent(new Event('input', { bubbles: true }));
      click('[data-act="group-add"]');
    }
    expect(groupNames()).toHaveLength(8);
    expect(q('[data-act="group-add"]')).toBeNull();
  });

  it('deletes a group and shows its modules under More', async () => {
    await open();
    click('[data-act="group-delete"][data-id="sell"]');
    expect(groupNames()).not.toContain('Sell');
    expect(q('[data-act="mod-move"][data-id="sales"]').value).toBe('');
  });

  it('sets a bottom bar slot', async () => {
    await open();
    change(q('[data-act="bar-slot"][data-slot="1"]'), 'ebill');
    expect(q('.tl-preview').textContent).toContain('Phone bar Home, Emergency Billing, Inventory, Sales, More');
  });

  const salesSection = () => [...host.querySelectorAll('.tl-module')].find((d) => d.dataset.mod === 'sales');

  it('groups the pages of a module and moves a page between groups', async () => {
    await open();
    expect(salesSection().textContent).toContain('3 page groups');
    change(salesSection().querySelector('[data-act="tab-move"][data-path="/sales/entry"]'), '2');
    const setup = salesSection().querySelectorAll('.tl-group')[2];
    expect([...setup.querySelectorAll('.tl-title')].map((e) => e.textContent)).toEqual(['Targets', 'Add Entry']);
  });

  it('only lists page groups for a module with more than one page', async () => {
    await open();
    expect(salesSection()).toBeTruthy();
    expect([...host.querySelectorAll('.tl-module')].map((d) => d.dataset.mod)).toEqual(['sales']);
  });

  it('keeps a module open while edits redraw the screen', async () => {
    await open();
    const d = salesSection();
    d.open = true;
    d.dispatchEvent(new Event('toggle'));
    click('[data-act="tab-up"][data-mod="sales"][data-path="/sales/entry"]');
    expect(salesSection().open).toBe(true);
  });

  it('adds a page group to a module', async () => {
    await open();
    const box = salesSection().querySelector('[data-act="tg-new"]');
    box.value = 'Extra';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    salesSection().querySelector('[data-act="tg-add"]').click();
    expect(salesSection().textContent).toContain('4 page groups');
    expect([...salesSection().querySelectorAll('[data-act="tg-name"]')].at(-1).value).toBe('Extra');
  });

  it('discards edits and resets to the defaults', async () => {
    const custom = { ...structuredClone(DEFAULT_LAYOUT), groups: [{ id: 'a', name: 'Only', modules: ['sales'] }] };
    await open(custom);
    expect(groupNames()).toEqual(['Only']);
    change(q('[data-act="group-name"][data-id="a"]'), 'Changed');
    click('[data-act="discard"]');
    expect(groupNames()).toEqual(['Only']);
    click('[data-act="reset"]');
    expect(groupNames()).toEqual(['Today', 'Sell', 'Stock', 'Money & People', 'Admin & Tools']);
    expect(q('[data-act="save"]').disabled).toBe(false);
  });

  it('says so when the layout cannot be read', async () => {
    load.mockRejectedValue(new Error('x'));
    stop = mountMenuLayout(host, { modules });
    await tick();
    expect(host.querySelector('[role="alert"]').textContent).toContain('Could not load');
  });
});
