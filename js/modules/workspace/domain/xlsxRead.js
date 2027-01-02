// Reading .xlsx files (feature 5, part 2; decision D-79). Pure: no DOM, no network, no DOMParser. The rules are in
// docs/modules/workspace.design.md, "Excel files". Values and dates only: formulas become the result stored with them,
// formatting, merged cells, comments, pictures and charts are not read.
import { readZip } from './zip.js';
import { dateSerial } from './csv.js';
import { LIMITS } from './spreadsheet.js';

const fmt = (n) => n.toLocaleString('en-US');
const dec = new TextDecoder('utf-8');
const EMPTY = Object.freeze({ value: null, kind: 'empty' });
const DAYS_1904 = 1462;

// ───────── small XML helpers (a scanner for the few elements we need; no entities are ever fetched) ─────────
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function unxml(s) {
  return s
    .replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (m, e) => {
      if (e[0] !== '#') return ENTITIES[e];
      const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
    })
    .replace(/_x([0-9a-fA-F]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
}

const attrs = (text) => {
  const out = {};
  for (const m of text.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] = unxml(m[2] ?? m[3] ?? '');
  return out;
};

// The text of one <si> or <is>: every <t>, but not the phonetic guide (<rPh>).
function textOf(xml) {
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let s = '';
  for (const m of clean.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) s += unxml(m[1] ?? '');
  return s;
}

function sharedStrings(xml) {
  const out = [];
  for (const m of xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) out.push(textOf(m[1] ?? ''));
  return out;
}

// ───────── dates ─────────
// Built-in number format ids that show a date (14 to 17, 22: mm-dd-yy, d-mmm-yy, d-mmm, mmm-yy, m/d/yy h:mm; 27 to 36 and 50 to 58: the
// regional ones). 18 to 21 and 45 to 47 show only a time.
const BUILTIN_DATE_IDS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
// A number format is a DATE format when it has a day or a year code. Time-only formats (h:mm) are not.
export function isDateFormat(id, code) {
  if (BUILTIN_DATE_IDS.has(id)) return true;
  if (id < 164) return false; // another built-in format: a number, a percent, a time
  if (typeof code !== 'string') return false;
  const stripped = code
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\./g, '')
    .replace(/_./g, '')
    .replace(/\*./g, '');
  return /[dy]/i.test(stripped);
}

function styleFlags(xml) {
  const custom = new Map();
  for (const m of xml.matchAll(/<numFmt\b([^>]*?)\/?>/g)) {
    const a = attrs(m[1]);
    if (a.numFmtId !== undefined) custom.set(Number(a.numFmtId), a.formatCode);
  }
  const block = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  const flags = [];
  if (block) {
    for (const m of block[1].matchAll(/<xf\b([^>]*?)\/?>/g)) {
      const id = Number(attrs(m[1]).numFmtId ?? 0);
      flags.push(isDateFormat(id, custom.get(id)));
    }
  }
  return flags;
}

// "B3" -> { col: 1, row: 2 } (zero based), or null
export function parseRef(ref) {
  const m = /^([A-Z]{1,3})([0-9]{1,7})$/.exec(ref ?? '');
  if (!m) return null;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { col: col - 1, row: Number(m[2]) - 1 };
}

// ───────── one worksheet ─────────
// -> { ok: true, rows: field[][], cols, formulas, noResult } | { ok: false, error }. field = { value, kind } as in domain/csv.js.
export function readWorksheet(xml, { strings, dateXf, date1904, name, maxRows = LIMITS.rows }) {
  const cells = [];
  let maxRow = -1;
  let maxCol = -1;
  let formulas = 0;
  let noResult = 0;
  let seq = 0; // the position to use when a cell has no r="..."
  let rowSeq = -1;
  for (const m of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowAttrs = attrs(m[1]);
    rowSeq = rowAttrs.r ? Number(rowAttrs.r) - 1 : rowSeq + 1;
    seq = 0;
    if (!m[2]) continue;
    for (const c of m[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = attrs(c[1]);
      const at = a.r ? parseRef(a.r) : { col: seq, row: rowSeq };
      if (!at) return { ok: false, error: `The worksheet "${name}" has a cell reference that cannot be read.` };
      seq = at.col + 1;
      const inner = c[2] ?? '';
      const hasFormula = /<f\b/.test(inner);
      if (hasFormula) formulas += 1;
      const field = readCell(a, inner, { strings, dateXf, date1904 });
      if (field === null) {
        if (hasFormula) noResult += 1;
        continue;
      }
      if (field.error) return { ok: false, error: `The worksheet "${name}" ${field.error}` };
      if (at.row >= maxRows)
        return {
          ok: false,
          error: `The worksheet "${name}" has data in row ${fmt(at.row + 1)}. A sheet can hold at most ${fmt(maxRows)} rows, so nothing was imported.`,
        };
      if (at.col >= LIMITS.cols)
        return {
          ok: false,
          error: `The worksheet "${name}" has data in column ${fmt(at.col + 1)}. A sheet can hold at most ${fmt(LIMITS.cols)} columns, so nothing was imported.`,
        };
      if (field.kind === 'text' && [...field.value].length > LIMITS.textLength)
        return {
          ok: false,
          error: `The cell in row ${fmt(at.row + 1)}, column ${at.col + 1} of "${name}" has more than ${fmt(LIMITS.textLength)} characters, so nothing was imported.`,
        };
      cells.push([at.row, at.col, field]);
      if (at.row > maxRow) maxRow = at.row;
      if (at.col > maxCol) maxCol = at.col;
    }
  }
  if (maxRow < 0) return { ok: true, rows: [], cols: 0, formulas, noResult };
  const rows = Array.from({ length: maxRow + 1 }, () => new Array(maxCol + 1).fill(EMPTY));
  for (const [r, c, f] of cells) rows[r][c] = f;
  return { ok: true, rows, cols: maxCol + 1, formulas, noResult };
}

// One cell -> a field, or null (nothing worth keeping), or { error }.
function readCell(a, inner, { strings, dateXf, date1904 }) {
  const type = a.t ?? 'n';
  const v = /<v\b[^>]*?>([\s\S]*?)<\/v>/.exec(inner);
  const raw = v ? v[1] : null;
  const text = (s) => (s === '' ? null : { value: s, kind: 'text' });
  if (type === 'inlineStr') {
    const is = /<is\b[^>]*?>([\s\S]*?)<\/is>/.exec(inner);
    return is ? text(textOf(is[1])) : null;
  }
  if (raw === null) return null;
  if (type === 's') {
    const i = Number(raw);
    return Number.isInteger(i) && i >= 0 && i < strings.length ? text(strings[i]) : { error: 'refers to a text that is not in the file.' };
  }
  if (type === 'str') return text(unxml(raw));
  if (type === 'b') return { value: raw.trim() === '1' ? 'TRUE' : 'FALSE', kind: 'text' };
  if (type === 'e') return text(unxml(raw));
  if (type === 'd') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
    const serial = m ? dateSerial(Number(m[1]), Number(m[2]), Number(m[3])) : null;
    return serial === null ? text(unxml(raw)) : { value: serial, kind: 'date' };
  }
  const n = Number(raw.trim());
  if (raw.trim() === '' || !Number.isFinite(n)) return null;
  if (dateXf[Number(a.s ?? 0)] === true) return { value: date1904 ? n + DAYS_1904 : n, kind: 'date' };
  return { value: n === 0 ? 0 : n, kind: 'number' };
}

