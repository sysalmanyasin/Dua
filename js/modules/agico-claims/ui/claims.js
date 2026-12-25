import { html } from '../../../shared/html.js';
import { monthLabel, todayPkt } from '../../../shared/format.js';
import { toXlsx, XLSX_MIME } from '../../../shared/xlsx.js';
import { EXPORT_HEAD, STATUSES, byMonth, exportRows, filterClaims, portalCounts, total } from '../domain/claims.js';
import { claimActions, claimDetail, claimRow, loadAll, page, rupees } from './common.js';
import { claimsPdf, saveBlob } from './export.js';

export const mount = (el, ctx) =>
  page(el, ctx, {
    load: loadAll,
    view: ({ claims, emails, documents }, state) => {
      const shown = filterClaims(claims, state);
      return html`<div class="card">
          <label class="field"
            >Search<input
              id="ag-text"
              data-filter="text"
              value="${state.text ?? ''}"
              placeholder="Patient, employee, folio or claim number"
          /></label>
          <label class="field"
            >Month
            <select id="ag-month" data-filter="month">
              <option value="">All months</option>
              ${byMonth(claims).map((m) => html`<option value="${m.month}" ${m.month === state.month ? 'selected' : ''}>${monthLabel(`${m.month}-01`)}</option>`)}
            </select>
          </label>
          <label class="field">From<input id="ag-from" type="date" data-filter="from" value="${state.from ?? ''}" /></label>
          <label class="field">To<input id="ag-to" type="date" data-filter="to" value="${state.to ?? ''}" /></label>
          <label class="field"
            >Status
            <select id="ag-status" data-filter="status">
              <option value="">Any</option>
              ${STATUSES.map((s) => html`<option value="${s}" ${s === state.status ? 'selected' : ''}>${s}</option>`)}
            </select>
          </label>
          <label class="field"
            >AGICO portal status
            <select id="ag-portal" data-filter="portal">
              <option value="">Any</option>
              ${portalCounts(claims).map(({ status }) => html`<option value="${status}" ${status === state.portal ? 'selected' : ''}>${status}</option>`)}
            </select>
          </label>
          <p><strong>${shown.length} claims · ${rupees(total(shown))}</strong></p>
          <button class="btn" data-act="excel">Excel</button> <button class="btn" data-act="pdf">PDF</button>
        </div>
        <div class="card">
          ${shown.map((c) => html`${claimRow(c, state.open === c.id)}${state.open === c.id ? claimDetail(c, { claims, emails, documents }, state) : ''}`)}
        </div>`;
    },
    actions: {
      ...claimActions,
      excel({ data, state }) {
        const table = [EXPORT_HEAD, ...exportRows(filterClaims(data.claims, state))];
        saveBlob(`agico-claims-${todayPkt()}.xlsx`, new Blob([toXlsx([{ name: 'Claims', table }])], { type: XLSX_MIME }));
      },
      pdf({ data, state }) {
        saveBlob(`agico-claims-${todayPkt()}.pdf`, claimsPdf(filterClaims(data.claims, state)));
      },
    },
  });
