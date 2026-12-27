import { lineTotalOf } from "./orderLine";

// ============================================================
// Collector codes on chosen products (owner, 17 Dec 2026).
//
// Staff tick which products of the order each code is for. All products are
// ticked unless staff untick one, so an order with nothing unticked comes out
// exactly as before (the whole order).
//
// `skip` = { CODE: [line indexes NOT ticked] }. Indexes, because the products
// of an order do not change once its codes are being applied; a line that is
// no longer there is simply ignored.
//
// Each line then carries what its codes took off:
//   code_discount  ₹ off this line from the collector codes (2 decimals)
//   codes          the codes applied to this line
// Returns, exchanges and the per-product reports read these instead of sharing
// the order's discount out by price (itemNetAmount.js, exchange_item_gross).
// ============================================================

const num = (v) => Number(v) || 0;
const qtyOf = (line) => Math.max(1, num(line?.quantity) || 1);
const r2 = (v) => Math.round(v * 100) / 100;

/** Lines a code can be put on (charge lines such as shipping are never discounted on their own). */
export const codeLines = (items) =>
  (items || []).map((it, index) => ({ it, index })).filter(({ it }) => it && !it.is_charge);

/** True when this code is on line `index`. */
export const codeOn = (skip, code, index) => !(skip?.[code] || []).includes(index);

/** How many of the order's products a code is on, e.g. { on: 1, of: 2 }. */
export function codeReach(items, skip, code) {
  const lines = codeLines(items);
  return { on: lines.filter(({ index }) => codeOn(skip, code, index)).length, of: lines.length };
}

/**
 * Retail: what a line's codes are worked out on. The garment only: extras and
 * the dupatta / potli part of a design's price (discount_exempt) never take a
 * discount. Same base as the whole-order codes used (orderOffers.discountExempt).
 */
export const retailCodeBase = (item) => {
  const price = num(item?.price);
  const exempt = Math.min(Math.max(0, num(item?.discount_exempt)), price);
  return Math.max(0, (price - exempt) * qtyOf(item));
};

/** Split `amount` over lines by weight, in paise, so the parts add up to it exactly. */
function spread(amount, weights) {
  const total = weights.reduce((s, w) => s + w, 0);
  const out = weights.map(() => 0);
  if (amount <= 0 || total <= 0) return out;
  let used = 0;
  const last = weights.reduce((k, w, i) => (w > 0 ? i : k), -1);
  weights.forEach((w, i) => {
    if (w <= 0) return;
    const part = i === last ? r2(amount - used) : r2((amount * w) / total);
    out[i] = part;
    used = r2(used + part);
  });
  return out;
}

/**
 * Retail order: % codes (regular, second regular, birthday) and one flat code.
 *
 * @param {object[]} items  the order's lines
 * @param {{percents?: {code: string, pct: number}[], flat?: {code: string, amount: number, minSpend?: number}|null, skip?: object}} codes
 * @returns {{
 *   lines: {discount: number, codes: string[], byCode: object}[],  one per item, same order
 *                       (byCode: what each code takes off it, for the Codes window only)
 *   percentAmount: number, flatAmount: number, total: number,
 *   flatBase: number,   the products the flat code is on (its minimum spend counts these)
 * }}
 */
export function retailCodeSplit(items, { percents = [], flat = null, skip = {} } = {}) {
  const list = Array.isArray(items) ? items : [];
  const active = percents.filter((p) => p && p.code && num(p.pct) > 0);
  const bases = list.map((it) => (it && !it.is_charge ? retailCodeBase(it) : 0));

  const pctOff = list.map((it, i) => {
    const pct = Math.min(100, active.filter((p) => codeOn(skip, p.code, i)).reduce((s, p) => s + num(p.pct), 0));
    return r2((bases[i] * pct) / 100);
  });
  const byCode = list.map((it, i) => {
    const on = active.filter((p) => codeOn(skip, p.code, i));
    const parts = spread(pctOff[i], on.map((p) => num(p.pct)));
    return Object.fromEntries(on.map((p, k) => [p.code, parts[k]]));
  });
  const codesOf = list.map((it, i) => (it && !it.is_charge ? active.filter((p) => codeOn(skip, p.code, i)).map((p) => p.code) : []));

  let flatOff = list.map(() => 0);
  let flatBase = 0;
  if (flat && flat.code && num(flat.amount) > 0) {
    const onFlat = list.map((it, i) => !!it && !it.is_charge && codeOn(skip, flat.code, i));
    flatBase = r2(bases.reduce((s, b, i) => s + (onFlat[i] ? b : 0), 0));
    if (flatBase >= num(flat.minSpend)) {
      // What is left on those lines after the % codes; the flat code never goes below 0.
      const left = bases.map((b, i) => (onFlat[i] ? Math.max(0, b - pctOff[i]) : 0));
      const amount = Math.min(num(flat.amount), left.reduce((s, v) => s + v, 0));
      flatOff = spread(r2(amount), left);
      flatOff.forEach((v, i) => { if (v > 0) { codesOf[i] = [...codesOf[i], flat.code]; byCode[i][flat.code] = v; } });
    }
  }

  const lines = list.map((it, i) => ({ discount: r2(pctOff[i] + flatOff[i]), codes: codesOf[i], byCode: byCode[i] }));
  const percentAmount = r2(pctOff.reduce((s, v) => s + v, 0));
  const flatAmount = r2(flatOff.reduce((s, v) => s + v, 0));
  return { lines, percentAmount, flatAmount, total: r2(percentAmount + flatAmount), flatBase };
}

