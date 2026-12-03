import { describe, expect, it } from 'vitest';
import { cycleAbsolute, formulaRefs, pointRef, pointSlot, pointStep } from '../../js/modules/workspace/domain/pointMode.js';

describe('pointSlot: does a click point or move?', () => {
  const yes = (text, from = text.length, to = from) => expect(pointSlot(text, from, to)).toEqual({ start: from, end: to });
  const no = (text, from = text.length, to = from) => expect(pointSlot(text, from, to)).toBeNull();
  it('points right after = and after every operator, ( , and :', () => {
    for (const t of [
      '=',
      '=A1+',
      '=A1-',
      '=A1*',
      '=A1/',
      '=A1^',
      '=A1&',
      '=A1=',
      '=A1<',
      '=A1>',
      '=A1<=',
      '=A1>=',
      '=A1<>',
      '=SUM(',
      '=SUM(A1,',
      '=SUM(A1:',
    ])
      yes(t);
    yes('=A1 + '); // spaces are ignored
  });
  it('moves after a complete reference, a ), a number, a name or a quoted text', () => {
    for (const t of ['=A1', '=SUM(A1)', '=1', '=SU', '=A1+B2', '="a"']) no(t);
  });
  it('moves for anything that is not a formula, or with the caret in the = itself', () => {
    no('A1+');
    no('');
    no('=A1+', 0);
  });
  it('does not point inside a quoted text, but does after a closed one', () => {
    no('=IF(A1,"a+');
    yes('=IF(A1,"a",');
    yes('=IF(A1,"a""b",');
  });
  it('does not point when a name or number follows the caret', () => {
    no('=+B2', 2);
    yes('=+)', 2);
    yes('=()', 2);
  });
  it('replaces the reference the last click put in, only while the caret is right after it', () => {
    const last = { start: 3, end: 5, text: 'B2' };
    expect(pointSlot('=A+B2', 5, 5, last)).toEqual({ start: 3, end: 5 });
    expect(pointSlot('=A+B2', 4, 4, last)).toBeNull();
    expect(pointSlot('=A+C3', 5, 5, last)).toBeNull(); // the text was changed since
  });
  it('replaces a selected piece of text', () => {
    expect(pointSlot('=A1+XX', 4, 6)).toEqual({ start: 4, end: 6 });
  });
});

describe('pointRef, pointStep', () => {
  it('writes a cell or a range with the corners in order', () => {
    expect(pointRef({ row: 0, col: 0 })).toBe('A1');
    expect(pointRef({ row: 2, col: 1 }, { row: 0, col: 0 })).toBe('A1:B3');
    expect(pointRef({ row: 9, col: 99 })).toBe('CV10');
    expect(pointRef({ row: 3, col: 3 }, { row: 3, col: 3 })).toBe('D4');
  });
  it('steps and stays inside the sheet', () => {
    expect(pointStep({ row: 0, col: 0 }, -1, -1, 5, 5)).toEqual({ row: 0, col: 0 });
    expect(pointStep({ row: 4, col: 4 }, 1, 1, 5, 5)).toEqual({ row: 4, col: 4 });
    expect(pointStep({ row: 1, col: 1 }, 1, 0, 5, 5)).toEqual({ row: 2, col: 1 });
  });
});

describe('formulaRefs', () => {
  it('finds references and ranges in order, with one colour per distinct one', () => {
    const r = formulaRefs('=A1+SUM(B2:C3)+A1');
    expect(r.map((x) => [x.start, x.end, x.colour])).toEqual([
      [1, 3, 0],
      [8, 13, 1],
      [15, 17, 0],
    ]);
    expect(r[1]).toMatchObject({ r1: 1, c1: 1, r2: 2, c2: 2 });
  });
  it('skips function names that look like cells, text and non-formulas', () => {
    expect(formulaRefs('=LOG10(A1)').map((x) => x.start)).toEqual([7]);
    expect(formulaRefs('="A1"')).toEqual([]);
    expect(formulaRefs('A1')).toEqual([]);
    expect(formulaRefs('=A1+')).toHaveLength(1); // unfinished text still shows what is there
  });
  it('knows $ references', () => {
    expect(formulaRefs('=$A$1')[0]).toMatchObject({ r1: 0, c1: 0 });
  });
});

describe('cycleAbsolute (F4)', () => {
  it('goes A1, $A$1, A$1, $A1, A1', () => {
    let t = '=A1+B2';
    const seen = [];
    for (let k = 0; k < 4; k += 1) {
      const r = cycleAbsolute(t, 2);
      t = r.text;
      seen.push(t);
    }
    expect(seen).toEqual(['=$A$1+B2', '=A$1+B2', '=$A1+B2', '=A1+B2']);
  });
  it('changes both ends of a range together', () => {
    expect(cycleAbsolute('=SUM(A1:B2)', 6).text).toBe('=SUM($A$1:$B$2)');
  });
  it('returns null when the caret is not on a reference', () => {
    expect(cycleAbsolute('=A1 + B2', 4)).toBeNull();
    expect(cycleAbsolute('=SUM(1)', 2)).toBeNull();
  });
  it('reports where the changed reference lies', () => {
    expect(cycleAbsolute('=A1+B2', 5)).toMatchObject({ start: 4, end: 8 });
  });
});
