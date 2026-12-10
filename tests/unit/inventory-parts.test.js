// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { html, render } from '../../js/shared/html.js';
import { productRow } from '../../js/modules/inventory/ui/parts.js';

const draw = (row) => {
  const ul = document.createElement('ul');
  render(ul, html`${row}`);
  return ul.querySelector('li');
};

describe('productRow', () => {
  it('puts the name in the only <strong> and the codes in separate spans', () => {
    const li = draw(productRow({ name: 'Panadol', meta: ['P1', 'Acme', ''], facts: ['4 in stock'], figure: '₨ 40', figureNote: 'value' }));
    expect(li.className).toBe('inv-row');
    expect(li.querySelectorAll('strong')).toHaveLength(1);
    expect(li.querySelector('strong').textContent).toBe('Panadol');
    expect([...li.querySelectorAll('.inv-meta span')].map((s) => s.textContent)).toEqual(['P1', 'Acme']); // the empty one is dropped
    expect(li.querySelector('.inv-fact').textContent).toBe('4 in stock');
    expect(li.querySelector('.inv-qty b').textContent).toBe('₨ 40');
    expect(li.querySelector('.inv-qty span').textContent).toBe('value');
  });
  it('leaves out the blocks it has nothing for', () => {
    const li = draw(productRow({ name: 'Zinc' }));
    expect(li.querySelector('.inv-meta')).toBeNull();
    expect(li.querySelector('.inv-facts')).toBeNull();
    expect(li.querySelector('.inv-side')).toBeNull();
    expect(li.querySelector('.inv-qty')).toBeNull();
  });
  it('escapes what it is given, and passes a built fragment (a button) through', () => {
    const li = draw(productRow({ name: '<b>x</b>', side: html`<button type="button" data-retain="a">Retain</button>` }));
    expect(li.querySelector('strong').textContent).toBe('<b>x</b>');
    expect(li.querySelector('strong b')).toBeNull();
    expect(li.querySelector('.inv-side button').dataset.retain).toBe('a');
  });
  it('carries the figure class (neg, zero) and the product code', () => {
    const li = draw(productRow({ name: 'N', code: 'P9', figure: '-3', figureClass: 'neg' }));
    expect(li.querySelector('.inv-qty').classList.contains('neg')).toBe(true);
    expect(li.dataset.code).toBe('P9');
  });
});
