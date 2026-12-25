// Menu layout: how the side menu is grouped, how a module's pages are grouped, and which modules sit on the phone's bottom bar.
// The owner can change all of this on the Tools page; what is saved is one JSON value (settings key `nav_layout`).
// Everything here is pure: it takes the links and routes the registry already produced (so permissions are already applied) and
// only arranges them. A layout can never add a page or give access, and anything it forgets still appears.
export const MAX_GROUPS = 8;
export const MAX_NAME = 24;
export const BAR_SLOTS = 4;
export const MORE_ID = 'more';

const ID = /^[a-z0-9-]{1,24}$/;
const MODULE_ID = /^[a-z0-9-]{1,40}$/;
const PATH = /^\/[A-Za-z0-9/_-]{0,78}$/;

const deepFreeze = (o) => {
  Object.values(o).forEach((v) => v && typeof v === 'object' && deepFreeze(v));
  return Object.freeze(o);
};
const tabs = (name, ...paths) => ({ name, paths });

export const DEFAULT_LAYOUT = deepFreeze({
  version: 1,
  groups: [
    { id: 'today', name: 'Today', modules: ['home', 'tasks'] },
    { id: 'sell', name: 'Sell', modules: ['sales', 'candela-sales', 'ebill', 'invoice-desk'] },
    { id: 'stock', name: 'Stock', modules: ['inventory', 'str', 'audit'] },
    { id: 'money', name: 'Money & People', modules: ['closing', 'manager'] },
    { id: 'admin', name: 'Admin & Tools', modules: ['workspace', 'counter-counselling', 'agico-claims', 'access', 'tools'] },
  ],
  // A page a group does not list (Audit "Overview") shows first, without a label.
  tabGroups: {
    sales: [
      tabs('Daily', '/sales/dashboard', '/sales/entry', '/sales/checklist', '/sales/deposit'),
      tabs('Reports', '/sales', '/sales/report', '/sales/reports', '/sales/diff', '/sales/data', '/sales/yesterday'),
      tabs('Setup', '/sales/targets', '/sales/fields'),
    ],
    closing: [
      tabs('Shift', '/closing', '/closing/ledger', '/closing/view', '/closing/bills'),
      tabs(
        'Books',
        '/closing/credit',
        '/closing/misc',
        '/closing/book',
        '/closing/history/cc',
        '/closing/history/rbd',
        '/closing/history/mediq',
      ),
      tabs('Control', '/closing/review', '/closing/settings'),
    ],
    manager: [
      tabs('People', '/manager', '/manager/staff', '/manager/attendance'),
      tabs('Pay', '/manager/salary', '/manager/generic', '/manager/incentive', '/manager/petty'),
      tabs('Ledgers', '/manager/credit', '/manager/inbox', '/manager/expenses', '/manager/jazzcash', '/manager/misc', '/manager/reports'),
    ],
    inventory: [
      tabs('Look up', '/inventory', '/inventory/ledger'),
      tabs('Decide', '/inventory/reorder', '/inventory/excess', '/inventory/health'),
      tabs('Maintain', '/inventory/deactivated', '/inventory/sync'),
    ],
    audit: [
      tabs('Do', '/audit/count', '/audit/individual', '/audit/barcode', '/audit/expiry'),
      tabs('Manage', '/audit/engagements', '/audit/individuals', '/audit/templates', '/audit/tools', '/audit/team'),
      tabs('Results', '/audit/reports'),
    ],
  },
  bar: ['home', 'sales', 'closing', 'inventory'],
});

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const cleanName = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim() : '');
const uniqueStrings = (list, ok, limit = Infinity) => {
  const out = [];
  for (const v of Array.isArray(list) ? list : []) {
    if (typeof v === 'string' && ok(v) && !out.includes(v)) out.push(v);
    if (out.length >= limit) break;
  }
  return out;
};
const clone = (v) => JSON.parse(JSON.stringify(v));

