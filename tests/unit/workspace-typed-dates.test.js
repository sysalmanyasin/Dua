// Typed and pasted dates become date numbers (docs/superpowers/plans/2026-12-23-workspace-typed-dates.md).
import { describe, expect, it } from 'vitest';
import { readDateText } from '../../js/modules/workspace/domain/formulas/serial.js';

describe('readDateText', () => {
  it('reads day-first and yyyy-mm-dd dates, spaces around ignored', () => {
    for (const t of ['05/03/2026', '5/3/2026', '05-03-2026', '5.3.2026', '2026-03-05', '2026-3-5', ' 05/03/2026 '])
      expect(readDateText(t), t).toBe(46086);
    expect(readDateText('01/01/1901')).toBe(367);
    expect(readDateText('31/12/2199')).toBe(109574);
  });
  it('gives null for everything else', () => {
    for (const t of [
      '31/02/2026',
      '29/02/2027',
      '5/3/26',
      '31/12',
      '05/03-2026',
      '2026/03/05',
      '05/03/2026 10:00',
      '31/12/1900',
      '01/01/2200',
      '46086',
      '00123',
      '',
      'abc',
    ])
      expect(readDateText(t), t).toBeNull();
  });
});
