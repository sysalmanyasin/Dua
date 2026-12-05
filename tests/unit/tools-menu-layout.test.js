import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT, MAX_GROUPS, MAX_NAME, validateLayout } from '../../js/shared/navLayout.js';
import {
  addGroup,
  addTabGroup,
  deleteGroup,
  deleteTabGroup,
  moveGroup,
  moveModule,
  moveTab,
  moveTabGroup,
  placeModule,
  placeTab,
  renameGroup,
  renameTabGroup,
  setBarSlot,
} from '../../js/modules/tools/domain/menuLayout.js';

const names = (l) => l.groups.map((g) => g.name);
const mods = (l, id) => l.groups.find((g) => g.id === id).modules;
const tabs = (l, m) => l.tabGroups[m].map((t) => [t.name, t.paths]);

describe('menu groups', () => {
  it('adds a group with a clean name and a fresh id, at the end', () => {
    const out = addGroup(DEFAULT_LAYOUT, '  Back   office ');
    expect(names(out).at(-1)).toBe('Back office');
    expect(new Set(out.groups.map((g) => g.id)).size).toBe(out.groups.length);
    expect(out.groups.at(-1).modules).toEqual([]);
  });

  it('does not add a blank group or a ninth group', () => {
    expect(names(addGroup(DEFAULT_LAYOUT, '   '))).toEqual(names(DEFAULT_LAYOUT));
    let l = DEFAULT_LAYOUT;
    for (let i = 0; i < 10; i++) l = addGroup(l, `G${i}`);
    expect(l.groups).toHaveLength(MAX_GROUPS);
  });

  it('renames a group, trimming and cutting the name, and ignores a blank name', () => {
    expect(names(renameGroup(DEFAULT_LAYOUT, 'sell', '  Counter  '))[1]).toBe('Counter');
    expect(names(renameGroup(DEFAULT_LAYOUT, 'sell', 'x'.repeat(50)))[1]).toBe('x'.repeat(MAX_NAME));
    expect(names(renameGroup(DEFAULT_LAYOUT, 'sell', '  '))[1]).toBe('Sell');
  });

  it('deleting a group leaves its modules in no group, so the menu shows them under More', () => {
    const out = deleteGroup(DEFAULT_LAYOUT, 'sell');
    expect(names(out)).not.toContain('Sell');
    expect(out.groups.flatMap((g) => g.modules)).not.toContain('sales');
  });

  it('keeps at least one group', () => {
    let l = DEFAULT_LAYOUT;
    for (const g of DEFAULT_LAYOUT.groups) l = deleteGroup(l, g.id);
    expect(l.groups).toHaveLength(1);
    expect(validateLayout(l)).not.toBeNull();
  });

  it('moves a group up or down and stops at the ends', () => {
    expect(names(moveGroup(DEFAULT_LAYOUT, 'sell', -1)).slice(0, 2)).toEqual(['Sell', 'Today']);
    expect(names(moveGroup(DEFAULT_LAYOUT, 'today', -1))).toEqual(names(DEFAULT_LAYOUT));
    expect(names(moveGroup(DEFAULT_LAYOUT, 'admin', 1))).toEqual(names(DEFAULT_LAYOUT));
  });
});

describe('modules in groups', () => {
  it('moves a module to another group, removing it from the first', () => {
    const out = placeModule(DEFAULT_LAYOUT, 'sales', 'stock');
    expect(mods(out, 'sell')).not.toContain('sales');
    expect(mods(out, 'stock').at(-1)).toBe('sales');
  });

  it('takes a module out of every group when the target is none', () => {
    expect(placeModule(DEFAULT_LAYOUT, 'sales', null).groups.flatMap((g) => g.modules)).not.toContain('sales');
  });

  it('ignores a target group that does not exist', () => {
    expect(placeModule(DEFAULT_LAYOUT, 'sales', 'nope')).toEqual(DEFAULT_LAYOUT);
  });

  it('moves a module up or down inside its group and stops at the ends', () => {
    expect(mods(moveModule(DEFAULT_LAYOUT, 'ebill', -1), 'sell').slice(0, 3)).toEqual(['sales', 'ebill', 'candela-sales']);
    expect(mods(moveModule(DEFAULT_LAYOUT, 'sales', -1), 'sell')).toEqual(mods(DEFAULT_LAYOUT, 'sell'));
    expect(mods(moveModule(DEFAULT_LAYOUT, 'invoice-desk', 1), 'sell')).toEqual(mods(DEFAULT_LAYOUT, 'sell'));
  });
});

