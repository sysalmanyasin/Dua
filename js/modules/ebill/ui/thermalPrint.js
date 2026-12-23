// Straight-to-the-till printing for the Dua for Windows app. The receipt is drawn as a black-and-white picture here in the page and handed
// to the app (two native commands, see windows-app/src-tauri/capabilities/receipt.json), which sends it to the receipt printer the owner
// ticked in the tray menu. In an ordinary browser, on Android, or with no printer ticked, nothing here is used and the normal print box opens.
import { render } from '../../../shared/html.js';

// Epson TM-T88V: 180 dots per inch, 512 dots across 80 mm paper and 360 across 58 mm. The CSS pixel is 1/96 inch.
const DOTS_PER_INCH = 180;
const DOTS = { 80: 512, 58: 360 };
const SCALE = DOTS_PER_INCH / 96;

/** The Windows app's native bridge, or null in any other browser. */
function bridge() {
  const invoke = globalThis.__TAURI_INTERNALS__?.invoke;
  return typeof invoke === 'function' ? invoke : null;
}

/** True only inside the Windows app with a receipt printer ticked in the tray. Never throws. */
export async function thermalReady() {
  const invoke = bridge();
  if (!invoke) return false;
  try {
    return (await invoke('receipt_printer_ready')) === true;
  } catch {
    return false;
  }
}

/** Turn RGBA pixels into 1 bit per dot, rows packed left to right, most significant bit first, 1 = black. Width must be a multiple of 8. */
export function packBits(rgba, width, height, threshold = 160) {
  const rowBytes = width / 8;
  const out = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = rgba[i + 3] / 255;
      // blend over white, then take the brightness
      const lum =
        0.299 * (rgba[i] * a + 255 * (1 - a)) + 0.587 * (rgba[i + 1] * a + 255 * (1 - a)) + 0.114 * (rgba[i + 2] * a + 255 * (1 - a));
      if (lum < threshold) out[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return out;
}

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The page's own receipt rules, copied so the picture looks exactly like the print preview. */
function receiptCss() {
  let css = '';
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules)
        if (rule.cssText.includes('.eb-rc') && !rule.cssText.startsWith('@media print')) css += rule.cssText + '\n';
    } catch {
      /* a sheet from another site cannot be read; the receipt rules are ours */
    }
  }
  return css;
}

/** Draw one receipt model into { width, height, data } (dots, dots, base64 of the 1-bit picture). `draw` is receiptHtml from receiptPrint.js. */
export async function rasteriseReceipt(model, draw) {
  const dots = DOTS[model.width] ?? DOTS[80];
  const cssWidth = dots / SCALE;
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${cssWidth}px;background:#fff;`;
  render(host, draw(model));
  document.body.append(host);
  try {
    const node = host.firstElementChild;
    node.style.width = '100%';
    node.style.padding = '0';
    if (document.fonts?.ready) await document.fonts.ready;
    await Promise.all([...node.querySelectorAll('img')].map((img) => (img.complete ? null : img.decode().catch(() => null))));
    const cssHeight = Math.ceil(node.getBoundingClientRect().height);
    const height = Math.max(8, Math.ceil(cssHeight * SCALE));
    const xhtml = new XMLSerializer().serializeToString(node);
    // Classes in the picture's own style block, not inline attributes (the page's content-security rules forbid those in markup).
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${dots}" height="${height}"><foreignObject width="${dots}" height="${height}">` +
      `<div xmlns="http://www.w3.org/1999/xhtml" class="dua-slip"><style>.dua-slip{width:${cssWidth}px;transform:scale(${SCALE});` +
      `transform-origin:0 0;background:#fff}${receiptCss().replace(/</g, '&lt;')}</style>${xhtml}</div></foreignObject></svg>`;
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = dots;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, dots, height);
    ctx.drawImage(img, 0, 0);
    const bits = packBits(ctx.getImageData(0, 0, dots, height).data, dots, height);
    return { width: dots, height, data: toBase64(bits) };
  } finally {
    host.remove();
  }
}

/** Print each model, one slip each, through the app. Throws if the app refuses, so the caller can fall back to the print box. */
export async function printThermal(models, draw) {
  const invoke = bridge();
  if (!invoke) throw new Error('not the Windows app');
  for (const model of models) {
    const picture = await rasteriseReceipt(model, draw);
    await invoke('print_receipt', { ...picture, drawer: false });
  }
}
