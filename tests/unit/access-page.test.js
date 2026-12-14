// @vitest-environment jsdom
// Users & Access behaviour, recorded before the redesign and kept green through it: every action calls the same function with the
// same arguments and shows the same words. Selectors are the data-* hooks, found through `document`, so they survive the Set PIN
// form moving into a dialog and the permission panel moving into a person's row.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listPeople: vi.fn(),
  lockedUsernames: vi.fn(),
  listPermissionCatalog: vi.fn(),
  listUserPermissions: vi.fn(),
  listAllUserPermissions: vi.fn(),
  setPin: vi.fn(),
  unlock: vi.fn(),
  setDisabled: vi.fn(),
  setRole: vi.fn(),
  setPermission: vi.fn(),
}));
vi.mock('../../js/modules/access/data/api.js', () => api);
HTMLDialogElement.prototype.showModal ??= function () {
  this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function () {
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
};
const { mount } = await import('../../js/modules/access/ui/page.js');

const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0));
};
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const click = (sel) => document.querySelector(sel).dispatchEvent(new MouseEvent('click', { bubbles: true }));
const change = (node) => node.dispatchEvent(new Event('change', { bubbles: true }));
const submit = (form) => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
const fillPin = (a, b) => {
  const form = document.querySelector('form[data-form="setpin"]');
  form.elements.pin.value = a;
  form.elements.pin2.value = b;
  return form;
};
const pageText = () => norm(document.body.textContent);

let people;
let userPerms;
beforeEach(async () => {
  vi.restoreAllMocks();
  Object.values(api).forEach((f) => f.mockReset());
  people = [
    { user_id: 'u1', username: 'owner', role_template: 'admin', disabled_at: null, staff: { full_name: 'Fazal Din' } },
    { user_id: 'u2', username: 'bilal', role_template: 'senior', disabled_at: null, staff: { full_name: 'Bilal Ahmed' } },
    { user_id: 'u3', username: 'ayesha', role_template: 'junior', disabled_at: null, staff: { full_name: 'Ayesha Khan' } },
  ];
  userPerms = [{ user_id: 'u3', perm_key: 'closing.enter_own', effect: 'deny' }];
  api.listPeople.mockImplementation(async () => people.map((p) => ({ ...p })));
  api.lockedUsernames.mockResolvedValue(['bilal']);
  api.listPermissionCatalog.mockResolvedValue({
    permissions: [
      { key: 'sales.view_history', description: 'See sales history' },
      { key: 'closing.enter_own', description: 'Enter own shift closing' },
      { key: 'inventory.view', description: 'See inventory' },
    ],
    rolePerms: [
      { role: 'senior', perm_key: 'inventory.view' },
      { role: 'senior', perm_key: 'closing.enter_own' },
      { role: 'junior', perm_key: 'closing.enter_own' },
    ],
  });
  api.listUserPermissions.mockImplementation(async (id) =>
    userPerms.filter((u) => u.user_id === id).map(({ perm_key, effect }) => ({ perm_key, effect })),
  );
  api.listAllUserPermissions.mockImplementation(async () => userPerms.map((u) => ({ ...u })));
  api.setPin.mockResolvedValue({ ok: true, body: {} });
  api.unlock.mockResolvedValue({ ok: true, body: {} });
  api.setDisabled.mockImplementation(async (id, disabled) => {
    people.find((p) => p.user_id === id).disabled_at = disabled ? '2026-12-01T00:00:00Z' : null;
    return { ok: true, body: {} };
  });
  api.setRole.mockResolvedValue({ error: null });
  api.setPermission.mockResolvedValue({ error: null });
  document.body.replaceChildren();
  const el = document.createElement('div');
  document.body.append(el);
  await mount(el, { ctx: {} });
  await settle();
});

