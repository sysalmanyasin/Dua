import { isValidWhatsAppNumber, normalizeWhatsAppNumber } from './whatsapp.js';

export function validateCompany({ name, representative_name, whatsapp_number } = {}) {
  const errors = [];
  if (!String(name ?? '').trim()) errors.push('Enter the company name.');
  if (!String(representative_name ?? '').trim()) errors.push('Enter the representative name.');
  const number = normalizeWhatsAppNumber(whatsapp_number);
  if (!isValidWhatsAppNumber(number)) errors.push('Enter a WhatsApp number with the country code, for example 923001234567.');
  return { ok: errors.length === 0, errors, number };
}
