// All Tasks (Owner): what needs the owner, then every task in the database's own order; create, assign, re-date and cancel.
// The Owner is the only manager (D-52); the database refuses anyone else.
import { html } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { todayPkt } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { EVIDENCE, STATUS, normaliseRequests, normaliseTasks, normaliseTeam } from '../domain/tasks.js';
import { detailView, taskCard } from './detail.js';
import { loadDetail, taskAct } from './actions.js';
import { mountScreen } from '../../../shared/screen.js';
import { empty, staffOptions, sumLine } from './parts.js';

export async function mount(el) {
  mountScreen(el, {
    head: hero({ label: 'Tasks', title: 'All tasks', sub: 'Create work, give it to someone, and keep an eye on the deadlines.' }),
    async load(ui) {
      ui.status ??= '';
      ui.person ??= '';
      const [list, team, detail, requests] = await Promise.all([
        api.listAll(ui.status || null, ui.person || null, 200),
        api.teamOverview(30),
        loadDetail(ui),
        // Only a count for "Needs you": if it cannot be read, that one line is left out and nothing else changes.
        Promise.resolve()
          .then(() => api.pendingRequests())
          .catch(() => null),
      ]);
      return { tasks: normaliseTasks(list), team: normaliseTeam(team), detail, requests: normaliseRequests(requests) };
    },
    act(name, p, ui) {
      if (name === 'filter') {
        ui.status = p.status ?? '';
        ui.person = p.person ?? '';
        ui.open = null;
        ui.forget = ['f-']; // the two selects show what was chosen, not what they held before a shortcut set it
        return null;
      }
      return taskAct(name, p, ui);
    },
    view(data, ui) {
      const today = todayPkt();
      if (data.tasks === null) return html`<div class="tk-app">${empty('Only the owner can manage tasks.')}</div>`;
      const staff = data.team?.staff ?? [];
      const total = (key) => staff.reduce((n, s) => n + s[key], 0);
      const n = data.tasks.length;
      const countText = `${n} task${n === 1 ? '' : 's'}${ui.status || ui.person ? ' match this filter' : ''}`;
      return html`<div class="tk-app tk-manage">
        <aside class="tk-rail" aria-label="What needs you">
          <h2 class="tk-head"><span>Needs you</span></h2>
          <ul class="tk-sum">
            ${
              data.team
                ? html`${sumLine('Overdue', total('overdue'), { tone: 'bad' })}${sumLine('Waiting to be checked', total('verification'), {
                    href: '#/tasks/verify',
                  })}${sumLine('Sent back', total('returned'), { act: 'filter', data: 'returned' })}`
                : ''
            }
            ${data.requests ? sumLine('Change requests', data.requests.length, { href: '#/tasks/requests', tone: 'bad' }) : ''}
          </ul>
        </aside>
        <div class="tk-col">
          <details class="tk-new" data-keep="new-task">
            <summary class="btn btn-primary">New task</summary>
            <form class="tk-form tk-panel" data-act="create">
              <label class="field tk-wide"
                ><span>Title (needed)</span><input type="text" name="title" maxlength="120" required data-keep="n-title"
              /></label>
              <label class="field tk-wide"
                ><span>Instructions</span><textarea name="instructions" rows="3" maxlength="2000" data-keep="n-instr"></textarea>
              </label>
              <label class="field"
                ><span>What should the person hand in?</span>
                <select name="evidence" data-keep="n-evidence">
                  ${Object.entries(EVIDENCE).map(([v, l]) => html`<option value="${v}">${l}</option>`)}
                </select></label
              >
              <label class="field"
                ><span>Priority</span>
                <select name="priority" data-keep="n-priority">
                  <option value="normal">Normal</option>
                  <option value="urgent">Urgent</option>
                </select></label
              >
              <label class="field"
                ><span>Give to</span>
                <select name="assignee" data-keep="n-assignee">
                  ${staffOptions(staff, 'Nobody yet')}
                </select></label
              >
              <label class="field"><span>Deadline</span><input type="date" name="due" min="${today}" data-keep="n-due" /></label>
              <div class="tk-wide"><button class="btn btn-primary" type="submit">Create task</button></div>
            </form>
          </details>

          <form class="tk-filters" data-act="filter" aria-label="Filter tasks">
            <label class="field"
              ><span>Status</span>
              <select name="status" data-keep="f-status">
                <option value="">All</option>
                ${Object.entries(STATUS).map(
                  ([v, s]) => html`<option value="${v}" ${ui.status === v ? 'selected' : ''}>${s.label}</option>`,
                )}
              </select></label
            >
            <label class="field"
              ><span>Person</span>
              <select name="person" data-keep="f-person">
                <option value="">Everyone</option>
                ${staff.map((s) => html`<option value="${s.id}" ${ui.person === s.id ? 'selected' : ''}>${s.name}</option>`)}
              </select></label
            >
            <button class="btn" type="submit">Show</button>
          </form>

          ${
            n
              ? html`<p class="tk-count-line">${countText}</p>
                  <ul class="tk-sheet">
                    ${data.tasks.map((t) =>
                      taskCard(t, {
                        today,
                        open: ui.open === t.id,
                        showPerson: true,
                        detailHtml:
                          data.detail?.task.id === t.id
                            ? detailView(data.detail, { today, staff, taskId: t.id })
                            : html`<p class="tk-hint">Loading…</p>`,
                      }),
                    )}
                  </ul>`
              : empty('No tasks match.')
          }
        </div>
      </div>`;
    },
  });
}
