// Reads AGICO e-mail and PDF text with exact label rules. Nothing is guessed: a value that is not found stays null.
// Money is integer paisa (D-13).

const CLAIM_NO = /\b\d{6}HI\d{6}\b/g;
const CNIC = /^\d{5}-?\d{7}-?\d$/;

const flat = (text) =>
  String(text ?? '')
    .replace(/\u00ad/g, '-')
    .replace(/[*|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const paisa = (s) => (s ? Math.round(Number(s.replace(/,/g, '')) * 100) : null);
// A form's empty line ("______") is not a value.
const pick = (text, re) => {
  const value = text.match(re)?.[1]?.trim();
  return value && /[a-z\d]/i.test(value) ? value : null;
};

// The claim number must be the only one in the text; two different numbers need a person.
export function claimNumber(text) {
  const all = [...new Set(String(text ?? '').match(CLAIM_NO) ?? [])];
  return all.length === 1 ? all[0] : null;
}

// Reads a CNIC only after its own label, so an employee CNIC can never land in the patient field.
export function labelledCnic(text, who) {
  const value = pick(flat(text), new RegExp(`${who} CNIC\\s*:?\\s*([\\d-]{13,15})(?![\\d-])`, 'i'));
  return value && CNIC.test(value) ? value.replace(/^(\d{5})-?(\d{7})-?(\d)$/, '$1-$2-$3') : null;
}

export function parseBody({ subject = '', body = '' }) {
  const s = flat(subject);
  const b = flat(body);
  const claimNo = claimNumber(`${s} ${b}`);
  const money = '([\\d,]+(?:\\.\\d{1,2})?)';

  if (/^(re|fw|fwd)\s*:/i.test(s)) return { kind: 'reply', claimNo };

  const enhanced = b.match(
    new RegExp(`enhancement of PKR ${money}.*?previous approval was for PKR ${money}.*?total approved amount to PKR ${money}`, 'i'),
  );
  const slab = pick(b, new RegExp(`OPD based treatment with slab PKR ${money}`, 'i'));
  const folio = pick(s, /^E-Health Card Facilitation - .+ - (\d{6})$/i);
  const patient = pick(b, /valid for the Patient (.+?) Approval will cover/i);

  if (enhanced) {
    return {
      kind: 'enhancement',
      claimNo,
      folio,
      patient,
      added: paisa(enhanced[1]),
      previous: paisa(enhanced[2]),
      total: paisa(enhanced[3]),
    };
  }
  if (slab) return { kind: 'approval', claimNo, folio, patient, total: paisa(slab) };
  if (/\bGOP of\b/i.test(s)) return { kind: 'gop', claimNo, patient: pick(s, /GOP of (.+?) - MR No/i) };
  return { kind: 'unknown', claimNo };
}

// Text of the Guarantee of Payment letter or the verification form.
export function parseDocument(text) {
  const t = flat(text);
  const amount = pick(t, /Amount Approved \(PKR\.?\)\s*([\d,]+(?:\.\d{1,2})?)/i);
  const doc = {
    claimNo: claimNumber(t),
    folio: pick(t, /Folio No\s*\.?\s*:?\s*(\d{6})/i),
    employee: pick(t, /Employee Name\s*:?\s*(.+?) (?:Employee CNIC|Folio No)/i),
    patient: pick(t, /Patient Name\s*:?\s*(.+?) (?:Relation|Patient Age)/i),
    employeeCnic: labelledCnic(text, 'Employee'),
    patientCnic: labelledCnic(text, 'Patient'),
    total: paisa(amount),
  };
  if (!/Request Status\s*:?\s*ENHANCEMENT/i.test(t)) return doc;

  // On an enhancement letter "Amount Approved" is only the increase; the claim is worth the letter's Total.
  const total = paisa(pick(t, /Initial Approval\s*[\d,.]+.*?\bTotal\s+([\d,]+(?:\.\d{1,2})?)/i));
  const added = doc.total;
  return { ...doc, enhancement: true, total, added, previous: total === null || added === null ? null : total - added };
}
