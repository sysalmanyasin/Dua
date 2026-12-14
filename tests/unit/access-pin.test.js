// @vitest-environment jsdom
// Set PIN as a dialog: the numeric keyboard attributes stay, a refusal shows as written inside the dialog and empties both fields,
// a PIN is never left in the page (or logged), and focus goes back to the person's Set PIN button however the dialog closes.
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

const norm = (s) => s.replace(/\s+/g, ' ').trim();
const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0));
};
const click = (sel) => document.querySelector(sel).dispatchEvent(new MouseEvent('click', { bubbles: true }));
const submit = () =>
  document.querySelector('form[data-form="setpin"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
const fill = (a, b) => {
  const f = document.querySelector('form[data-form="setpin"]');
  f.elements.pin.value = a;
  f.elements.pin2.value = b;
};
const opener = () => document.querySelector('[data-act="setpin"][data-id="u3"]');
const openPin = async () => {
  opener().focus();
  click('[data-act="setpin"][data-id="u3"]');
  await settle();
};

beforeEach(async () => {
  vi.restoreAllMocks();
  Object.values(api).forEach((f) => f.mockReset());
  const people = [
    { user_id: 'u1', username: 'owner', role_template: 'admin', disabled_at: null, staff: { full_name: 'Fazal Din' } },
    { user_id: 'u3', username: 'ayesha', role_template: 'junior', disabled_at: null, staff: { full_name: 'Ayesha Khan' } },
  ];
  api.listPeople.mockImplementation(async () => people.map((p) => ({ ...p })));
  api.lockedUsernames.mockResolvedValue([]);
  api.listPermissionCatalog.mockResolvedValue({ permissions: [], rolePerms: [] });
  api.listUserPermissions.mockResolvedValue([]);
  api.listAllUserPermissions.mockResolvedValue([]);
  api.setPin.mockResolvedValue({ ok: true, body: {} });
  document.body.replaceChildren();
  const el = document.createElement('div');
  document.body.append(el);
  await mount(el, { ctx: {} });
  await settle();
});

describe('Set PIN dialog', () => {
  it('opens as the shared dialog, named by its heading, with the numeric fields and the old-PIN note', async () => {
    await openPin();
    const dlg = document.querySelector('dialog.dlg');
    expect(dlg).not.toBeNull();
    expect(norm(dlg.querySelector('h2').textContent)).toBe('Set PIN: Ayesha Khan');
    expect(dlg.getAttribute('aria-labelledby')).toBe(dlg.querySelector('h2').id);
    for (const name of ['pin', 'pin2']) {
      const f = dlg.querySelector(`input[name="${name}"]`);
      expect(f.type).toBe('password');
      expect(f.getAttribute('inputmode')).toBe('numeric');
      expect(f.getAttribute('pattern')).toBe('[0-9]{4}');
      expect(f.getAttribute('maxlength')).toBe('4');
      expect(f.getAttribute('autocomplete')).toBe('new-password');
    }
    expect(norm(dlg.querySelector('.note-info').textContent)).toContain('The old PIN stops working now.');
    expect(dlg.querySelector('[type="submit"]').classList.contains('btn-primary')).toBe(true);
    expect(dlg.querySelector('[type="submit"]').textContent.trim()).toBe('Save PIN');
    const cancel = dlg.querySelector('[data-close]');
    expect(cancel.textContent.trim()).toBe('Cancel');
    expect(cancel.classList.contains('btn-primary')).toBe(false);
  });

  it('shows a server refusal as written inside the dialog, empties both fields and keeps focus on the PIN', async () => {
    api.setPin.mockResolvedValue({ ok: false, body: { message: 'Choose a PIN that is not a year.' } });
    await openPin();
    fill('1999', '1999');
    submit();
    await settle();
    const dlg = document.querySelector('dialog.dlg');
    expect(dlg.hasAttribute('open')).toBe(true);
    expect(dlg.querySelector('[role="alert"]').textContent.trim()).toBe('Choose a PIN that is not a year.');
    const f = dlg.querySelector('form');
    expect(f.elements.pin.value).toBe('');
    expect(f.elements.pin2.value).toBe('');
    expect(document.activeElement).toBe(f.elements.pin);
  });

  it('uses the plain fallback when the server gives no message', async () => {
    api.setPin.mockResolvedValue({ ok: false, body: {} });
    await openPin();
    fill('1357', '1357');
    submit();
    await settle();
    expect(document.querySelector('dialog [role="alert"]').textContent.trim()).toBe('That did not work. Please try again.');
  });

  it('checks the digits and the repeat locally without calling the server', async () => {
    await openPin();
    fill('135', '135');
    submit();
    await settle();
    expect(document.querySelector('dialog [role="alert"]').textContent.trim()).toBe('The PIN must be exactly 4 digits.');
    fill('1357', '1358');
    submit();
    await settle();
    expect(document.querySelector('dialog [role="alert"]').textContent.trim()).toBe('The two PINs do not match.');
    expect(api.setPin).not.toHaveBeenCalled();
  });

  it('on success saves once, closes, leaves no PIN anywhere, logs nothing and says so', async () => {
    const logs = ['log', 'info', 'warn', 'error'].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    await openPin();
    fill('1357', '1357');
    submit();
    await settle();
    expect(api.setPin).toHaveBeenCalledTimes(1);
    expect(api.setPin).toHaveBeenCalledWith('u3', '1357');
    expect(document.querySelector('dialog')).toBeNull();
    expect(document.querySelector('input[name="pin"]')).toBeNull();
    expect(document.body.textContent).not.toContain('1357');
    expect(document.body.innerHTML).not.toContain('1357');
    expect(location.href).not.toContain('1357');
    for (const spy of logs) expect(JSON.stringify(spy.mock.calls)).not.toContain('1357');
    expect(norm(document.body.textContent)).toContain('New PIN saved. The old one no longer works.');
  });

  it('gives focus back to that person’s Set PIN button after success', async () => {
    await openPin();
    fill('1357', '1357');
    submit();
    await settle();
    expect(document.activeElement).toBe(opener());
  });

  it('gives focus back after Cancel', async () => {
    await openPin();
    click('dialog [data-close]');
    await settle();
    expect(document.querySelector('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener());
    expect(api.setPin).not.toHaveBeenCalled();
  });

  it('gives focus back after Escape closes it, and clears what was typed', async () => {
    await openPin();
    fill('1357', '1357');
    const dlg = document.querySelector('dialog');
    const form = dlg.querySelector('form');
    dlg.dispatchEvent(new Event('close'));
    await settle();
    expect(form.elements.pin.value).toBe('');
    expect(form.elements.pin2.value).toBe('');
    expect(document.querySelector('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener());
  });
});
