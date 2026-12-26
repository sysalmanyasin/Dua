import { Pdf } from '../../../shared/pdf.js';
import { paisa, portalStatus, total } from '../domain/claims.js';
import { rupees } from './common.js';

export function saveBlob(filename, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 0);
}

// A4 landscape list. CNICs are left out of the printed page; the Excel file has them.
export function claimsPdf(claims) {
  const pdf = new Pdf({ title: 'AGICO claims' });
  const cols = [10, 32, 70, 88, 150, 230];
  const line = (p, y, cells, font = 'helv') => cells.forEach((text, i) => p.text(String(text), cols[i], y, { font, size: 8 }));
  for (let start = 0; start === 0 || start < claims.length; start += 32) {
    const p = pdf.addPage(297, 210);
    p.text(`AGICO claims: ${claims.length}, ${rupees(total(claims))}`, 10, 12, { size: 11 });
    line(p, 20, ['Date', 'Claim number', 'Folio', 'Employee', 'Patient', 'Amount / status']);
    claims
      .slice(start, start + 32)
      .forEach((c, i) =>
        line(p, 26 + i * 5.5, [
          c.claim_date,
          c.claim_no,
          c.folio ?? '-',
          (c.employee_name ?? '-').slice(0, 34),
          (c.patient_name ?? '-').slice(0, 44),
          `${rupees(paisa(c.amount))} ${portalStatus(c)}`,
        ]),
      );
  }
  return pdf.toBlob();
}
