import { html } from '../../../shared/html.js';
import { monthLabel, todayPkt } from '../../../shared/format.js';
import { hero } from '../../../shared/ui.js';
import { toXlsx, XLSX_MIME } from '../../../shared/xlsx.js';
import { EXPORT_HEAD, STATUSES, byMonth, exportRows, filterClaims, portalSummary, total } from '../domain/claims.js';
import { PORTAL_HANDOFF, claimActions, claimList, loadAll, page, rs } from './common.js';
import { claimsPdf, saveBlob } from './export.js';

const MORE = ['month', 'from', 'to', 'status'];

export const mount = (el, ctx) => {
  const portal = sessionStorage.getItem(PORTAL_HANDOFF) ?? '';
  sessionStorage.removeItem(PORTAL_HANDOFF);
  return page(el, ctx, {
    load: loadAll,
    initial: { portal },
    view: (data, state) => {
      const { claims } = data;
      const shown = filterClaims(claims, state);
      const option = (status, label, count) =>
        html`<button
          class="tab"
          type="button"
          data-act="portal"
          data-portal="${status}"
          aria-pressed="${status === state.portal ? 'true' : 'false'}"
        >
          ${label} <small>${count}</small>
        </button>`;
      return html`${hero({
          title: 'Claims',
          sub: `${shown.length} claims, ${rs(total(shown))}`,
          actions: html`<button class="btn" data-act="excel">Excel</button> <button class="btn" data-act="pdf">PDF</button>`,
        })}
        <label class="field"
          >Search<input id="ag-text" data-filter="text" value="${state.text ?? ''}" placeholder="Patient, employee, folio or claim number"
        /></label>
        <div class="tabs-seg ag-switch" role="group" aria-label="AGICO portal status">
          ${option('', 'All', claims.length)} ${portalSummary(claims).map((x) => option(x.status, x.status, x.count))}
        </div>
        <details class="ag-fold" ${MORE.some((key) => key in state) ? 'open' : ''}>
          <summary>More filters</summary>
          <div class="ag-filters">
            <label class="field"
              >Month
              <select id="ag-month" data-filter="month">
                <option value="">All months</option>
                ${byMonth(claims).map((m) => html`<option value="${m.month}" ${m.month === state.month ? 'selected' : ''}>${monthLabel(`${m.month}-01`)}</option>`)}
              </select>
            </label>
            <label class="field"
              >Our status
              <select id="ag-status" data-filter="status">
                <option value="">Any</option>
                ${STATUSES.map((s) => html`<option value="${s}" ${s === state.status ? 'selected' : ''}>${s}</option>`)}
              </select>
            </label>
            <label class="field">From<input id="ag-from" type="date" data-filter="from" value="${state.from ?? ''}" /></label>
            <label class="field">To<input id="ag-to" type="date" data-filter="to" value="${state.to ?? ''}" /></label>
          </div>
        </details>
        <div class="card ag-list">
          ${claimList(shown, data, state)}
          ${shown.length ? '' : html`<p class="muted">No claim matches. Choose All or clear the search.</p>`}
        </div>`;
    },
    actions: {
      ...claimActions,
      portal({ node, state, draw }) {
        state.portal = node.dataset.portal;
        state.open = null;
        draw();
      },
      excel({ data, state }) {
        const table = [EXPORT_HEAD, ...exportRows(filterClaims(data.claims, state))];
        saveBlob(`agico-claims-${todayPkt()}.xlsx`, new Blob([toXlsx([{ name: 'Claims', table }])], { type: XLSX_MIME }));
      },
      pdf({ data, state }) {
        saveBlob(`agico-claims-${todayPkt()}.pdf`, claimsPdf(filterClaims(data.claims, state)));
      },
    },
  });
};
