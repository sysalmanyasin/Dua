// KI-2 (closed 29 Nov 2026). Invoice amounts are whole rupees only: the words never have a paisa clause and an amount with paisa is refused,
// so a sub-rupee amount can no longer produce a leading word-less "Pakistani Rupees". The database function public.invoice_desk_amount_words
// (migration 1005, supabase/tests/1005_invoice_desk_whole_rupee_words_test.sql) behaves the same way; the two must stay in step or the invoice
// guard trigger rejects saves.
import { describe, expect, it } from 'vitest';
import { amountInWords } from '../../js/modules/invoice-desk/domain/amount-in-words.js';

describe('KI-2: amount in words below one rupee (closed: whole rupees only)', () => {
  it('refuses a sub-rupee amount instead of spelling it with an empty leading word', () => {
    for (const paisa of [1, 5, 50, 99]) expect(() => amountInWords(paisa)).toThrow('whole number of rupees');
  });
  it('never produces a paisa clause or a stray space', () => {
    for (const paisa of [0, 100, 2000, 12300, 10000000]) {
      const words = amountInWords(paisa);
      expect(words).not.toMatch(/^\s|\s\s|Paisa|And/);
      expect(words).toMatch(/Pakistani Rupees Only$/);
    }
  });
  it('whole-rupee amounts read as before', () => {
    expect(amountInWords(0)).toBe('Zero Pakistani Rupees Only');
    expect(amountInWords(100)).toBe('One Pakistani Rupees Only');
    expect(amountInWords(15000)).toBe('One Hundred Fifty Pakistani Rupees Only');
  });
});
