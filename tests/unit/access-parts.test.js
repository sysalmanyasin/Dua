import { describe, it, expect } from 'vitest';
import { orderPeople, summaryLine, personStates, holderList } from '../../js/modules/access/ui/parts.js';

const P = (id, role = 'junior', disabled = false) => ({
  user_id: id,
  username: id,
  role_template: role,
  disabled_at: disabled ? '2026-12-01T00:00:00Z' : null,
});
const lockedSet =
  (...ids) =>
  (p) =>
    ids.includes(p.user_id);

describe('orderPeople', () => {
  it('floats locked, active people to the top and keeps everyone else in order', () => {
    const people = [P('a'), P('b'), P('c'), P('d')];
    expect(orderPeople(people, lockedSet('c', 'd')).map((p) => p.user_id)).toEqual(['c', 'd', 'a', 'b']);
  });
  it('does not float a person who is both disabled and locked', () => {
    const people = [P('a'), P('b', 'junior', true), P('c')];
    expect(orderPeople(people, lockedSet('b')).map((p) => p.user_id)).toEqual(['a', 'b', 'c']);
  });
  it('leaves the owner where the list put them', () => {
    const people = [P('o', 'admin'), P('a'), P('b')];
    expect(orderPeople(people, lockedSet('b')).map((p) => p.user_id)).toEqual(['b', 'o', 'a']);
  });
  it('is stable and does not change the input', () => {
    const people = [P('a'), P('b'), P('c')];
    const copy = [...people];
    expect(orderPeople(people, () => false).map((p) => p.user_id)).toEqual(['a', 'b', 'c']);
    expect(people).toEqual(copy);
  });
});

describe('summaryLine', () => {
  it('counts staff, locked and disabled, leaving the owner out', () => {
    const people = [P('o', 'admin')];
    for (let i = 0; i < 30; i++) people.push(P(`s${i}`, 'junior', i < 3));
    expect(summaryLine(people, lockedSet('s10', 's11'))).toBe('30 people · 2 locked · 3 disabled');
  });
  it('says 1 person and drops zero parts', () => {
    expect(summaryLine([P('o', 'admin'), P('a')], () => false)).toBe('1 person');
  });
  it('is empty when there is no staff', () => {
    expect(summaryLine([P('o', 'admin')], () => false)).toBe('');
    expect(summaryLine([], () => false)).toBe('');
  });
});

describe('personStates', () => {
  it('names every state a row must show', () => {
    expect(personStates(P('o', 'admin'), false)).toEqual(['owner']);
    expect(personStates(P('a'), false)).toEqual(['active']);
    expect(personStates(P('a'), true)).toEqual(['locked']);
    expect(personStates(P('a', 'junior', true), false)).toEqual(['disabled']);
    expect(personStates(P('a', 'junior', true), true)).toEqual(['disabled', 'locked']);
  });
});

describe('holderList', () => {
  const who = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, allowed: true, disabled: false, ...extra }));
  it('shows at most 6 names and counts the rest', () => {
    const r = holderList({ people: who(20) });
    expect(r.shown).toHaveLength(6);
    expect(r.more).toBe(14);
  });
  it('has no "more" at exactly 6', () => {
    expect(holderList({ people: who(6) }).more).toBe(0);
  });
  it('is empty when nobody holds it, and ignores people who are not allowed', () => {
    expect(holderList({ people: who(3, { allowed: false }) })).toEqual({ shown: [], more: 0 });
  });
  it('keeps the disabled flag on a holder', () => {
    const r = holderList({ people: [{ name: 'Z', allowed: true, disabled: true }] });
    expect(r.shown).toEqual([{ name: 'Z', disabled: true }]);
  });
  it('takes a different cap', () => {
    expect(holderList({ people: who(5) }, 2)).toMatchObject({ more: 3 });
  });
});
