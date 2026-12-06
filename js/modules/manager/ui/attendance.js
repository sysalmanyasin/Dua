// Attendance. Sub tabs, each shown only to people who may use it (the database checks every call again):
//   Today    the person's own Check in / Check out button; for the owner a "needs attention" strip and who is at work now
//   History  the person's own last two weeks; for the owner a Day / Week view with a "problems only" filter
//   Phone    automatic attendance on this phone (Android app only): a short status, the checklist, what the phone detected
//   Places   the owner's places (geofence) and limits
//   Devices  the owner's iPhone list: setup codes, revoking, journals, iPhone distances
// Permissions: attendance.check_in, attendance.view_all, attendance.manage.
// Each tab loads only its own data when it is opened. The phone only reports where it is. The server measures the distance and decides (migration 0110).
import { announce } from '../../../shared/a11y.js';
import { html, render } from '../../../shared/html.js';
import { hero, sectionLabel } from '../../../shared/ui.js';
import { shortDate, todayPkt } from '../../../shared/format.js';
import * as api from '../data/attendanceApi.js';
import {
  addDays,
  attentionCount,
  autoChecklist,
  autoSummary,
  coordinateText,
  dayRows,
  dayState,
  gapRows,
  groupByDay,
  journalDetail,
  journalLabel,
  journalTone,
  parseCoordinates,
  pendingText,
  peopleRows,
  reasonText,
  refusedDetail,
  refusedAttempts,
  resultMessage,
  spanText,
  timeLabel,
  validateAccuracy,
  validatePlace,
  validateStable,
  workedText,
} from '../domain/attendance.js';
import { createIphoneCard } from './attendanceIphone.js';
import { askReason, errorCard, loadingCard, newKey, openDialog, toast } from './parts.js';

