// Inbox: the person's own in-app messages and reminders (Stage 4, in-app only, D-58). Tap a message to read it and go to what it
// is about. Messages are never deleted by the person; the database tidies old ones.
import { html } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import * as api from '../data/api.js';
import { ago, normaliseMessages, unreadOf, unreadText } from '../domain/inbox.js';
import { mountScreen } from '../../../shared/screen.js'; // the shared refresh, keep-what-is-typed and message handling

export async function mount(el) {
  mountScreen(el, {
    head: hero({ label: 'Inbox', title: 'Messages', sub: 'What needs your attention, and what changed on your tasks.' }),
    async load(ui) {
      ui.filter ??= 'all';
      return { messages: normaliseMessages(await api.listMine(100)) };
    },
    async act(name, p, ui) {
      if (name === 'filter') {
        ui.filter = p.filter === 'unread' ? 'unread' : 'all';
        return null;
      }
      if (name === 'read') {
        await api.markRead([p.id]);
        return null;
      }
      if (name === 'open') {
        await api.markRead([p.id]);
        if (p.href) location.hash = `#${p.href}`;
        return null;
      }
      if (name === 'read-all') {
        const n = await api.markAllRead();
        return n > 0 ? 'All messages marked as read.' : null;
      }
      return null;
    },
    view({ messages }, ui) {
      if (messages === null) return html`<div class="ib-app"><p class="ib-empty">An inbox is not set up for your login.</p></div>`;
      const unread = unreadOf(messages);
      const shown = ui.filter === 'unread' ? unread : messages;
      return html`<div class="ib-app">
        <div class="ib-bar">
          <p class="ib-count" role="status" aria-live="polite">${unreadText(unread.length)}</p>
          <button class="btn" type="button" data-act="read-all" ${unread.length ? '' : 'disabled'}>Mark all as read</button>
        </div>
        <div class="tabs-seg ib-tabs" role="group" aria-label="Which messages">
          <button class="tab" type="button" data-act="filter" data-filter="all" aria-pressed="${ui.filter === 'all'}">
            All<span class="ib-fig">${messages.length}</span>
          </button>
          <button class="tab" type="button" data-act="filter" data-filter="unread" aria-pressed="${ui.filter === 'unread'}">
            New<span class="ib-fig">${unread.length}</span>
          </button>
        </div>
        ${
          shown.length
            ? html`<ul class="ib-sheet">
                ${shown.map(
                  (m) =>
                    html`<li class="ib-row ${m.read ? '' : 'is-new'}">
                      <div class="ib-main">
                        <div class="ib-head">
                          <strong class="ib-title">${m.title}</strong>${m.read ? '' : html`<span class="status-word is-open">New</span>`}
                        </div>
                        ${m.body ? html`<p class="ib-body">${m.body}</p>` : ''}
                      </div>
                      <span class="ib-when">${ago(m.at)}</span>
                      <div class="ib-actions">
                        ${m.href ? html`<button class="btn ${m.read ? '' : 'btn-primary'}" type="button" data-act="open" data-id="${m.id}" data-href="${m.href}">Open</button>` : ''}
                        ${m.read ? '' : html`<button class="btn" type="button" data-act="read" data-id="${m.id}">Mark as read</button>`}
                      </div>
                    </li>`,
                )}
              </ul>`
            : html`<p class="ib-empty">${ui.filter === 'unread' ? 'Nothing new. You are up to date.' : 'No messages yet.'}</p>`
        }
      </div>`;
    },
  });
}
