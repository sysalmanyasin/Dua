// One task: a ruled row in the register, and the same task opened in place, in the order a person needs it. The database decides what
// is allowed and sends `can`; the screen only offers what `can` says, and the database refuses anything else.
import { html } from '../../../shared/html.js';
import { shortDate } from '../../../shared/format.js';
import { EVIDENCE, REQUEST_KINDS, canAskChange, dueText, nextAction } from '../domain/tasks.js';
import { dueTone, staffOptions, statusWord, urgentWord } from './parts.js';

export const chip = statusWord;

const when = (iso) =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Karachi',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

const block = (title, body, cls = '') =>
  html`<section class="${cls ? `tk-block ${cls}` : 'tk-block'}">
    <h3>${title}</h3>
    ${body}
  </section>`;
const detailId = (taskId) => `tk-d-${taskId}`;

export function detailView(d, { today, staff = [], taskId }) {
  const t = d.task;
  const k = (n) => `${n}-${taskId}`;
  const live = !['completed', 'cancelled'].includes(t.status);
  const action = d.can.isAssignee ? nextAction(t) : null;
  const sentBack = [...d.submissions].reverse().find((s) => s.decision === 'rejected');
  return html`<div class="tk-detail" id="${detailId(taskId)}" role="region" aria-label="Task details">
    ${
      t.status === 'returned' && sentBack
        ? html`<div class="tk-return" role="note">
            <strong>Sent back${sentBack.decidedBy ? ` by ${sentBack.decidedBy}` : ''}</strong>
            <p>${sentBack.decisionComment || 'No reason was written.'}</p>
          </div>`
        : ''
    }
    ${
      d.can.verify
        ? block(
            'Check this work',
            html`${
                t.status === 'submitted'
                  ? html`<p class="tk-hint">
                        Press Start checking so nobody else checks it at the same time. You can also decide without it.
                      </p>
                      <button class="btn" type="button" data-act="begin" data-id="${t.id}">Start checking</button>`
                  : html`<p class="tk-hint">You are checking this task.</p>`
              }
              <form class="tk-form" data-act="decide" data-id="${t.id}">
                <label class="field"
                  ><span>Comment (needed when you send it back)</span
                  ><textarea name="comment" rows="2" maxlength="500" data-keep="${k('comment-v')}"></textarea>
                </label>
                <div class="tk-buttons">
                  <button class="btn btn-primary" type="submit" data-decision="approve">Approve</button>
                  <button class="btn" type="submit" data-decision="reject">Send back</button>
                </div>
              </form>`,
            'is-decision',
          )
        : ''
    }
    ${
      action?.key === 'submit'
        ? block(
            'Hand in your work',
            html`<form class="tk-form" data-act="submit" data-id="${t.id}">
              ${
                t.evidence === 'note'
                  ? html`<label class="field"
                      ><span>What did you do? (needed)</span
                      ><textarea name="note" rows="3" maxlength="1000" required data-keep="${k('note')}"></textarea>
                    </label>`
                  : ''
              }
              ${
                t.evidence === 'tick'
                  ? html`<label class="tk-check"
                      ><input type="checkbox" name="tick" required data-keep="${k('tick')}" />
                      <span>I confirm this work is done</span></label
                    >`
                  : ''
              }
              ${t.evidence === 'none' ? html`<p class="tk-hint">Nothing else is needed.</p>` : ''}
              <button class="btn btn-primary" type="submit">Hand in</button>
            </form>`,
            'is-decision',
          )
        : ''
    }
    ${
      action && action.key !== 'submit'
        ? html`<div class="tk-block is-decision">
            <button class="btn btn-primary" type="button" data-act="${action.key}" data-id="${t.id}">${action.label}</button>
          </div>`
        : ''
    }
    ${block(
      'The task',
      html`${
          t.instructions
            ? html`<p class="tk-instructions">${t.instructions}</p>`
            : html`<p class="tk-hint">No instructions were written.</p>`
        }
        <dl class="tk-facts">
          <div>
            <dt>Hand in</dt>
            <dd>${EVIDENCE[t.evidence]}</dd>
          </div>
          <div>
            <dt>Given to</dt>
            <dd>${t.assigneeName || 'Not given to anyone'}</dd>
          </div>
          <div>
            <dt>Deadline</dt>
            <dd class="${dueTone(t, today)}">${dueText(t, today)}</dd>
          </div>
          ${
            t.cancelledReason
              ? html`<div>
                  <dt>Cancelled</dt>
                  <dd>${t.cancelledReason}</dd>
                </div>`
              : ''
          }
        </dl>`,
    )}
    ${
      d.submissions.length
        ? block(
            'Handed in',
            html`<ul class="tk-list">
              ${d.submissions.map(
                (s) =>
                  html`<li>
                    <strong>Attempt ${s.n}</strong> <span class="tk-when">${s.at ? when(s.at) : ''}</span>
                    ${s.note ? html`<div>“${s.note}”</div>` : ''} ${s.tick ? html`<div>Ticked as done</div>` : ''}
                    ${
                      s.decision
                        ? html`<div class="tk-decided">
                            ${s.decision === 'approved' ? 'Approved' : 'Sent back'}${s.decidedBy ? ` by ${s.decidedBy}` : ''}${
                              s.decisionComment ? `: ${s.decisionComment}` : ''
                            }
                          </div>`
                        : html`<div class="tk-decided">Waiting to be checked</div>`
                    }
                  </li>`,
              )}
            </ul>`,
          )
        : ''
    }
    ${
      d.requests.length
        ? block(
            'Requests',
            html`<ul class="tk-list">
              ${d.requests.map(
                (r) =>
                  html`<li>
                    <strong>${REQUEST_KINDS[r.kind]}${r.proposedDue ? ` to ${shortDate(r.proposedDue)}` : ''}</strong>
                    <span class="tk-when"
                      >${r.status === 'pending' ? 'waiting for the owner' : r.status === 'approved' ? 'approved' : 'refused'}</span
                    >
                    <div>Reason: ${r.reason}</div>
                    ${r.decisionNote ? html`<div>Owner: ${r.decisionNote}</div>` : ''}
                  </li>`,
              )}
            </ul>`,
          )
        : ''
    }
    ${
      d.can.isAssignee && canAskChange(t)
        ? html`<details class="tk-more" data-keep="${k('ask')}">
            <summary>Ask for a change</summary>
            <form class="tk-form" data-act="request" data-id="${t.id}">
              <label class="field"
                ><span>What do you need?</span
                ><select name="kind" data-keep="${k('kind')}">
                  ${Object.entries(REQUEST_KINDS).map(([v, l]) => html`<option value="${v}">${l}</option>`)}
                </select></label
              >
              <label class="field"
                ><span>New deadline (only for a deadline change)</span><input type="date" name="due" data-keep="${k('rdue')}"
              /></label>
              <label class="field"
                ><span>Why? (needed)</span><textarea name="reason" rows="2" maxlength="500" required data-keep="${k('reason')}"></textarea>
              </label>
              <button class="btn" type="submit">Send request to the owner</button>
            </form>
          </details>`
        : ''
    }
    ${
      d.can.isAssignee && t.pendingRequest ? html`<p class="note-info">You have asked for a change. The owner has not decided yet.</p>` : ''
    }
    ${
      d.can.manage && live
        ? html`<details class="tk-more" data-keep="${k('own')}">
            <summary>Owner controls</summary>
            <div class="tk-owner">
              <form class="tk-form" data-act="assign" data-id="${t.id}">
                <h4>Who holds it</h4>
                <label class="field"
                  ><span>Give to</span
                  ><select name="assignee" data-keep="${k('assignee')}">
                    ${staffOptions(staff)}
                  </select></label
                >
                <button class="btn" type="submit">${t.assigneeId ? 'Give to someone else' : 'Assign'}</button>
              </form>
              <form class="tk-form" data-act="deadline" data-id="${t.id}">
                <h4>Deadline</h4>
                <label class="field"><span>New deadline</span><input type="date" name="due" required data-keep="${k('due')}" /></label>
                <label class="field"
                  ><span>Reason (optional)</span><input type="text" name="reason" maxlength="500" data-keep="${k('dreason')}"
                /></label>
                <button class="btn" type="submit">Change deadline</button>
              </form>
              ${
                ['created', 'assigned', 'accepted', 'in_progress', 'returned', 'submitted', 'in_verification'].includes(t.status)
                  ? html`<form class="tk-form" data-act="cancel" data-id="${t.id}">
                      <h4>Cancel</h4>
                      <label class="field"
                        ><span>Reason for cancelling (needed)</span
                        ><input type="text" name="reason" maxlength="500" required data-keep="${k('creason')}"
                      /></label>
                      <button class="btn btn-danger" type="submit">Cancel this task</button>
                    </form>`
                  : ''
              }
            </div>
          </details>`
        : ''
    }
    ${block(
      'Comments',
      html`${
          d.comments.length
            ? html`<ul class="tk-list">
                ${d.comments.map(
                  (c) =>
                    html`<li>
                      <strong>${c.mine ? 'You' : c.by}</strong> <span class="tk-when">${when(c.at)}</span>
                      <div>${c.body}</div>
                    </li>`,
                )}
              </ul>`
            : html`<p class="tk-hint">No comments yet.</p>`
        }
        <form class="tk-form" data-act="comment" data-id="${t.id}">
          <label class="field"
            ><span>Add a comment</span><textarea name="body" rows="2" maxlength="1000" required data-keep="${k('body')}"></textarea>
          </label>
          <button class="btn" type="submit">Post comment</button>
        </form>`,
    )}
    <details class="tk-more" data-keep="${k('history')}">
      <summary>History</summary>
      <ol class="tk-list">
        ${d.events.map(
          (e) =>
            html`<li>
              <span class="tk-when">${when(e.at)}</span> <strong>${e.label}</strong>${e.by ? ` · ${e.by}` : ''}${
                e.detail ? html`<div>${e.detail}</div>` : ''
              }
            </li>`,
        )}
      </ol>
    </details>
  </div>`;
}

