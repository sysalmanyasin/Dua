// Team (Owner): each person's workload and a fair completion rate. The period is always shown next to the figure (D-65 (7)).
// Attendance is not part of this yet; it waits for the Android app (D-51).
import { html } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { shortDate } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { normaliseTeam } from '../domain/tasks.js';
import { mountScreen } from '../../../shared/screen.js';
import { empty, ratePct } from './parts.js';

export async function mount(el) {
  mountScreen(el, {
    head: hero({ label: 'Tasks', title: 'Team', sub: 'Workload and completion rate, per person.' }),
    async load(ui) {
      ui.days ??= 30;
      const raw = await api.teamOverview(ui.days);
      return { team: normaliseTeam(raw), from: raw?.from ?? null, to: raw?.to ?? null };
    },
    act(name, p, ui) {
      if (name === 'period') ui.days = [7, 30, 90].includes(Number(p.days)) ? Number(p.days) : 30;
      return null;
    },
    view({ team, from, to }, ui) {
      if (team === null) return html`<div class="tk-app">${empty('Only the owner can see the team overview.')}</div>`;
      const cell = (label, n, bad = false) =>
        html`<div class="tk-cell">
          <dt>${label}</dt>
          <dd class="${bad && n ? 'tk-fig is-bad' : 'tk-fig'}">${n}</dd>
        </div>`;
      return html`<div class="tk-app">
        <div class="tabs-seg" role="group" aria-label="Period">
          ${[7, 30, 90].map(
            (d) =>
              html`<button class="tab" type="button" data-act="period" data-days="${d}" aria-pressed="${ui.days === d}">${d} days</button>`,
          )}
        </div>
        <p class="tk-hint">
          Completion rate is for the ${team.days} days ${from && to ? `from ${shortDate(from)} to ${shortDate(to)}` : 'before today'}: tasks
          approved on or before their deadline, out of tasks that were due.
        </p>
        ${
          team.staff.length
            ? html`<ul class="tk-sheet">
                ${team.staff.map((s) => {
                  const pct = ratePct(s);
                  return html`<li class="tk-person">
                    <strong class="tk-name">${s.name}</strong>
                    <div class="tk-rate">
                      ${
                        pct === null
                          ? html`<span class="tk-rate-text">No tasks were due</span>`
                          : html`<span class="tk-pct tk-fig">${pct}%</span>
                              <svg class="tk-meter" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
                                <rect class="tk-meter-track" width="100" height="6" />
                                <rect class="tk-meter-fill" width="${pct}" height="6" />
                              </svg>
                              <span class="tk-rate-text">${s.rateOnTime} of ${s.rateDue} on time</span>`
                      }
                    </div>
                    <dl class="tk-cells">
                      ${cell('Open', s.open)}${cell('Overdue', s.overdue, true)}${cell('To verify', s.verification)}${cell('Returned', s.returned)}${cell(
                        'Done',
                        s.completed,
                      )}
                    </dl>
                  </li>`;
                })}
              </ul>`
            : empty('No one has a login that can be given tasks yet.')
        }
      </div>`;
    },
  });
}
