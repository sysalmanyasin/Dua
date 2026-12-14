// Users & Access: pure helpers behind the redesigned rows. Presentation only; nothing here reads or writes data.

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
  if (isOwner(p)) return ['owner'];
  const out = [];
  if (isDisabled(p)) out.push('disabled');
  if (locked) out.push('locked');
  return out.length ? out : ['active'];
}

// Who holds one permission, capped so a long list stays readable: the names shown and how many more there are.
export function holderList(item, cap = 6) {
  const holders = item.people.filter((w) => w.allowed).map((w) => ({ name: w.name, disabled: Boolean(w.disabled) }));
  return { shown: holders.slice(0, cap), more: Math.max(0, holders.length - cap) };
}
