// A submitted closing, read only: every section as the cashier entered it, plus its PDF. Staff open their own closings here
// (the old app opened a saved closing view-only); people with view-all can open any.
import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { ledgerMoney, longDate, money, moneyClass } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { friendlyError } from '../domain/errors.js';
import { SECTIONS } from '../domain/sections.js';
import { finalAggregate, snapshotRows } from '../domain/snapshot.js';
import { buildClosingBookPdf, pdfFileName } from '../domain/sheet.js';
import { slotLabel } from '../domain/slots.js';
import { getView } from '../domain/store.js';
import { saveBlob } from './book.js';
import { errorCard, loadingCard, statusWord, toast } from './parts.js';

export async function mount(el) {
  const target = getView();
  if (!target?.id) {
    return render(
      el,
      html`<div class="cls">
        <div class="card">
          <p>No closing chosen. <a href="#/closing">Back to Closing</a></p>
        </div>
      </div>`,
    );
  }
  render(el, loadingCard());
  let page;
  try {
    page = (await api.ownBook({ closing: target.id, limit: 1 }))?.[0];
  } catch (e) {
    return render(el, errorCard('this closing', friendlyError(e).message));
  }
  if (!page) return render(el, errorCard('this closing', 'It is not available to you.'));

  const make = () => {
    const name = pdfFileName([page]);
    return { name, blob: buildClosingBookPdf([page], { title: name.replace(/\.pdf$/, '') }).toBlob() };
  };
  // the last card, as on the ledger's Final section: the whole period since the last Final, with Plus / Less written out
  const finalCard = () => {
    const f = finalAggregate(page);
    if (!f) return '';
    const m = (v) => money(v, { decimals: true });
    return html`<section class="card" aria-label="Aggregated Final Closing">
      <div class="cls-banner">
        <div class="cls-banner-title">Aggregated Final Closing</div>
        <div class="cls-meta">Always the full period since the last Final Closing</div>
        <div class="cls-banner-row"><span>Target Net Sales</span><strong>${m(f.target)}</strong></div>
        <div class="cls-banner-row"><span>Net Cash Available</span><strong>${m(f.cash)}</strong></div>
        <div class="cls-banner-row">
          <span>${f.diff === 0 ? '✓ Variance' : f.diff > 0 ? '▲ Plus' : '▼ Less'}</span
          ><strong class="${f.diff < 0 ? 'cls-neg' : ''}">${m(Math.abs(f.diff))}</strong>
        </div>
      </div>
    </section>`;
  };
  // The ruled-off result, from the figures stored with the closing: net sale, net cash, and the variance in words.
  const ruleOff = () => {
    const r = page.results;
    const has = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
    if (page.is_opening || !r || !has(r.net_sale) || !has(r.net_cash)) return '';
    const m = (v) => money(v, { decimals: true });
    const d = Number(r.shift_variance);
    const word = !has(r.shift_variance)
      ? ''
      : d === 0
        ? statusWord('✓ Variance', 'ok')
        : d > 0
          ? statusWord(`▲ Plus ${m(d)}`)
          : statusWord(`▼ Less ${m(Math.abs(d))}`, 'bad');
    const total = (label, v) =>
      html`<div class="ledger-total ${moneyClass(v, { decimals: true })}">
        <span class="ledger-total-label">${label}</span>${ledgerMoney(v, { decimals: true })}
      </div>`;
    return html`<section class="card cls-ruleoff" aria-label="Result of this closing">
      ${total('Net sale (this shift)', Number(r.net_sale))} ${total('Net cash available', Number(r.net_cash))}
      ${word ? html`<p class="cls-ruleoff-var">${word}</p>` : ''}
    </section>`;
  };
  render(
    el,
    html`<div class="cls">
      ${hero({
        title: `${slotLabel(page.kind, page.seq)} closing`,
        sub: `${longDate(page.business_date)} · ${page.is_opening ? 'Opening' : page.mode === 'final' ? 'Final' : 'Shift'} · view only`,
      })}
      <div class="cls-grid">
        ${ruleOff()}
        <section class="card">
          <p class="cls-meta">Saved and locked${page.staff ? html` · responsible: ${page.staff}` : ''}.</p>
          <div class="actions">
            <button type="button" class="btn btn-primary" data-act="pdf">Download PDF</button>
            <button type="button" class="btn" data-act="open">Open to print</button>
            <a class="btn" href="#/closing">Back to Closing</a>
          </div>
        </section>
        ${SECTIONS.map((sec) => ({ sec, rows: snapshotRows(sec.key, page) }))
          .filter((x) => x.rows.length)
          .map(
            ({ sec, rows }) =>
              html`<section class="card cls-prev">
                <div class="cls-prev-head" role="heading" aria-level="2">${sec.title}</div>
                ${rows.map(([l, v]) => html`<div class="cls-prev-row"><span>${l}</span><span>${v}</span></div>`)}
              </section>`,
          )}
        ${finalCard()}
      </div>
    </div>`,
  );
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    try {
      const { name, blob } = make();
      if (b.dataset.act === 'open') {
        const url = URL.createObjectURL(blob);
        if (!window.open(url, '_blank')) toast('Your browser blocked the new tab. Allow pop-ups, or use Download PDF.', 'error');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else saveBlob(blob, name);
    } catch (err) {
      toast(`The PDF could not be made (${err.message}).`, 'error');
    }
  });
}
