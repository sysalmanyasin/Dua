// Android app only. The app's WebView cannot save a downloaded file, open a blob in a new tab, or always open an outside link, so every
// "Download PDF", "Open to print", CSV/XLSX export and external link would do nothing there. This hands those jobs to the DuaFiles plugin
// (android-app/overlay/.../DuaFilesPlugin.java) without changing any module: it watches the two ways the modules already do it,
//   1. an <a download href="blob:..."> that is clicked (saveBlob in closing, inventory/download.js, ...),
//   2. window.open(blobUrl) (Open to print),
// plus outside links that open in a new tab. In a normal browser, or an older APK without the plugin, it does nothing at all.
import { toast } from './toast.js';

const EXT = {
  'application/pdf': 'pdf',
  'text/csv': 'csv',
  'text/plain': 'txt',
  'text/html': 'html',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};

const plugin = () => (globalThis.Capacitor?.isNativePlatform?.() ? (globalThis.Capacitor?.Plugins?.DuaFiles ?? null) : null);

const blobs = new Map(); // blob: address -> the Blob behind it, kept until the address is revoked
const fileName = (blob) => `dua-document.${EXT[String(blob.type).split(';')[0]] ?? 'bin'}`;

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('could not read the file'));
    reader.readAsDataURL(blob);
  });
}

async function hand(method, blob, name) {
  try {
    await plugin()[method]({ name, mime: String(blob.type || 'application/octet-stream').split(';')[0], data: await toBase64(blob) });
  } catch (e) {
    toast(`The file could not be ${method === 'saveFile' ? 'saved' : 'opened'} (${e?.message ?? e}).`, 'error');
  }
}

async function link(url) {
  try {
    await plugin().openUrl({ url });
  } catch (e) {
    toast(`The link could not be opened (${e?.message ?? e}).`, 'error');
  }
}

const outside = (href) => {
  try {
    const u = new URL(href, location.href);
    return /^(https?:|mailto:|tel:)/i.test(u.protocol) && (u.protocol !== location.protocol || u.host !== location.host);
  } catch {
    return false;
  }
};

let installed = false;
export function installNativeFiles() {
  if (installed || !plugin()?.saveFile) return;
  installed = true;

  // remember which Blob is behind each blob: address, so no fetch (and no content-security-policy rule) is needed to read it back
  const make = URL.createObjectURL.bind(URL);
  const drop = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (obj) => {
    const url = make(obj);
    if (obj instanceof Blob) blobs.set(url, obj);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    blobs.delete(url);
    drop(url);
  };

  // a clicked link: a download of a built file, or an outside address in a new tab (runs before the revoke that follows the click)
  document.addEventListener(
    'click',
    (e) => {
      const a = e.target?.closest?.('a[href]');
      if (!a) return;
      const blob = blobs.get(a.href);
      if (blob) {
        e.preventDefault();
        const download = a.hasAttribute('download');
        hand(download ? 'saveFile' : 'openFile', blob, a.getAttribute('download') || fileName(blob));
      } else if (a.target === '_blank' && outside(a.href)) {
        e.preventDefault();
        link(a.href);
      }
    },
    true,
  );

  // "Open to print": window.open(blobUrl) shows nothing in the app, so the file goes to the phone's viewer instead
  const open = window.open.bind(window);
  const stand = { closed: false, close() {}, focus() {} }; // what the caller gets back, so it does not report a blocked pop-up
  window.open = (url, ...rest) => {
    const u = String(url ?? '');
    const blob = blobs.get(u);
    if (blob) {
      blobs.delete(u);
      hand('openFile', blob, fileName(blob));
      return stand;
    }
    if (outside(u)) {
      link(u);
      return stand;
    }
    return open(url, ...rest);
  };
}
