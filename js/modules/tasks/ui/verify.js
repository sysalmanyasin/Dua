// To Verify: work handed in by others, waiting for a check. Only the Owner and verifiers the Owner named can open it, and nobody can
// check their own work (the database refuses all of it again). Each row says who handed in, when, and what they wrote; opened, the decision
// comes first.
import { html } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { todayPkt } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { normaliseTasks } from '../domain/tasks.js';
import { detailView, taskCard } from './detail.js';
import { loadDetail, taskAct } from './actions.js';
import { mountScreen } from '../../../shared/screen.js';
import { empty, sectionHead } from './parts.js';

const handedIn = (iso) =>
  iso
    ? new Date(iso).toLocaleString('en-GB', {
        timeZone: 'Asia/Karachi',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })
    : '';

export async function mount(el) {
  mountScreen(el, {
    head: hero({ label: 'Tasks', title: 'To verify', sub: 'Work handed in by others, waiting for you to check.' }),
    async load(ui) {
      const [queue, detail] = await Promise.all([api.verificationQueue(), loadDetail(ui)]);
      return { tasks: normaliseTasks(queue), detail };
    },
    act: taskAct,
    view(data, ui) {
      const today = todayPkt();
      if (data.tasks === null)
        return html`<div class="tk-app">${empty('You have not been named to verify tasks. The owner can name you.')}</div>`;
      if (!data.tasks.length) return html`<div class="tk-app">${empty('Nothing is waiting for you to check.')}</div>`;
      return html`<div class="tk-app">
        <section>
          ${sectionHead('Waiting for you', data.tasks.length)}
          <ul class="tk-sheet">
            ${data.tasks.map((t) =>
              taskCard(t, {
                today,
                open: ui.open === t.id,
                showPerson: true,
                primary: 'Check this work',
                extra: html`<p class="tk-quote">
                  <span class="tk-when">Handed in ${handedIn(t.submittedAt)}</span>
                  ${t.submittedNote ? `“${t.submittedNote}”` : t.submittedTick ? 'Ticked as done' : 'Nothing written'}
                </p>`,
                detailHtml:
                  data.detail?.task.id === t.id ? detailView(data.detail, { today, taskId: t.id }) : html`<p class="tk-hint">Loading…</p>`,
              }),
            )}
          </ul>
        </section>
      </div>`;
    },
  });
}
