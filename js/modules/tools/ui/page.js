// Owner Tools tab, the operational control centre: one verdict, four status lines, then backups, the inventory feed and alerts.
// Menu layout and password are closed folds underneath. The frame is drawn once; only the status parts are drawn again, so an
// acknowledge never wipes a half-typed password or closes something the owner opened.
import { html, render } from '../../../shared/html.js';
import { hero, sectionLabel } from '../../../shared/ui.js';
import { alertLabel } from '../../../shared/alerts.js';
import { shortDate } from '../../../shared/format.js';
import { announce, scrollBehavior } from '../../../shared/a11y.js';
import { ackNotification, changePassword, startRestoreDrill, toolsOverview } from '../data/api.js';
import { mountMenuLayout } from './menuLayout.js';
import { mountWindowsWidget } from './windowsWidget.js';
import { drillItem, feedItem, overview } from './overview.js';
import { ageText, alertDetail, alertText, canAck, drillWatch, notificationState, splitAlerts } from '../domain/tools.js';

const SHOWN_RECORDS = 3;
const WATCH_EVERY_MS = 30e3; // how often a started restore test is looked for (the domain rule gives up after 20 minutes)
const TONE = { good: ['is-ok', '✓'], warn: ['is-attention', '!'], bad: ['is-bad', '✕'] };
const ALERT_STATE = {
  'Waiting to send': ['is-attention', '!'],
  Retrying: ['is-attention', '!'],
  'Could not be delivered': ['is-bad', '✕'],
  Delivered: ['', '✓'],
  Acknowledged: ['', '✓'],
};
const word = ([cls, mark], text) => html`<span class="status-word ${cls}"><span aria-hidden="true">${mark}</span> ${text}</span>`;
const fig = (text) => html`<span class="tc-fig">${text}</span>`;
const mb = (bytes) => (bytes ? `${(bytes / 1048576).toFixed(1)} MB` : '');
const pkt = (options) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour12: false, ...options });
const clock = pkt({ hour: '2-digit', minute: '2-digit' });
const stamp = pkt({ day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const kindName = (kind) => (kind === 'restore_drill' ? 'Restore test' : kind === 'weekly' ? 'Weekly backup' : 'Daily backup');
const head = (name, title) => html`<div class="tc-head" data-head="${name}" tabindex="-1">${sectionLabel(title)}</div>`;

export async function mount(el, { ctx, modules } = {}) {
  const state = {
    data: null,
    checked: null,
    open: new Set(),
    busy: new Set(),
    notes: new Map(),
    framed: false,
    unsaved: false,
    reads: 0,
    drill: { phase: 'idle', startedAt: null, message: '' },
  };
  let watchTimer = null;
  el.classList.add('tc');
  const unsavedMark = () => {
    const mark = el.querySelector('[data-unsaved]');
    if (mark) mark.hidden = !state.unsaved;
  };
  // The menu layout editor keeps its own state, so it is mounted once into a node that lives as long as the page.
  const canArrange = (ctx?.permissions ?? []).includes('settings.manage') && Array.isArray(modules);
  const layoutHost = document.createElement('div');
  layoutHost.className = 'tl-host';
  const stopLayout = canArrange
    ? mountMenuLayout(layoutHost, {
        modules,
        onDirty: (dirty) => {
          state.unsaved = dirty;
          unsavedMark();
        },
      })
    : () => {};

  // The Windows widget pairing keeps its own state and is mounted once, like the menu layout.
  const widgetHost = document.createElement('div');
  widgetHost.className = 'tl-win-host';
  let stopWidget = () => {};
  const widgetFold = () => {
    if (!canArrange) return;
    stopWidget();
    stopWidget = mountWindowsWidget(widgetHost);
  };

  const banner = () => hero({ title: 'Tools', sub: 'Operational health, backups and system alerts.' });
  const isOpen = (key) => (state.open.has(key) ? 'open' : '');
  const slot = (name) => el.querySelector(`[data-section="${name}"]`);

  const statusView = (v) =>
    html`<section class="tc-verdict ${TONE[v.level][0]}">
        <h2><span aria-hidden="true">${TONE[v.level][1]}</span> ${v.headline}</h2>
        ${v.detail ? html`<p>${v.detail}</p>` : ''}
        <p class="muted small">Checked ${fig(clock.format(state.checked))}</p>
      </section>
      <section class="card tc-register" aria-label="Status of each part">
        ${v.items.map(
          (i) =>
            html`<button
              type="button"
              class="tc-line"
              data-act="jump"
              data-to="${i.key === 'drill' ? 'restore' : i.key === 'backup' ? 'backups' : i.key}"
            >
              <span class="tc-line-name">${i.name}</span> ${word(TONE[i.tone], i.word)} <span class="tc-line-text">${i.text}</span>
            </button>`,
        )}
      </section>`;

  const record = (r, now) =>
    html`<li class="tc-rec">
      <span
        ><strong>${kindName(r.kind)}</strong> ${word(r.status === 'ok' ? ['', '✓'] : TONE.bad, r.status === 'ok' ? 'OK' : 'Failed')}</span
      >
      <span class="muted small">${fig(r.day ? shortDate(r.day) : ageText(r.created_at, now))} ${fig(mb(r.size_bytes))}</span>
      ${r.error ? html`<span class="small">${r.error}</span>` : ''}
    </li>`;

  // The "Run restore test" control. It restores the newest backup into the scratch project on GitHub; the result lands in the records above.
  const drillControl = () => {
    const d = state.drill;
    const busy = d.phase === 'starting' || d.phase === 'running';
    const label = d.phase === 'starting' ? 'Starting…' : d.phase === 'running' ? 'Running…' : 'Run restore test now';
    return html`<div class="tc-drill">
      <button class="btn" type="button" data-act="drill" aria-disabled="${busy ? 'true' : 'false'}">${label}</button>
      <span class="muted small"
        >Restores last night's backup into the scratch project on GitHub, checks every table, then empties the scratch copy. Takes about 10
        minutes.</span
      >
      ${d.message ? html`<p class="note ${d.phase === 'error' ? 'note-error' : 'note-info'}" role="status">${d.message}</p>` : ''}
    </div>`;
  };

  const stopWatch = () => {
    if (watchTimer) clearInterval(watchTimer);
    watchTimer = null;
  };
  // After a start, look for the new restore-test record every half minute for up to 20 minutes, then say so plainly.
  function watch() {
    stopWatch();
    watchTimer = setInterval(async () => {
      const d = state.drill;
      if (d.phase !== 'running') return stopWatch();
      await load();
      const seen = drillWatch(state.data?.backups, d.startedAt, new Date());
      if (seen.state === 'waiting') return;
      stopWatch();
      d.phase = seen.state === 'ok' ? 'done' : seen.state === 'failed' ? 'error' : 'idle';
      d.message = seen.message;
      announce(seen.message);
      if (state.data) paint();
    }, WATCH_EVERY_MS);
  }
  async function runDrill() {
    const d = state.drill;
    if (d.phase === 'starting' || d.phase === 'running') return;
    d.phase = 'starting';
    d.message = '';
    paint();
    let r;
    try {
      r = await startRestoreDrill();
    } catch {
      r = { ok: false, body: { message: 'That did not work. Please try again.' } };
    }
    if (r.ok) {
      d.phase = 'running';
      d.startedAt = new Date();
      d.message = 'Started. It takes about 10 minutes. This page checks for the result by itself.';
      watch();
    } else {
      d.phase = 'error';
      d.message = r.body?.message ?? 'That did not work. Please try again.';
    }
    announce(d.message);
    paint();
  }

  const backupsView = (b, now) => {
    const recent = b?.recent ?? [];
    const good = recent.find((r) => r.kind === 'daily' && r.status === 'ok');
    const failed = b?.last_failed && (!b.last_ok_daily || new Date(b.last_failed) > new Date(b.last_ok_daily));
    const why = recent.find((r) => r.kind === 'daily' && r.status === 'failed');
    const drill = drillItem(b, now);
    const older = recent.slice(SHOWN_RECORDS);
    return html`${head('backups', 'Backups')}
      <section class="card">
        <div class="tc-fact">
          <span class="tc-fact-name">Last good backup</span>
          ${
            b?.last_ok_daily
              ? html`<span class="tc-fact-value">${fig(ageText(b.last_ok_daily, now))}</span>
                  <span class="muted small"
                    >Uploaded and checked ${fig(stamp.format(new Date(b.last_ok_daily)))} ${fig(mb(good?.size_bytes))}</span
                  >`
              : html`<span class="tc-fact-value">None recorded yet</span>`
          }
        </div>
        ${
          failed
            ? html`<div class="tc-fact">
                <span class="tc-fact-name">Latest attempt</span>
                <span>${word(TONE.bad, 'Failed')} ${fig(ageText(b.last_failed, now))}</span>
                ${why?.error ? html`<span class="small">${why.error}</span>` : ''}
              </div>`
            : ''
        }
        <div class="tc-fact">
          <div class="tc-head" data-head="restore" tabindex="-1"><h4 class="tc-fact-name">Restore test</h4></div>
          <span>${word(TONE[drill.tone], drill.word)} ${drill.text}</span>
          <span class="muted small">An upload check does not prove a backup can be restored.</span>
          <span class="muted small">A failed test is only noticed while it is among the newest 10 records.</span>
          ${drillControl()}
        </div>
        ${
          recent.length === 0
            ? html`<p class="muted small">Nothing recorded yet. The first backup runs at 18:00 Pakistan time once it is set up.</p>`
            : html`<h4 class="tc-fact-name">Recent records</h4>
                <ul class="tc-records">
                  ${recent.slice(0, SHOWN_RECORDS).map((r) => record(r, now))}
                </ul>
                ${
                  older.length === 0
                    ? ''
                    : html`<details data-fold="records" ${isOpen('records')}>
                        <summary class="muted small">Older records (${older.length})</summary>
                        <ul class="tc-records">
                          ${older.map((r) => record(r, now))}
                        </ul>
                      </details>`
                }`
        }
      </section>`;
  };

  const feedView = (feed, now) => {
    const status = feedItem(feed, now);
    return html`${head('feed', 'Inventory feed')}
      <section class="card">
        <div class="tc-fact">
          <span>${word(TONE[status.tone], status.word)} ${status.text}</span>
          ${feed?.last_ok ? html`<span class="muted small">Last successful sync ${fig(stamp.format(new Date(feed.last_ok)))}</span>` : ''}
        </div>
      </section>`;
  };

  const alertRow = (x, now) => {
    const { title } = alertText(x, alertLabel);
    const detail = alertDetail(x);
    const what = notificationState(x);
    const busy = state.busy.has(x.id);
    const note = state.notes.get(x.id);
    const open = canAck(x) ? `tc-open ${what === 'Could not be delivered' ? 'tc-bad' : ''}` : '';
    return html`<div class="row tc-alert ${open}" data-row="${x.id}" tabindex="-1">
      <div class="tc-alert-main">
        <strong>${title}</strong>
        <span class="muted small">${word(ALERT_STATE[what], what)} ${fig(ageText(x.created_at, now))}</span>
        ${
          detail
            ? html`<details class="alert-body" data-fold="msg-${x.id}" ${isOpen(`msg-${x.id}`)}>
                <summary class="muted small">Show message</summary>
                <pre tabindex="0" role="group" aria-label="Message">${detail}</pre>
              </details>`
            : ''
        }
        ${note ? html`<p class="note note-error" role="alert">${note}</p>` : ''}
      </div>
      ${
        canAck(x)
          ? html`<div class="actions">
              <button
                class="btn"
                type="button"
                data-act="ack"
                data-id="${x.id}"
                aria-label="Acknowledge: ${title}"
                aria-disabled="${busy ? 'true' : 'false'}"
              >
                ${busy ? 'Acknowledging…' : 'Acknowledge'}
              </button>
            </div>`
          : ''
      }
    </div>`;
  };

  const alertsView = (n, now) => {
    const list = n?.recent ?? [];
    const { shown, older } = splitAlerts(list);
    const waiting = older.filter(canAck).length;
    const unlisted = (n?.failed ?? 0) - list.filter((x) => x.status === 'failed' && !x.acked_at).length;
    return html`${head('alerts', 'Alerts')}
      <section class="card">
        <p class="muted small">${fig(n?.failed ?? 0)} failed · ${fig(n?.unsent ?? 0)} not sent yet</p>
        ${
          unlisted > 0
            ? html`<p class="note-info small">${unlisted} more failed ${unlisted === 1 ? 'alert is' : 'alerts are'} not in this list.</p>`
            : ''
        }
        ${
          list.length === 0
            ? html`<p class="muted">No alerts yet.</p>`
            : html`${shown.map((x) => alertRow(x, now))}${
                older.length === 0
                  ? ''
                  : html`<details class="alerts-older" data-fold="older" ${isOpen('older')}>
                      <summary class="muted small">Older alerts (${older.length})${waiting ? `, ${waiting} to acknowledge` : ''}</summary>
                      ${older.map((x) => alertRow(x, now))}
                    </details>`
              }`
        }
      </section>`;
  };

  const accountView = html`<details class="tc-fold" data-fold="password" ${isOpen('password')}>
    <summary>Change password</summary>
    <form class="card" data-form="pw" autocomplete="off">
      <label class="field"
        ><span>Current password</span><input name="current" type="password" autocomplete="current-password" required
      /></label>
      <label class="field"
        ><span>New password (10+ characters)</span><input name="next" type="password" autocomplete="new-password" minlength="10" required
      /></label>
      <button class="btn btn-primary" type="submit">Change password</button>
      <p id="pw-status" class="note" role="status"></p>
    </form>
  </details>`;

  function frame() {
    render(
      el,
      html`${banner()}
        <div data-section="status"></div>
        <div class="tc-cols">
          <div class="tc-col">
            <div data-section="backups"></div>
            <div data-section="feed"></div>
          </div>
          <div class="tc-col">
            <div data-section="alerts"></div>
          </div>
        </div>
        ${
          canArrange
            ? html`<details class="tc-fold" data-fold="menu" ${isOpen('menu')}>
                <summary>
                  <span>Menu layout</span>
                  <span class="status-word is-attention" data-unsaved hidden><span aria-hidden="true">!</span> Unsaved changes</span>
                </summary>
                <div data-slot="menu-layout"></div>
              </details>`
            : ''
        }
        ${
          canArrange
            ? html`<details class="tc-fold" data-fold="widget" ${isOpen('widget')}>
                <summary><span>Windows desktop widget</span></summary>
                <div data-slot="windows-widget"></div>
              </details>`
            : ''
        }
        ${accountView}`,
    );
    el.querySelector('[data-slot="menu-layout"]')?.replaceWith(layoutHost);
    if (canArrange) {
      el.querySelector('[data-slot="windows-widget"]')?.replaceWith(widgetHost);
      widgetFold();
    }
    unsavedMark();
    state.framed = true;
  }

  function paint() {
    const o = state.data;
    const now = state.checked;
    if (!state.framed) frame();
    render(slot('status'), statusView(overview(o, now)));
    render(slot('backups'), backupsView(o.backups, now));
    render(slot('feed'), feedView(o.feed, now));
    render(slot('alerts'), alertsView(o.notifications, now));
  }

  function refuse(message, retry) {
    state.framed = false;
    render(
      el,
      html`${banner()}
        <p class="note ${retry ? 'note-error' : ''}" role="alert">${message}</p>
        ${retry ? html`<button type="button" class="btn" data-act="retry">Try again</button>` : ''}`,
    );
  }

  // Reads the page's data. Resolves false when the read failed and the old drawing was kept.
  async function load() {
    const mine = ++state.reads;
    let o;
    try {
      o = await toolsOverview();
    } catch {
      if (mine !== state.reads) return true;
      if (!state.data) refuse('Could not load this page. Please try again.', true);
      return false;
    }
    if (mine !== state.reads) return true; // a newer read is on its way
    state.data = o;
    state.checked = new Date();
    if (o) paint();
    else refuse('Owner access with the second factor is needed to see this page.', false);
    return true;
  }

  async function acknowledge(id) {
    if (state.busy.has(id)) return;
    state.busy.add(id);
    state.notes.delete(id);
    paint();
    try {
      await ackNotification(id);
      if (!(await load())) state.notes.set(id, 'Acknowledged. Could not refresh this page.');
    } catch {
      state.notes.set(id, 'That did not work. Please try again.');
    }
    state.busy.delete(id);
    announce(state.notes.get(id) ?? 'Acknowledged.');
    if (!state.data || state.busy.size) return; // another acknowledge is still in flight and will draw the newest list
    const focused = document.activeElement;
    const wasHere = !focused || focused === document.body || slot('alerts')?.contains(focused);
    paint();
    if (!wasHere) return; // the owner has moved on; leave them there
    const row = [...el.querySelectorAll('[data-row]')].find((r) => r.dataset.row === id);
    (row?.querySelector('[data-act="ack"]') ?? row)?.focus({ preventScroll: true });
  }

  el.onsubmit = async (e) => {
    const form = e.target.closest('[data-form="pw"]');
    if (!form) return;
    e.preventDefault();
    const status = form.querySelector('#pw-status');
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    status.className = 'note';
    status.textContent = 'Checking…';
    let r;
    try {
      r = await changePassword(form.elements.current.value, form.elements.next.value);
    } catch {
      r = { ok: false, message: 'That did not work. Please try again.' };
    }
    btn.disabled = false;
    status.className = r.ok ? 'note note-ok' : 'note note-error';
    status.textContent = r.ok ? 'Password changed.' : r.message;
    if (r.ok) form.reset();
  };
  el.onclick = (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || layoutHost.contains(btn) || widgetHost.contains(btn)) return;
    const { act, id, to } = btn.dataset;
    if (act === 'ack') acknowledge(id);
    if (act === 'retry') load();
    if (act === 'drill') runDrill();
    if (act === 'jump') {
      // Not a "#" link: the address belongs to the router.
      const target = el.querySelector(`[data-head="${to}"]`);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    }
  };
  // What the owner opened stays open when a part is drawn again.
  const onToggle = (e) => {
    const key = e.target.dataset?.fold;
    if (!key) return;
    if (e.target.open) state.open.add(key);
    else state.open.delete(key);
  };
  el.addEventListener('toggle', onToggle, true); // toggle does not bubble
  await load();
  return () => {
    stopWatch();
    el.removeEventListener('toggle', onToggle, true);
    stopLayout();
    stopWidget();
  };
}
