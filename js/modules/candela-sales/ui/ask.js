// Ask Candela: choose an approved report and dates, wait for the shop computer to read it, see the answer with the time it was read.
// Answers are kept in memory only (never stored on the phone).
import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { addDays, shortDate, todayPkt } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { ago, buildParams, COLUMNS, GIVE_UP_MS, isOnline, isStale, textCell, totals } from '../domain/ask.js';
import { emptyCard, errorCard, loadingCard, scrollBox, signedAmount, stamp, statusWord } from './parts.js';

const POLL_MS = 2000;
const AGE_MS = 60_000;
const WAITING = { queued: 'Waiting for the shop computer…', running: 'Reading Candela…' };
const WAITING_WORD = { queued: ['…', 'Waiting'], running: ['↻', 'Reading'] };

const quantity = (value) => {
  const n = Number(value);
  return n < 0 ? html`<span class="neg">(${Math.abs(n).toLocaleString('en-US')})</span>` : n.toLocaleString('en-US');
};

export async function mount(el) {
  const today = todayPkt();
  const state = {
    info: null,
    loadError: false,
    queryId: '',
    from: addDays(today, -6),
    to: today,
    code: '',
    invoice: '',
    top: '10',
    job: null,
    message: '',
  };
  let timer = null;
  let gone = false;

  const report = () => state.info?.reports.find((r) => r.query_id === state.queryId);

  async function load() {
    try {
      const info = await api.reportsList();
      // Only reports this screen knows how to show are offered (the stock update "Sync now" has its own screen).
      state.info = { ...info, reports: (info.reports ?? []).filter((r) => COLUMNS[r.query_id]) };
      state.queryId = state.info.reports[0]?.query_id ?? '';
      state.loadError = false;
    } catch {
      state.loadError = true;
    }
    paint();
  }

  function later(fn, ms) {
    clearTimeout(timer);
    if (!gone) timer = setTimeout(fn, ms);
  }

  async function poll(job) {
    if (gone || state.job !== job) return;
    try {
      const r = await api.getRequest(job.id);
      if (state.job !== job) return;
      Object.assign(job, { status: r.status, rows: r.result, extractedAt: r.extracted_at, error: r.error });
    } catch {
      // a dropped connection: keep asking until the time limit
    }
    if (job.status === 'queued' || job.status === 'running') {
      if (Date.now() - job.startedAt > GIVE_UP_MS) job.status = 'expired';
      else later(() => poll(job), POLL_MS);
    } else if (job.status === 'done') {
      later(() => age(job), AGE_MS);
    }
    paint();
  }

  async function run() {
    const chosen = report();
    const built = buildParams(chosen, state, todayPkt());
    state.message = built.error ?? '';
    if (built.error) return paint();
    const job = { id: crypto.randomUUID(), queryId: chosen.query_id, params: built.params, status: 'queued', startedAt: Date.now() };
    state.job = job;
    paint();
    try {
      await api.createRequest(job.id, job.queryId, job.params);
    } catch (e) {
      if (state.job !== job) return;
      state.job = null;
      state.message = ['55000', '53400', '22023'].includes(e?.code) ? e.message : 'Could not send the request. Check your connection.';
      return paint();
    }
    later(() => poll(job), POLL_MS);
  }

  // When the answer was read. Its age and the "old" warning are recalculated on every draw.
  function stampLine(job) {
    const old = isStale(job.extractedAt);
    const p = job.params;
    const scope = [p.from && `${p.from} to ${p.to}`, p.top && `top ${p.top}`, p.code, p.invoice && `bill ${p.invoice}`]
      .filter(Boolean)
      .join(' · ');
    const count = `${job.rows.length} row${job.rows.length === 1 ? '' : 's'}`;
    return html`${old ? statusWord('attention', '!', 'Old') : statusWord('ok', '✓', 'Read')}
      <span
        >${old ? 'Old answer, run again. ' : ''}Read from Candela ${stamp(job.extractedAt)} (${ago(job.extractedAt)}) · ${count} ·
        ${scope}</span
      >`;
  }

  // Keeps the age of an answer left on screen honest. Only the stamp is redrawn, so the form is left alone.
  function age(job) {
    if (gone || state.job !== job) return;
    const line = el.querySelector('[data-stamp]');
    if (line) {
      line.setAttribute('aria-live', 'off'); // a passing minute is not an announcement
      render(line, stampLine(job));
    }
    later(() => age(job), AGE_MS);
  }

  function answer(job) {
    if (!job) return '';
    if (WAITING[job.status])
      return html`<div class="card" aria-busy="true">
        <p class="candela-state" role="status">
          ${statusWord('attention', ...WAITING_WORD[job.status])} <span>${WAITING[job.status]}</span>
        </p>
      </div>`;
    if (job.status === 'expired')
      return html`<div class="card">
        <p class="candela-state note note-error" role="alert">
          ${statusWord('bad', '✕', 'Timed out')} <span>The shop computer did not answer. Nothing was read. Try again.</span>
        </p>
      </div>`;
    if (job.status === 'failed')
      return html`<div class="card">
        <p class="candela-state note note-error" role="alert">${statusWord('bad', '✕', 'Failed')} <span>${job.error}</span></p>
      </div>`;
    if (!job.rows) return emptyCard('This answer is no longer kept. Run it again.');
    const columns = COLUMNS[job.queryId];
    const sums = totals(columns, job.rows);
    const cell = (value, kind) =>
      kind === 'money' ? signedAmount(value) : kind === 'qty' ? quantity(value) : kind === 'day' ? shortDate(value) : textCell(value);
    // A bill number in a list opens that bill's lines (only when the Bill lines report is on and this is not already that report).
    const canOpen = job.queryId !== 'bill_lines' && state.info.reports.some((r) => r.query_id === 'bill_lines');
    const open = (key, value) =>
      canOpen && key === 'invoiceNo' && value
        ? html`<button type="button" class="btn btn-ghost" data-open-bill="${value}">${textCell(value)}</button>`
        : null;
    const current = job.queryId === 'product_ledger' ? job.rows.at(-1)?.currentStock : undefined;
    const head = job.queryId === 'bill_lines' ? job.rows[0] : undefined;
    const bill = head
      ? html`<p>
            Bill <b>${textCell(head.invoiceNo)}</b> · ${textCell(head.soldAt)} · ${textCell(head.userName)} · Bill total
            <b>${signedAmount(head.billTotal)}</b>
          </p>
          ${Number(head.isVoided) === 1 ? html`<p class="note note-error" role="alert">This bill is voided.</p>` : ''}`
      : '';
    return html`<div class="card">
      <p class="candela-state" role="status" data-stamp>${stampLine(job)}</p>
      ${bill} ${current === undefined ? '' : html`<p>Stock when read: <b>${quantity(current)}</b></p>`}
      ${
        job.rows.length
          ? scrollBox(
              'Answer from Candela',
              html`<table class="table ${columns[0][0] === 'productName' ? 'candela-pin-wrap' : ''}">
                <thead>
                  <tr>
                    ${columns.map(([, label, kind]) => html`<th class="${kind === 'text' || kind === 'day' ? '' : 'num'}">${label}</th>`)}
                  </tr>
                </thead>
                <tbody>
                  ${job.rows.map(
                    (row) =>
                      html`<tr>
                        ${columns.map(([key, , kind]) => html`<td class="${kind === 'text' || kind === 'day' ? '' : 'num'}">${open(key, row[key]) ?? cell(row[key], kind)}</td>`)}
                      </tr>`,
                  )}
                  ${
                    Object.keys(sums).length
                      ? html`<tr class="sum">
                          ${columns.map(([key, , kind], i) => html`<td class="${kind === 'text' || kind === 'day' ? '' : 'num'}">${i === 0 ? 'Total' : key in sums ? cell(sums[key], kind) : ''}</td>`)}
                        </tr>`
                      : ''
                  }
                </tbody>
              </table>`,
              'gw-scroll',
            )
          : html`<p class="muted">Candela has nothing for this choice.</p>`
      }
    </div>`;
  }

  function paint() {
    if (gone) return;
    const header = hero({ label: 'Candela Sales', title: 'Ask Candela' });
    const page = (body) => html`<div class="candela-page">${header}${body}</div>`;
    if (state.loadError) {
      render(el, page(errorCard()));
    } else if (!state.info) {
      render(el, page(loadingCard()));
    } else if (!state.info.on || !state.info.reports.length) {
      render(el, page(emptyCard('On-demand reports are switched off.')));
    } else {
      const busy = Boolean(WAITING[state.job?.status]);
      const online = isOnline(state.info.last_seen_at);
      render(
        el,
        page(
          html`<form class="card">
              ${
                online
                  ? ''
                  : html`<p class="candela-state">
                      ${statusWord('attention', '!', 'Offline')}
                      <span
                        >The shop computer has not checked in${state.info.last_seen_at ? ` since ${stamp(state.info.last_seen_at)}` : ''}. A
                        report may not be answered.</span
                      >
                    </p>`
              }
              <div class="fields">
                <label class="field span-all"
                  ><span>Report</span
                  ><select data-f="queryId">
                    ${state.info.reports.map((r) => html`<option value="${r.query_id}" ${r.query_id === state.queryId ? 'selected' : ''}>${r.title}</option>`)}
                  </select></label
                >
                ${
                  report().params.invoice
                    ? html`<label class="field span-all"
                        ><span>Bill number</span
                        ><input data-f="invoice" value="${state.invoice}" maxlength="50" autocomplete="off" inputmode="numeric"
                      /></label>`
                    : ''
                }
                ${
                  report().params.code
                    ? html`<label class="field span-all"
                        ><span>Product code</span><input data-f="code" value="${state.code}" maxlength="50" autocomplete="off"
                      /></label>`
                    : ''
                }
                ${
                  report().params.top
                    ? html`<label class="field span-all"
                        ><span>How many (1 to ${report().params.top.max ?? 100})</span
                        ><input data-f="top" value="${state.top}" inputmode="numeric" maxlength="3" autocomplete="off"
                      /></label>`
                    : ''
                }
                ${
                  report().params.from
                    ? html`<label class="field"
                          ><span>From</span><input type="date" data-f="from" value="${state.from}" max="${today}"
                        /></label>
                        <label class="field"><span>To</span><input type="date" data-f="to" value="${state.to}" max="${today}" /></label>`
                    : ''
                }
              </div>
              ${state.message ? html`<p class="note note-error" role="alert">${state.message}</p>` : ''}
              <button type="submit" class="btn btn-primary" ${busy ? 'disabled' : ''}>Get report</button>
            </form>
            ${answer(state.job)}`,
        ),
      );
      el.querySelectorAll('[data-f]').forEach((input) =>
        input.addEventListener('change', () => {
          state[input.dataset.f] = input.value;
          if (input.dataset.f === 'queryId') {
            state.message = '';
            paint();
          }
        }),
      );
      el.querySelectorAll('[data-open-bill]').forEach((b) =>
        b.addEventListener('click', () => {
          state.queryId = 'bill_lines';
          state.invoice = b.dataset.openBill;
          run();
        }),
      );
      el.querySelector('form').addEventListener('submit', (e) => {
        e.preventDefault();
        el.querySelectorAll('[data-f]').forEach((input) => (state[input.dataset.f] = input.value));
        run();
      });
    }
    el.querySelector('[data-act="retry"]')?.addEventListener('click', load);
  }

  paint();
  await load();
  return () => {
    gone = true;
    clearTimeout(timer);
  };
}
