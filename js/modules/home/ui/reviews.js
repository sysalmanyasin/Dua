// "Open for review" on Home (audit.review): submitted Individual rounds that compiled themselves and that this person has not marked
// as reviewed. The cards are the ones on Rounds & Progress; Review opens that exact round.
import { html, render } from '../../../shared/html.js';
import { pendingReviews } from '../data/api.js';
import { friendlyError } from '../../audit/domain/errors.js';
import { auditMoney } from '../../audit/domain/figures.js';
import { flatRounds, overviewGroups } from '../../audit/domain/history.js';
import { setView } from '../../audit/domain/nav.js';

const SHOWN = 5;

const card = (r) =>
  html`<li data-round>
    <span>
      <strong>Round ${r.label}</strong> <span data-round-person>${r.personName}</span>
      <span class="muted small">${r.stateLabel}${r.day ? ` · ${r.day}` : ''}</span>
      ${r.scope ? html`<span class="small" data-round-scope>${r.scope}</span>` : ''}
      <span class="small"
        >${r.items} items · ${r.differences} ${r.differences === 1 ? 'difference' : 'differences'} · ${auditMoney(r.value)}</span
      >
    </span>
    <a class="btn btn-sm" href="#/audit/individual-review" data-review data-e="${r.engagementId}" data-r="${r.roundId}">Review</a>
  </li>`;

export function startReviews({ host }) {
  if (!host) return;
  let rounds = null;
  let error = '';
  let all = false;
  let loading = false;

  const draw = () => {
    const shown = all ? rounds : (rounds ?? []).slice(0, SHOWN);
    render(
      host,
      html`<div class="aud">
        <section class="card aud-card" aria-label="Open for review">
          <h2>Open for review ${rounds?.length ? html`<span class="aud-badge" data-review-count>${rounds.length}</span>` : ''}</h2>
          <button type="button" data-review-refresh hidden>Refresh</button>
          ${error ? html`<p class="note note-error" role="alert">Could not load rounds to review: ${error}</p>` : ''}
          ${rounds === null && !error ? html`<p class="muted small" role="status">Loading…</p>` : ''}
          ${rounds && rounds.length === 0 ? html`<p class="muted" data-empty>Nothing is waiting for your review.</p>` : ''}
          ${
            shown?.length
              ? html`<ul class="aud-list">
                  ${shown.map(card)}
                </ul>`
              : ''
          }
          ${
            !all && rounds && rounds.length > SHOWN
              ? html`<button type="button" class="btn btn-sm btn-ghost" data-review-all>Show all ${rounds.length}</button>`
              : ''
          }
        </section>
      </div>`,
    );
  };

  async function load() {
    if (loading) return;
    loading = true;
    try {
      rounds = flatRounds(overviewGroups(await pendingReviews()));
      error = '';
    } catch (e) {
      error = friendlyError(e).message;
    }
    loading = false;
    draw();
  }

  host.onclick = (event) => {
    if (event.target.closest('[data-review-refresh]')) return void load();
    if (event.target.closest('[data-review-all]')) {
      all = true;
      return draw();
    }
    const open = event.target.closest('[data-review]');
    if (open) setView({ engagement: open.dataset.e, round: open.dataset.r });
  };

  draw();
  void load();
}
