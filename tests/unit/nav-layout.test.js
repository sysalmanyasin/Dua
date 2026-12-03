import { describe, expect, it } from 'vitest';
import { loadManifests } from '../../js/core/registry.js';
import {
  BAR_SLOTS,
  DEFAULT_LAYOUT,
  MAX_GROUPS,
  MAX_NAME,
  barSlots,
  groupNav,
  groupTabs,
  resolveLayout,
  validateLayout,
} from '../../js/shared/navLayout.js';

const link = (moduleId, order, extra = false, path = `/${moduleId}`) => ({
  key: extra ? `${moduleId}:x` : moduleId,
  moduleId,
  title: moduleId,
  path,
  icon: null,
  order,
  extra,
});
const mini = (groups, extra = {}) => ({ version: 1, groups, ...extra });
const g = (id, name, modules) => ({ id, name, modules });

describe('validateLayout', () => {
  it.each([[[]], ['x'], [7], [null], [undefined], [{}], [{ groups: 'a' }], [{ groups: [] }]])(
    'refuses %j so the app falls back to the defaults',
    (raw) => {
      expect(validateLayout(raw)).toBeNull();
      expect(resolveLayout(raw)).toBe(DEFAULT_LAYOUT);
    },
  );

  it('trims names, collapses spaces, cuts them to the limit and drops groups with no name', () => {
    const out = validateLayout(mini([g('a', '  Front   desk  ', ['home']), g('b', 'x'.repeat(40), ['sales']), g('c', '   ', ['tasks'])]));
    expect(out.groups.map((x) => x.name)).toEqual(['Front desk', 'x'.repeat(MAX_NAME)]);
  });

  it('keeps markup as plain text (the templates escape it when drawn)', () => {
    const out = validateLayout(mini([g('a', '<img onerror=x>', ['home'])]));
    expect(out.groups[0].name).toBe('<img onerror=x>');
  });

  it('keeps at most 8 groups', () => {
    const many = Array.from({ length: 12 }, (_, i) => g(`g${i}`, `G${i}`, [`m${i}`]));
    expect(validateLayout(mini(many)).groups).toHaveLength(MAX_GROUPS);
  });

  it('shows a module that is listed in two groups only in the first', () => {
    const out = validateLayout(mini([g('a', 'A', ['sales', 'home']), g('b', 'B', ['home', 'tasks'])]));
    expect(out.groups.map((x) => x.modules)).toEqual([['sales', 'home'], ['tasks']]);
  });

  it('gives groups with a bad or repeated id a safe unique id', () => {
    const out = validateLayout(mini([g('A b!', 'A', ['home']), g('x', 'B', ['sales']), g('x', 'C', ['tasks'])]));
    const ids = out.groups.map((x) => x.id);
    expect(new Set(ids).size).toBe(3);
    ids.forEach((id) => expect(id).toMatch(/^[a-z0-9-]{1,24}$/));
  });

  it('ignores module ids and tab paths of the wrong type or shape', () => {
    const out = validateLayout(
      mini([g('a', 'A', ['home', 7, null, '../x', 'ok-1'])], {
        tabGroups: { sales: [{ name: 'Daily', paths: ['/sales', 5, 'nope', '/sales'] }], '': [], 'bad id': [] },
        bar: ['home', 3, 'home', 'sales'],
      }),
    );
    expect(out.groups[0].modules).toEqual(['home', 'ok-1']);
    expect(out.tabGroups).toEqual({ sales: [{ name: 'Daily', paths: ['/sales'] }] });
    expect(out.bar).toEqual(['home', 'sales']);
  });

  it('uses the default tab groups and bar slots when the saved layout has none', () => {
    const out = validateLayout(mini([g('a', 'A', ['home'])]));
    expect(out.tabGroups).toEqual(DEFAULT_LAYOUT.tabGroups);
    expect(out.bar).toEqual(DEFAULT_LAYOUT.bar);
  });

  it('keeps a module flat when the saved layout lists it with no tab groups', () => {
    const out = validateLayout(mini([g('a', 'A', ['home'])], { tabGroups: { sales: [] } }));
    expect(out.tabGroups).toEqual({ sales: [] });
  });

  it('never mutates what it is given', () => {
    const raw = mini([g('a', ' A ', ['home'])]);
    const copy = JSON.stringify(raw);
    validateLayout(raw);
    expect(JSON.stringify(raw)).toBe(copy);
  });
});

describe('DEFAULT_LAYOUT', () => {
  it('is itself valid and every default module is placed once', () => {
    const out = validateLayout(DEFAULT_LAYOUT);
    expect(out).toEqual(DEFAULT_LAYOUT);
    const all = DEFAULT_LAYOUT.groups.flatMap((x) => x.modules);
    expect(new Set(all).size).toBe(all.length);
  });
  it('has the four bottom-bar slots from the design', () => {
    expect(DEFAULT_LAYOUT.bar).toEqual(['home', 'sales', 'closing', 'inventory']);
    expect(BAR_SLOTS).toBe(4);
  });
});

