// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { gmail, prefs } = vi.hoisted(() => ({
  gmail: { sendGmail: vi.fn(async () => ({ ok: true, id: '1' })) },
  prefs: { getPref: vi.fn(async () => 'saved@example.com'), setPref: vi.fn(async () => ({ error: null })) },
}));
vi.mock('../../js/core/gmail.js', async () => ({
  ...(await vi.importActual('../../js/core/gmail.js')),
  sendGmail: (...a) => gmail.sendGmail(...a),
}));
vi.mock('../../js/core/prefs.js', () => prefs);

import { openMailDialog } from '../../js/shared/mailDialog.js';
import { openDialog } from '../../js/modules/sales/ui/parts.js';

const tick = () => new Promise((r) => setTimeout(r, 10));
const toast = vi.fn();
const onSent = vi.fn();
let store = {};
const open = () => openMailDialog({ list: 'sale_report', subject: 'Subject A', html: '<p>x</p>', text: 'x', openDialog, toast, onSent });
const dlg = () => document.querySelector('dialog');

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  document.body.innerHTML = '';
  [gmail.sendGmail, prefs.getPref, prefs.setPref, toast, onSent].forEach((f) => f.mockClear());
  gmail.sendGmail.mockImplementation(async () => ({ ok: true, id: '1' }));
  store = {};
  prefs.getPref.mockImplementation(async (k) => store[k] ?? null);
  prefs.setPref.mockImplementation(async (k, v) => {
    store[k] = v;
    return { error: null };
  });
});

describe('Send via Gmail dialog', () => {
  it('opens with its saved addresses and the subject filled in', async () => {
    store['mail.recipients.sale_report'] = 'saved@example.com';
    await open();
    expect(dlg().querySelector('#mail-to').value).toBe('saved@example.com');
    expect(dlg().querySelector('#mail-subject').value).toBe('Subject A');
  });
  it('does not call Gmail for a bad address, and says which one', async () => {
    await open();
    dlg().querySelector('#mail-to').value = 'good@example.com, nope';
    dlg().querySelector('[data-send]').click();
    await tick();
    expect(gmail.sendGmail).not.toHaveBeenCalled();
    expect(dlg().querySelector('#mail-note').textContent).toContain('nope');
  });
  it('sends, remembers the addresses, closes, confirms, and reports back', async () => {
    await open();
    dlg().querySelector('#mail-to').value = 'a@b.pk; c@d.com';
    dlg().querySelector('#mail-subject').value = 'Edited subject';
    dlg().querySelector('[data-send]').click();
    await tick();
    const [mail] = gmail.sendGmail.mock.calls[0];
    expect(mail).toMatchObject({ to: 'a@b.pk; c@d.com', subject: 'Edited subject', html: '<p>x</p>', text: 'x' });
    expect(prefs.setPref).toHaveBeenCalledWith('mail.recipients.sale_report', 'a@b.pk, c@d.com');
    expect(toast).toHaveBeenCalledWith('Sent to a@b.pk, c@d.com');
    expect(onSent).toHaveBeenCalled();
    expect(document.querySelector('dialog')).toBeNull();
  });
  it('keeps the dialog open and shows the reason when Gmail refuses', async () => {
    gmail.sendGmail.mockImplementation(async () => ({ ok: false, message: 'Gmail access was not allowed.' }));
    store['mail.recipients.sale_report'] = 'saved@example.com';
    await open();
    dlg().querySelector('[data-send]').click();
    await tick();
    expect(dlg().querySelector('#mail-note').textContent).toBe('Gmail access was not allowed.');
    expect(dlg().querySelector('[data-send]').disabled).toBe(false);
    expect(onSent).not.toHaveBeenCalled();
  });
  const openList = (list) => openMailDialog({ list, subject: 'S', html: '', text: '', openDialog, toast });
  const to = () => dlg().querySelector('#mail-to');
  const press = async (sel) => {
    dlg().querySelector(sel).click();
    await tick();
  };
  it('starts from the old shared list until the report has its own', async () => {
    store['mail.recipients'] = 'old@b.pk';
    await openList('checklist');
    expect(to().value).toBe('old@b.pk');
  });
  it('Save list changes only that report, without sending', async () => {
    store['mail.recipients'] = 'old@b.pk';
    await openList('checklist');
    to().value = 'check@b.pk';
    await press('[data-save]');
    expect(store).toEqual({ 'mail.recipients': 'old@b.pk', 'mail.recipients.checklist': 'check@b.pk' });
    expect(gmail.sendGmail).not.toHaveBeenCalled();
    document.body.innerHTML = '';
    await openList('sale_report');
    expect(to().value).toBe('old@b.pk');
  });
  it('a one-off send does not replace the saved list', async () => {
    store['mail.recipients.sale_report'] = 'fixed@b.pk';
    await openList('sale_report');
    to().value = 'once@b.pk';
    await press('[data-send]');
    expect(gmail.sendGmail).toHaveBeenCalled();
    expect(store['mail.recipients.sale_report']).toBe('fixed@b.pk');
  });
  it('says so when the list cannot be saved', async () => {
    prefs.setPref.mockImplementation(async () => ({ error: { message: 'no' } }));
    await openList('sale_report');
    to().value = 'a@b.pk';
    await press('[data-save]');
    expect(dlg().querySelector('#mail-note').textContent).toContain('could not be saved');
  });
  it('escapes the subject it shows', async () => {
    await openMailDialog({ list: 'sale_report', subject: '"><img src=x onerror=alert(1)>', html: '', text: '', openDialog, toast });
    expect(dlg().querySelector('img')).toBeNull();
  });
});
