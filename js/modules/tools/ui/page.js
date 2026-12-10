// Owner Tools tab: alerts, backups and feed health in one calm place.
import { html, render } from '../../../shared/html.js';
import { hero, sectionLabel } from '../../../shared/ui.js';
import { alertLabel } from '../../../shared/alerts.js';
import { shortDate } from '../../../shared/format.js';
import { ackNotification, changePassword, toolsOverview } from '../data/api.js';
import { mountMenuLayout } from './menuLayout.js';
import {
  ageText,
  alertDetail,
  alertText,
  backupStatus,
  canAck,
  drillStatus,
  feedStatus,
  notificationState,
  splitAlerts,
} from '../domain/tools.js';

const chip = (s) => html`<span class="kchip ${s.tone === 'good' ? 'pos' : s.tone === 'bad' ? 'neg' : ''}">${s.text}</span>`;
const mb = (bytes) => (bytes ? `${(bytes / 1048576).toFixed(1)} MB` : '');

export async function mount(el, { ctx, modules } = {}) {
  const state = { error: null };
  // The menu layout editor keeps its own state and is not redrawn when this page redraws (after Acknowledge), so it lives in a node
  // that is moved back into each new drawing.
  const canArrange = (ctx?.permissions ?? []).includes('settings.manage') && Array.isArray(modules);
  const layoutHost = document.createElement('div');
  layoutHost.className = 'tl-host';
  const stopLayout = canArrange ? mountMenuLayout(layoutHost, { modules }) : () => {};

  async function draw() {
    let o = null;
    try {
      o = await toolsOverview();
    } catch {
      state.error = 'Could not load this page. Please try again.';
    }
    const now = new Date();
    const head = hero({ label: 'Owner', title: 'Tools', sub: 'Alerts, backups and feed health.' });
    if (!o) {
      render(
        el,
        html`${head}
          <p class="note ${state.error ? 'note-error' : ''}" role="alert">
            ${state.error ?? 'Owner access with the second factor is needed to see this page.'}
          </p>`,
      );
      return;
    }
    const b = o.backups;
    const alertRow = (x) => {
      const text = alertText(x, alertLabel);
      const detail = alertDetail(x);
      return html`<div class="row">
        <div>
          <strong>${text.title}</strong><br />
          <span class="muted small">${notificationState(x)} · ${ageText(x.created_at, now)}</span>
          ${
            detail
              ? html`<details class="alert-body">
                  <summary class="muted small">Show message</summary>
                  <pre>${detail}</pre>
                </details>`
              : ''
          }
        </div>
        ${canAck(x) ? html`<div class="actions"><button class="btn" data-act="ack" data-id="${x.id}">Acknowledge</button></div>` : ''}
      </div>`;
    };
    const n = o.notifications;
    render(
      el,
      html`${head} ${state.error ? html`<p class="note note-error" role="alert">${state.error}</p>` : ''} ${sectionLabel('Backups')}
        <section class="card">
          <div class="row"><div>${chip(backupStatus(b, now))}</div></div>
          <div class="row"><div>${chip(drillStatus(b, now))}</div></div>
          ${
            b.recent.length === 0
              ? html`<p class="muted small">Nothing recorded yet. The first backup runs at 18:00 Pakistan time once it is set up.</p>`
              : b.recent.map(
                  (r) =>
                    html`<div class="row">
                      <div>
                        <strong>${r.kind === 'restore_drill' ? 'Restore test' : 'Daily backup'}</strong> ·
                        ${r.status === 'ok' ? 'OK' : 'Failed'}<br />
                        <span class="muted small"
                          >${r.day ? shortDate(r.day) : ageText(r.created_at, now)} ${mb(r.size_bytes)} ${r.error ?? ''}</span
                        >
                      </div>
                    </div>`,
                )
          }
        </section>
        ${sectionLabel('Inventory feed')}
        <section class="card">
          <div class="row"><div>${chip(feedStatus(o.feed, now))}</div></div>
        </section>
        ${sectionLabel('Alerts')}
        <section class="card">
          <p class="muted small">${n.failed} failed · ${n.unsent} not sent yet</p>
          ${
            n.recent.length === 0
              ? html`<p class="muted">No alerts yet.</p>`
              : html`${splitAlerts(n.recent).shown.map(alertRow)}${
                  splitAlerts(n.recent).older.length === 0
                    ? ''
                    : html`<details class="alerts-older">
                        <summary class="muted small">Older alerts (${splitAlerts(n.recent).older.length})</summary>
                        ${splitAlerts(n.recent).older.map(alertRow)}
                      </details>`
                }`
          }
        </section>
        <div data-slot="menu-layout"></div>
        ${sectionLabel('Account')}
        <section class="card">
          <form data-form="pw" autocomplete="off">
            <label class="field"
              ><span>Current password</span><input name="current" type="password" autocomplete="current-password" required
            /></label>
            <label class="field"
              ><span>New password (10+ characters)</span
              ><input name="next" type="password" autocomplete="new-password" minlength="10" required
            /></label>
            <button class="btn btn-primary" type="submit">Change password</button>
            <p id="pw-status" class="note" role="status"></p>
          </form>
        </section>`,
    );
    el.querySelector('[data-slot="menu-layout"]')?.replaceWith(...(canArrange ? [layoutHost] : []));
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
    status.className = r.ok ? 'note' : 'note note-error';
    status.textContent = r.ok ? 'Password changed.' : r.message;
    if (r.ok) form.reset();
  };
  el.onclick = async (e) => {
    const btn = e.target.closest('[data-act="ack"]');
    if (!btn) return;
    state.error = null;
    try {
      await ackNotification(btn.dataset.id);
    } catch {
      state.error = 'That did not work. Please try again.';
    }
    await draw();
  };
  await draw();
  return stopLayout;
}