// ───────── the whole workbook ─────────
const relsOf = (xml) => {
  const out = new Map();
  for (const m of xml.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const a = attrs(m[1]);
    if (a.Id) out.set(a.Id, a);
  }
  return out;
};
const resolve = (base, target) => {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg !== '') parts.push(seg);
  }
  return parts.join('/');
};

// -> { ok: true, sheets: [{ name, hidden, rows, cols, formulas, noResult }], first } | { ok: false, error }.
// `first` is the index of the sheet to offer first (the first one that is not hidden and has data).
// `maxRows` is for readers that do not put the rows into a sheet.
export async function readXlsx(input, { maxRows } = {}) {
  const zip = readZip(input);
  if (!zip.ok) return zip;
  const { entries } = zip;
  const text = async (name) => {
    const e = entries.get(name);
    return e ? dec.decode(await e.read()) : null;
  };
  try {
    const rootRels = await text('_rels/.rels');
    if (rootRels === null) return { ok: false, error: 'That file is not a valid Excel file (no package relations).' };
    const root = [...relsOf(rootRels).values()].find((r) => /\/officeDocument$/.test(r.Type ?? ''));
    if (!root) return { ok: false, error: 'That file is not an Excel workbook.' };
    const wbPath = resolve('_', root.Target); // targets in the package relations are relative to the package root
    const wbXml = await text(wbPath);
    if (wbXml === null) return { ok: false, error: 'That file is not a valid Excel file (the workbook part is missing).' };
    const relsPath = `${wbPath.replace(/[^/]*$/, '')}_rels/${wbPath.split('/').pop()}.rels`;
    const wbRels = relsOf((await text(relsPath)) ?? '');
    const relOfType = (suffix) => [...wbRels.values()].find((r) => new RegExp(`/${suffix}$`).test(r.Type ?? ''));

    const strRel = relOfType('sharedStrings');
    const strXml = strRel ? await text(resolve(wbPath, strRel.Target)) : null;
    const strings = strXml ? sharedStrings(strXml) : [];
    const styleRel = relOfType('styles');
    const styleXml = styleRel ? await text(resolve(wbPath, styleRel.Target)) : null;
    const dateXf = styleXml ? styleFlags(styleXml) : [];
    const date1904 = /<workbookPr\b[^>]*\bdate1904\s*=\s*"(?:1|true)"/i.test(wbXml);

    const sheets = [];
    for (const m of wbXml.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
      const a = attrs(m[1]);
      const rel = wbRels.get(a['r:id']);
      if (!rel || !/\/worksheet$/.test(rel.Type ?? '')) continue; // chart sheets and the like
      const xml = await text(resolve(wbPath, rel.Target));
      if (xml === null) return { ok: false, error: `That file is not valid: the worksheet "${a.name}" is missing.` };
      const out = readWorksheet(xml, { strings, dateXf, date1904, name: a.name ?? 'Sheet', maxRows });
      if (!out.ok) return out;
      sheets.push({ name: a.name ?? 'Sheet', hidden: a.state === 'hidden' || a.state === 'veryHidden', ...out });
    }
    if (sheets.length === 0) return { ok: false, error: 'That Excel file has no worksheets.' };
    let first = sheets.findIndex((s) => !s.hidden && s.rows.length > 0);
    if (first < 0) first = sheets.findIndex((s) => s.rows.length > 0);
    return { ok: true, sheets, first: first < 0 ? 0 : first };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error && e.message ? `That Excel file could not be read: ${e.message}` : 'That Excel file could not be read.',
    };
  }
}
