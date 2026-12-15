// Users & Access: helpers and markup behind the redesigned rows. Presentation only; nothing here reads or writes data.
import { html } from '../../../shared/html.js';

const isOwner = (p) => p.role_template === 'admin';
const isDisabled = (p) => Boolean(p.disabled_at);

// Locked people (who can act on it, so not disabled ones) first; everyone else keeps the order given.
export function orderPeople(people, isLocked) {
  const first = [];
  const rest = [];
  for (const p of people) (isLocked(p) && !isDisabled(p) ? first : rest).push(p);
  return [...first, ...rest];
}

// "30 people · 2 locked · 3 disabled". The owner is not counted; zero parts are dropped.
export function summaryLine(people, isLocked) {
  const staff = people.filter((p) => !isOwner(p));
  if (staff.length === 0) return '';
  const parts = [`${staff.length} ${staff.length === 1 ? 'person' : 'people'}`];
  const locked = staff.filter(isLocked).length;
  const disabled = staff.filter(isDisabled).length;
  if (locked) parts.push(`${locked} locked`);
  if (disabled) parts.push(`${disabled} disabled`);
  return parts.join(' · ');
}

// Every state a row has to say in words.
export function personStates(p, locked) {
  const out = [];
  if (isDisabled(p)) out.push('disabled');
  if (locked) out.push('locked');
  // The owner keeps the Owner account word, and still says so when locked or disabled: the red bar is never the only signal.
  if (isOwner(p)) return ['owner', ...out];
  return out.length ? out : ['active'];
}

// Who holds one permission, capped so a long list stays readable: the names shown and how many more there are.
export function holderList(item, cap = 6) {
  const holders = item.people.filter((w) => w.allowed).map((w) => ({ name: w.name, disabled: Boolean(w.disabled) }));
  return { shown: holders.slice(0, cap), more: Math.max(0, holders.length - cap) };
}

// ───────── markup ─────────
// The mark is its own aria-hidden glyph: a screen reader hears the word, and the state never depends on colour.
const mark = (glyph) => html`<span class="ax-glyph" aria-hidden="true">${glyph}</span>`;
const WORDS = {
  owner: () => html`<span class="ax-quiet">Owner account</span>`,
  active: () => html`<span class="ax-quiet">${mark('✓')} Active</span>`,
  locked: () => html`<span class="status-word is-bad">${mark('!')} Locked</span>`,
  disabled: () => html`<span class="status-word is-bad">${mark('✕')} Disabled</span>`,
};
export const stateWords = (states) => html`${states.map((s) => html`${WORDS[s]()} `)}`;

const nameOf = (p) => p.staff?.full_name ?? p.username;

// One person. The state decides which button leads: Unlock (filled) when locked, Enable when disabled. Disable is quiet and last.
export function personRow(p, { locked, open }) {
  const states = personStates(p, locked);
  const owner = isOwner(p);
  const disabled = isDisabled(p);
  // Thirty rows have thirty "Set PIN" buttons: the accessible name says whose each one is. The visible word stays first.
  const who = nameOf(p);
  const aria = {
    perms: `Permissions for ${who}`,
    setpin: `Set PIN for ${who}`,
    unlock: `Unlock ${who}`,
    enable: `Enable ${who}`,
    disable: `Disable ${who}`,
  };
  const btn = (act, label, cls = 'btn') =>
    html`<button type="button" class="${cls}" data-act="${act}" data-id="${p.user_id}" aria-label="${aria[act]}">${label}</button>`;
  return html`<li class="ax-row${locked && !disabled ? ' is-locked' : ''}${disabled ? ' is-disabled' : ''}" data-person="${p.user_id}">
    <div class="ax-who">
      <strong class="ax-name">${nameOf(p)}</strong>
      <span class="ax-meta">${p.username} · ${p.role_template}</span>
    </div>
    <div class="ax-state">${stateWords(states)}</div>
    ${
      owner
        ? ''
        : html`<div class="ax-actions">
            ${disabled ? btn('enable', 'Enable') : ''} ${locked ? btn('unlock', 'Unlock', disabled ? 'btn' : 'btn btn-primary') : ''}
            <button type="button" class="btn" data-act="perms" data-id="${p.user_id}" aria-label="${aria.perms}" aria-expanded="${open}">
              Permissions
            </button>
            ${btn('setpin', 'Set PIN')} ${disabled ? '' : btn('disable', 'Disable', 'btn btn-ghost')}
          </div>`
    }
    ${open ? html`<div class="ax-panel" data-pg-mount></div>` : ''}
  </li>`;
}

// A message pinned under the header. Success is a neutral note with a green tick and Done; an error is the red alert it was.
export function notice({ kind, text, dismissible }) {
  if (kind === 'error')
    return html`<p class="ax-notice note note-error" role="alert">${mark('!')} <span class="ax-notice-text">${text}</span></p>`;
  return html`<div class="ax-notice note-info" role="status">
    ${mark('✓')} <strong class="ax-notice-text">${text}</strong>
    ${dismissible ? html`<button type="button" class="btn" data-act="dismiss">Done</button>` : ''}
  </div>`;
}

// ───────── By permission ─────────
// The bold line of a collapsed permission: who holds it. Six names at most, then how many more.
export function holdersLine(item) {
  const { shown, more } = holderList(item);
  if (shown.length === 0) return html`<span class="pm-who pm-none">Nobody</span>`;
  const names = shown.map((w, i) => html`${i ? ', ' : ''}${w.name}${w.disabled ? ' (disabled)' : ''}`);
  return html`<span class="pm-who">${names}${more ? html`, and ${more} more` : ''}</span>`;
}

// One person under an opened permission: a word with its own mark, never colour alone.
export const permState = (w) =>
  w.allowed
    ? html`<span class="pm-state pm-allowed"><span class="ax-glyph" aria-hidden="true">✓</span> Allowed</span>`
    : html`<span class="pm-state"><span class="ax-glyph" aria-hidden="true">–</span> Not allowed</span>`;
