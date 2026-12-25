import { html } from '../../../shared/html.js';
import { toast } from '../../../shared/toast.js';
import * as api from '../data/api.js';
import { isHeld, needsReview } from '../domain/claims.js';
import { claimActions, claimDetail, claimRow, gmailLink, loadAll, page, when } from './common.js';

const toCheck = (claims) => claims.filter(needsReview).sort((a, b) => b.warnings.length - a.warnings.length);

export const mount = (el, ctx) =>
  page(el, ctx, {
    load: loadAll,
    view: ({ claims, emails, documents }, state) => {
      const list = toCheck(claims);
      const held = emails.filter(isHeld);
      return html`${
          state.canEdit && (held.length || list.length)
            ? html`<p>
                <button class="btn btn-primary" type="button" data-act="markAll">
                  ${state.confirmAll ? `Tap again: mark ${held.length} e-mails and ${list.length} claims` : 'Mark all as reviewed'}
                </button>
              </p>`
            : ''
        }
        <h3 class="sec-label">Held e-mails (${held.length})</h3>
        <div class="card">
          ${held.map((e) => html`<p><a href="${gmailLink(e.message_id)}" target="_blank" rel="noopener">${e.subject}</a><br /><small>${when(e.sent_at)} · ${e.status}${e.error ? ` · ${e.error}` : ''}</small></p>`)}
          ${held.length ? '' : html`<p class="muted">None.</p>`}
        </div>
        <h3 class="sec-label">Claims to check (${list.length})</h3>
        <div class="card">
          ${list.map((c) => html`${claimRow(c, state.open === c.id)}${state.open === c.id ? claimDetail(c, { claims, emails, documents }, state) : ''}`)}
        </div>`;
    },
    actions: {
      ...claimActions,
      async markAll({ data, state, draw, reload }) {
        if (!state.confirmAll) {
          state.confirmAll = true;
          return draw();
        }
        state.confirmAll = false;
        await api.markReviewed(
          toCheck(data.claims).map((c) => c.id),
          data.emails.filter(isHeld).map((e) => e.message_id),
        );
        await reload();
        toast('Marked as reviewed.');
      },
    },
  });