function cleanGroups(list) {
  const seenModules = new Set();
  const ids = new Set([MORE_ID]);
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (out.length >= MAX_GROUPS) break;
    if (!isObject(raw)) continue;
    const name = cleanName(raw.name);
    if (!name) continue;
    let id = typeof raw.id === 'string' && ID.test(raw.id) && !ids.has(raw.id) ? raw.id : '';
    for (let n = out.length + 1; !id; n++) if (!ids.has(`g${n}`)) id = `g${n}`;
    ids.add(id);
    const modules = uniqueStrings(raw.modules, (m) => MODULE_ID.test(m) && !seenModules.has(m));
    modules.forEach((m) => seenModules.add(m));
    out.push({ id, name, modules });
  }
  return out;
}

function cleanTabGroups(raw) {
  const out = {};
  for (const [moduleId, list] of Object.entries(raw)) {
    if (!MODULE_ID.test(moduleId) || !Array.isArray(list)) continue;
    const seen = new Set();
    out[moduleId] = list
      .filter(isObject)
      .slice(0, MAX_GROUPS)
      .flatMap((t) => {
        const name = cleanName(t.name);
        const paths = uniqueStrings(t.paths, (p) => PATH.test(p) && !seen.has(p));
        paths.forEach((p) => seen.add(p));
        return name ? [{ name, paths }] : [];
      });
  }
  return out;
}

// A saved value, cleaned. Returns null when there is nothing usable, so the caller falls back to the defaults.
export function validateLayout(raw) {
  if (!isObject(raw) || !Array.isArray(raw.groups)) return null;
  const groups = cleanGroups(raw.groups);
  if (groups.length === 0) return null;
  return {
    version: 1,
    groups,
    tabGroups: isObject(raw.tabGroups) ? cleanTabGroups(raw.tabGroups) : clone(DEFAULT_LAYOUT.tabGroups),
    bar: Array.isArray(raw.bar) ? uniqueStrings(raw.bar, (m) => MODULE_ID.test(m), BAR_SLOTS) : [...DEFAULT_LAYOUT.bar],
  };
}

export const resolveLayout = (raw) => validateLayout(raw) ?? DEFAULT_LAYOUT;

// Menu links (from navLinks) into labelled groups. A module's own link comes first, then its extra links. A module the layout does
// not mention goes into a final "More" group. A group with nothing the person may open is left out.
export function groupNav(links, layout) {
  const used = new Set();
  const take = (moduleId) => {
    const mine = links.filter((l) => l.moduleId === moduleId && !used.has(l));
    const ordered = [...mine.filter((l) => !l.extra), ...mine.filter((l) => l.extra)];
    ordered.forEach((l) => used.add(l));
    return ordered;
  };
  const out = layout.groups.map((g) => ({ id: g.id, name: g.name, links: g.modules.flatMap(take) })).filter((g) => g.links.length > 0);
  const rest = links.filter((l) => !used.has(l));
  if (rest.length > 0) out.push({ id: MORE_ID, name: 'More', links: rest });
  return out;
}

// A module's pages (already limited to what the person may open) into labelled runs. Pages the layout does not mention come first
// with no label, so a page added later never disappears.
export function groupTabs(moduleId, routes, layout) {
  if (routes.length === 0) return [];
  const groups = layout.tabGroups?.[moduleId];
  if (!groups || groups.length === 0) return [{ name: null, routes }];
  const used = new Set();
  const named = groups
    .map((t) => ({
      name: t.name,
      routes: t.paths.flatMap((p) => {
        const r = routes.find((x) => x.path === p);
        if (!r || used.has(p)) return [];
        used.add(p);
        return [r];
      }),
    }))
    .filter((t) => t.routes.length > 0);
  const rest = routes.filter((r) => !used.has(r.path));
  return rest.length > 0 ? [{ name: null, routes: rest }, ...named] : named;
}

// The phone's bottom bar: the chosen modules the person may open, then the next modules in menu order until there are four.
export function barSlots(links, layout) {
  const mains = links.filter((l) => !l.extra);
  const ids = [...new Set(layout.bar ?? DEFAULT_LAYOUT.bar)];
  const chosen = ids.flatMap((id) => mains.filter((l) => l.moduleId === id)).slice(0, BAR_SLOTS);
  const rest = mains.filter((l) => !chosen.includes(l));
  return [...chosen, ...rest].slice(0, BAR_SLOTS);
}
