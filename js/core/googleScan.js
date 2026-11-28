// Google's barcode scanner inside the Dua Android app (the ML Kit code scanner, through the app's BarcodeScanner plugin).
// It opens Google's own full-screen scanner, which focuses, zooms and reads by itself, and needs no camera permission from Dua.
// Only the app has it: in an ordinary browser, or in an older APK without the plugin, every function here says "not available" and the
// audit scanner keeps using the web camera. Nothing here touches Supabase or the page.

export const GOOGLE_SCAN_FORMATS = ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'CODE_128', 'CODE_39', 'ITF', 'QR_CODE'];

const plugin = (g) => (g.Capacitor?.isNativePlatform?.() ? (g.Capacitor?.Plugins?.BarcodeScanner ?? null) : null);
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), ms))]);
let moduleAsked = false; // ask Google Play services for the scanner module once per run, not on every scan

/**
 * True when Google's scanner can be opened right now. When the phone does not have Google's scanner module yet, this asks Google Play
 * services to download it in the background and answers false, so the web camera is used until it arrives. Never throws.
 */
export async function googleScannerReady(g = globalThis) {
  const scanner = plugin(g);
  if (!scanner?.scan || !scanner.isGoogleBarcodeScannerModuleAvailable) return false;
  try {
    const { available } = await withTimeout(scanner.isGoogleBarcodeScannerModuleAvailable(), 3000);
    if (available) return true;
    if (!moduleAsked && scanner.installGoogleBarcodeScannerModule) {
      moduleAsked = true;
      await scanner.installGoogleBarcodeScannerModule().catch(() => {});
    }
  } catch {
    // the check itself failed: the web camera is the safe answer
  }
  return false;
}

/** Tests: forget that the module was asked for. */
export const resetGoogleScanner = () => {
  moduleAsked = false;
};

/**
 * Opens Google's scanner and waits for one code. Resolves { code, format } (format as ML Kit names it, for example EAN_13), or null when the
 * person closed the scanner without reading anything. Rejects when the scanner itself could not run, so the caller can use the web camera.
 */
export async function googleScan(g = globalThis) {
  const scanner = plugin(g);
  if (!scanner?.scan) throw new Error('scanner missing');
  try {
    const { barcodes } = await scanner.scan({ formats: GOOGLE_SCAN_FORMATS, autoZoom: true });
    const first = (barcodes ?? []).find((b) => b?.rawValue || b?.displayValue);
    return first ? { code: String(first.rawValue || first.displayValue), format: first.format ?? null } : null;
  } catch (e) {
    if (/cancel/i.test(String(e?.message ?? e))) return null; // the plugin reports "scan canceled."
    throw e;
  }
}
