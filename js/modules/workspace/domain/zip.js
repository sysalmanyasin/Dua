// A strict, small zip reader for .xlsx files (feature 5, part 2; decision D-79). No DOM, no network.
// It reads the central directory, and unpacks one entry at a time with hard limits, so a hostile file is refused before it can use
// up the phone's memory. Not supported, and refused with a sentence: zip64, encryption, any method but "stored" and "deflate".
import { crc32 } from '../../../shared/xlsx.js';

export const MAX_ENTRIES = 2000;
export const MAX_PART_BYTES = 60 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 100 * 1024 * 1024;

const dec = new TextDecoder('utf-8');
const fmt = (n) => n.toLocaleString('en-US');

// -> { ok: true, entries: Map<name, { size, read: () => Promise<Uint8Array> }> } | { ok: false, error }
export function readZip(input, { maxPart = MAX_PART_BYTES, maxTotal = MAX_TOTAL_BYTES } = {}) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const bad = (why) => ({ ok: false, error: `That file is not a valid Excel file (${why}).` });
  if (b.length < 22) return bad('too short');
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return bad('no zip directory');
  const total = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff)
    return { ok: false, error: 'That Excel file uses zip64, which is not supported.' };
  if (total > MAX_ENTRIES)
    return { ok: false, error: `That file holds ${fmt(total)} parts, which is more than the ${fmt(MAX_ENTRIES)} allowed.` };
  if (cdOffset + cdSize > eocd) return bad('broken directory');

  const entries = new Map();
  let at = cdOffset;
  let sum = 0;
  for (let n = 0; n < total; n += 1) {
    if (at + 46 > b.length || view.getUint32(at, true) !== 0x02014b50) return bad('broken directory');
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const compSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const localAt = view.getUint32(at + 42, true);
    if (at + 46 + nameLen + extraLen + commentLen > b.length) return bad('broken directory');
    const name = dec.decode(b.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // a folder
    if (entries.has(name)) return bad('a part name appears twice');
    if (flags & 1) return { ok: false, error: 'That Excel file is password protected, which is not supported.' };
    if (size > maxPart)
      return { ok: false, error: `That file is too big when unpacked (one part would be ${fmt(Math.round(size / 1048576))} MB).` };
    sum += size;
    if (sum > maxTotal) return { ok: false, error: `That file is too big when unpacked (${fmt(Math.round(sum / 1048576))} MB or more).` };
    entries.set(name, {
      size,
      read: () => unpack({ b, view, name, method, crc, compSize, size, localAt, limit: size }),
    });
  }
  return { ok: true, entries };
}

async function unpack({ b, view, name, method, crc, compSize, size, localAt, limit }) {
  if (localAt + 30 > b.length || view.getUint32(localAt, true) !== 0x04034b50) throw new Error(`${name}: broken`);
  const start = localAt + 30 + view.getUint16(localAt + 26, true) + view.getUint16(localAt + 28, true);
  if (start + compSize > b.length) throw new Error(`${name}: runs past the end of the file`);
  const packed = b.subarray(start, start + compSize);
  let out;
  if (method === 0) {
    if (compSize !== size) throw new Error(`${name}: sizes disagree`);
    out = packed;
  } else if (method === 8) {
    if (typeof DecompressionStream !== 'function') throw new Error('This browser cannot unpack Excel files (it needs a newer version).');
    const stream = new DecompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    writer.write(packed).catch(() => {});
    writer.close().catch(() => {});
    const reader = stream.readable.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (got > limit) {
        await reader.cancel().catch(() => {});
        throw new Error(`${name}: unpacks to more than it says`); // the real size is bigger than the directory claims
      }
      chunks.push(value);
    }
    out = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) {
      out.set(c, o);
      o += c.length;
    }
  } else {
    throw new Error(`${name}: uses a compression method that is not supported`);
  }
  if (out.length !== size) throw new Error(`${name}: wrong size`);
  if (crc32(out) !== crc) throw new Error(`${name}: checksum does not match`);
  return out;
}
