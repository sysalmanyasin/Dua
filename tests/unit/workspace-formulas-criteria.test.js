import { describe, expect, it } from 'vitest';
import { MAX_CRITERION, makeCriterion, wildcardMatch } from '../../js/modules/workspace/domain/formulas/criteria.js';
import { decimal, roundDirected } from '../../js/modules/workspace/domain/formulas/values.js';

const match = (pattern, text) => {
  // wildcardMatch takes a compiled pattern; compile through makeCriterion's own route: a text criterion tests text cells
  const c = makeCriterion(pattern);
  return c.test(text);
};
const test = (criterion, cell) => makeCriterion(criterion).test(cell);
const ERR = { error: '#VALUE!' };

describe('wildcards', () => {
  it('* matches any run, including none; ? matches exactly one character', () => {
    expect(match('a*', 'a')).toBe(true);
    expect(match('a*', 'abc')).toBe(true);
    expect(match('a*', 'ba')).toBe(false);
    expect(match('*a', 'bca')).toBe(true);
    expect(match('*a', 'bcb')).toBe(false);
    expect(match('a*c', 'abbbc')).toBe(true);
    expect(match('a*c', 'abbbd')).toBe(false);
    expect(match('a?c', 'abc')).toBe(true);
    expect(match('a?c', 'ac')).toBe(false);
    expect(match('a?c', 'abbc')).toBe(false);
    expect(match('???', 'abc')).toBe(true);
    expect(match('???', 'ab')).toBe(false);
    expect(match('*', '')).toBe(true);
    expect(match('**', 'abc')).toBe(true);
    expect(match('*?', '')).toBe(false);
    expect(match('*?', 'x')).toBe(true);
  });
  it('backtracks: the star may have to give back what it took', () => {
    expect(match('a*b*c', 'aXbYbZc')).toBe(true);
    expect(match('*ab', 'aab')).toBe(true);
    expect(match('*ab*', 'xxabxx')).toBe(true);
    expect(match('a*a*a', 'aaa')).toBe(true);
    expect(match('a*a*a', 'aa')).toBe(false);
    expect(match('*a*b*', 'bbbaaa')).toBe(false);
    expect(match('*a*b*', 'bbbaaab')).toBe(true);
  });
  it('~ makes the next wildcard (or ~) literal; a lone ~ is a ~', () => {
    expect(match('a~*b', 'a*b')).toBe(true);
    expect(match('a~*b', 'axb')).toBe(false);
    expect(match('a~?b', 'a?b')).toBe(true);
    expect(match('a~?b', 'axb')).toBe(false);
    expect(match('a~~b', 'a~b')).toBe(true);
    expect(match('a~b', 'a~b')).toBe(true);
    expect(match('a~', 'a~')).toBe(true);
    expect(match('~*', '*')).toBe(true);
  });
  it('capitals are ignored, and so are Urdu or accented letters in their own case', () => {
    expect(match('PANADOL*', 'panadol extra')).toBe(true);
    expect(match('é*', 'École')).toBe(true);
    expect(match('دوا*', 'دوا خانہ')).toBe(true);
    expect(match('?', '😀')).toBe(true); // one character, not one UTF-16 unit
  });
  it('is fast on the pattern that makes naive matchers take forever', () => {
    const text = 'a'.repeat(5000);
    const t0 = Date.now();
    expect(match('*a*a*a*a*a*a*a*a*a*a*b', text)).toBe(false);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
  it('wildcardMatch works on a compiled pattern directly', () => {
    expect(wildcardMatch([{ lit: 'a' }, { star: true }], 'abc')).toBe(true);
    expect(wildcardMatch([], '')).toBe(true);
    expect(wildcardMatch([], 'x')).toBe(false);
  });
});

describe('what a criterion is', () => {
  it('an error is passed on, an empty value counts as 0, anything odd is #VALUE!', () => {
    expect(makeCriterion({ error: '#DIV/0!' })).toEqual({ error: '#DIV/0!' });
    expect(test(null, 0)).toBe(true);
    expect(test(null, null)).toBe(false); // 0 does not match an empty cell
    expect(test(undefined, 0)).toBe(true);
    expect(makeCriterion({})).toEqual(ERR);
    expect(makeCriterion([])).toEqual(ERR);
  });
  it('too long a text is #VALUE!, exactly 255 is fine', () => {
    expect(makeCriterion('x'.repeat(MAX_CRITERION + 1))).toEqual(ERR);
    expect(makeCriterion('x'.repeat(MAX_CRITERION)).test).toBeTypeOf('function');
    expect(makeCriterion('😀'.repeat(MAX_CRITERION)).test).toBeTypeOf('function'); // counted in characters
  });
  it('a typed number matches numbers and text numbers, nothing else', () => {
    expect(test(5, 5)).toBe(true);
    expect(test(5, '5')).toBe(true);
    expect(test(5, ' 5.0 ')).toBe(true);
    expect(test(5, '5x')).toBe(false);
    expect(test(5, 6)).toBe(false);
    expect(test(5, true)).toBe(false);
    expect(test(1, true)).toBe(false);
    expect(test(0, '')).toBe(false);
    expect(test(0, null)).toBe(false);
    expect(test(5, { error: '#REF!' })).toBe(false);
    expect(test(0.5, '.5')).toBe(true);
  });
  it('a typed boolean matches only booleans', () => {
    expect(test(true, true)).toBe(true);
    expect(test(true, false)).toBe(false);
    expect(test(false, false)).toBe(true);
    expect(test(true, 1)).toBe(false);
    expect(test(true, 'TRUE')).toBe(false);
  });
});

describe('text criteria with an operator', () => {
  it('number operands: equality, and ordering on real numbers only', () => {
    expect(test('5', 5)).toBe(true);
    expect(test('=5', '5')).toBe(true);
    expect(test('=5', 'x')).toBe(false);
    expect(test('>5', 6)).toBe(true);
    expect(test('>5', 5)).toBe(false);
    expect(test('>=5', 5)).toBe(true);
    expect(test('<5', 4.99)).toBe(true);
    expect(test('<5', 5)).toBe(false);
    expect(test('<=5', 5)).toBe(true);
    expect(test('>5', '9')).toBe(false); // a text number is not a number here
    expect(test('>5', true)).toBe(false);
    expect(test('>5', null)).toBe(false);
    expect(test('<5', null)).toBe(false);
    expect(test('<0', '')).toBe(false);
    expect(test('> 5', 6)).toBe(true);
    expect(test('>-1', 0)).toBe(true);
    expect(test('>1e2', 101)).toBe(true);
  });
  it('<> with a number operand keeps everything that is not equal, errors and empty cells included', () => {
    expect(test('<>5', 6)).toBe(true);
    expect(test('<>5', 5)).toBe(false);
    expect(test('<>5', '5')).toBe(false);
    expect(test('<>5', 'x')).toBe(true);
    expect(test('<>5', null)).toBe(true);
    expect(test('<>5', true)).toBe(true);
    expect(test('<>5', { error: '#REF!' })).toBe(true);
  });
  it('text operands: equality on text cells only, with wildcards', () => {
    expect(test('abc', 'ABC')).toBe(true);
    expect(test('=abc', 'abc')).toBe(true);
    expect(test('abc', 'abcd')).toBe(false);
    expect(test('abc', 5)).toBe(false);
    expect(test('abc', null)).toBe(false);
    expect(test('abc', '')).toBe(false);
    expect(test('abc ', 'abc')).toBe(false); // spaces are kept
    expect(test('= x', ' x')).toBe(true);
    expect(test('*', '')).toBe(true);
    expect(test('*', null)).toBe(false);
    expect(test('*', 5)).toBe(false);
    expect(test('TRUE', true)).toBe(false);
    expect(test('TRUE', 'true')).toBe(true);
  });
  it('<> with a text operand is every cell that does not match', () => {
    expect(test('<>abc', 'ABC')).toBe(false);
    expect(test('<>abc', 'abd')).toBe(true);
    expect(test('<>abc', 5)).toBe(true);
    expect(test('<>abc', null)).toBe(true);
    expect(test('<>a*', 'apple')).toBe(false);
    expect(test('<>a*', 'pear')).toBe(true);
  });
  it('ordering with a text operand looks at text cells only, case-insensitively', () => {
    expect(test('>b', 'c')).toBe(true);
    expect(test('>b', 'B')).toBe(false);
    expect(test('>b', 'D')).toBe(true);
    expect(test('>=b', 'B')).toBe(true);
    expect(test('<b', 'a')).toBe(true);
    expect(test('<=b', 'B')).toBe(true);
    expect(test('>b', 5)).toBe(false);
    expect(test('>b', null)).toBe(false);
    expect(test('<b', '')).toBe(true); // the empty text sorts first
  });
  it('an empty operand: = and nothing match empty cells and empty text; <> matches everything else', () => {
    for (const c of ['', '=']) {
      expect(test(c, null)).toBe(true);
      expect(test(c, '')).toBe(true);
      expect(test(c, 0)).toBe(false);
      expect(test(c, ' ')).toBe(false);
      expect(test(c, 'x')).toBe(false);
    }
    expect(test('<>', null)).toBe(false);
    expect(test('<>', '')).toBe(false);
    expect(test('<>', 0)).toBe(true);
    expect(test('<>', 'x')).toBe(true);
    expect(test('>', 'x')).toBe(false);
    expect(test('>=', null)).toBe(false);
  });
  it('the longest operator wins: <> is not < then >, and >= is not > then =', () => {
    expect(test('<>=', 'x')).toBe(true); // "<>" with the operand "=": every cell that is not "="
    expect(test('<>=', '=')).toBe(false);
    expect(test('>==5', 5)).toBe(false); // ">=" with the operand "=5": not a number, so text ordering
    expect(test('>=5', 5)).toBe(true);
  });
});

describe('number helpers of the engine', () => {
  it('decimal reads 15 significant digits', () => {
    expect(decimal(0.1 + 0.2)).toBe(0.3);
    expect(decimal(2.9999999999999996)).toBe(3);
    expect(decimal(1 / 3)).toBe(0.333333333333333);
  });
  it('roundDirected: away from or toward zero, on the decimal reading', () => {
    expect(roundDirected(2.1, 0, true)).toBe(3);
    expect(roundDirected(2.1, 0, false)).toBe(2);
    expect(roundDirected(-2.1, 0, true)).toBe(-3);
    expect(roundDirected(-2.1, 0, false)).toBe(-2);
    expect(roundDirected(0.1 + 0.2, 1, true)).toBe(0.3);
    expect(roundDirected(0.7 + 0.1, 0, false)).toBe(0);
    expect(roundDirected((0.7 + 0.1) * 10, 0, false)).toBe(8);
    expect(roundDirected(1250, -2, true)).toBe(1300);
    expect(roundDirected(1250, -2, false)).toBe(1200);
    expect(roundDirected(2.123456, 3.9, true)).toBe(2.124); // digits cut to a whole number: 3
    expect(roundDirected(5, 99, true)).toBe(5); // digits clamped to 15
    expect(roundDirected(-0.4, 0, false)).toBe(0);
    expect(Object.is(roundDirected(-0.4, 0, false), -0)).toBe(false);
  });
});
