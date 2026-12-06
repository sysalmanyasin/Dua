// The owner's iPhone card on the Attendance page (design: docs/IPHONE_ATTENDANCE_DESIGN.md). Who has an iPhone set up, how far each setup got,
// one-time setup codes (with a QR code), revoking, a phone's journal, and the two iPhone distances.
// The setup code is shown ONCE, in a dialog, and lives only in that dialog's closure: it is never put in page state, storage or the address bar.
import { html, render } from '../../../shared/html.js';
import { qrMatrix } from '../../../shared/qr.js';
import { agoText, timeLabel } from '../domain/attendance.js';
import {
  FIRST_NAME,
  countdownText,
  enrolErrorText,
  enrolUrl,
  iosRows,
  iosSummary,
  journalLine,
  qrSvg,
  svgDataUri,
  validateDistances,
} from '../domain/attendanceIphone.js';
import { askReason, confirmDialog, newKey, openDialog, toast } from './parts.js';

const POLL_MS = 5000;

export function createIphoneCard({ api, state, can, reload, origin = () => location.origin }) {
  const person = (id) => (state.phones?.people ?? []).find((p) => p.staff_id === id) ?? null;

  // ── the card ──
  const rowActions = (p) => {
    if (!can.manage || p.blocker) return '';
    const ready = api.enrolPageReady();
    const open = p.enrolment?.state === 'open';
    return html`<span class="at-acts">
      ${
        p.active
          ? html`<button type="button" class="btn btn-ghost" data-act="ios-replace" data-id="${p.staff_id}" ${ready ? '' : 'disabled'}>
                Replace phone</button
              ><button type="button" class="btn btn-ghost" data-act="ios-revoke" data-id="${p.staff_id}">Revoke</button>`
          : html`<button type="button" class="btn btn-primary" data-act="ios-make" data-id="${p.staff_id}" ${ready ? '' : 'disabled'}>
                ${open ? 'Make a new code' : 'Make setup code'}</button
              >${open ? html`<button type="button" class="btn btn-ghost" data-act="ios-cancel" data-id="${p.staff_id}">Cancel code</button>` : ''}`
      }
      ${p.device?.id ? html`<button type="button" class="btn btn-ghost" data-act="ios-journal" data-id="${p.staff_id}">Journal</button>` : ''}
    </span>`;
  };

  const detail = (p) => {
    const bits = [];
    if (p.enrolment?.state === 'open')
      bits.push(`Setup code made ${agoText(p.enrolment.created_at)}, runs out ${timeLabel(p.enrolment.expires_at)}`);
    if (p.device?.revoked_at && !p.active) bits.push(`Revoked${p.device.revoked_reason ? `: ${p.device.revoked_reason}` : ''}`);
    if (p.last) bits.push(p.last);
    if (p.active && p.device?.device_name) bits.push(p.device.device_name);
    if (p.android_active && !p.active) bits.push('Has the Android app active: remove it first');
    return bits;
  };

  const distances = () => {
    const s = state.phones;
    return html`<div class="at-ios-set">
      <h3>iPhone distances</h3>
      <p class="muted small">
        An iPhone's location is less exact than the Android app's, so arrival is accepted a little beyond the place's own radius (when the
        phone sent its accuracy). Leaving is accepted only once the phone is at least the second distance away.
      </p>
      <label class="field"
        ><span>Arrival margin beyond the place (metres)</span
        ><input id="ios-arrive" inputmode="numeric" value="${s.ios_arrive_margin_m ?? 100}"
      /></label>
      <label class="field"
        ><span>Leaving: at least this far from the place (metres)</span
        ><input id="ios-leave" inputmode="numeric" value="${s.ios_leave_min_m ?? 50}"
      /></label>
      <small class="err" id="ios-err" hidden></small>
      <div class="actions"><button type="button" class="btn btn-primary" data-act="ios-save">Save distances</button></div>
    </div>`;
  };

  const card = () => {
    const rows = iosRows(state.phones);
    const ready = api.enrolPageReady();
    return html`<section class="card at-card" id="at-ios">
      <h2>iPhones</h2>
      <p class="muted">${iosSummary(state.phones)}</p>
      ${
        ready
          ? ''
          : html`<p class="muted">
              Setup codes are switched off for now: the iPhone setup page and shortcuts are not published yet, so a code would open nothing.
            </p>`
      }
      <p class="muted small">
        What Dua can see: that a phone passed the test at the pharmacy and that real arrivals and departures come in. What it cannot see:
        whether the two iPhone automations are still switched on, or location is still allowed. "Confirmed" is the employee's word, and a
        day off looks the same as a broken setup.
      </p>
      ${
        rows.length
          ? html`<ul class="at-list">
              ${rows.map(
                (p) =>
                  html`<li class="at-row${p.look ? ' at-row-warn' : ''}">
                    <span class="at-main"
                      ><strong>${p.name}</strong
                      ><small
                        >${p.info.text}${detail(p)
                          .map((t) => ` · ${t}`)
                          .join('')}</small
                      >
                      ${p.facts.length ? html`<small>${p.facts.join(' · ')}</small>` : ''}
                      ${p.blocker ? html`<small>${p.blocker}</small>` : ''}
                      ${p.issues.filter((i) => !i.blocks).map((i) => html`<small class="${i.bad ? 'err' : ''}">${i.text}</small>`)}
                    </span>
                    <span class="at-side">
                      <span class="chip${p.info.tone === 'plain' ? '' : ` chip-${p.info.tone}`}">${p.info.text}</span>
                      ${rowActions(p)}
                    </span>
                  </li>`,
              )}
            </ul>`
          : html`<p class="muted">Nobody holds the check-in right yet. Give it to each person in Users &amp; Access.</p>`
      }
      ${can.manage && state.phones ? distances() : ''}
    </section>`;
  };

  // ── the setup code dialog ──
  async function codeDialog(p, made) {
    const link = enrolUrl(origin(), made.token); // lives only here
    let svg;
    try {
      const m = await qrMatrix(link);
      svg = qrSvg(m.isDark, m.count);
    } catch {
      svg = null;
    }
    const first = FIRST_NAME(p.name);
    const dlg = openDialog(
      html`<h2>Setup code for ${p.name}</h2>
        <p class="muted small">
          One code, for ${first}'s own iPhone only. It works once and stops working when the time runs out. Do not post it or send it to
          anyone else.
        </p>
        <div class="at-qr" id="ios-qr">
          ${
            svg
              ? html`<img alt="QR code for the setup page" width="240" height="240" src="${svgDataUri(svg)}" />`
              : html`<p class="err">The QR code could not be drawn. Use Copy link instead.</p>`
          }
        </div>
        <p id="ios-state">
          <b>Runs out in <span id="ios-left"></span></b>
        </p>
        <p class="sr-only" id="ios-say" role="status"></p>
        <p class="muted small">
          Ask ${first} to open the Camera on their iPhone and point it at this code, then follow the steps on the page that opens. The code
          cannot add the shortcuts or switch anything on by itself: ${first} still taps a few buttons.
        </p>
        <div class="actions">
          <button type="button" class="btn btn-ghost" data-copy>Copy link</button>
          <button type="button" class="btn btn-ghost" data-cancel-code>Cancel code</button>
          <button type="button" class="btn btn-primary" data-close>Done</button>
        </div>`,
      { label: `Setup code for ${p.name}` },
    );
    const left = dlg.querySelector('#ios-left');
    const status = dlg.querySelector('#ios-state');
    let finished = false;
    const say = dlg.querySelector('#ios-say');
    const milestones = new Set(); // the countdown changes every second on screen; it is only spoken at a few points
    const speak = (text) => {
      if (say) say.textContent = text;
    };
    const finish = (text) => {
      finished = true;
      speak(text);
      dlg.querySelector('#ios-qr')?.remove();
      dlg.querySelector('[data-copy]')?.remove();
      dlg.querySelector('[data-cancel-code]')?.remove();
      status.replaceChildren();
      const b = document.createElement('b');
      b.textContent = text;
      status.append(b);
    };
    const tick = () => {
      if (finished) return;
      const t = countdownText(made.expires_at);
      if (t === 'expired') finish('This code has run out. Make a new one if it is still needed.');
      else left.textContent = t;
      const secs = Math.round((Date.parse(made.expires_at) - Date.now()) / 1000);
      for (const m of [60, 30, 10]) {
        if (secs <= m && secs > 0 && !milestones.has(m)) {
          milestones.add(m);
          speak(`The code runs out in ${m} seconds.`);
        }
      }
    };
    tick();
    const clock = setInterval(tick, 1000);
    const poll = setInterval(async () => {
      if (finished) return;
      try {
        state.phones = await api.phones();
      } catch {
        return;
      }
      const e = person(p.staff_id)?.enrolment;
      if (e?.id !== made.enrolment_id) return;
      if (e.state === 'used') finish(`${p.name}'s iPhone has been set up. Close this and ask them to run the pharmacy test.`);
      else if (e.state === 'cancelled') finish('This code was cancelled.');
    }, POLL_MS);
    dlg.addEventListener('click', async (e) => {
      if (e.target.closest('[data-copy]')) {
        try {
          await navigator.clipboard.writeText(link);
          toast('Link copied');
        } catch {
          toast('Could not copy. Use the QR code instead.', 'error');
        }
      } else if (e.target.closest('[data-cancel-code]')) {
        const { error } = await api.enrolCancel(made.enrolment_id, 'cancelled by the owner', newKey());
        if (error) return toast(enrolErrorText(error), 'error');
        finish('This code was cancelled.');
      }
    });
    dlg.addEventListener('close', () => {
      clearInterval(clock);
      clearInterval(poll);
      reload();
    });
  }

  async function make(p, replace) {
    const first = FIRST_NAME(p.name);
    const reason = await askReason({
      title: replace ? `Replace ${first}'s iPhone?` : `Setup code for ${first}`,
      hint: replace
        ? `${first}'s current iPhone stops working for attendance the moment ${first} sets up the new one (or now, if you continue). Logged with the change.`
        : `A one-time code, valid 15 minutes, for ${first}'s own iPhone only. Logged with the change.`,
      confirm: 'Make the code',
    });
    if (!reason) return;
    const { data, error } = await api.enrolCreate(p.staff_id, replace, reason, newKey());
    if (error) return toast(enrolErrorText(error), 'error');
    if (!data?.token) return toast('The code was made but not returned. Make a new one.', 'error');
    await codeDialog(p, data);
  }

  async function revoke(p) {
    const first = FIRST_NAME(p.name);
    const reason = await askReason({
      title: `Revoke ${first}'s iPhone?`,
      hint: `Its next arrival or leaving is refused and the shortcut stops. ${first} will need a new setup code to use attendance on an iPhone again.`,
      confirm: 'Revoke',
    });
    if (!reason) return;
    const { error } = await api.deviceRevoke(p.device.id, reason, newKey());
    if (error) return toast(enrolErrorText(error), 'error');
    toast('iPhone revoked');
    reload();
  }

  async function cancelCode(p) {
    const ok = await confirmDialog({
      title: 'Cancel the setup code?',
      body: `The code made for ${FIRST_NAME(p.name)} stops working at once.`,
      confirm: 'Cancel code',
    });
    if (!ok) return;
    const { error } = await api.enrolCancel(p.enrolment.id, 'cancelled by the owner', newKey());
    if (error) return toast(enrolErrorText(error), 'error');
    toast('Code cancelled');
    reload();
  }

  async function journal(p) {
    const dlg = openDialog(
      html`<h2>${FIRST_NAME(p.name)}'s iPhone journal</h2>
        <p class="muted small">The last events this phone sent, including the ones that were refused.</p>
        <div id="ios-journal"><p class="muted">Loading…</p></div>
        <div class="actions"><button type="button" class="btn btn-primary" data-close>Close</button></div>`,
      { label: 'iPhone journal' },
    );
    const box = dlg.querySelector('#ios-journal');
    let rows;
    try {
      rows = await api.journal(p.device.id, 20);
    } catch {
      return render(box, html`<p class="err">Could not load the journal.</p>`);
    }
    const lines = (rows ?? []).map(journalLine);
    if (!lines.length) return render(box, html`<p class="muted">Nothing yet.</p>`);
    render(
      box,
      html`<ul class="at-list">
        ${lines.map(
          (l) =>
            html`<li class="at-row${l.tone === 'warn' ? ' at-row-warn' : ''}">
              <span class="at-main"><strong>${l.label}${l.at ? ` · ${timeLabel(l.at)}` : ''}</strong><small>${l.detail}</small></span>
            </li>`,
        )}
      </ul>`,
    );
  }

  async function saveDistances(root) {
    const err = root.querySelector('#ios-err');
    const arrive = Number(root.querySelector('#ios-arrive').value);
    const leave = Number(root.querySelector('#ios-leave').value);
    const bad = validateDistances(arrive, leave);
    err.textContent = bad ?? '';
    err.hidden = !bad;
    if (bad) return;
    const reason = await askReason({ title: 'Why this change?', hint: 'Logged with the change.', confirm: 'Save distances' });
    if (!reason) return;
    const { error } = await api.setIos(arrive, leave, reason, newKey());
    if (error) return toast(enrolErrorText(error), 'error');
    toast('Distances saved');
    reload();
  }

  // Returns true when the click was one of ours.
  function act(a, button, root) {
    if (!a.startsWith('ios-')) return false;
    if (a === 'ios-save') {
      saveDistances(root);
      return true;
    }
    const p = person(button.dataset.id);
    if (!p) return true;
    if (a === 'ios-make') make(p, false);
    else if (a === 'ios-replace') make(p, true);
    else if (a === 'ios-revoke') revoke(p);
    else if (a === 'ios-cancel') cancelCode(p);
    else if (a === 'ios-journal') journal(p);
    return true;
  }

  return { card, act };
}
