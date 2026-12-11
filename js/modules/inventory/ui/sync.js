// Sync (owner): bring the stock data up to date now, and see what the last runs did. There are two routes, and the screen follows
// whichever one wrote the stock last (the newest successful run):
//   Dropbox (the shop computer exports a file to Dropbox; the hourly job reads it): "Sync now" reads that file right away.
//   Candela Gateway (the shop computer uploads the stock itself): "Sync now" asks it to do the same full read right away.
// The Dropbox buttons are never offered while the Gateway is the source: they would put an older file over newer data.
import { hero } from '../../../shared/ui.js';
import { html, render } from '../../../shared/html.js';
import { latestSync, requestStockUpdate, stockUpdateStatus, syncHistory, syncNow } from '../data/feed.js';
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
  let state = 'idle'; // idle | waiting | reading | downloading | done | stopped
  let result = null; // what the Dropbox sync answered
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

  // The route follows the newest run that went through; with no such run it is Dropbox.
  const viaGateway = () => history.find((h) => h.status === 'ok')?.source === 'gateway';
  const isBusy = () => state === 'waiting' || state === 'reading' || state === 'downloading';

  function dropboxResult() {
    if (result.ok)
      return html`<p class="note note-ok" role="status">
        ${
          result.skipped
            ? 'The Dropbox file has not changed since the last sync, so there was nothing to download.'
            : `Done. ${qty(result.added ?? 0)} added, ${qty(result.changed ?? 0)} changed, ${qty(result.removed ?? 0)} removed, ${qty(result.unchanged ?? 0)} unchanged.`
        }
      </p>`;
    if (result.refused)
      return html`<section class="card">
        <p class="note note-error" role="status">
          The Dropbox file would remove ${qty(result.wouldRemove)} of ${qty(result.active)} products (more than 20%). Nothing was changed.
          This usually means the file from the shop computer is wrong or incomplete.
        </p>
        <div class="inv-actions">
          <button type="button" class="btn btn-sm" data-act="force">I checked the file: sync anyway</button>
        </div>
      </section>`;
    if (result.status === 409)
      return html`<p class="note note-info" role="status">A sync is already running. Wait a minute and look at the recent runs below.</p>`;
    return html`<p class="note note-error" role="status">
      ${result.error || 'The sync did not complete.'} The previous stock data is still in place.
    </p>`;
  }

  function doneText() {
    const h = history[0];
    if (!h || h.status !== 'ok') return 'Done. The stock data is up to date.';
    return `Done. ${qty(h.item_count)} products: ${qty(h.added_count)} added, ${qty(h.changed_count)} changed, ${qty(h.removed_count)} removed.`;
  }

  function resultCard() {
    if (state === 'downloading')
      return html`<p class="note note-info" role="status">Reading the file from Dropbox and updating the stock…</p>`;
    if (result) return dropboxResult();
    if (state === 'waiting') return html`<p class="note note-info" role="status">Waiting for the shop computer…</p>`;
    if (state === 'reading')
      return html`<p class="note note-info" role="status">Reading Candela and updating the stock. This takes about a minute.</p>`;
    if (state === 'done') return html`<p class="note note-ok" role="status">${doneText()}</p>`;
    if (state === 'stopped' && message) return html`<p class="note note-error" role="status">${message}</p>`;
    return html``;
  }

  function draw() {
    if (loadError) return render(el, errorCard('the sync history'));
    const busy = isBusy();
    const gateway = viaGateway();
    render(
      el,
      html`${hero({ title: 'Sync', sub: 'Update the stock data now' })}
        <section class="card">
          <p>
            <strong>${latest?.synced_at ? `Last checked ${dayTime(latest.synced_at)}` : 'Never synced'}</strong>
            ${latest ? html`<span class="muted"> · ${qty(latest.active_count ?? 0)} products</span>` : ''}
          </p>
          ${
            gateway
              ? html`<p class="muted">The shop computer also updates it by itself every hour, a few minutes before the hour.</p>`
              : html`<p class="muted">
                    <strong>Source: Dropbox.</strong> The shop computer saves the stock file to Dropbox, and the system reads it by itself
                    every hour.
                  </p>
                  <p class="muted">
                    Sync now reads the newest file in Dropbox straight away. It cannot make the shop computer write a new file. Re-read the
                    whole file does the same, even if the file looks unchanged.
                  </p>`
          }
          <div class="inv-actions">
            <button type="button" class="btn" data-act="sync" ${busy ? 'disabled' : ''}>${busy ? 'Syncing…' : 'Sync now'}</button>
            ${
              gateway
                ? ''
                : html`<button type="button" class="btn btn-sm" data-act="recheck" ${busy ? 'disabled' : ''}>
                    Re-read the whole file
                  </button>`
            }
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

  async function runDropbox(body) {
    if (isBusy()) return;
    state = 'downloading';
    result = null;
    message = null;
    draw();
    let answer;
    try {
      answer = await syncNow(body);
    } catch {
      answer = { ok: false, error: 'Could not reach the server.' };
    }
    result = answer;
    await finish('idle');
  }

  async function run() {
    if (isBusy()) return;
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
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'sync') {
      if (viaGateway()) run();
      else runDropbox({});
    }
    if (act === 'recheck') runDropbox({ recheck: true });
    if (act === 'force') runDropbox({ recheck: true, confirmRemoval: true });
  });

  await load();
  draw();
  return () => {
    gone = true;
    clearTimeout(timer);
  };
}
