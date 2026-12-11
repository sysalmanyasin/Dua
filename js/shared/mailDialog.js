// "Send via Gmail" for any report: asks where to send it and sends. Each report keeps its own saved list of addresses.
import { html } from './html.js';
import { parseRecipients, sendGmail } from '../core/gmail.js';
import { getPref, setPref } from '../core/prefs.js';

// The one list every report used to share. Read only, so a report starts from it until its own list is saved.
const OLD_KEY = 'mail.recipients';
const BAD_LIST = 'Enter at least one e-mail address (up to 10).';

// list names the report's own saved addresses (for example 'checklist'). openDialog and toast come from the caller so this file stays free of any one module's UI.
export async function openMailDialog({ list, subject, html: bodyHtml, text, hint, openDialog, toast, onSent }) {
  const key = `${OLD_KEY}.${list}`;
  const read = (k) => getPref(k).catch(() => null);
  const own = await read(key);
  const saved = own ?? (await read(OLD_KEY)) ?? '';
  let hasOwn = own !== null;
  const dlg = openDialog(
    html`<h2>Send via Gmail</h2>
      <p class="muted small">
        Sent from your own Gmail account. Google will ask you to allow sending once; the app can never read your mail.
      </p>
      <label class="field"
        ><span>To (separate several with commas)</span><input id="mail-to" type="email" multiple autocomplete="email" value="${saved}"
      /></label>
      <p class="muted small">
        This report keeps its own list. To change it, edit the addresses and press Save list. Changes sent without saving apply once.
      </p>
      <label class="field"><span>Subject</span><input id="mail-subject" value="${subject}" /></label>
      <p class="note" id="mail-note" role="status"></p>
      <div class="actions-bar">
        <button class="btn btn-primary" data-send>Send</button><button class="btn" data-save>Save list</button
        ><button class="btn" data-close>Cancel</button>
      </div>`,
    { label: 'Send via Gmail' },
  );
  const note = dlg.querySelector('#mail-note');
  const say = (m, bad) => {
    note.textContent = m;
    note.className = `note ${bad ? 'note-error' : ''}`;
  };
  const save = async (addresses) => {
    const r = await setPref(key, addresses.join(', ')).catch((error) => ({ error }));
    if (!r?.error) hasOwn = true;
    return !r?.error;
  };
  const problem = (rec) => (rec.bad.length ? `Check this address: ${rec.bad[0]}` : BAD_LIST);
  dlg.addEventListener('click', async (e) => {
    if (e.target.closest('[data-save]')) {
      const rec = parseRecipients(dlg.querySelector('#mail-to').value);
      if (!rec.ok) return say(problem(rec), true);
      return (await save(rec.list)) ? say('List saved for this report.') : say('The list could not be saved. Try again.', true);
    }
    const btn = e.target.closest('[data-send]');
    if (!btn) return;
    const to = dlg.querySelector('#mail-to').value;
    const rec = parseRecipients(to);
    if (!rec.ok) return say(problem(rec), true);
    btn.disabled = true;
    say('Opening Google… allow sending in the window that appears.');
    const r = await sendGmail({ to, subject: dlg.querySelector('#mail-subject').value || subject, html: bodyHtml, text }, { hint });
    btn.disabled = false;
    if (!r.ok) return say(r.message, true);
    if (!hasOwn) save(rec.list);
    dlg.close();
    toast(`Sent to ${rec.list.join(', ')}`);
    onSent?.();
  });
}
