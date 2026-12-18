// Dua Home 3.0 — a quiet, scannable overview. Navigation lives in the application shell.
// Order: what needs doing first (attention / my day), then the numbers, then things to read later (folded).
import { html, render } from '../../../shared/html.js';
import { ledgerSigned, longDate, money, moneyClass, monthLabel, todayPkt } from '../../../shared/format.js';
import { coverSummary, inventoryCover, notificationsAttention } from '../data/api.js';
import { startOpsSections } from './ops.js';
import { startClosingSummary } from './closing-summary.js';
import { startStaffSections } from './staff.js';
import { startMessages } from './messages.js';
import { startTaskSections } from './tasks.js';
import {
  buildAttention,
  buildKpis,
  buildStockCards,
  buildTiles,
  figureClass,
  greeting,
  homeMoney,
  hourInPkt,
  pctChange,
} from '../domain/cover.js';
import { canQuickSearch } from '../domain/quickSearch.js';

// A change reads green for a gain and red for a loss; one that rounds to nothing stays plain.
const tone = (value, places = 0) => {
  const scale = 10 ** places;
  const rounded = Math.round(value * scale) / scale;
  return rounded > 0 ? 'pos' : rounded < 0 ? 'neg' : '';
};

function kpiBody(kpi) {
  switch (kpi.id) {
    case 'latest': {
      const figure = homeMoney(kpi.value);
      return html`<strong class="kv ${figureClass(figure)}">${figure}</strong
        ><span class="ks">${longDate(kpi.date)}</span>
        ${kpi.diff === null ? '' : html`<span class="kchip ${tone(kpi.diff)}">${ledgerSigned(kpi.diff)} vs COMP</span>`}`;
    }
    case 'mtd': {
      const figure = homeMoney(kpi.value);
      const change = pctChange(kpi.vsLastYear);
      return html`<strong class="kv ${figureClass(figure)}">${figure}</strong
        ><span class="ks">${monthLabel(kpi.month)} · ${kpi.days} day${kpi.days === 1 ? '' : 's'}</span>
        ${change ? html`<span class="kchip ${tone(kpi.vsLastYear, 1)}">${change} vs same days last year</span>` : ''}
        ${
          kpi.goal
            ? html`<div class="kpbar">
                  <div class="kpfill ${kpi.goal.pct >= 100 ? 'g' : kpi.goal.pct >= 75 ? 'a' : 'r'}" data-w="${kpi.goal.pct}"></div>
                </div>
                <span class="ks">${kpi.goal.pct}% of ${homeMoney(kpi.goal.target)} target · ${homeMoney(kpi.goal.remaining)} to go</span>`
            : ''
        }`;
    }
    default:
      return html`<strong class="kv">${money(kpi.value)}</strong><span class="ks">${longDate(kpi.date)}</span>`;
  }
}

function kpiCard(kpi) {
  const inner = html`<span class="kl">${kpi.label}</span>${kpiBody(kpi)}`;
  return kpi.href
    ? html`<a class="kpi kpi-${kpi.id}" href="${kpi.href}">${inner}</a>`
    : html`<div class="kpi kpi-${kpi.id}">${inner}</div>`;
}

const stockChip = (card) =>
  html`<a class="home-stock-chip s-${card.id}" href="${card.href}">
    <span class="kl">${card.label}</span>
    <strong class="${moneyClass(card.value)}">${homeMoney(card.value)}</strong>
    <small>${card.count === undefined ? '' : `${money(card.count)} product${card.count === 1 ? '' : 's'} · `}${card.sub}</small>
  </a>`;

// A collapsed section for things people read now and then (the section inside draws itself and hides itself when it has nothing).
const fold = (title, id) =>
  html`<details class="home-fold">
    <summary>${title}</summary>
    <div id="${id}"></div>
  </details>`;

const safeRead = (key) => {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

const safeWrite = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Personal shortcuts are optional and must never block Home.
  }
};

