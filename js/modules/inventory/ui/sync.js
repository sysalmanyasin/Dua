// Sync (owner): bring the stock data up to date now, and see what the last runs did. The shop computer updates it by itself every hour;
// "Sync now" asks it to do the same full read right away ("I just received goods"). The old Dropbox buttons are gone: they would put an
// older file over the newer data from the shop computer.
import { hero } from '../../../shared/ui.js';
import { html, render } from '../../../shared/html.js';
import { latestSync, requestStockUpdate, stockUpdateStatus, syncHistory } from '../data/feed.js';
import { dayTime, qty } from './fmt.js';
import { errorCard, loadingCard, productRow } from './parts.js';

const LABEL = { changed: 'Updated', unchanged: 'No change', failed: 'Failed', refused: 'Refused' };
const POLL_MS = 2000;
const GIVE_UP_MS = 150_000; // a request waits up to 2 minutes for the shop computer, then the read takes about a minute

// What each refusal of the database means to a person.
const REFUSED = {
  55000: 'Sync now is switched off. The stock still updates by itself every hour.',
  42501: 'Sync now is not available to you, or it is switched off. The stock still updates by itself every hour.',
  53400: 'A stock update was just made or requested. Wait up to 5 minutes before asking again.',
};

const newId = () => globalThis.crypto.randomUUID();

// a run that went through is ok; one that did not is bad (red appears only for a failed or refused sync)
const WORD = { changed: 'is-ok', unchanged: 'is-ok', failed: 'is-bad', refused: 'is-bad' };

export async function mount(el) {
  let state = 'idle'; // idle | waiting | reading | done | stopped
  let message = null; // what to tell the person after a try that did not finish
  let history = [];
  let latest = null;
  let loadError = false;
  let timer = null;
  let gone = false;

  render(el, loadingCard('Opening Sync…'));

  async function load() {
    try {
      [latest, history] = await Promise.all([latestSync(), syncHistory()]);
      loadError = false;
    } catch {
      loadError = true;
    }
  }

  function doneText() {
    const h = history[0];
    if (!h || h.status !== 'ok') return 'Done. The stock data is up to date.';
    return `Done. ${qty(h.item_count)} products: ${qty(h.added_count)} added, ${qty(h.changed_count)} changed, ${qty(h.removed_count)} removed.`;
  }

  function resultCard() {
    if (state === 'waiting') return html`<p class="note note-info" role="status">Waiting for the shop computer…</p>`;
    if (state === 'reading')
      return html`<p class="note note-info" role="status">Reading Candela and updating the stock. This takes about a minute.</p>`;
    if (state === 'done') return html`<p class="note note-ok" role="status">${doneText()}</p>`;
    if (state === 'stopped' && message) return html`<p class="note note-error" role="status">${message}</p>`;
    return html``;
  }

  function draw() {
    if (loadError) return render(el, errorCard('the sync history'));
    const busy = state === 'waiting' || state === 'reading';
    render(
      el,
      html`${hero({ title: 'Sync', sub: 'Update the stock data now' })}
        <section class="card">
          <p>
            <strong>${latest?.synced_at ? `Last checked ${dayTime(latest.synced_at)}` : 'Never synced'}</strong>
            ${latest ? html`<span class="muted"> · ${qty(latest.active_count ?? 0)} products</span>` : ''}
          </p>
          <p class="muted">The shop computer also updates it by itself every hour, a few minutes before the hour.</p>
          <div class="inv-actions">
            <button type="button" class="btn" data-act="sync" ${busy ? 'disabled' : ''}>${busy ? 'Syncing…' : 'Sync now'}</button>
          </div>
        </section>
        ${resultCard()}
        <section class="card">
          <h3 class="inv-card-title">Recent runs</h3>
          ${
            history.length
              ? html`<ul class="inv-list">
                  ${history.map((h) =>
                    productRow({
                      name: dayTime(h.synced_at),
                      meta: [h.source],
                      facts: [
                        ...(h.status === 'ok'
                          ? [
                              `${qty(h.item_count)} products`,
                              `${qty(h.added_count)} added`,
                              `${qty(h.changed_count)} changed`,
                              `${qty(h.removed_count)} removed`,
                            ]
                          : []),
                        h.error ? String(h.error).slice(0, 160) : '',
                      ],
                      side: html`<span class="status-word ${WORD[h.result] ?? ''}">${LABEL[h.result] ?? h.result}</span>`,
                    }),
                  )}
                </ul>`
              : html`<p class="muted">No runs yet.</p>`
          }
        </section>`,
    );
  }

  async function finish(next, text) {
    state = next;
    message = text ?? null;
    await load();
    if (!gone) draw();
  }

  async function run() {
    if (state === 'waiting' || state === 'reading') return;
    const id = newId();
    const startedAt = Date.now();
    state = 'waiting';
    message = null;
    draw();
    try {
      await requestStockUpdate(id);
    } catch (e) {
      return finish('stopped', REFUSED[e?.code] ?? 'Could not reach the server. Nothing was changed.');
    }
    const poll = async () => {
      if (gone) return;
      let answer = null;
      try {
        answer = await stockUpdateStatus(id);
      } catch {
        answer = null; // a short network gap: keep trying until the time is up
      }
      const status = answer?.status;
      if (status === 'done') return finish('done');
      if (status === 'failed')
        return finish('stopped', `${answer.error || 'The update did not finish.'} The previous stock data is still in place.`);
      if (status === 'expired') return finish('stopped', 'The shop computer did not answer. The stock still updates by itself every hour.');
      if (Date.now() - startedAt > GIVE_UP_MS)
        return finish('stopped', 'This is taking too long. Look at the recent runs in a minute; the stock data is unchanged until then.');
      if (status === 'running' && state !== 'reading') {
        state = 'reading';
        draw();
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
  }

  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="sync"]')) run();
  });

  await load();
  draw();
  return () => {
    gone = true;
    clearTimeout(timer);
  };
}