describe('groupNav', () => {
  const layout = mini([g('a', 'First', ['sales', 'home']), g('b', 'Second', ['manager']), g('c', 'Empty', ['audit'])]);

  it('lists groups in layout order and each group in the layout module order', () => {
    const links = [link('home', 0), link('sales', 10), link('manager', 20)];
    const out = groupNav(links, layout);
    expect(out.map((x) => x.name)).toEqual(['First', 'Second']);
    expect(out[0].links.map((l) => l.moduleId)).toEqual(['sales', 'home']);
  });

  it('leaves out a group when the person may open nothing in it', () => {
    expect(groupNav([link('home', 0)], layout).map((x) => x.name)).toEqual(['First']);
  });

  it('puts a module the layout does not mention in a "More" group at the end', () => {
    const out = groupNav([link('home', 0), link('newmod', 50)], layout);
    expect(out.map((x) => x.id)).toEqual(['a', 'more']);
    expect(out[1]).toMatchObject({ name: 'More' });
    expect(out[1].links[0].moduleId).toBe('newmod');
  });

  it('keeps a module’s extra links right after its main link', () => {
    const links = [link('manager', 20), link('manager', 20.5, true, '/manager/attendance'), link('sales', 10)];
    const out = groupNav(links, mini([g('a', 'A', ['manager', 'sales'])]));
    expect(out[0].links.map((l) => l.key)).toEqual(['manager', 'manager:x', 'sales']);
  });

  it('returns every link exactly once', () => {
    const links = [link('home', 0), link('sales', 10), link('manager', 20), link('zzz', 99)];
    const out = groupNav(links, layout);
    expect(out.flatMap((x) => x.links)).toHaveLength(links.length);
  });
});

describe('groupTabs', () => {
  const routes = ['/s', '/s/a', '/s/b', '/s/c'].map((path) => ({ path, title: path }));
  const layout = mini([g('a', 'A', ['s'])], {
    tabGroups: {
      s: [
        { name: 'One', paths: ['/s/b', '/s/a', '/s/gone'] },
        { name: 'Two', paths: ['/s/c'] },
      ],
    },
  });

  it('follows the order in the layout and ignores paths the person may not open', () => {
    const out = groupTabs('s', routes, layout);
    expect(out.find((x) => x.name === 'One').routes.map((r) => r.path)).toEqual(['/s/b', '/s/a']);
  });

  it('puts tabs the layout does not mention first, without a label', () => {
    const out = groupTabs('s', routes, layout);
    expect(out[0].name).toBeNull();
    expect(out[0].routes.map((r) => r.path)).toEqual(['/s']);
    expect(out.map((x) => x.name)).toEqual([null, 'One', 'Two']);
  });

  it('omits a group with no tabs the person may open', () => {
    const out = groupTabs('s', [routes[0], routes[3]], layout);
    expect(out.map((x) => x.name)).toEqual([null, 'Two']);
  });

  it('returns one unlabelled group for a module with no tab groups', () => {
    const out = groupTabs('other', routes, layout);
    expect(out).toEqual([{ name: null, routes }]);
  });

  it('returns every route exactly once', () => {
    expect(groupTabs('s', routes, layout).flatMap((x) => x.routes)).toHaveLength(routes.length);
  });
});

describe('barSlots', () => {
  const links = [link('home', 0), link('sales', 10), link('closing', 20), link('manager', 20.5), link('inventory', 40), link('audit', 50)];

  it('returns the four chosen modules in order', () => {
    expect(barSlots(links, mini([g('a', 'A', ['home'])])).map((l) => l.moduleId)).toEqual(['home', 'sales', 'closing', 'inventory']);
  });

  it('replaces a module the person cannot open with the next one in menu order', () => {
    const noSales = links.filter((l) => l.moduleId !== 'sales');
    expect(barSlots(noSales, mini([g('a', 'A', ['home'])])).map((l) => l.moduleId)).toEqual(['home', 'closing', 'inventory', 'manager']);
  });

  it('never returns more than four, never an extra link, never a repeat', () => {
    const out = barSlots(
      [...links, link('manager', 20.7, true, '/manager/attendance')],
      mini([g('a', 'A', ['home'])], { bar: ['home', 'home', 'sales', 'manager', 'audit', 'closing'] }),
    );
    expect(out).toHaveLength(4);
    expect(out.every((l) => !l.extra)).toBe(true);
    expect(new Set(out.map((l) => l.moduleId)).size).toBe(4);
  });

  it('returns fewer when the person can open fewer modules', () => {
    expect(barSlots([link('home', 0)], mini([g('a', 'A', ['home'])]))).toHaveLength(1);
  });
});

describe('DEFAULT_LAYOUT matches the real modules', () => {
  it('names only real modules and real page paths, and places every module in the menu', async () => {
    const manifests = await loadManifests();
    const ids = manifests.map((m) => m.id);
    const placed = DEFAULT_LAYOUT.groups.flatMap((x) => x.modules);
    placed.forEach((id) => expect(ids, `default group names unknown module ${id}`).toContain(id));
    DEFAULT_LAYOUT.bar.forEach((id) => expect(ids).toContain(id));
    const inMenu = manifests.filter((m) => !m.nav?.hidden).map((m) => m.id);
    inMenu.forEach((id) => expect(placed, `module ${id} is in the menu but in no default group`).toContain(id));
    for (const [moduleId, groups] of Object.entries(DEFAULT_LAYOUT.tabGroups)) {
      const paths = manifests.find((m) => m.id === moduleId).routes.map((r) => r.path);
      groups.flatMap((t) => t.paths).forEach((p) => expect(paths, `${moduleId} has no page ${p}`).toContain(p));
    }
  });
});