/**
 * B2B order: the markdown comes off every line; the collector code then comes
 * off what is left on the lines it is ticked for (b2bPricing.js explains the order).
 *
 * @returns {{ lines: {discount: number, codes: string[]}[], markdownAmount: number,
 *             collectorAmount: number, finalTotal: number }}
 */
export function b2bCodeSplit(items, markdownPct, collector, skip = {}) {
  const list = Array.isArray(items) ? items : [];
  const md = num(markdownPct);
  const pct = num(collector?.pct);
  const code = collector?.code || "";
  let gross = 0;
  let markdownAmount = 0;
  const lines = list.map((it, i) => {
    const line = lineTotalOf(it);
    const off = (line * md) / 100;
    gross += line;
    markdownAmount += off;
    const on = pct > 0 && !!it && !it.is_charge && codeOn(skip, code, i);
    const discount = on ? r2(((line - off) * pct) / 100) : 0;
    return { discount, codes: on && code ? [code] : [], byCode: on && code ? { [code]: discount } : {} };
  });
  const collectorAmount = r2(lines.reduce((s, l) => s + l.discount, 0));
  return { lines, markdownAmount, collectorAmount, finalTotal: gross - markdownAmount - collectorAmount };
}

/**
 * The lines to save: each carries its code_discount and codes. With no code on
 * the order the two fields are left off, as on every order before this.
 */
export function withCodeLines(items, split) {
  const any = (split?.lines || []).some((l) => l.discount > 0 || l.codes.length);
  return (items || []).map((it, i) => {
    const { code_discount: _d, codes: _c, ...rest } = it || {};
    if (!any) return rest;
    const l = split.lines[i] || { discount: 0, codes: [] };
    return { ...rest, code_discount: l.discount, codes: l.codes };
  });
}

/** The skip list saved on an order's lines, to edit it again (null when the order has none). */
export function skipFromLines(items, codes) {
  const list = Array.isArray(items) ? items : [];
  if (!list.some((it) => Array.isArray(it?.codes))) return null;
  const skip = {};
  (codes || []).filter(Boolean).forEach((code) => {
    // A line added later (no codes saved on it yet) starts ticked, like any new line.
    const off = codeLines(list).filter(({ it }) => Array.isArray(it.codes) && !it.codes.includes(code)).map(({ index }) => index);
    if (off.length) skip[code] = off;
  });
  return skip;
}

/**
 * B2B review page: where the collector code starts. The choice saved on the
 * lines; else, for a saved order that already had this code (placed before codes
 * were per product), every product, as it was placed; else no product, so staff choose.
 */
export function b2bStartSkip(items, code, savedCode) {
  const saved = skipFromLines(items, [code]);
  if (saved) return saved;
  if (savedCode && String(savedCode).toUpperCase() === String(code).toUpperCase()) return {};
  return { [code]: codeLines(items).map(({ index }) => index) };
}

/** Drop unticked lines that are no longer on the order, and codes no longer applied. */
export function tidySkip(skip, items, codes) {
  const n = (items || []).length;
  const out = {};
  (codes || []).filter(Boolean).forEach((code) => {
    const off = (skip?.[code] || []).filter((i) => i >= 0 && i < n);
    if (off.length) out[code] = off;
  });
  return out;
}
