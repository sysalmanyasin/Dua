import { describe, expect, it, vi } from 'vitest';
import { autofillMessages, autofillTagText, mergeAutofill, retagAutofill } from '../../js/modules/sales/domain/checklist.js';

// Invented figures only.
const feed = (over = {}) => ({
  date: '2031-03-11',
  saleDate: '2031-03-10',
  asOf: '2031-03-11T05:00:00Z',
  fields: {
    s_cashsale: 118500,
    s_cashreturn: 1500,
    s_creditsale: 6200,
    s_creditreturn: 801,
    s_receive: 401,
    s_closing: 255000,
    s_negstock: -50,
    ...over.fields,
  },
  sources: {
    sales: { status: 'ok', netMatches: true, netDiff: -0.55, updatedAt: '2031-03-11T03:00:00Z' },
    receive: { status: 'ok', strCount: 1 },
    stock: { status: 'ok', syncedAt: '2031-03-11T04:30:00Z', ageMinutes: 30 },
    ...over.sources,
  },
});
const empty = () => ({
  s_cashsale: '',
  s_cashreturn: '',
  s_creditsale: '',
  s_creditreturn: '',
  s_receive: '',
  s_closing: '',
  s_negstock: '',
  notes: 'x',
});
const deepFreeze = (o) => {
  Object.values(o).forEach((v) => v && typeof v === 'object' && deepFreeze(v));
  return Object.freeze(o);
};

describe('merging the system figures into the form', () => {
  it('fills every empty field with a whole-rupee string and keeps negative stock negative', () => {
    const r = mergeAutofill(empty(), {}, feed());
    expect(r.fields).toMatchObject({
      s_cashsale: '118500',
      s_cashreturn: '1500',
      s_creditsale: '6200',
      s_creditreturn: '801',
      s_receive: '401',
      s_closing: '255000',
      s_negstock: '-50',
      notes: 'x',
    });
    expect(r.filled).toHaveLength(7);
    expect(r.messages).toEqual([]);
  });

  it('tags each filled field with its source and as-of time', () => {
    const r = mergeAutofill(empty(), {}, feed());
    expect(r.tags.s_cashsale).toEqual({ state: 'system', value: '118500', source: 'sales', asOf: '2031-03-11T03:00:00Z' });
    expect(r.tags.s_closing).toEqual({ state: 'system', value: '255000', source: 'stock', asOf: '2031-03-11T04:30:00Z' });
    expect(r.tags.s_receive).toEqual({ state: 'system', value: '401', source: 'receive', asOf: '2031-03-11T05:00:00Z' });
  });

  it('never overwrites something typed, not even a typed 0', () => {
    const f = { ...empty(), s_cashsale: '0', s_closing: '999', s_receive: '  ' };
    const r = mergeAutofill(f, {}, feed());
    expect(r.fields.s_cashsale).toBe('0');
    expect(r.fields.s_closing).toBe('999');
    expect(r.fields.s_receive).toBe('401'); // blank space counts as empty
    expect(r.filled).not.toContain('s_cashsale');
    expect(r.filled).not.toContain('s_closing');
  });

  it('when a typed number already equals the system number it is tagged as the system\u2019s', () => {
    const r = mergeAutofill({ ...empty(), s_receive: '401.00' }, {}, feed());
    expect(r.fields.s_receive).toBe('401.00');
    expect(r.tags.s_receive.state).toBe('system');
    expect(r.filled).not.toContain('s_receive');
  });

  it('leaves a field alone when its source gave nothing', () => {
    const r = mergeAutofill(empty(), {}, feed({ fields: { s_closing: undefined, s_negstock: undefined } }));
    expect(r.fields.s_closing).toBe('');
    expect(r.fields.s_negstock).toBe('');
    expect(r.tags.s_closing).toBeUndefined();
    expect(r.filled).toHaveLength(5);
  });

  it('ignores anything that is not a finite number or not a known field', () => {
    const bad = feed({
      fields: { s_cashsale: '118500', s_cashreturn: NaN, s_creditsale: null, s_receive: Infinity, s_unknown: 5, notes: 7 },
    });
    const r = mergeAutofill(empty(), {}, bad);
    expect(r.fields.s_cashsale).toBe('');
    expect(r.fields.s_cashreturn).toBe('');
    expect(r.fields.s_creditsale).toBe('');
    expect(r.fields.s_receive).toBe('');
    expect(r.fields.s_unknown).toBeUndefined();
    expect(r.fields.notes).toBe('x');
  });

  it('changes nothing and says so when there is no answer at all', () => {
    for (const none of [null, undefined, {}, 'oops']) {
      const r = mergeAutofill(empty(), {}, none);
      expect(r.fields).toEqual(empty());
      expect(r.filled).toEqual([]);
      expect(r.messages).toEqual([{ source: 'all', level: 'warn', text: 'System figures could not be loaded' }]);
    }
  });

  it('is pure: it does not change what it is given', () => {
    const f = deepFreeze(empty());
    const t = deepFreeze({});
    const fd = deepFreeze(feed());
    expect(() => mergeAutofill(f, t, fd)).not.toThrow();
    expect(() => mergeAutofill(f, t, fd, { refresh: true })).not.toThrow();
  });
});

