// Windows desktop widget (Tools tab, for people who may manage settings). The owner pairs a PC: "Make pairing code" shows a one-time
// code (valid 15 minutes) to type into the Dua widget on that PC. Each PC can be revoked at once. The widget only reads three figures
// (last closed day, lifetime sales, month target) and the PC never holds a password or the service key (migration 1701).
import { html, render } from '../../../shared/html.js';
import { toast } from '../../../shared/toast.js';
import { announce } from '../../../shared/a11y.js';
import { createWindowsWidgetCode, listWindowsWidgets, revokeWindowsWidget } from '../data/api.js';

const REVOKE_REASON = 'Revoked on the Tools tab';
const REFRESH_MS = 8000; // while a code is waiting, look for the PC pairing
const stamp = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Karachi',
  hour12: false,
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const when = (iso) => (iso ? stamp.format(new Date(iso)) : '');
const STATUS = {
  waiting: ['is-attention', '!', 'Waiting for the PC'],
  active: ['is-ok', '✓', 'Paired'],
  expired: ['is-bad', '✕', 'Code expired'],
  revoked: ['is-bad', '✕', 'Revoked'],
};
const describe = (d) =>
  d.status === 'active'
    ? d.last_seen_at
      ? `last read ${when(d.last_seen_at)}`
      : 'not read yet'
    : d.status === 'waiting'
      ? `type the code before ${when(d.expires_at)}`
      : d.paired_at
        ? `was paired ${when(d.paired_at)}`
        : '';

// host: where to draw. Returns a function that stops the editor.
export function mountWindowsWidget(host) {
  const state = { status: 'loading', items: [], label: '', code: null, busy: false, message: '' };
  let stopped = false;
  let timer = null;

  const draw = () => {
    if (stopped) return;
    const waiting = state.items.some((d) => d.status === 'waiting');
    render(
      host,
      html`<div class="card tw">
        <p class="muted small">
          A small window on a Windows PC that shows the last closed day, lifetime sales and this month against its target. It cannot change
          anything, and you can switch a PC off here at any time.
        </p>
        ${
          state.status === 'error'
            ? html`<p class="note note-error" role="status">
                The list did not load. <button type="button" class="btn" data-act="reload">Try again</button>
              </p>`
            : state.status === 'loading'
              ? html`<p class="muted" role="status">Loading…</p>`
              : state.items.length
                ? html`<ul class="tl-win-list">
                    ${state.items.map((d) => {
                      const [cls, mark, text] = STATUS[d.status] ?? STATUS.expired;
                      return html`<li class="tl-win-row">
                        <span
                          ><strong>${d.label}</strong>
                          <span class="status-word ${cls}"><span aria-hidden="true">${mark}</span> ${text}</span></span
                        >
                        <span class="muted small">${describe(d)}</span>
                        ${
                          d.status === 'active' || d.status === 'waiting'
                            ? html`<button type="button" class="btn" data-act="revoke" data-id="${d.id}" aria-label="Switch off ${d.label}">
                                Switch off
                              </button>`
                            : ''
                        }
                      </li>`;
                    })}
                  </ul>`
                : html`<p class="muted">No PC is paired yet.</p>`
        }
        <form data-act="make" autocomplete="off">
          <label class="field"
            ><span>Name of the PC (for example Counter PC)</span
            ><input name="label" maxlength="60" required value="${state.label}" data-act="label"
          /></label>
          <button class="btn btn-primary" type="submit" aria-disabled="${state.busy ? 'true' : 'false'}">Make pairing code</button>
        </form>
        ${
          state.code
            ? html`<div class="tl-win-code" role="status">
                <p>Type this code into the Dua widget on the PC. It works once and is shown only now.</p>
                <p class="tl-win-code-text"><strong>${state.code.code}</strong></p>
                <p class="muted small">Valid until ${when(state.code.expires_at)}.</p>
              </div>`
            : ''
        }
        ${state.message ? html`<p class="note note-error" role="status">${state.message}</p>` : ''}
        ${waiting ? html`<p class="muted small">Looking for the PC every few seconds…</p>` : ''}
      </div>`,
    );
    if (waiting && !timer) timer = setInterval(() => load(false), REFRESH_MS);
    if (!waiting && timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  async function load(showLoading = true) {
    if (showLoading) {
      state.status = 'loading';
      draw();
    }
    try {
      state.items = await listWindowsWidgets();
      state.status = 'ready';
      // Once the PC has used the code, the code is no longer needed on screen.
      if (state.code && !state.items.some((d) => d.status === 'waiting' && d.id === state.code.device_id)) state.code = null;
    } catch {
      if (showLoading) state.status = 'error';
    }
    draw();
  }

  async function make() {
    if (state.busy) return;
    state.busy = true;
    state.message = '';
    draw();
    try {
      state.code = await createWindowsWidgetCode(state.label.trim());
      state.label = '';
      announce('Pairing code made');
    } catch (e) {
      state.message = /too many/i.test(e?.message ?? '')
        ? 'Ten PCs are already paired. Switch one off first.'
        : 'The code could not be made. Please try again.';
    }
    state.busy = false;
    await load(false);
  }

  async function revoke(id) {
    if (state.busy) return;
    state.busy = true;
    try {
      await revokeWindowsWidget(id, REVOKE_REASON);
      if (state.code?.device_id === id) state.code = null;
      toast('PC switched off');
    } catch {
      state.message = 'That did not work. Please try again.';
    }
    state.busy = false;
    await load(false);
  }

  const onClick = (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || !host.contains(btn)) return;
    if (btn.dataset.act === 'reload') load();
    if (btn.dataset.act === 'revoke') revoke(btn.dataset.id);
  };
  const onSubmit = (e) => {
    if (e.target.dataset?.act !== 'make') return;
    e.preventDefault();
    make();
  };
  // Typing is remembered without redrawing, so the cursor stays where it is.
  const onInput = (e) => {
    if (e.target.dataset?.act === 'label') state.label = e.target.value;
  };

  host.addEventListener('click', onClick);
  host.addEventListener('submit', onSubmit);
  host.addEventListener('input', onInput);
  load();

  return () => {
    stopped = true;
    if (timer) clearInterval(timer);
    host.removeEventListener('click', onClick);
    host.removeEventListener('submit', onSubmit);
    host.removeEventListener('input', onInput);
  };
}