describe('Users & Access actions', () => {
  it('Unlock calls unlock for that person and says they can try again', async () => {
    click('[data-act="unlock"][data-id="u2"]');
    await settle();
    expect(api.unlock).toHaveBeenCalledWith('u2');
    expect(pageText()).toContain('Unlocked. They can try their PIN again now.');
  });

  it('Disable and Enable are one tap each, with no extra confirmation', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    click('[data-act="disable"][data-id="u3"]');
    await settle();
    expect(api.setDisabled).toHaveBeenLastCalledWith('u3', true);
    expect(document.querySelector('dialog')).toBeNull();
    click('[data-act="enable"][data-id="u3"]');
    await settle();
    expect(api.setDisabled).toHaveBeenLastCalledWith('u3', false);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('the role select saves the new role', async () => {
    click('[data-act="perms"][data-id="u3"]');
    await settle();
    const select = document.querySelector('select[data-act="role"]');
    select.value = 'senior';
    change(select);
    await settle();
    expect(api.setRole).toHaveBeenCalledWith('u3', 'senior');
  });
});

describe('Users & Access Set PIN', () => {
  const openPin = async () => {
    click('[data-act="setpin"][data-id="u3"]');
    await settle();
  };
  it('keeps the numeric, four-digit, no-autofill PIN fields', async () => {
    await openPin();
    const form = document.querySelector('form[data-form="setpin"]');
    for (const name of ['pin', 'pin2']) {
      const f = form.elements[name];
      expect(f.type).toBe('password');
      expect(f.getAttribute('inputmode')).toBe('numeric');
      expect(f.getAttribute('pattern')).toBe('[0-9]{4}');
      expect(f.getAttribute('maxlength')).toBe('4');
      expect(f.getAttribute('autocomplete')).toBe('new-password');
    }
  });

  it('shows a server refusal as written and empties both fields', async () => {
    api.setPin.mockResolvedValueOnce({ ok: false, body: { error: 'weak_pin', message: 'Choose a PIN that is not a year.' } });
    await openPin();
    submit(fillPin('1999', '1999'));
    await settle();
    expect(api.setPin).toHaveBeenCalledWith('u3', '1999');
    expect(pageText()).toContain('Choose a PIN that is not a year.');
    const form = document.querySelector('form[data-form="setpin"]');
    expect(form.elements.pin.value).toBe('');
    expect(form.elements.pin2.value).toBe('');
  });

  it('refuses two different PINs without calling the server', async () => {
    await openPin();
    submit(fillPin('1357', '1358'));
    await settle();
    expect(api.setPin).not.toHaveBeenCalled();
    expect(pageText()).toContain('The two PINs do not match.');
  });

  it('refuses a PIN that is not four digits without calling the server', async () => {
    await openPin();
    submit(fillPin('135', '135'));
    await settle();
    expect(api.setPin).not.toHaveBeenCalled();
    expect(pageText()).toContain('The PIN must be exactly 4 digits.');
  });

  it('saves a good PIN and says the old one no longer works', async () => {
    await openPin();
    submit(fillPin('1357', '1357'));
    await settle();
    expect(api.setPin).toHaveBeenCalledWith('u3', '1357');
    expect(pageText()).toContain('New PIN saved. The old one no longer works.');
  });
});

describe('Users & Access permissions', () => {
  const openPanel = async () => {
    click('[data-act="perms"][data-id="u3"]');
    await settle();
  };
  const box = (key) => document.querySelector(`input[data-pg="perm"][data-key="${key}"]`);
  const tick = (key, checked) => {
    box(key).checked = checked;
    change(box(key));
  };

  it('a tick saves one change, as the smallest change from the role preset', async () => {
    await openPanel();
    click('button[data-pg="group"][data-group="inventory"]');
    tick('inventory.view', true);
    await settle();
    expect(api.setPermission).toHaveBeenCalledTimes(1);
    expect(api.setPermission).toHaveBeenCalledWith('u3', 'inventory.view', 'grant');
  });

  it('a failed save puts the row back and says so', async () => {
    api.setPermission.mockResolvedValueOnce({ error: new Error('network') });
    await openPanel();
    click('button[data-pg="group"][data-group="sales"]');
    tick('sales.view_history', true);
    await settle();
    expect(box('sales.view_history').checked).toBe(false);
    expect(pageText()).toContain('That did not save. Please try again.');
  });
});

describe('Users & Access by permission', () => {
  const chip = (id) => norm(document.querySelector(`[data-pm="filter"][data-filter="${id}"]`).textContent);
  beforeEach(async () => {
    click('[data-view="permission"]');
    await settle();
  });

  it('counts the filters', () => {
    expect([chip('all'), chip('allowed'), chip('nobody'), chip('custom')]).toEqual(['All 3', 'Someone has it 2', 'Nobody 1', 'Custom 1']);
  });

  it('search narrows the list', async () => {
    const search = document.querySelector('[data-pm="search"]');
    search.value = 'inventory';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const rows = [...document.querySelectorAll('[data-pm="perm"]')].map((b) => b.dataset.key);
    expect(rows).toEqual(['inventory.view']);
  });

  it('a row opens to show who holds it, with the personal block', () => {
    click('[data-pm="filter"][data-filter="custom"]');
    click('[data-pm="perm"][data-key="closing.enter_own"]');
    const text = pageText();
    expect(text).toContain('Custom: blocked');
    expect(text).toContain('Not allowed');
    expect(text).toContain('✓ Allowed');
  });
});
