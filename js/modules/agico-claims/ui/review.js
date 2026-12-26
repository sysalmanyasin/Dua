import { html } from '../../../shared/html.js';
import { hero, sectionLabel } from '../../../shared/ui.js';
import { toast } from '../../../shared/toast.js';
import * as api from '../data/api.js';
import { isHeld, needsReview, reasons } from '../domain/claims.js';
import { claimActions, claimList, gmailLink, loadAll, page, when } from './common.js';

const toCheck = (claims) => claims.filter(needsReview).sort((a, b) => b.warnings.length - a.warnings.length);

export const mount = (el, ctx) =>
  page(el, ctx, {
    load: loadAll,
    view: (data, state) => {
      const list = toCheck(data.claims);
      const held = data.emails.filter(isHeld);
      return html`${hero({
          title: 'Review',
          sub: held.length || list.length ? `${list.length} claims and ${held.length} e-mails to check` : 'Nothing to check',
          actions:
            state.canEdit && (held.length || list.length)
              ? html`<button class="btn btn-primary" type="button" data-act="markAll">
                  ${state.confirmAll ? `Tap again: mark ${held.length} e-mails and ${list.length} claims` : 'Mark all as reviewed'}
                </button>`
              : '',
        })}
        ${sectionLabel(`E-mails not processed (${held.length})`)}
        <div class="card ag-list">
          ${held.map((e) => html`<p><a href="${gmailLink(e.message_id)}" target="_blank" rel="noopener">${e.subject}</a><br /><small>${when(e.sent_at)}, ${e.status}${e.error ? `: ${e.error}` : ''}</small></p>`)}
          ${held.length ? '' : html`<p class="muted">None.</p>`}
        </div>
        ${sectionLabel(`Claims to check (${list.length})`)}
        <div class="card ag-list">${claimList(list, data, state, reasons)} ${list.length ? '' : html`<p class="muted">None.</p>`}</div>`;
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
