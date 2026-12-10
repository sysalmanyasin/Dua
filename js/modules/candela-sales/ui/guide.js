// Gateway guide (owner): the step-by-step way back to Dropbox and the way forward again. Print or save as PDF from the button.
import { html, render } from '../../../shared/html.js';
import { hero } from '../../../shared/ui.js';
import { GUIDE } from '../domain/guide.js';

const WHO = { you: 'You', claude: 'Claude', both: 'You and Claude' };

export async function mount(el) {
  const step = (s) =>
    html`<li class="card gg-step">
      <h3>${s.no}. ${s.title} <span class="muted small">(${WHO[s.who]})</span></h3>
      ${s.text ? html`<p>${s.text}</p>` : ''} ${(s.cmd ?? []).map((c) => html`<pre class="gg-cmd"><code>${c}</code></pre>`)}
      ${s.see ? html`<p class="note note-ok"><b>You should see:</b> ${s.see}</p>` : ''}
      ${s.warn ? html`<p class="note note-error" role="alert">${s.warn}</p>` : ''}
    </li>`;

  const body = () =>
    html` <div class="card">
        <h2>What it is made of</h2>
        <table class="table">
          <tbody>
            ${GUIDE.pieces.map(
              ([a, b, c]) =>
                html`<tr>
                  <td><b>${a}</b></td>
                  <td>${b}</td>
                  <td>${c}</td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>
      ${GUIDE.parts.map(
        (p) =>
          html`<section id="gg-${p.id}">
            <h2>${p.title}</h2>
            <p class="muted">${p.intro}</p>
            <ol class="gg-steps">
              ${p.steps.map(step)}
            </ol>
            ${p.note ? html`<p class="note">${p.note}</p>` : ''}
          </section>`,
      )}
      <div class="card">
        <h2>If something goes wrong</h2>
        <table class="table">
          <tbody>
            ${GUIDE.trouble.map(
              ([a, b]) =>
                html`<tr>
                  <td>${a}</td>
                  <td>${b}</td>
                </tr>`,
            )}
          </tbody>
        </table>
        <p class="note note-error">${GUIDE.never}</p>
      </div>`;

  render(
    el,
    html`${hero({ label: 'Candela Sales', title: GUIDE.title, sub: `Updated ${GUIDE.updated}` })}
      <div class="card">
        <p>${GUIDE.intro}</p>
        <p class="note note-error"><b>Golden rule.</b> ${GUIDE.golden}</p>
        <button type="button" class="btn" data-act="print">Print or save as PDF</button>
        <a class="btn btn-ghost" href="#/candela-sales/gateway">Back to Gateway</a>
      </div>
      ${body()}`,
  );

  // Print: the same text on its own sheet (the app around it is hidden by the shared print rules).
  function print() {
    const root = document.createElement('div');
    root.id = 'print-root';
    root.className = 'gg-print';
    render(
      root,
      html`<h1>${GUIDE.title}</h1>
        <p>${GUIDE.intro}</p>
        <p><b>Golden rule.</b> ${GUIDE.golden}</p>
        ${body()}`,
    );
    document.body.append(root);
    document.body.classList.add('printing-report');
    const done = () => {
      document.body.classList.remove('printing-report');
      root.remove();
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    window.print();
  }
  const onClick = (e) => {
    if (e.target.closest('[data-act="print"]')) print();
  };
  el.addEventListener('click', onClick);
  return () => el.removeEventListener('click', onClick);
}
