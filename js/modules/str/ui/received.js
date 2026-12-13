// The "received from warehouse" card at the top of the Transfers page: what arrived yesterday.
// Cost columns appear only for people the database allows to see cost.
import { html, render } from '../../../shared/html.js';
import { addDays, ledgerMoney, shortDate, todayPkt, weekday } from '../../../shared/format.js';
import * as api from '../data/api.js';
import { toHeader, toLine } from '../domain/mapping.js';
import { lineBatches, summarizeReceived } from '../domain/received.js';

async function load(today) {
  const date = addDays(today, -1);
  const received = (await api.receivedHeaders({ from: date, to: date })).map(toHeader);
  const lines = [];
  let costs = new Map();
  for (const ids of lineBatches(received)) {
    const [rows, costRows] = await Promise.all([api.linesFor(ids), costs ? api.lineCosts(ids) : null]);
    lines.push(...rows.map(toLine));
    if (costRows === null) costs = null;
    else for (const c of costRows) costs.set(`${c.str_id}:${c.str_item_id}`, Number(c.cost_price) || 0);
  }
  return { ...summarizeReceived({ date, received, lines, costs }), showCost: costs !== null };
}

function card({ date, sources, total, showCost }) {
  const cells = (v) =>
    html`<td class="num">${v.strs}</td>
      <td class="num">${ledgerMoney(v.retail)}</td>
      ${showCost ? html`<td class="num">${ledgerMoney(v.cost)}</td>` : ''}`;
  return html`<h2>Received from warehouse</h2>
    <p class="muted">Yesterday, ${weekday(date)} ${shortDate(date).slice(0, 6)}. Values in rupees.</p>
    ${
      total.strs
        ? html`<div class="str-scroll">
            <table class="str-table str-recent">
              <thead>
                <tr>
                  <th scope="col">From</th>
                  <th scope="col" class="num">STRs</th>
                  <th scope="col" class="num">Retail</th>
                  ${showCost ? html`<th scope="col" class="num">Cost</th>` : ''}
                </tr>
              </thead>
              <tbody>
                ${sources.map(
                  (s) =>
                    html`<tr>
                      <td>${s.name}</td>
                      ${cells(s)}
                    </tr>`,
                )}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  ${cells(total)}
                </tr>
              </tfoot>
            </table>
          </div>`
        : html`<p>Nothing was received from a warehouse yesterday.</p>`
    }`;
}

/** Fills `box`. A failure here never stops the list below it. */
export async function mountReceived(box, today = todayPkt()) {
  try {
    render(box, card(await load(today)));
  } catch {
    render(box, html`<p class="muted">Could not load the warehouse receipts. Check your connection and try again.</p>`);
  }
}
