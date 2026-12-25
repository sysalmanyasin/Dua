// My Tasks (staff): the person's own work in the agreed order, with accept, start, hand in, change requests and comments.
// Mobile first: one column, large tap targets, plain words. Everything shown comes from the database for this person only.
// The order is the database's (rank, then deadline); "Do this first" marks the first open task in it and sorts nothing.
import { html } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { todayPkt } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { groupMine, normaliseDetail, normaliseSnapshot, normaliseTasks } from '../domain/tasks.js';
import { detailView, taskCard } from './detail.js';
import { loadDetail, taskAct } from './actions.js';
import { mountScreen } from '../../../shared/screen.js';
import { empty, sumLine } from './parts.js';

// Why each returned task was sent back (at most five). The list does not carry it, so it is read from the task itself; a failure here
// only means the row shows no reason, and the reason is still in the opened task.
async function sentBackReasons(tasks) {
  const reasons = {};
  await Promise.all(
    tasks
      .filter((t) => t.status === 'returned')
      .slice(0, 5)
      .map(async (t) => {
        try {
          const d = normaliseDetail(await api.getTask(t.id));
          const last = [...(d?.submissions ?? [])].reverse().find((s) => s.decision === 'rejected');
          if (last?.decisionComment) reasons[t.id] = last.decisionComment;
        } catch {
          /* leave the row without a reason */
        }
      }),
  );
  return reasons;
}

export async function mount(el) {
  mountScreen(el, {
    head: hero({ title: 'My tasks', sub: 'Your work, in the order to do it.' }),
    async load(ui) {
      ui.scope ??= 'open';
      const [list, snap, detail] = await Promise.all([api.listMine(ui.scope), api.snapshotMine(), loadDetail(ui)]);
      ui.currentTask = detail?.task ?? null;
      const tasks = normaliseTasks(list);
      return { tasks, snap: normaliseSnapshot(snap), detail, reasons: tasks ? await sentBackReasons(tasks) : {} };
    },
    act: (name, p, ui) => {
      if (name === 'scope') {
        ui.scope = p.scope === 'done' ? 'done' : 'open';
        ui.open = null;
        return null;
      }
      return taskAct(name, p, ui);
    },
    view(data, ui) {
      const today = todayPkt();
      if (data.tasks === null) return html`<div class="tk-app">${empty('Tasks are not set up for your login.')}</div>`;
      const s = data.snap;
      let lead = ui.scope === 'open';
      const card = (t) => {
        const first = lead && !['submitted', 'in_verification'].includes(t.status);
        if (first) lead = false;
        return taskCard(t, {
          today,
          open: ui.open === t.id,
          quick: true,
          lead: first,
          preview: first && t.instructions ? html`<p class="tk-preview">${t.instructions}</p>` : '',
          extra:
            data.reasons[t.id] && ui.open !== t.id
              ? html`<p class="tk-return-line"><strong>Sent back:</strong> ${data.reasons[t.id]}</p>`
              : '',
          detailHtml:
            data.detail?.task.id === t.id ? detailView(data.detail, { today, taskId: t.id }) : html`<p class="tk-hint">Loading…</p>`,
        });
      };
      const tab = (scope, label, n) =>
        html`<button class="tab" type="button" data-act="scope" data-scope="${scope}" aria-pressed="${ui.scope === scope}">
          ${label}${s ? html` <span class="tk-fig">${n}</span>` : ''}
        </button>`;
      return html`<div class="tk-app tk-mine">
        <div class="tk-col">
          <div class="tabs-seg" role="group" aria-label="Which tasks">
            ${tab('open', 'To do', s?.assigned ?? 0)}${tab('done', 'Done', s?.completed ?? 0)}
          </div>
          ${
            ui.scope === 'done'
              ? data.tasks.length
                ? html`<ul class="tk-sheet">
                    ${data.tasks.map(card)}
                  </ul>`
                : empty('Nothing finished in the last 30 days.')
              : data.tasks.length
                ? groupMine(data.tasks).map(
                    (g) =>
                      html`<section class="tk-group" aria-label="${g.title}">
                        <h2 class="${g.tone === 'bad' ? 'tk-head is-bad' : 'tk-head'}">
                          <span>${g.tone === 'bad' ? '! ' : ''}${g.title}</span><span class="tk-fig">${g.tasks.length}</span>
                        </h2>
                        <ul class="tk-sheet">
                          ${g.tasks.map(card)}
                        </ul>
                      </section>`,
                  )
                : empty('You have no tasks right now.')
          }
        </div>
        ${
          s && [s.overdue, s.upcoming, s.pending, s.returned, s.awaiting_verification, s.completed].some(Number)
            ? html`<aside class="tk-rail" aria-label="Your task numbers">
                <h2 class="tk-head"><span>At a glance</span></h2>
                <ul class="tk-sum">
                  ${sumLine('Overdue', s.overdue, { tone: 'bad' })}${sumLine('Due in two days', s.upcoming)}${sumLine('Still with you', s.pending)}${sumLine(
                    'Returned',
                    s.returned,
                    { tone: 'bad' },
                  )}${sumLine('Being checked', s.awaiting_verification)}${sumLine(`Done in ${s.days} days`, s.completed)}
                </ul>
              </aside>`
            : ''
        }
      </div>`;
    },
  });
}
