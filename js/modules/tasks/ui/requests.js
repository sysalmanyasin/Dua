// Requests (Owner): staff ask to hand a task to someone else or to move its deadline. The Owner approves or refuses.
// A refusal needs a reason (the database checks it too).
import { html } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { shortDate } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { normaliseRequests, normaliseTeam } from '../domain/tasks.js';
import { mountScreen } from '../../../shared/screen.js';
import { empty, sectionHead, staffOptions } from './parts.js';

export async function mount(el) {
  mountScreen(el, {
    head: hero({ label: 'Tasks', title: 'Change requests', sub: 'The team asks here. Only you decide.' }),
    async load() {
      const [reqs, team] = await Promise.all([api.pendingRequests(), api.teamOverview(7)]);
      return { requests: normaliseRequests(reqs), staff: normaliseTeam(team)?.staff ?? [] };
    },
    async act(name, p, ui) {
      if (name === 'approve') {
        await api.decideChange(p.id, true, p.note, p.kind === 'reassign' ? p.assignee || null : null);
        ui.forget = ['rq-'];
        return 'Request approved.';
      }
      if (name === 'refuse') {
        if (!(p.note ?? '').trim()) throw Object.assign(new Error('Say why the request is refused'), { code: '22023' });
        await api.decideChange(p.id, false, p.note.trim(), null);
        ui.forget = ['rq-'];
        return 'Request refused.';
      }
      return null;
    },
    view(data) {
      if (data.requests === null) return html`<div class="tk-app">${empty('Only the owner can review requests.')}</div>`;
      if (!data.requests.length) return html`<div class="tk-app">${empty('No requests are waiting.')}</div>`;
      return html`<div class="tk-app">
        <section>
          ${sectionHead('Waiting for your decision', data.requests.length)}
          <ul class="tk-sheet">
            ${data.requests.map(
              (r) =>
                html`<li class="tk-req">
                  <div class="tk-ask">
                    <strong class="tk-name">${r.taskTitle}</strong>
                    <span class="tk-meta"
                      ><span>${r.by}</span
                      ><span class="status-word is-attention"
                        >${r.kind === 'deadline' ? 'New deadline' : 'Hand to someone else'}</span
                      ></span
                    >
                    <dl class="tk-diff">
                      ${
                        r.kind === 'deadline'
                          ? html`<div>
                                <dt>Now</dt>
                                <dd>${r.currentDue ? shortDate(r.currentDue) : 'No deadline'}</dd>
                              </div>
                              <div>
                                <dt>Asked for</dt>
                                <dd>${r.proposedDue ? shortDate(r.proposedDue) : 'No deadline'}</dd>
                              </div>`
                          : html`<div>
                                <dt>Now with</dt>
                                <dd>${r.by}</dd>
                              </div>
                              <div>
                                <dt>Asked for</dt>
                                <dd>Someone else</dd>
                              </div>`
                      }
                    </dl>
                    <p class="tk-quote">Reason: ${r.reason}</p>
                  </div>
                  <form class="tk-form tk-decide" data-act="approve" data-id="${r.id}" data-kind="${r.kind}">
                    ${
                      r.kind === 'reassign'
                        ? html`<label class="field"
                            ><span>Give the task to</span>
                            <select name="assignee" data-keep="rq-a-${r.id}">
                              <option value="">No one yet (back to not assigned)</option>
                              ${staffOptions(data.staff)}
                            </select></label
                          >`
                        : ''
                    }
                    <label class="field"
                      ><span>Note (needed only if you refuse)</span><input type="text" name="note" maxlength="500" data-keep="rq-n-${r.id}"
                    /></label>
                    <div class="tk-buttons">
                      <button class="btn btn-primary" type="submit">Approve</button>
                      <button class="btn" type="button" data-act="refuse" data-id="${r.id}" data-from-form="1">Refuse</button>
                    </div>
                  </form>
                </li>`,
            )}
          </ul>
        </section>
      </div>`;
    },
    extra({ run }) {
      // The Refuse button needs the note typed in its own form, so it reads it here before acting.
      el.addEventListener(
        'click',
        (ev) => {
          const b = ev.target.closest('[data-from-form]');
          if (!b) return;
          ev.stopImmediatePropagation();
          ev.preventDefault();
          run('refuse', { id: b.dataset.id, note: b.closest('form').elements.note?.value ?? '' });
        },
        true,
      );
    },
  });
}
