// ============================================================
// What one product line of an order costs, in the store and in B2B.
//
// An extra (a potli bag, say) is charged for EVERY piece: 3 sets with a bag are
// 3 bags (user's decision, 2026-12-14). Before that it was charged once per
// line, whatever the quantity. Lines priced the new way carry
// `extras_per_piece: true`; a line without it keeps the amount it was agreed
// at, so opening an old order never changes its price.
// The database counts the same way: order_extras_qty (r46_01_extras_per_piece.sql).
// ============================================================

const num = (v) => Number(v) || 0;
const qtyOf = (line) => Math.max(1, num(line?.quantity) || 1);
const sumPrices = (list) => (Array.isArray(list) ? list : []).reduce((s, x) => s + num(x?.price), 0);

/** How many times this line's extras are charged. */
export const extrasQty = (line) => (line?.extras_per_piece === true ? qtyOf(line) : 1);
export const extrasTotalOf = (line) => sumPrices(line?.extras) * extrasQty(line);
/** The whole line, GST included, before the order's discounts. Customisations are already in `price`. */
export const lineTotalOf = (line) => num(line?.price) * qtyOf(line) + extrasTotalOf(line);

const extrasShape = (list) => JSON.stringify((Array.isArray(list) ? list : []).map((x) => [x?.name, num(x?.price)]));

/** A line after new extras or a new quantity: a new agreement, so extras count per piece. */
export const withExtrasRule = (next, line) =>
  (extrasShape(next.extras) !== extrasShape(line.extras) || qtyOf(next) !== qtyOf(line) ? { ...next, extras_per_piece: true } : next);

/**
 * The extras of a line on a PLACED order after an edit. A line that had extras
 * keeps the way they were charged; the first extras on a line count per piece.
 */
export const placedLineExtras = (line, extras) =>
  ({ extras, ...(!line?.extras?.length && extras?.length ? { extras_per_piece: true } : {}) });

/**
 * A B2B line after a change in the cart.
 * - Extras follow withExtrasRule.
 * - `price` holds the customisations and, for kids, the size's discount, so it
 *   follows them. Lines of catalogue designs are repriced by their own rules.
 */
export function patchB2bLine(line, patch, { kidsPctFor = () => 0, isStock = false, isDesign = false } = {}) {
  const next = withExtrasRule({ ...line, ...patch }, line);
  if (isDesign) return next;
  if (isStock) return { ...next, price: 0 };
  const oldAdds = sumPrices(line.additionals);
  const newAdds = sumPrices(next.additionals);
  const oldPct = line.isKids ? num(kidsPctFor(line.size)) : 0;
  const newPct = next.isKids ? num(kidsPctFor(next.size)) : 0;
  if (oldAdds !== newAdds || oldPct !== newPct) {
    const garment = ((num(line.price) - oldAdds) / (1 - oldPct / 100)) * (1 - newPct / 100);
    next.price = Math.max(0, Math.round(garment + newAdds));
  }
  return next;
}
