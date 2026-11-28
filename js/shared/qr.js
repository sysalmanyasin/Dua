// The QR code maker (vendor/qrcode-generator-1.4.4.js, MIT) is loaded only when the owner makes an iPhone setup code.
// It only works out which squares are dark; the picture is drawn by qrSvg() in the Manager domain.
let loading = null;

export function loadQrcode() {
  if (globalThis.qrcode) return Promise.resolve(globalThis.qrcode);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/qrcode-generator-1.4.4.js';
    s.onload = () => resolve(globalThis.qrcode);
    s.onerror = () => {
      loading = null;
      reject(new Error('The QR code library could not be loaded.'));
    };
    document.head.append(s);
  });
  return loading;
}

// { count, isDark(row, col) } for a text. Error correction M; the size is chosen to fit the text.
export async function qrMatrix(text) {
  const qrcode = await loadQrcode();
  const qr = qrcode(0, 'M');
  qr.addData(String(text));
  qr.make();
  return { count: qr.getModuleCount(), isDark: (r, c) => qr.isDark(r, c) };
}
