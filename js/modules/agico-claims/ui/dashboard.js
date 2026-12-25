import { html } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { monthLabel } from '../../../shared/format.js';
import { byMonth, isPortalProblem, needsReview, portalCounts, total } from '../domain/claims.js';
import { loadAll, page, portalChip, rupees, when, claimRow } from './common.js';

export const mount = (el, ctx) =>
  page(el, ctx, {
    load: loadAll,
    view: ({ claims, emails }) => {
      const failed = emails.filter((e) => e.status === 'failed').length;
      const held = emails.filter((e) => e.status === 'review').length;
      const doubled = claims.filter((c) => c.warnings.includes('two_different_approvals')).length;
      const latest = emails.reduce((max, e) => (e.created_at > max ? e.created_at : max), '');
      return html`${hero({ label: 'AGICO Claims', title: rupees(total(claims)), sub: `${claims.length} claims` })}
        <div class="card ag-scroll">
          <table class="ag-table">
            <thead>
              <tr>
                <th>Month</th>
                <th>Claims</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              ${byMonth(claims).map(
                (m) =>
                  html`<tr>
                    <td>${monthLabel(`${m.month}-01`)}</td>
                    <td>${m.count}</td>
                    <td>${rupees(m.total)}</td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </div>
        <h3 class="sec-label">AGICO portal status</h3>
        <div class="card ag-counts">
          ${portalCounts(claims).map(
            ({ status, count }) =>
              html`<p>
                ${count && isPortalProblem(status) ? portalChip(status) : status}
                <strong>${count}</strong>
              </p>`,
          )}
        </div>
        <div class="card">
          <p><a href="#/agico/review">${claims.filter(needsReview).length} claims need review</a></p>
          <p>${doubled} duplicate warnings · ${held} e-mails held · ${failed} processing errors</p>
          <p class="muted">Last e-mail saved: ${latest ? when(latest) : 'none yet'}</p>
        </div>
        <h3 class="sec-label">Recently imported</h3>
        <div class="card">
          ${[...claims]
            .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.claim_date.localeCompare(a.claim_date))
            .slice(0, 8)
            .map((c) => claimRow(c, false))}
        </div>
        <p><a class="btn" href="#/agico/claims">All claims</a></p>`;
    },
  });