export async function mount(el, { ctx } = {}) {
  const perms = ctx?.permissions;
  const has = (k) => (perms?.has ? perms.has(k) : (perms ?? []).includes(k));
  const can = { checkIn: has('attendance.check_in'), view: has('attendance.view_all'), manage: has('attendance.manage') };
  const state = {
    tab: null,
    loaded: new Set(), // tabs whose data has been read at least once
    range: null, // History: 'day' | 'week' | 'mine'
    problems: false, // History: show only what needs a look
    me: null,
    mine: null,
    records: null, // the owner's chosen day
    gaps: [],
    week: null,
    todayRecords: null, // today, for the "needs attention" strip
    todayGaps: [],
    health: null,
    phones: null,
    auto: null,
    autoBusy: false,
    setup: null,
    date: todayPkt(),
    busy: false,
    message: null,
    key: null,
    error: false,
  };

  // ── which tabs this person gets ──
  const historyRanges = () => [can.view ? 'day' : null, can.view ? 'week' : null, can.checkIn ? 'mine' : null].filter(Boolean);
  const RANGE_LABEL = { day: 'Day', week: 'Week', mine: 'Mine' };

  // everything that needs a look today, in one place (also the badge on the Today tab)
  const attention = () => {
    if (!can.view) return { items: [], total: 0 };
    const today = todayPkt();
    const bad = state.health ? attentionCount(state.health) : 0;
    const refused = state.todayRecords ? refusedAttempts(state.todayRecords, today).length : 0;
    const gaps = state.todayGaps.length;
    const items = [];
    if (bad) items.push(`${bad} phone${bad === 1 ? '' : 's'} not tracking`);
    if (refused) items.push(`${refused} refused attempt${refused === 1 ? '' : 's'} today`);
    if (gaps) items.push(`${gaps} time${gaps === 1 ? '' : 's'} a phone stopped tracking today`);
    return { items, total: bad + refused + gaps };
  };

  const availableTabs = () => {
    const tabs = [];
    if (can.checkIn || can.view) {
      const n = attention().total;
      tabs.push({ id: 'today', label: n ? `Today (${n})` : 'Today' });
      tabs.push({ id: 'history', label: 'History' });
    }
    if (can.checkIn && api.autoSupported()) tabs.push({ id: 'phone', label: 'Phone' });
    if (can.view || can.manage) {
      tabs.push({ id: 'places', label: 'Places' });
      tabs.push({ id: 'devices', label: 'Devices' });
    }
    return tabs;
  };

  // What the phone says about automatic attendance. A failure here only hides the card; it never breaks the rest of the page.
  async function readAuto(sync = false) {
    try {
      // The phone only learns about places when Dua starts; ask the server again so a place added since then is picked up here.
      if (sync) {
        try {
          await api.syncPlaces();
        } catch {
          // no connection: the phone keeps the places it already has
        }
      }
      state.auto = await api.autoStatus();
    } catch {
      state.auto = null;
    }
  }

  // Reads only what one tab needs.
  async function loadTab(tab) {
    try {
      const jobs = [];
      if (tab === 'today') {
        const today = todayPkt();
        if (can.checkIn) jobs.push(api.today().then((v) => (state.me = v)));
        if (can.view) {
          jobs.push(api.list(today, today).then((v) => (state.todayRecords = v)));
          // an older database has no health functions: the rest of the page must still work
          jobs.push(
            api.health().then(
              (v) => (state.health = v),
              () => (state.health = null),
            ),
          );
          jobs.push(
            api.gaps(today, today).then(
              (v) => (state.todayGaps = v ?? []),
              () => (state.todayGaps = []),
            ),
          );
        }
      } else if (tab === 'history') {
        const today = todayPkt();
        if (state.range === 'mine') jobs.push(api.myHistory(addDays(today, -13), today).then((v) => (state.mine = v)));
        if (state.range === 'day') {
          jobs.push(api.list(state.date, state.date).then((v) => (state.records = v)));
          jobs.push(
            api.gaps(state.date, state.date).then(
              (v) => (state.gaps = v ?? []),
              () => (state.gaps = []),
            ),
          );
        }
        if (state.range === 'week') jobs.push(api.summary(addDays(state.date, -6), state.date).then((v) => (state.week = v)));
      } else if (tab === 'phone') {
        jobs.push(readAuto(true));
      } else if (tab === 'places') {
        jobs.push(api.setup().then((v) => (state.setup = v)));
      } else if (tab === 'devices') {
        // The iPhone list is optional: if it cannot be read the rest of the page still works.
        jobs.push(
          api.phones().then(
            (v) => (state.phones = v),
            () => (state.phones = null),
          ),
        );
      }
      await Promise.all(jobs);
      state.loaded.add(tab);
      if (state.tab === tab) state.error = false;
    } catch {
      if (state.tab === tab) state.error = true;
    }
    paint();
  }

  const load = () => loadTab(state.tab);

  function setTab(id) {
    if (!id || id === state.tab) return;
    state.tab = id;
    state.error = false;
    if (id === 'history' && !historyRanges().includes(state.range)) state.range = historyRanges()[0] ?? null;
    paint();
    loadTab(id);
  }

  function refreshHistory() {
    state.loaded.delete('history');
    state.error = false;
    paint();
    loadTab('history');
  }

  // ── the person's own check-in ──
  async function punch() {
    if (state.busy || !state.me) return;
    const kind = state.me.state === 'in' ? 'out' : 'in';
    state.busy = true;
    state.message = { ok: true, text: 'Finding your location…' };
    paint();
    let fix;
    try {
      fix = await api.currentLocation();
    } catch (err) {
      state.busy = false;
      state.message = { ok: false, text: api.locationProblem(err) };
      return paint();
    }
    // The same key is kept while the server could not be reached, so pressing again never records twice.
    state.key ??= newKey();
    const { data, error } = await api.checkIn(kind, fix, state.key);
    state.busy = false;
    if (error) {
      state.message = { ok: false, text: 'Could not reach the server. Check your connection and press the button again.' };
      return paint();
    }
    state.key = null;
    state.message = resultMessage(data, kind);
    state.loaded.delete('history');
    await load();
    announce(state.message?.text ?? (kind === 'in' ? 'Checked in.' : 'Checked out.')); // the status strip is redrawn whole, so say it
  }

  // The time of a journal line, with its day underneath when it is not today (the journal can hold yesterday).
  const when = (ms) => {
    const iso = new Date(ms).toISOString();
    const day = new Date(ms + 5 * 3600 * 1000).toISOString().slice(0, 10);
    return html`<span class="at-when"><b>${timeLabel(iso)}</b>${day === todayPkt() ? '' : html`<small>${shortDate(day)}</small>`}</span>`;
  };

  // ═══════════ TODAY ═══════════

  // One strip that says whether anything needs a look, instead of the same problems spread over four cards.
  const attentionStrip = () => {
    const { items } = attention();
    return html`<div class="at-status at-status-${items.length ? 'warn' : 'ok'}" role="status">
      <span class="at-dot"></span>
      <div>
        <strong>${items.length ? 'Needs a look' : 'All clear today'}</strong>
        ${items.map((t) => html`<small>${t}</small>`)}
        ${items.length ? html`<button type="button" class="link" data-act="see-problems">See details</button>` : ''}
      </div>
    </div>`;
  };

  const checkInCard = () => {
    const me = state.me;
    const needApp = me.require_app && !api.insideApp();
    const checkedIn = me.state === 'in';
    return html`<section class="card at-card">
      <h2>My attendance</h2>
      <div class="at-status ${checkedIn ? 'at-status-ok' : ''}" role="status">
        <div><strong>${checkedIn ? '✓ You are checked in.' : 'You are not checked in.'}</strong></div>
      </div>
      ${me.has_place ? '' : html`<p class="muted">The owner has not set up an attendance place yet.</p>`}
      ${needApp ? html`<p class="muted">Open Dua in the Android app to check in. The website cannot confirm where you are.</p>` : ''}
      <button type="button" class="btn btn-primary at-big" data-act="punch" ${state.busy ? 'disabled' : ''}>
        ${checkedIn ? 'Check out' : 'Check in'}
      </button>
      ${state.message ? html`<p class="${state.message.ok ? 'muted' : 'err'}" role="alert">${state.message.text}</p>` : ''}
      ${
        me.events.length
          ? html`<ul class="at-list">
              ${me.events.map(
                (e) =>
                  html`<li class="at-row ${e.status === 'accepted' ? '' : 'at-row-warn'}">
                    <span class="at-main">
                      <span><span class="at-kind">${e.kind === 'in' ? 'In' : 'Out'}</span> <strong>${timeLabel(e.at)}</strong></span>
                      ${e.status === 'accepted' ? '' : html`<small>${reasonText(e.reason, e.kind)}</small>`}
                    </span>
                    <span class="at-side">
                      ${e.status === 'accepted' ? html`<span class="chip chip-ok">Recorded</span>` : html`<span class="chip chip-warn">Refused</span>`}
                    </span>
                  </li>`,
              )}
            </ul>`
          : ''
      }
    </section>`;
  };

  // the owner's "who is at work": each person's state and whether their phone is tracking
  const peopleCard = () => {
    const people = peopleRows(state.health);
    const bad = attentionCount(state.health);
    return html`<section class="card at-card">
      <h2>Who is at work</h2>
      <p class="muted">
        ${people.filter((p) => p.at_work).length} at work now ·
        ${bad ? `${bad} phone${bad === 1 ? '' : 's'} not tracking` : 'every phone that reported is tracking'}
      </p>
      ${state.health.auto_enabled ? '' : html`<p class="muted">Automatic recording is off, so nothing is recorded or alerted. Phone states are shown for testing.</p>`}
      ${
        people.length
          ? html`<ul class="at-list">
              ${people.map(
                (p) =>
                  html`<li class="at-row${p.phoneInfo.tone === 'bad' ? ' at-row-warn' : ''}">
                    <span class="at-main"
                      ><strong>${p.name}</strong
                      ><small
                        >${p.at_work ? `In since ${timeLabel(p.since)}${p.source === 'auto' ? ' (automatic)' : ''}` : 'Not in'} ·
                        ${p.phoneInfo.text}${p.phoneInfo.note ? ` · ${p.phoneInfo.note}` : ''}</small
                      ></span
                    >
                    <span class="at-side">
                      ${p.at_work ? html`<span class="chip chip-ok">At work</span>` : html`<span class="chip">Out</span>`}
                      ${p.phoneInfo.tone === 'bad' ? html`<span class="chip chip-warn">Not tracking</span>` : ''}
                    </span>
                  </li>`,
              )}
            </ul>`
          : html`<p class="muted">Nobody holds the check-in right yet. Give it to each person in Users &amp; Access.</p>`
      }
    </section>`;
  };

  const todayPanel = () =>
    html`${can.view ? attentionStrip() : ''} ${can.checkIn && state.me ? checkInCard() : ''} ${can.view && state.health ? peopleCard() : ''}`;

  // ═══════════ HISTORY ═══════════

  const rangeBar = () => {
    const ranges = historyRanges();
    if (ranges.length < 2) return '';
    return html`<div class="tabs-seg" role="group" aria-label="History range">
      ${ranges.map(
        (r) =>
          html`<button type="button" class="tab" aria-pressed="${state.range === r ? 'true' : 'false'}" data-act="range" data-range="${r}">
            ${RANGE_LABEL[r]}
          </button>`,
      )}
    </div>`;
  };

  // ‹ date › instead of a bare date field
  const dateBar = () =>
    html`<div class="actions">
        <button type="button" class="btn btn-ghost" data-act="day-prev" aria-label="Day before">‹</button>
        <input type="date" id="at-date" value="${state.date}" max="${todayPkt()}" aria-label="Day" />
        <button
          type="button"
          class="btn btn-ghost"
          data-act="day-next"
          aria-label="Day after"
          ${state.date >= todayPkt() ? 'disabled' : ''}
        >
          ›
        </button>
      </div>
      <label class="at-check">
        <input type="checkbox" id="at-prob" ${state.problems ? 'checked' : ''} />
        <span><strong>Problems only</strong><small>Refused attempts and days without a check-out.</small></span>
      </label>`;

  const historyCard = () => {
    const days = state.mine?.days ?? [];
    return html`<section class="card at-card">
      <h2>My last two weeks</h2>
      ${
        days.length
          ? html`<ul class="at-list">
              ${days.map(
                (d) =>
                  html`<li class="at-row">
                    <span class="at-main"><strong>${shortDate(d.date)}</strong><small>${spanText(d)}</small></span>
                    <span class="at-side">
                      <b>${workedText(d.worked_minutes)}</b
                      >${d.refused ? html`<span class="chip chip-warn">${d.refused} refused</span>` : ''}
                    </span>
                  </li>`,
              )}
            </ul>`
          : html`<p class="muted">Nothing recorded in the last two weeks.</p>`
      }
    </section>`;
  };

  // the owner's chosen day
  const dayCard = () => {
    const allRows = dayRows(state.records, state.date);
    const rows = state.problems ? allRows.filter((r) => r.refused) : allRows;
    const refused = refusedAttempts(state.records, state.date);
    const nIn = allRows.filter((r) => r.present).length;
    return html`<section class="card at-card">
      <h2>${state.date === todayPkt() ? 'Today' : shortDate(state.date)}</h2>
      ${dateBar()}
      <p class="muted">
        ${allRows.length ? `${nIn} in now · ${allRows.length} recorded on ${shortDate(state.date)}` : `Nobody recorded on ${shortDate(state.date)}.`}
      </p>
      ${
        rows.length
          ? html`<ul class="at-list">
              ${rows.map(
                (r) =>
                  html`<li class="at-row${r.refused ? ' at-row-warn' : ''}">
                    <span class="at-main"
                      ><strong>${r.name}</strong
                      ><small>${spanText({ firstIn: r.firstIn, lastOut: r.lastOut, open: r.present })}</small></span
                    >
                    <span class="at-side">
                      ${r.refused ? html`<span class="chip chip-warn">${r.refused} refused</span>` : ''}
                      ${r.present ? html`<span class="chip chip-ok">In now</span>` : html`<span class="chip">Out</span>`}
                    </span>
                  </li>`,
              )}
            </ul>`
          : state.problems && allRows.length
            ? html`<p class="muted">No problems on this day.</p>`
            : ''
      }
      ${
        state.gaps.length
          ? html`${sectionLabel('Times a phone was not tracking')}
              <ul class="at-list">
                ${gapRows(state.gaps).map(
                  (g) =>
                    html`<li class="at-row at-row-warn">
                      <span class="at-main"
                        ><span><strong>${g.name}</strong></span
                        ><small>${g.text} · ${g.to ? `${g.from} to ${g.to}` : `since ${g.from}, still not tracking`}</small></span
                      >
                    </li>`,
                )}
              </ul>`
          : ''
      }
      ${
        refused.length
          ? html`${sectionLabel('Refused attempts')}
              <ul class="at-list">
                ${refused.map(
                  (r) =>
                    html`<li class="at-row at-row-warn">
                      <span class="at-main">
                        <span><strong>${r.name}</strong> ${r.kind === 'in' ? 'in' : 'out'} at ${timeLabel(r.at)}</span>
                        <small>${reasonText(r.reason, r.kind)}${refusedDetail(r)}</small>
                      </span>
                      <span class="at-side">${r.source === 'auto' ? html`<span class="chip">Automatic</span>` : ''}</span>
                    </li>`,
                )}
              </ul>`
          : ''
      }
    </section>`;
  };

  // the owner's week ending on the chosen day
  const weekCard = () => {
    const today = todayPkt();
    const isProblem = (r) => r.refused || (r.open && r.date < today);
    const days = groupByDay(state.week?.rows)
      .map((d) => (state.problems ? { ...d, rows: d.rows.filter(isProblem) } : d))
      .filter((d) => d.rows.length);
    return html`<section class="card at-card">
      <h2>The week up to ${shortDate(state.date)}</h2>
      ${dateBar()}
      <p class="muted">One line per person per day. Time at work counts only completed in and out pairs.</p>
      ${
        days.length
          ? days.map(
              (day) =>
                html`<h3 class="at-day">${shortDate(day.date)}</h3>
                  <ul class="at-list">
                    ${day.rows.map(
                      (r) =>
                        html`<li class="at-row${isProblem(r) ? ' at-row-warn' : ''}">
                          <span class="at-main"><strong>${r.name}</strong><small>${spanText(r)}</small></span>
                          <span class="at-side">
                            <b>${workedText(r.worked_minutes)}</b
                            >${r.refused ? html`<span class="chip chip-warn">${r.refused} refused</span>` : ''}
                            ${
                              r.open && r.date < today
                                ? html`<span class="chip chip-warn">No check-out</span>`
                                : html`<span class="chip">${dayState(r)}</span>`
                            }
                          </span>
                        </li>`,
                    )}
                  </ul>`,
            )
          : html`<p class="muted">${state.problems ? 'No problems in this week.' : 'Nobody recorded in this week.'}</p>`
      }
    </section>`;
  };

  const historyPanel = () => {
    let body = '';
    if (state.range === 'mine') body = state.mine ? historyCard() : '';
    else if (state.range === 'day') body = state.records ? dayCard() : '';
    else if (state.range === 'week') body = state.week ? weekCard() : '';
    return html`${rangeBar()} ${body}`;
  };

  // ═══════════ PHONE (automatic attendance on this phone) ═══════════

  const autoCard = () => {
    const st = state.auto;
    const sum = autoSummary(st);
    const checks = autoChecklist(st);
    const broken = checks.filter((c) => !c.ok && !c.advisory);
    const allOk = checks.every((c) => c.ok);
    const journal = (st.journal ?? []).slice(0, 8);
    const place = (st.sites ?? [])[0];
    const waiting = pendingText(st);
    const mark = (c) =>
      c.ok
        ? html`<span class="at-tick">✓</span>`
        : c.advisory
          ? html`<span class="at-tick at-tick-warn">!</span>`
          : html`<span class="at-tick at-tick-no">✗</span>`;
    const checklist = html`<ul class="at-checks">
      ${checks.map((c) => html`<li>${mark(c)} <span>${c.label}</span></li>`)}
    </ul>`;
    return html`<section class="card at-card">
      <h2>Automatic attendance</h2>
      <div class="at-status at-status-${sum.tone}" role="status">
        <span class="at-dot"></span>
        <div>
          <strong>${sum.text}</strong>
          ${waiting ? html`<small>${waiting}</small>` : ''}
        </div>
      </div>
      ${
        place
          ? html`<p class="muted at-place">
              ${place.name}, ${place.radius} m. Counted after you stay
              ${st.stableSeconds >= 60 ? `${Math.round(st.stableSeconds / 60)} min` : `${st.stableSeconds} s`}.
            </p>`
          : ''
      }
      ${
        allOk
          ? html`<details>
              <summary>Everything that was checked</summary>
              ${checklist}
            </details>`
          : checklist
      }
      <div class="actions">
        ${
          broken.some((c) => c.fix === 'background')
            ? html`<button type="button" class="btn btn-primary" data-act="auto-background" ${state.autoBusy ? 'disabled' : ''}>
                Allow location all the time
              </button>`
            : ''
        }
        ${
          broken.some((c) => c.fix === 'app')
            ? html`<button type="button" class="btn btn-primary" data-act="auto-app">Open phone settings</button>`
            : ''
        }
        ${
          checks.some((c) => !c.ok && c.fix === 'battery')
            ? html`<button type="button" class="btn btn-ghost" data-act="auto-battery">Battery settings</button>`
            : ''
        }
        <button type="button" class="btn btn-ghost" data-act="auto-refresh" ${state.autoBusy ? 'disabled' : ''}>Check again</button>
      </div>
      <details>
        <summary>Detected on this phone (${journal.length})</summary>
        <p class="muted">
          ${
            st.auto
              ? 'Automatic recording is on: what happened to each arrival and leaving is shown here.'
              : 'Test mode: these are listed here only. They are not recorded as attendance yet.'
          }
        </p>
        ${
          journal.length
            ? html`<ul class="at-list">
                ${journal.map((j) => {
                  const detail = [journalDetail(j), j.accuracy ? `accuracy about ${Math.round(j.accuracy)} m` : '']
                    .filter(Boolean)
                    .join(' · ');
                  return html`<li class="at-row at-row-${journalTone(j)}">
                    <span class="at-main"
                      ><strong>${journalLabel(j, st.stableSeconds)}</strong>${detail ? html`<small>${detail}</small>` : ''}</span
                    >
                    <span class="at-side">${when(j.at)}</span>
                  </li>`;
                })}
              </ul>`
            : html`<p class="muted">Nothing detected yet.</p>`
        }
      </details>
    </section>`;
  };

  async function autoAction(act) {
    if (state.autoBusy) return;
    if (act === 'auto-battery') return api.openBatterySettings();
    if (act === 'auto-app') return api.openAppSettings();
    state.autoBusy = true;
    paint();
    try {
      if (act === 'auto-background') await api.askBackgroundLocation(); // on Android 11+ this opens the app's location settings
    } catch {
      // the person said no; the status below shows what is still missing
    }
    await readAuto(act === 'auto-refresh' || act === 'auto-background');
    state.autoBusy = false;
    paint();
  }

  const phonePanel = () =>
    state.auto
      ? autoCard()
      : html`<section class="card at-card">
          <h2>Automatic attendance</h2>
          <p class="muted">The state of automatic attendance could not be read on this phone.</p>
          <div class="actions">
            <button type="button" class="btn btn-ghost" data-act="auto-refresh">Check again</button>
          </div>
        </section>`;

  // ═══════════ PLACES (places and limits) ═══════════

  const setupCard = () => {
    const { sites, config } = state.setup;
    return html`<section class="card at-card">
      <h2>Places and limits</h2>
      <p class="muted">
        A person can check in only within the distance of an active place. The server measures it; the app only reports where the phone is.
      </p>
      ${
        sites.length
          ? html`<ul class="at-list">
              ${sites.map(
                (s) =>
                  html`<li class="at-row">
                    <span class="at-main"
                      ><strong>${s.name}</strong> <small>${s.radius_m} m · ${coordinateText(s.latitude, s.longitude)}</small></span
                    >
                    <span class="at-side">
                      ${s.active ? '' : html`<span class="chip chip-warn">Off</span>`}
                      ${can.manage ? html`<button type="button" class="btn btn-ghost" data-act="edit-site" data-id="${s.id}">Edit</button>` : ''}
                    </span>
                  </li>`,
              )}
            </ul>`
          : html`<p class="muted">No place yet. Add the pharmacy, standing inside it, to start.</p>`
      }
      ${
        can.manage
          ? html`<div class="actions"><button type="button" class="btn btn-primary" data-act="add-site">Add a place</button></div>
              ${sectionLabel('Rules')}
              <label class="at-check"
                ><input type="checkbox" id="at-auto" ${config.auto_enabled ? 'checked' : ''} />
                <span
                  ><strong
                    >Record arrivals and leaving automatically
                    ${config.auto_enabled ? html`<span class="chip chip-ok">On</span>` : html`<span class="chip">Test mode</span>`}</strong
                  ><small
                    >On: phones with Dua record check-in and check-out by themselves, and the server checks each one. Off: phones only list
                    what they detect. Keep it off until a phone test has passed.</small
                  ></span
                ></label
              >
              <label class="at-check"
                ><input type="checkbox" id="at-app" ${config.require_app ? 'checked' : ''} />
                <span
                  ><strong>Check-in only from the Android app</strong><small>The website cannot prove where a person is.</small></span
                ></label
              >
              <details>
                <summary>Advanced limits</summary>
                <div class="at-form">
                  <label class="field"
                    ><span>Worst GPS accuracy allowed (metres)</span
                    ><input id="at-acc" inputmode="numeric" value="${config.max_accuracy_m}"
                  /></label>
                  <label class="field"
                    ><span>Stay this long (seconds) before arrival or leaving counts</span
                    ><input id="at-stable" inputmode="numeric" value="${config.stable_seconds ?? 120}"
                  /></label>
                </div>
              </details>
              <small class="err" id="at-cfg-err" hidden></small>
              <div class="actions"><button type="button" class="btn btn-primary" data-act="save-config">Save</button></div>`
          : ''
      }
    </section>`;
  };

  function siteDialog(site) {
    const dlg = openDialog(
      html`<h2>${site ? 'Edit place' : 'Add a place'}</h2>
        <label class="field"><span>Name</span><input id="s-name" maxlength="60" value="${site?.name ?? ''}" /></label>
        <label class="field"
          ><span>Location (latitude, longitude)</span>
          <input id="s-loc" inputmode="decimal" value="${site ? coordinateText(site.latitude, site.longitude) : ''}"
        /></label>
        <div class="actions"><button type="button" class="btn btn-ghost" data-here>Use my location now</button></div>
        <label class="field"
          ><span>Allowed distance (metres)</span><input id="s-rad" inputmode="numeric" value="${site?.radius_m ?? 100}"
        /></label>
        <label class="field"
          ><span><input type="checkbox" id="s-on" ${site?.active === false ? '' : 'checked'} /> Active</span></label
        >
        <small class="err" id="s-err" hidden></small>
        <div class="actions">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button>
          <button type="button" class="btn btn-primary" data-ok>Save</button>
        </div>`,
      { label: site ? 'Edit place' : 'Add a place' },
    );
    const err = (t) => {
      const box = dlg.querySelector('#s-err');
      box.textContent = t;
      box.hidden = !t;
    };
    dlg.addEventListener('click', async (e) => {
      if (e.target.closest('[data-here]')) {
        try {
          const fix = await api.currentLocation();
          dlg.querySelector('#s-loc').value = coordinateText(fix.lat, fix.lng);
          err('');
        } catch (x) {
          err(api.locationProblem(x));
        }
        return;
      }
      if (!e.target.closest('[data-ok]')) return;
      const at = parseCoordinates(dlg.querySelector('#s-loc').value);
      const next = {
        id: site?.id ?? null,
        name: dlg.querySelector('#s-name').value.trim(),
        lat: at?.lat ?? NaN,
        lng: at?.lng ?? NaN,
        radius: Number(dlg.querySelector('#s-rad').value),
        active: dlg.querySelector('#s-on').checked,
      };
      const bad = validatePlace(next);
      if (bad) return err(bad);
      const reason = await askReason({ title: 'Why this change?', hint: 'Logged with the change.', confirm: 'Save place' });
      if (!reason) return;
      const { error } = await api.saveSite(next, reason, newKey());
      if (error) return err(error.message || 'Could not save.');
      dlg.close();
      toast('Place saved');
      load();
    });
  }

  async function saveConfig() {
    const box = el.querySelector('#at-cfg-err');
    const acc = Number(el.querySelector('#at-acc').value);
    const stable = Number(el.querySelector('#at-stable')?.value ?? state.setup.config.stable_seconds ?? 120);
    const bad = validateAccuracy(acc) ?? validateStable(stable);
    box.textContent = bad ?? '';
    box.hidden = !bad;
    if (bad) return;
    const reason = await askReason({ title: 'Why this change?', hint: 'Logged with the change.', confirm: 'Save' });
    if (!reason) return;
    const { error } = await api.setConfig(acc, el.querySelector('#at-app').checked, reason, newKey());
    if (error) return toast(error.message || 'Could not save.', 'error');
    if (stable !== (state.setup.config.stable_seconds ?? 120)) {
      const res = await api.setStable(stable, reason, newKey());
      if (res.error) return toast(res.error.message || 'The stability period was not saved.', 'error');
    }
    const auto = el.querySelector('#at-auto')?.checked === true;
    if (auto !== (state.setup.config.auto_enabled === true)) {
      const res = await api.setAuto(auto, reason, newKey());
      if (res.error) return toast(res.error.message || 'The automatic recording switch was not saved.', 'error');
    }
    toast('Saved');
    load();
  }

  // ═══════════ DEVICES (iPhones) ═══════════

  const iphone = createIphoneCard({
    api,
    state,
    can,
    reload: () => {
      state.loaded.delete('devices');
      return loadTab('devices');
    },
  });

  const devicesPanel = () =>
    state.phones
      ? iphone.card()
      : html`<section class="card at-card">
          <h2>iPhones</h2>
          <p class="muted">The iPhone list could not be read. Try again in a moment.</p>
        </section>`;

  // ═══════════ the page ═══════════

  const tabBar = (tabs) =>
    tabs.length < 2
      ? ''
      : html`<div class="tabs-seg" role="group" aria-label="Attendance sections">
          ${tabs.map(
            (t) =>
              html`<button
                type="button"
                class="tab"
                aria-pressed="${state.tab === t.id ? 'true' : 'false'}"
                data-act="tab"
                data-tab="${t.id}"
              >
                ${t.label}
              </button>`,
          )}
        </div>`;

  const panel = () => {
    if (state.error) return errorCard('attendance');
    if (!state.loaded.has(state.tab)) return loadingCard();
    if (state.tab === 'today') return todayPanel();
    if (state.tab === 'history') return historyPanel();
    if (state.tab === 'phone') return phonePanel();
    if (state.tab === 'places') return state.setup ? setupCard() : '';
    if (state.tab === 'devices') return devicesPanel();
    return '';
  };

  function paint() {
    const tabs = availableTabs();
    if (!tabs.some((t) => t.id === state.tab)) state.tab = tabs[0]?.id ?? null;
    render(
      el,
      html`${hero({ label: 'Manager', title: 'Attendance', sub: 'Your arrival and leaving at the pharmacy. The server checks where you are.' })}
      ${tabBar(tabs)} ${state.tab ? panel() : html`<p class="muted">You do not have access to attendance.</p>`}`,
    );
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (iphone.act(a, b, el)) return;
    if (a === 'tab') setTab(b.dataset.tab);
    else if (a === 'range') {
      if (b.dataset.range === state.range) return;
      state.range = b.dataset.range;
      refreshHistory();
    } else if (a === 'day-prev' || a === 'day-next') {
      const next = addDays(state.date, a === 'day-prev' ? -1 : 1);
      if (next > todayPkt()) return;
      state.date = next;
      refreshHistory();
    } else if (a === 'see-problems') {
      state.date = todayPkt();
      state.range = 'day';
      state.problems = true;
      state.tab = 'history';
      refreshHistory();
    } else if (a === 'punch') punch();
    else if (a === 'add-site') siteDialog(null);
    else if (a === 'edit-site') siteDialog(state.setup.sites.find((s) => s.id === b.dataset.id) ?? null);
    else if (a === 'save-config') saveConfig();
    else if (a.startsWith('auto-')) autoAction(a);
  });
  el.addEventListener('change', (e) => {
    if (e.target.id === 'at-prob') {
      state.problems = e.target.checked;
      paint();
      return;
    }
    if (e.target.id !== 'at-date' || !e.target.value) return;
    state.date = e.target.value > todayPkt() ? todayPkt() : e.target.value;
    refreshHistory();
  });

  // After the person fixes something in Android's settings and returns to Dua, look again.
  const onShown = async () => {
    if (!el.isConnected) return document.removeEventListener('visibilitychange', onShown);
    if (document.visibilityState !== 'visible' || state.tab !== 'phone' || !state.auto) return;
    await readAuto();
    paint();
  };
  document.addEventListener('visibilitychange', onShown);

  render(el, loadingCard());
  const first = availableTabs()[0]?.id ?? null;
  state.tab = first;
  state.range = historyRanges()[0] ?? null;
  if (first) await loadTab(first);
  else paint();
  return () => document.removeEventListener('visibilitychange', onShown); // the shell calls this when the person leaves the page
}