describe('page groups inside a module', () => {
  it('adds, renames and deletes a page group', () => {
    let l = addTabGroup(DEFAULT_LAYOUT, 'inventory', ' Extra ');
    expect(tabs(l, 'inventory').at(-1)).toEqual(['Extra', []]);
    l = renameTabGroup(l, 'inventory', 3, 'More tools');
    expect(tabs(l, 'inventory').at(-1)[0]).toBe('More tools');
    l = deleteTabGroup(l, 'inventory', 3);
    expect(tabs(l, 'inventory')).toHaveLength(3);
  });

  it('starts a module that had no page groups with just the new one', () => {
    expect(tabs(addTabGroup(DEFAULT_LAYOUT, 'str', 'All'), 'str')).toEqual([['All', []]]);
  });

  it('moves a page group up or down', () => {
    expect(tabs(moveTabGroup(DEFAULT_LAYOUT, 'sales', 1, -1), 'sales').map((t) => t[0])).toEqual(['Reports', 'Daily', 'Setup']);
    expect(tabs(moveTabGroup(DEFAULT_LAYOUT, 'sales', 0, -1), 'sales').map((t) => t[0])).toEqual(['Daily', 'Reports', 'Setup']);
  });

  it('moves a page to another group or to no group, and keeps it in one place only', () => {
    const out = placeTab(DEFAULT_LAYOUT, 'sales', '/sales/entry', 2);
    expect(tabs(out, 'sales')[0][1]).not.toContain('/sales/entry');
    expect(tabs(out, 'sales')[2][1].at(-1)).toBe('/sales/entry');
    const none = placeTab(DEFAULT_LAYOUT, 'sales', '/sales/entry', null);
    expect(none.tabGroups.sales.flatMap((t) => t.paths)).not.toContain('/sales/entry');
  });

  it('moves a page up or down inside its group', () => {
    expect(tabs(moveTab(DEFAULT_LAYOUT, 'sales', '/sales/entry', -1), 'sales')[0][1].slice(0, 2)).toEqual([
      '/sales/entry',
      '/sales/dashboard',
    ]);
  });
});

describe('bottom bar slots', () => {
  it('sets a slot and clears the module from any other slot', () => {
    expect(setBarSlot(DEFAULT_LAYOUT, 1, 'audit').bar).toEqual(['home', 'audit', 'closing', 'inventory']);
    expect(setBarSlot(DEFAULT_LAYOUT, 0, 'sales').bar).toEqual(['sales', 'closing', 'inventory']);
  });

  it('empties a slot', () => {
    expect(setBarSlot(DEFAULT_LAYOUT, 3, '').bar).toEqual(['home', 'sales', 'closing']);
  });

  it('ignores a slot number outside the bar', () => {
    expect(setBarSlot(DEFAULT_LAYOUT, 9, 'audit').bar).toEqual(DEFAULT_LAYOUT.bar);
  });
});

describe('every edit', () => {
  it('returns a new layout and never changes the one it was given', () => {
    const before = JSON.stringify(DEFAULT_LAYOUT);
    const out = [
      addGroup(DEFAULT_LAYOUT, 'X'),
      renameGroup(DEFAULT_LAYOUT, 'sell', 'Y'),
      placeModule(DEFAULT_LAYOUT, 'sales', 'stock'),
      moveTab(DEFAULT_LAYOUT, 'sales', '/sales/entry', 1),
      setBarSlot(DEFAULT_LAYOUT, 0, 'audit'),
    ];
    expect(JSON.stringify(DEFAULT_LAYOUT)).toBe(before);
    out.forEach((l) => {
      expect(l).not.toBe(DEFAULT_LAYOUT);
      expect(validateLayout(l)).not.toBeNull();
    });
  });
});