// A task as a ruled row. `primary` replaces the main button (the verifier's "Check this work"); `lead` marks the first task to do;
// `quick` offers the next step straight from the row. A row with no main action keeps only the quiet Details button.
export function taskCard(
  t,
  { today, open, detailHtml = '', quick = false, showPerson = false, extra = '', primary = '', lead = false, preview = '' },
) {
  const a = quick ? nextAction(t) : null;
  const controls = open ? html`aria-controls="${detailId(t.id)}"` : '';
  const toggle = (label, cls) =>
    html`<button class="${cls}" type="button" data-act="toggle" data-id="${t.id}" aria-expanded="${Boolean(open)}" ${controls}>
      ${open ? 'Close' : label}
    </button>`;
  let main = '';
  if (primary) main = toggle(primary, 'btn btn-primary');
  else if (a?.key === 'submit') main = toggle('Hand in', 'btn btn-primary');
  // While a task is open its next step is the first thing inside it, so the row does not repeat the button.
  else if (a && !open) main = html`<button class="btn btn-primary" type="button" data-act="${a.key}" data-id="${t.id}">${a.label}</button>`;
  const quiet = primary || a?.key === 'submit' ? '' : toggle('Details', 'btn btn-ghost');
  const closed = ['completed', 'cancelled'].includes(t.status);
  const cls = ['tk-item', main ? '' : 'is-plain', t.overdue ? 'is-overdue' : '', closed ? 'is-closed' : '', lead ? 'is-lead' : '']
    .filter(Boolean)
    .join(' ');
  return html`<li class="${cls}" data-task="${t.id}">
    <div class="tk-due ${dueTone(t, today)}">${dueText(t, today)}</div>
    <div class="tk-what">
      ${lead ? html`<span class="tk-lead-mark">Do this first</span>` : ''}
      <strong class="tk-name">${t.priority === 'urgent' ? html`${urgentWord()} ` : ''}${t.title}</strong>
      ${
        showPerson || t.pendingRequest
          ? html`<span class="tk-meta"
              >${showPerson ? html`<span>${t.assigneeName || 'Not assigned'}</span>` : ''}${
                t.pendingRequest ? html`<span class="status-word is-attention">Change requested</span>` : ''
              }</span
            >`
          : ''
      }
      ${preview} ${extra}
    </div>
    <div class="tk-side">${statusWord(t.status)}</div>
    <div class="tk-act">${main}${quiet}</div>
    ${open ? detailHtml : ''}
  </li>`;
}
