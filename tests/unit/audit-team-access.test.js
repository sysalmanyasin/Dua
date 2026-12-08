// @vitest-environment jsdom
// Team access: each person's three sets read as status words in the register look.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../js/modules/audit/data/api.js', () => ({
  listPeople: vi.fn(),
  listAuditCatalog: vi.fn(),
  listAuditOverrides: vi.fn(),
  setPermission: vi.fn(async () => {}),
}));
const api = await import('../../js/modules/audit/data/api.js');
const { BUNDLES } = await import('../../js/modules/audit/domain/bundles.js');
const team = await import('../../js/modules/audit/ui/team.js');

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('Team access status words', () => {
  let el;
  beforeEach(async () => {
    el = document.createElement('div');
    document.body.replaceChildren(el);
    api.listPeople.mockResolvedValue([{ user_id: 'u1', username: 'one', role_template: 'staff', staff: { full_name: 'Count One' } }]);
    api.listAuditCatalog.mockResolvedValue({ rolePerms: [] });
    // Sub-Auditor in full, Deputy in part (only audit.count, shared with Sub), Lead none beyond that
    api.listAuditOverrides.mockResolvedValue(BUNDLES.sub.keys.map((k) => ({ user_id: 'u1', perm_key: k, effect: 'grant' })));
    await team.mount(el);
    await flush();
  });

  it('shows has all, has some and none as status words with a state class', () => {
    const words = [...el.querySelectorAll('[data-chips] .aud-badge')].map((b) => [b.textContent.trim(), b.className]);
    expect(words).toEqual([
      ['Deputy Auditor: ◐ has some', 'aud-badge aud-badge-partial'],
      ['Sub-Auditor: ✓ has all', 'aud-badge aud-badge-full'],
      ['Lead: ◐ has some', 'aud-badge aud-badge-partial'],
    ]);
  });
  it('keeps no chip class anywhere', () => {
    expect(el.querySelector('.aud-chip, [class*="aud-chip-"]')).toBeNull();
  });
});