export async function mount(el, { ctx, modules = [] }) {
  const perms = Array.isArray(ctx.permissions) ? ctx.permissions : [];
  const first = String(ctx.full_name ?? ctx.username ?? 'there')
    .trim()
    .split(/\s+/)[0];
  const hour = hourInPkt();
  const tiles = buildTiles(modules);
  const allPages = tiles.flatMap((group) => group.pages.map((page) => ({ ...page, module: group.title })));
  const validHrefs = new Set(allPages.map((page) => page.href));
  const prefKey = `dua.home.favourites.${String(ctx.username ?? 'user')}`;
  let favourites = safeRead(prefKey).filter((href) => validHrefs.has(href));

  const head = html`<header class="home-top">
      <div>
        <h1>${greeting(hour)}, ${first}</h1>
        <p>${longDate(todayPkt())}</p>
      </div>
      <button class="home-refresh" type="button" data-home-refresh title="Refresh everything">↻ Refresh</button>
    </header>
    <nav id="home-favourites" class="home-favs" aria-label="Favourites" hidden></nav>`;

  render(
    el,
    html`${head}
      <section class="home-loading" aria-live="polite">
        <span class="sr-only">Loading your overview…</span>
        <div class="home-skeletons" aria-hidden="true">
          <span class="home-skel"></span><span class="home-skel"></span><span class="home-skel"></span>
        </div>
      </section>`,
  );

  // Everything the page needs up front loads at the same time; one slow part no longer delays the rest.
  let failed = false;
  const [summary, alerts, stockData] = await Promise.all([
    coverSummary().catch(() => {
      failed = true;
      return null;
    }),
    perms.includes('notifications.view') ? notificationsAttention().catch(() => null) : null,
    perms.includes('inventory.view') ? inventoryCover().catch(() => null) : null,
  ]);

  const stock = buildStockCards(stockData).filter((card) => card.id === 'stock' || card.id === 'negative'); // reorder, not selling and excess live in Inventory
  const showOps = perms.includes('ops.view'); // Owner only: Action Centre, Business Intelligence and Recent Activity
  const showStaff = !showOps && (perms.includes('payroll.view_own') || perms.includes('closing.enter_own')); // own payroll and own work, read only
  const showMyTasks = !showOps && perms.includes('tasks.view_own'); // My Work Snapshot and My Tasks (Task Master)
  const showMessages = perms.includes('ntf.view_own'); // Inbox (Stage 4)
  const showTeam = showOps && perms.includes('tasks.manage'); // Owner: Staff & Team
  const allKpis = buildKpis(summary, perms);
  const goal = allKpis.find((k) => k.id === 'target');
  const kpis = allKpis.filter((k) => k.id !== 'target' && k.id !== 'customers').map((k) => (k.id === 'mtd' && goal ? { ...k, goal } : k));
  const attention = buildAttention(summary, perms, hour, alerts);
  const hasAttentionContext = Boolean(summary?.sales || summary?.checklist || alerts);
  const n = attention.length;

  // One "Needs attention" block, collapsed until opened. For the owner the Action Centre is drawn inside it. The badge on the closed
  // block carries the total (and how many are critical) so nothing urgent is hidden.
  const priority =
    showOps || hasAttentionContext
      ? html`<details class="home-priority" id="home-priority">
          <summary>
            <span>Needs attention</span>
            <span id="home-attn-count" class="home-count ${n ? 'is-warn' : showOps ? '' : 'is-ok'}"
              >${n ? `${n} item${n === 1 ? '' : 's'}` : showOps ? '' : 'All clear'}</span
            >
          </summary>
          <div class="home-priority-body">
            ${
              n
                ? html`<div class="home-attention-list">
                    ${attention.map(
                      (item) =>
                        html`<div class="home-attention-row">
                          <span class="home-attention-dot"></span>
                          <span>${item.text}</span>
                          ${
                            item.action
                              ? html`<a
                                  class="btn btn-sm"
                                  href="${item.action.href}"
                                  ${item.action.handoff ? html`data-handoff="${item.action.handoff}"` : ''}
                                  >${item.action.label}</a
                                >`
                              : ''
                          }
                        </div>`,
                    )}
                  </div>`
                : showOps
                  ? ''
                  : html`<p class="home-clear">✓ No outstanding items were reported.</p>`
            }
            ${showOps ? html`<div id="home-ops-actions"></div>` : ''}
          </div>
        </details>`
      : '';

  const numbers = kpis.length
    ? html`<section class="home-section" aria-label="Business snapshot">
        <div class="kpis home-kpis">${kpis.map(kpiCard)}</div>
      </section>`
    : '';

  const stockRow = stock.length
    ? html`<section class="home-section" aria-label="Stock">
        <div class="home-stock">${stock.map(stockChip)}</div>
      </section>`
    : '';

  const showReviews = perms.includes('audit.review'); // submitted Individual rounds this person has not reviewed
  const reviews = showReviews ? html`<div id="home-reviews"></div>` : '';
  const messages = showMessages ? html`<div id="home-messages"></div>` : '';
  const showQuickSearch = canQuickSearch(perms); // inventory.search only; the search code is not even loaded for anyone else
  const quickSearch = showQuickSearch ? html`<div id="home-quick-search"></div>` : '';

  // The money sections sit on one ruled sheet, like one page of the register: takings first. A sheet with nothing on it is not drawn.
  const sheet = (parts) => html`<div class="home-sheet">${parts}</div>`;

  const ownerBody = html`${reviews}${priority}
  ${sheet(
    html`${numbers}
      <div id="home-closing-summary"></div>
      ${stockRow}
      <div id="home-ops-bi"></div>`,
  )}
  ${messages}${showTeam ? html`<div id="home-team"></div>` : ''}${fold('Recent activity', 'home-ops-activity')}`;

  const staffBody = html`${reviews}${showMyTasks ? html`<div id="home-staff-work"></div>` : ''}${priority}${numbers || stockRow ? sheet(html`${numbers}${stockRow}`) : ''}${messages}
  ${showStaff ? html`${fold('My recent activity', 'home-staff-activity')}${fold('My payroll (private)', 'home-staff-pay')}` : ''}`;

  render(
    el,
    html`${head}${quickSearch}
    ${failed ? html`<p class="note note-error" role="status">Business figures could not be loaded. Your navigation is still available.</p>` : ''}
    ${showOps ? ownerBody : staffBody}`,
  );

  renderFavourites();

  if (showOps) {
    startClosingSummary({ host: el.querySelector('#home-closing-summary') });
    startOpsSections({
      actionHost: el.querySelector('#home-ops-actions'),
      biHost: el.querySelector('#home-ops-bi'),
      activityHost: el.querySelector('#home-ops-activity'),
    });
  }
  if (showQuickSearch) {
    // Loaded on demand and never allowed to break Home: the rest of the page is already drawn.
    import('./quick-search.js')
      .then(({ startQuickSearch }) => startQuickSearch({ host: el.querySelector('#home-quick-search'), ctx }))
      .catch(() => {});
  }
  if (showReviews) {
    // loaded on demand, like quick search, and never allowed to break Home
    import('./reviews.js').then(({ startReviews }) => startReviews({ host: el.querySelector('#home-reviews') })).catch(() => {});
  }
  if (showMessages) startMessages({ host: el.querySelector('#home-messages'), perms });
  if (showMyTasks || showTeam) {
    startTaskSections({ workHost: el.querySelector('#home-staff-work'), teamHost: el.querySelector('#home-team'), perms });
  }
  if (showStaff) {
    startStaffSections({ payrollHost: el.querySelector('#home-staff-pay'), activityHost: el.querySelector('#home-staff-activity'), perms });
  }

  function renderFavourites() {
    const host = el.querySelector('#home-favourites');
    if (!host) return;
    const saved = allPages.filter((page) => favourites.includes(page.href));
    host.hidden = saved.length === 0;
    render(
      host,
      saved.length
        ? html`<div class="home-chips">
            ${saved.map(
              (page) =>
                html`<span class="home-chip"
                  ><a href="${page.href}">${page.title}</a
                  ><button
                    class="home-unpin"
                    type="button"
                    data-unpin="${page.href}"
                    aria-label="Remove ${page.title} from favourites"
                    title="Remove favourite"
                  >
                    ×
                  </button></span
                >`,
            )}
          </div>`
        : html`<p class="home-empty">Pin the pages you use most. Your favourites stay on this device.</p>`,
    );
  }

  // The closed "Needs attention" block shows the real total: its own rows plus the Action Centre's issues as they load or change.
  const badge = el.querySelector('#home-attn-count');
  const actionHost = el.querySelector('#home-ops-actions');
  if (badge && actionHost) {
    const update = () => {
      const issues = actionHost.querySelectorAll('.ops-issue').length;
      const critical = actionHost.querySelectorAll('.ops-sev-critical').length;
      const total = n + issues;
      badge.textContent = total ? `${total} item${total === 1 ? '' : 's'}${critical ? ` · ${critical} critical` : ''}` : 'All clear';
      badge.className = `home-count ${critical ? 'is-bad' : total ? 'is-warn' : 'is-ok'}`;
    };
    new MutationObserver(update).observe(actionHost, { childList: true, subtree: true });
    update();
  }

  // One Refresh for the whole page: it presses each section's own (hidden) refresh button.
  const refreshAll = () =>
    el
      .querySelectorAll(
        '[data-ops-refresh], [data-task-refresh], [data-msg-refresh], [data-staff-refresh], [data-qs-refresh], [data-review-refresh]',
      )
      .forEach((button) => button.click());

  el.addEventListener('click', (event) => {
    const unpin = event.target.closest('[data-unpin]');
    const handoff = event.target.closest('a[data-handoff]');

    if (handoff) sessionStorage.setItem('sales.entry.date', handoff.dataset.handoff);
    if (event.target.closest('[data-home-refresh]')) refreshAll();

    if (unpin) {
      favourites = favourites.filter((item) => item !== unpin.dataset.unpin);
      safeWrite(prefKey, favourites);
      renderFavourites();
    }
  });

  el.querySelectorAll('.kpfill[data-w]').forEach((bar) => {
    bar.style.width = `${bar.dataset.w}%`;
  });
}