describe('refreshing from the system', () => {
  const filled = () => mergeAutofill(empty(), {}, feed());

  it('updates a value that is still exactly the system\u2019s, and reports it as updated', () => {
    const first = filled();
    const r = mergeAutofill(first.fields, first.tags, feed({ fields: { s_closing: 250000 } }), { refresh: true });
    expect(r.fields.s_closing).toBe('250000');
    expect(r.updated).toEqual(['s_closing']);
    expect(r.differences).toEqual([]);
    expect(r.tags.s_closing.value).toBe('250000');
  });

  it('never replaces a value the person edited: it reports the difference and keeps the system value on the tag', () => {
    const first = filled();
    const typed = { ...first.fields, s_closing: '254000' };
    const r = mergeAutofill(typed, first.tags, feed({ fields: { s_closing: 250000 } }), { refresh: true });
    expect(r.fields.s_closing).toBe('254000');
    expect(r.updated).toEqual([]);
    expect(r.differences).toEqual([{ key: 's_closing', current: '254000', system: '250000' }]);
    expect(r.tags.s_closing.state).toBe('edited');
  });

  it('shows a late sale correction as a difference on a reopened day (typed values, no tags)', () => {
    const saved = { ...empty(), s_cashsale: '118000', s_closing: '255000' };
    const r = mergeAutofill(saved, {}, feed(), { refresh: true });
    expect(r.fields.s_cashsale).toBe('118000');
    expect(r.differences).toEqual([{ key: 's_cashsale', current: '118000', system: '118500' }]);
    expect(r.filled).toContain('s_receive');
  });

  it('a plain open (no refresh) of a day with typed values reports no differences', () => {
    const saved = { ...empty(), s_cashsale: '118000' };
    const r = mergeAutofill(saved, {}, feed());
    expect(r.differences).toEqual([]);
    expect(r.fields.s_cashsale).toBe('118000');
  });

  it('fills a field the person cleared after an earlier fill', () => {
    const first = filled();
    const cleared = { ...first.fields, s_receive: '' };
    const r = mergeAutofill(cleared, first.tags, feed(), { refresh: true });
    expect(r.fields.s_receive).toBe('401');
    expect(r.filled).toEqual(['s_receive']);
  });
});

describe('tags follow what the person types', () => {
  it('turns to edited when the value moves away and back to system when it returns', () => {
    const first = mergeAutofill(empty(), {}, feed());
    const edited = retagAutofill({ ...first.fields, s_cashsale: '118000' }, first.tags);
    expect(edited.s_cashsale).toMatchObject({ state: 'edited', value: '118500' });
    expect(edited.s_creditsale.state).toBe('system');
    const back = retagAutofill({ ...first.fields, s_cashsale: '118500.00' }, edited);
    expect(back.s_cashsale.state).toBe('system');
  });
  it('counts a cleared field as edited', () => {
    const first = mergeAutofill(empty(), {}, feed());
    expect(retagAutofill({ ...first.fields, s_closing: '' }, first.tags).s_closing.state).toBe('edited');
  });
});

