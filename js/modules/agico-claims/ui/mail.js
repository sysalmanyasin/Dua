import { html } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { importAge, isHeld } from '../domain/claims.js';
import { gmailLink, loadAll, page, when } from './common.js';

// Days without a new e-mail after which the page asks someone to look.
const QUIET_DAYS = 3;

const importLine = (age) => {
  if (!age) return html`<p class="note note-info">No e-mail has been saved yet. Check that the mailbox script is running.</p>`;
  if (age.days < QUIET_DAYS) return html`<p class="note note-info">E-mails are arriving. Last one saved ${when(age.latest)}.</p>`;
  return html`<p class="note note-error">
    No new e-mail for ${age.days} days (last one saved ${when(age.latest)}). If AGICO has sent e-mails since, check the mailbox script.
  </p>`;
};

export const mount = (el, ctx) =>
  page(el, ctx, {
    load: loadAll,
    view: ({ emails, documents }) => {
      const held = emails.filter(isHeld).length;
      return html`${hero({ title: 'E-mail', sub: `${emails.length} e-mails, ${documents.length} documents` })}
        ${importLine(importAge(emails))} ${held ? html`<p><a href="#/agico/review">${held} e-mails not processed</a></p>` : ''}
        <details class="ag-fold">
          <summary>How e-mails are read</summary>
          <p>
            The mailbox script checks Gmail every 15 minutes for AGICO e-mails since 1 September 2026. Files stay in Gmail; open the e-mail
            to see them. To change or stop the schedule, open the script at script.google.com.
          </p>
        </details>
        <div class="card ag-list">
          ${emails.slice(0, 100).map(
            (e) =>
              html`<p>
                <a href="${gmailLink(e.message_id)}" target="_blank" rel="noopener">${e.subject}</a><br />
                <small>${when(e.sent_at)}, ${e.kind}, ${e.status}</small>
                ${documents.filter((d) => d.message_id === e.message_id).map((d) => html`<br /><small>${d.file_name}</small>`)}
              </p>`,
          )}
        </div>
        ${emails.length > 100 ? html`<p class="muted">Showing the newest 100.</p>` : ''}`;
    },
  });
