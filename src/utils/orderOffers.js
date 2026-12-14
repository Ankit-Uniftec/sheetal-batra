// ============================================================
// Flat collector codes (₹ off above a minimum spend) and what this order
// qualifies for. The minimum is checked against the products only: extras and
// the dupatta / potli part of a price never count (same base as the % codes).
// To add a code: append here. To stop one: delete its line.
// ============================================================
export const SHOPMORE_CODES = {
  SHOPMORE28K: { amount: 2200, minSpend: 28000 },
  // Client 2026-11-19: ₹3,200 off the total on ₹35,000 or more.
  SHOPMORE35K: { amount: 3200, minSpend: 35000 },
  SHOPMORE45K: { amount: 4200, minSpend: 45000 },
  // Client 2026-11-14: stackable like the other SHOPMORE codes (with one % / birthday code).
  SHOPMORE120K: { amount: 10000, minSpend: 120000 },
  SHOPMORE175K: { amount: 12000, minSpend: 175000 },
  // ₹1,000 off the order total, no minimum spend.
  SBFIRST: { amount: 1000, minSpend: 0 },
};

const spendCodes = Object.entries(SHOPMORE_CODES)
  .filter(([, c]) => c.minSpend > 0)
  .map(([code, c]) => ({ code, ...c }))
  .sort((a, b) => a.minSpend - b.minSpend);

/** The part of the order that takes no discount: extras, and the exempt part of a design's price. */
export const discountExempt = (items) => (items || []).reduce((total, item) => {
  const extras = (item.extras || []).reduce((s, x) => s + (Number(x.price) || 0), 0);
  const exempt = Math.min(Math.max(0, Number(item.discount_exempt) || 0), Number(item.price) || 0) * (Number(item.quantity) || 1);
  return total + extras + exempt;
}, 0);

/**
 * @param {number} base order value the codes are checked against
 * @returns {{ best: object|null, next: object|null }} the best code it already
 *   qualifies for, and the next one with `short` = the amount still missing
 */
export function spendOffers(base) {
  const value = Number(base) || 0;
  if (value <= 0) return { best: null, next: null };
  const best = [...spendCodes].reverse().find((c) => value >= c.minSpend) || null;
  const up = spendCodes.find((c) => value < c.minSpend);
  return { best, next: up ? { ...up, short: Math.ceil(up.minSpend - value) } : null };
}
