import { html } from '../../../shared/html.js';
import { needsReview } from '../domain/claims.js';
import { claimActions, claimDetail, claimRow, gmailLink, loadAll, page, when } from './common.js';

export const mount = (el, ctx) =>
  page(el, ctx, {
    load: loadAll,
    view: ({ claims, emails, documents }, state) => {
      const list = claims.filter(needsReview).sort((a, b) => b.warnings.length - a.warnings.length);
      const held = emails.filter((e) => e.status === 'review' || e.status === 'failed');
      return html`<h3 class="sec-label">Held e-mails (${held.length})</h3>
        <div class="card">
          ${held.map((e) => html`<p><a href="${gmailLink(e.message_id)}" target="_blank" rel="noopener">${e.subject}</a><br /><small>${when(e.sent_at)} · ${e.status}${e.error ? ` · ${e.error}` : ''}</small></p>`)}
          ${held.length ? '' : html`<p class="muted">None.</p>`}
        </div>
        <h3 class="sec-label">Claims to check (${list.length})</h3>
        <div class="card">
          ${list.map((c) => html`${claimRow(c, state.open === c.id)}${state.open === c.id ? claimDetail(c, { claims, emails, documents }, state) : ''}`)}
        </div>`;
    },
    actions: claimActions,
  });
