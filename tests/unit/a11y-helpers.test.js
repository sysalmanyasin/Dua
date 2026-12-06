// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { html, render } from '../../js/shared/html.js';
import { enhanceTables, captureFocus, restoreFocus } from '../../js/shared/a11y.js';
import { openDialog } from '../../js/shared/dialog.js';

beforeEach(() => {
  // jsdom has no modal dialog: a small stand-in with the same open and close behaviour
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  document.body.innerHTML = '<div id="host"></div>';
});

describe('render() keeps keyboard focus across a redraw', () => {
  const page = (n) =>
    html`<h1>Page</h1>
      <button type="button" data-act="prev">Prev</button><button type="button" data-act="next">Next ${n}</button
      ><input id="amt" data-code="cash" value="${n}" />`;

  it('puts focus back on the same control (found by its data attributes)', () => {
    const host = document.getElementById('host');
    render(host, page(1));
    host.querySelector('[data-act="prev"]').focus();
    render(host, page(2));
    expect(document.activeElement).toBe(host.querySelector('[data-act="prev"]'));
  });
  it('restores the caret in a text field', () => {
    const host = document.getElementById('host');
    render(host, page(12345));
    const input = host.querySelector('#amt');
    input.focus();
    input.setSelectionRange(2, 4);
    render(host, page(12345));
    const again = host.querySelector('#amt');
    expect(document.activeElement).toBe(again);
    expect([again.selectionStart, again.selectionEnd]).toEqual([2, 4]);
  });
  it('does nothing when focus was elsewhere, or when the control is gone', () => {
    const host = document.getElementById('host');
    render(host, page(1));
    render(host, page(2));
    expect(document.activeElement).toBe(document.body);
    host.querySelector('[data-act="next"]').focus();
    render(host, html`<p>Done</p>`);
    expect(document.activeElement).toBe(document.body);
  });
  it('tells the same-looking controls apart by their place', () => {
    const host = document.getElementById('host');
    const rows = () =>
      html`<button type="button">Remove</button><button type="button">Remove</button><button type="button">Remove</button>`;
    render(host, rows());
    host.querySelectorAll('button')[1].focus();
    render(host, rows());
    expect(document.activeElement).toBe(host.querySelectorAll('button')[1]);
  });
  it('capture and restore never throw for a node outside the page', () => {
    const lone = document.createElement('div');
    expect(captureFocus(lone)).toBeNull();
    expect(() => restoreFocus(lone, null)).not.toThrow();
  });
});

describe('tables get header scope and a name', () => {
  it('scopes column and row headers and names a table by the heading above it', () => {
    const host = document.getElementById('host');
    render(
      host,
      html`<section>
        <h2>Last 12 months</h2>
        <div>
          <table>
            <thead>
              <tr>
                <th>Month</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>Nov</th>
                <td>1</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>`,
    );
    const t = host.querySelector('table');
    expect([...t.querySelectorAll('thead th')].every((th) => th.getAttribute('scope') === 'col')).toBe(true);
    expect(t.querySelector('tbody th').getAttribute('scope')).toBe('row');
    expect(document.getElementById(t.getAttribute('aria-labelledby')).textContent).toBe('Last 12 months');
  });
  it('leaves a table that already has a caption or label alone', () => {
    const host = document.createElement('div');
    host.append(document.createElement('h2'));
    const t = document.createElement('table');
    t.setAttribute('aria-label', 'Mine');
    host.append(t);
    enhanceTables(host);
    expect(t.getAttribute('aria-label')).toBe('Mine');
    expect(t.hasAttribute('aria-labelledby')).toBe(false);
  });
});

describe('the shared dialog', () => {
  it('is named by its heading and a backdrop click closes it only while nothing has been typed', () => {
    const dlg = openDialog(
      html`<h2>Revise</h2>
        <input id="x" />`,
      { label: 'ignored' },
    );
    expect(document.getElementById(dlg.getAttribute('aria-labelledby')).textContent).toBe('Revise');
    expect(dlg.hasAttribute('aria-label')).toBe(false);
    dlg.querySelector('#x').dispatchEvent(new Event('input', { bubbles: true }));
    dlg.click(); // a tap on the backdrop after typing
    expect(document.body.contains(dlg)).toBe(true);
    dlg.querySelector('#x').remove();
    const plain = openDialog(html`<p>No heading</p>`, { label: 'Details' });
    expect(plain.getAttribute('aria-label')).toBe('Details');
  });
});
