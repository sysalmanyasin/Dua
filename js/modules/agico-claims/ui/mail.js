import { html } from '../../../shared/html.js';
import { gmailLink, loadAll, page, when } from './common.js';

export const mount = (el, ctx) =>
  page(el, ctx, {
    load: loadAll,
    view: ({ emails, documents }) => {
      const latest = emails.reduce((max, e) => (e.created_at > max ? e.created_at : max), '');
      return html`<div class="card">
          <h3>Automation</h3>
          <p>The mailbox script checks Gmail every 15 minutes for AGICO e-mails since 1 September 2026.</p>
          <p>Last new e-mail saved: <strong>${latest ? when(latest) : 'none yet'}</strong></p>
          <p class="muted">
            ${emails.length} e-mails, ${documents.length} documents. Files stay in Gmail; open the e-mail to see them. To change or stop the
            schedule, open the script at script.google.com.
          </p>
        </div>
        <div class="card">
          ${emails.slice(0, 100).map(
            (e) =>
              html`<p>
                <a href="${gmailLink(e.message_id)}" target="_blank" rel="noopener">${e.subject}</a><br />
                <small>${when(e.sent_at)} · ${e.kind} · ${e.status}</small>
                ${documents.filter((d) => d.message_id === e.message_id).map((d) => html`<br /><small>${d.file_name}</small>`)}
              </p>`,
          )}
        </div>
        <p class="muted">Showing the newest ${Math.min(100, emails.length)}.</p>`;
    },
  });
