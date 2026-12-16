// WhatsApp delivery sits behind a provider interface so a Cloud API provider can replace the manual one without touching
// appointment, check-in or reminder logic. Any future credentials stay server-side (Supabase secrets), never in this folder.

// digits only, country code included. A Pakistani local number (03xx..., 11 digits) gets 92.
export function normalizeWhatsAppNumber(input) {
  let d = String(input ?? '').replace(/[^0-9]/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (/^0\d{10}$/.test(d)) d = `92${d.slice(1)}`;
  return d;
}
export const isValidWhatsAppNumber = (n) => /^[1-9][0-9]{7,14}$/.test(n);

export function buildWaMeUrl(number, message) {
  const n = normalizeWhatsAppNumber(number);
  if (!isValidWhatsAppNumber(n)) throw new Error('Invalid WhatsApp number');
  return `https://wa.me/${n}?text=${encodeURIComponent(String(message ?? ''))}`;
}

export const WHATSAPP_PROVIDER_METHODS = Object.freeze(['id', 'mode', 'prepare', 'deliver']);

// Contract: { id: string, mode: 'manual' | 'automatic',
//   prepare({ number, message }) -> { url? , number, message }   (no side effects)
//   deliver(prepared) -> Promise<{ status: 'opened' | 'queued' | 'sent' }> }
// Whatever the provider is, the caller records "sent" in counselling_history only after the person (manual) or the provider (automatic) confirms.
export function assertWhatsAppProvider(p) {
  for (const m of ['prepare', 'deliver']) if (typeof p?.[m] !== 'function') throw new TypeError(`WhatsApp provider must implement ${m}()`);
  if (typeof p.id !== 'string' || !p.id) throw new TypeError('WhatsApp provider needs an id');
  if (!['manual', 'automatic'].includes(p.mode)) throw new TypeError("WhatsApp provider mode must be 'manual' or 'automatic'");
  return p;
}

// Version 1: open WhatsApp with the number and text filled in; the person presses Send.
export function createManualWaMeProvider({ open = (url) => globalThis.open?.(url, '_blank', 'noopener,noreferrer') } = {}) {
  return assertWhatsAppProvider({
    id: 'wa-me-manual',
    mode: 'manual',
    prepare: ({ number, message }) => ({ number: normalizeWhatsAppNumber(number), message, url: buildWaMeUrl(number, message) }),
    deliver: async (prepared) => {
      open(prepared.url);
      return { status: 'opened' };
    },
  });
}

let current = null;
export const getWhatsAppProvider = () => (current ??= createManualWaMeProvider());
export const setWhatsAppProvider = (p) => {
  current = p ? assertWhatsAppProvider(p) : null;
};
