// Highlighted items on the Audit Overview: what is over (Plus) and what is short (Less), the largest amount first in each. Pure.
const byAmount = (a, b) =>
  Math.abs(Number(b.variance_value)) - Math.abs(Number(a.variance_value)) || String(a.name).localeCompare(String(b.name));

export function splitHighlights(rows) {
  const list = rows ?? [];
  return {
    plus: list.filter((r) => Number(r.variance) > 0).sort(byAmount),
    less: list.filter((r) => Number(r.variance) < 0).sort(byAmount),
  };
}
