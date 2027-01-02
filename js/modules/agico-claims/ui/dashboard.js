import { html } from '../../../shared/html.js';
import { hero, sectionLabel } from '../../../shared/ui.js';
import { monthLabel } from '../../../shared/format.js';
import { byMonth, needsAction, portalSummary, total } from '../domain/claims.js';
import { toast } from '../../../shared/toast.js';
import { PORTAL_HANDOFF, loadAll, page, portalChip, rs } from './common.js';
import { portalUpload, readPortalFiles, savePortal } from './portalUpload.js';

const action = ({ key, label, count, portal }) =>
  html`<a
    class="ag-line"
    href="${portal ? '#/agico/claims' : '#/agico/review'}"
    ${portal ? html`data-act="goPortal" data-portal="${portal}"` : ''}
    data-key="${key}"
  >
    <span>${label}</span><strong>${count}</strong>
  </a>`;

export const mount = (el, ctx) =>
  page(el, ctx, {
    load: loadAll,
    view: ({ claims, emails }, state) => {
      const todo = needsAction(claims, emails);
      return html`${hero({ title: 'AGICO claims', sub: `${claims.length} claims, ${rs(total(claims))}` })} ${sectionLabel('Needs action')}
        <div class="card ag-list">${todo.length ? todo.map(action) : html`<p class="muted">Nothing needs action.</p>`}</div>
        ${state.canEdit ? portalUpload(state) : ''} ${sectionLabel('On the AGICO portal')}
        <div class="card ag-list">
          ${portalSummary(claims).map(
            (x) =>
              html`<a class="ag-line ag-money" href="#/agico/claims" data-act="goPortal" data-portal="${x.status}">
                <span>${portalChip(x.status)}</span><small>${x.count}</small><strong>${rs(x.total)}</strong>
              </a>`,
          )}
          ${claims.length ? '' : html`<p class="muted">No claims yet. They appear here when AGICO e-mails arrive.</p>`}
        </div>
        ${sectionLabel('By month')}
        <div class="card ag-scroll">
          <table class="ag-table">
            <thead>
              <tr>
                <th>Month</th>
                <th>Claims</th>
                <th>Amount (₨)</th>
              </tr>
            </thead>
            <tbody>
              ${byMonth(claims).map(
                (m) =>
                  html`<tr>
                    <td>${monthLabel(`${m.month}-01`)}</td>
                    <td>${m.count}</td>
                    <td>${rs(m.total).slice(2)}</td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>`;
    },
    actions: {
      async portalRead({ data, state, draw }) {
        await readPortalFiles(document.getElementById('ag-files').files, data.claims, state);
        draw();
      },
      async portalSave({ state, reload }) {
        const { saved, kept } = await savePortal(state);
        await reload();
        toast(`${saved} claims updated${kept ? `, ${kept} left as they were` : ''}.`);
      },
      goPortal({ node }) {
        sessionStorage.setItem(PORTAL_HANDOFF, node.dataset.portal);
        location.hash = '#/agico/claims';
      },
    },
  });