describe('messages about the sources', () => {
  it('says nothing when every source is fine', () => {
    expect(autofillMessages(feed())).toEqual([]);
  });
  it('gives the reason for a missing or failed source', () => {
    const m = autofillMessages(
      feed({
        sources: {
          sales: { status: 'missing', reason: 'Sale report for 10 Mar not entered yet' },
          receive: { status: 'failed', reason: 'Stock received could not be read from STR' },
        },
      }),
    );
    expect(m).toEqual([
      { source: 'sales', level: 'warn', text: 'Sale report for 10 Mar not entered yet' },
      { source: 'receive', level: 'warn', text: 'Stock received could not be read from STR' },
    ]);
  });
  it('warns about stale stock and still fills it', () => {
    const f = feed({
      sources: { stock: { status: 'stale', reason: 'Stock data last synced 5 hours ago', syncedAt: '2031-03-11T00:00:00Z' } },
    });
    expect(autofillMessages(f)).toEqual([{ source: 'stock', level: 'warn', text: 'Stock data last synced 5 hours ago' }]);
    expect(mergeAutofill(empty(), {}, f).fields.s_closing).toBe('255000');
  });
  it('flags a sale report whose parts do not match its total, with the size of the gap', () => {
    const f = feed({ sources: { sales: { status: 'ok', netMatches: false, netDiff: -5300, updatedAt: '2031-03-11T03:00:00Z' } } });
    expect(autofillMessages(f)).toEqual([{ source: 'sales', level: 'warn', text: 'Sale report parts differ from its total by 5,300' }]);
  });
  it('falls back to a plain sentence when a source is absent or has no reason', () => {
    const f = feed({ sources: { receive: { status: 'failed' }, stock: undefined } });
    expect(autofillMessages(f).map((m) => m.text)).toEqual(['Stock received (STR) not available', 'Stock figures not available']);
  });
});

describe('the line under a filled field', () => {
  const tag = (over = {}) => ({ state: 'system', value: '255000', source: 'stock', asOf: '2031-03-11T04:30:00Z', ...over });
  it('says where the number came from and when, in Pakistan time', () => {
    expect(autofillTagText(tag(), '2031-03-11')).toBe('From system \u00b7 as of 9:30 AM');
  });
  it('adds the date when the time is from another day', () => {
    expect(autofillTagText(tag(), '2031-03-12')).toBe('From system \u00b7 as of 11 Mar, 9:30 AM');
  });
  it('shows what the system said once the figure was edited, negatives included', () => {
    expect(autofillTagText(tag({ state: 'edited' }))).toBe('Edited \u00b7 system: 255,000');
    expect(autofillTagText(tag({ state: 'edited', value: '-12931' }))).toBe('Edited \u00b7 system: -12,931');
  });
  it('copes with no tag, no time or a bad time', () => {
    expect(autofillTagText(undefined)).toBe('');
    expect(autofillTagText(tag({ asOf: null }))).toBe('From system');
    expect(autofillTagText(tag({ asOf: 'not a date' }))).toBe('From system');
  });
});

describe('the data call', () => {
  it('asks the database door for the date and throws the database error', async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: { fields: { s_receive: 1 } }, error: null })
      .mockResolvedValueOnce({ data: null, error: new Error('not allowed') });
    vi.resetModules();
    vi.doMock('../../js/core/supabase.js', () => ({ db: () => ({ rpc }) }));
    const { checklistAutofill } = await import('../../js/modules/sales/data/checklistApi.js');
    await expect(checklistAutofill('2031-03-11')).resolves.toEqual({ fields: { s_receive: 1 } });
    expect(rpc).toHaveBeenCalledWith('checklist_autofill', { p_date: '2031-03-11' });
    await expect(checklistAutofill('2031-03-11')).rejects.toThrow('not allowed');
    vi.doUnmock('../../js/core/supabase.js');
  });
});
