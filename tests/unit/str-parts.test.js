// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { html, render } from '../../js/shared/html.js';
import { diffCell, stageBadge } from '../../js/modules/str/ui/parts.js';

const draw = (tpl) => {
  const host = document.createElement('div');
  render(host, tpl);
  return host;
};

describe('STR stage badge (screen is the shared status word, paper keeps its own)', () => {
  it('awaited is the plain word, dispatched needs a look, received is done', () => {
    expect(draw(stageBadge('awaited')).querySelector('.status-word').className).toBe('status-word str-awaited');
    expect(draw(stageBadge('dispatched')).querySelector('.status-word').className).toBe('status-word is-attention str-dispatched');
    expect(draw(stageBadge('received')).querySelector('.status-word').className).toBe('status-word is-ok str-received');
  });
  it('always says the stage in words and a mark, never colour alone', () => {
    for (const [stage, word, mark] of [
      ['awaited', 'Awaited', '○'],
      ['dispatched', 'Dispatched', '➜'],
      ['received', 'Received', '✓'],
    ]) {
      const el = draw(stageBadge(stage));
      expect(el.textContent).toContain(word);
      expect(el.textContent).toContain(mark);
    }
  });
  it('the printed page gets the old badge markup, byte for byte', () => {
    const el = draw(stageBadge('dispatched', { paper: true }));
    expect(el.innerHTML).toBe('<span class="str-badge str-dispatched"><span aria-hidden="true">➜</span> Dispatched</span>');
    expect(el.querySelector('.status-word')).toBeNull();
  });
});

describe('STR difference cell', () => {
  const cell = (d, r) =>
    draw(
      html`<table>
        <tbody>
          <tr>
            ${diffCell({ packDispatchQty: d, packReceiveQty: r })}
          </tr>
        </tbody>
      </table>`,
    ).querySelector('td');
  it('short reads as a mark and a word as well as red', () => {
    const td = cell(10, 16);
    expect(td.className).toBe('num str-diff str-diff-short');
    expect(td.textContent).toMatch(/▼\s*-6\s*short/);
  });
  it('extra reads as a mark and a word as well as green', () => {
    const td = cell(10, 4);
    expect(td.className).toBe('num str-diff str-diff-over');
    expect(td.textContent).toMatch(/▲\s*\+6\s*extra/);
  });
  it('even and missing are quiet', () => {
    expect(cell(5, 5).className).toBe('num str-diff str-diff-even');
    expect(cell(5, null).className).toBe('num str-diff str-diff-none');
    expect(cell(5, null).textContent.trim()).toBe('');
  });
});
