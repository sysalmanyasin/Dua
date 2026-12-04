// Menu layout editing for the Tools page. Every function takes a layout and returns a new one; nothing is changed in place, so the
// frozen default layout can be edited safely. A change that makes no sense (blank name, missing group, past the end of a list)
// returns an unchanged copy. The shape is the one in js/shared/navLayout.js.
import { BAR_SLOTS, MAX_GROUPS, MAX_NAME, MORE_ID } from '../../../shared/navLayout.js';

const copy = (layout) => JSON.parse(JSON.stringify(layout));
const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim() : '');
const inRange = (i, list) => Number.isInteger(i) && i >= 0 && i < list.length;
const step = (delta) => (delta < 0 ? -1 : 1);

// Moves list[from] by one place. Returns false at either end.
function shift(list, from, delta) {
  const to = from + step(delta);
  if (!inRange(from, list) || !inRange(to, list)) return false;
  [list[from], list[to]] = [list[to], list[from]];
  return true;
}

// ---- menu groups -------------------------------------------------------------------------------------------------------------

export function addGroup(layout, name) {
  const out = copy(layout);
  const label = clean(name);
  if (!label || out.groups.length >= MAX_GROUPS) return out;
  const ids = new Set([MORE_ID, ...out.groups.map((g) => g.id)]);
  let n = out.groups.length + 1;
  while (ids.has(`g${n}`)) n++;
  out.groups.push({ id: `g${n}`, name: label, modules: [] });
  return out;
}

export function renameGroup(layout, id, name) {
  const out = copy(layout);
  const g = out.groups.find((x) => x.id === id);
  const label = clean(name);
  if (g && label) g.name = label;
  return out;
}

// The group's modules are not moved anywhere: with no group they appear under "More" in the menu, so nothing is lost.
export function deleteGroup(layout, id) {
  const out = copy(layout);
  if (out.groups.length > 1) out.groups = out.groups.filter((g) => g.id !== id);
  return out;
}

export function moveGroup(layout, id, delta) {
  const out = copy(layout);
  shift(
    out.groups,
    out.groups.findIndex((g) => g.id === id),
    delta,
  );
  return out;
}

// ---- modules in groups -------------------------------------------------------------------------------------------------------

// toGroupId null takes the module out of every group (it then shows under "More").
export function placeModule(layout, moduleId, toGroupId) {
  const out = copy(layout);
  const target = toGroupId === null ? null : out.groups.find((g) => g.id === toGroupId);
  if (toGroupId !== null && !target) return out;
  out.groups.forEach((g) => {
    g.modules = g.modules.filter((m) => m !== moduleId);
  });
  target?.modules.push(moduleId);
  return out;
}

export function moveModule(layout, moduleId, delta) {
  const out = copy(layout);
  const g = out.groups.find((x) => x.modules.includes(moduleId));
  if (g) shift(g.modules, g.modules.indexOf(moduleId), delta);
  return out;
}

// ---- page groups inside a module ---------------------------------------------------------------------------------------------

export function addTabGroup(layout, moduleId, name) {
  const out = copy(layout);
  const label = clean(name);
  const list = out.tabGroups[moduleId] ?? [];
  if (!label || list.length >= MAX_GROUPS) return out;
  out.tabGroups[moduleId] = [...list, { name: label, paths: [] }];
  return out;
}

export function renameTabGroup(layout, moduleId, index, name) {
  const out = copy(layout);
  const t = out.tabGroups[moduleId]?.[index];
  const label = clean(name);
  if (t && label) t.name = label;
  return out;
}

// The group's pages are not moved anywhere: a page no group lists shows first, without a label, so nothing is lost.
export function deleteTabGroup(layout, moduleId, index) {
  const out = copy(layout);
  const list = out.tabGroups[moduleId];
  if (list && inRange(index, list)) list.splice(index, 1);
  return out;
}

export function moveTabGroup(layout, moduleId, index, delta) {
  const out = copy(layout);
  if (out.tabGroups[moduleId]) shift(out.tabGroups[moduleId], index, delta);
  return out;
}

// toIndex null takes the page out of every group. A page is only ever listed once.
export function placeTab(layout, moduleId, path, toIndex) {
  const out = copy(layout);
  const list = out.tabGroups[moduleId];
  if (!list) return out;
  if (toIndex !== null && !inRange(toIndex, list)) return out;
  list.forEach((t) => {
    t.paths = t.paths.filter((p) => p !== path);
  });
  if (toIndex !== null) list[toIndex].paths.push(path);
  return out;
}

export function moveTab(layout, moduleId, path, delta) {
  const out = copy(layout);
  const t = out.tabGroups[moduleId]?.find((x) => x.paths.includes(path));
  if (t) shift(t.paths, t.paths.indexOf(path), delta);
  return out;
}

// ---- phone bottom bar --------------------------------------------------------------------------------------------------------

// Puts a module in one slot (0 to 3) and takes it out of any other slot. '' empties the slot. Gaps close up.
export function setBarSlot(layout, slot, moduleId) {
  const out = copy(layout);
  if (!Number.isInteger(slot) || slot < 0 || slot >= BAR_SLOTS) return out;
  const slots = Array.from({ length: BAR_SLOTS }, (_, i) => out.bar[i] ?? '');
  slots.forEach((m, i) => {
    if (i !== slot && moduleId && m === moduleId) slots[i] = '';
  });
  slots[slot] = moduleId || '';
  out.bar = slots.filter(Boolean);
  return out;
}
