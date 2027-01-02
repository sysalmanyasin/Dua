// "Update from portal files" on the overview: choose the downloaded files, see what they say, then save.
import { html } from '../../../shared/html.js';
import { readXlsx } from '../../workspace/domain/xlsxRead.js';
import * as api from '../data/api.js';
import { claimRows, portalRows } from '../domain/portalFile.js';

// One account's file already has about 29,000 rows.
const MAX_ROWS = 200000;

export async function readPortalFiles(chosen, claims, state) {
  state.upload = null;
  if (!chosen?.length) throw new Error('Choose the downloaded files first.');
  const files = [];
  for (const file of chosen) {
    const book = await readXlsx(new Uint8Array(await file.arrayBuffer()), { maxRows: MAX_ROWS });
    if (!book.ok) throw new Error(`${file.name}: ${book.error}`);
    files.push(claimRows(book.sheets[book.first].rows));
  }
  state.upload = portalRows(files, claims);
}

export async function savePortal(state) {
  const result = await api.savePortalRows(state.upload.rows);
  state.upload = null;
  return result;
}

const preview = ({ rows, counts, notInFiles, notInSystem }) =>
  html`<p>
      ${rows.length} of your claims are in the files.${counts.map(([status, count]) => html`<br /><small>${status}: ${count}</small>`)}
    </p>
    <p class="muted">
      ${notInFiles} of your claims are not in the files and stay as they are. ${notInSystem} claims in the files are not in your list.
    </p>
    ${rows.length ? html`<button class="btn btn-primary" type="button" data-act="portalSave">Save</button>` : ''}`;

export const portalUpload = (state) =>
  html`<details class="ag-fold" ${state.upload ? 'open' : ''}>
    <summary>Update from portal files</summary>
    <label class="field"
      >Claim files from the AGICO portal (one or both accounts)<input id="ag-files" type="file" accept=".xlsx" multiple
    /></label>
    <button class="btn" type="button" data-act="portalRead">Read files</button>
    ${state.upload ? preview(state.upload) : ''}
  </details>`;
