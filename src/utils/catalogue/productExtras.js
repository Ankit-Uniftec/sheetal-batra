import { isListedCombination, priceOf } from "./designPrice";
import { designChoiceLists, readyCount, rulesFromRows } from "./designOrderLine";

// ============================================================
// The extras a product is sold with, as set in the Stock Room.
//
// Older product: products.extra_options. New-style design: the extras of its
// combinations that are on, and products.extra_options (add-ons that go with any
// of its combinations, e.g. a Potli). Nothing else is offered on the order forms.
//
// A design can sell an extra as part of a combination ("Dress + Slip") and can
// have a price rule for it. The extra the client takes is one row of the line's
// `extras` (it gets its own barcode and is charged per piece); `design_extra`
// only says which combination that makes. designLineFields takes the extra's own
// price back out of the garment's, so a price rule never charges it twice.
// ============================================================

const norm = (v) => String(v ?? "").trim().replace(/\s+/g, " ");
const same = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();

export function productExtraNames(product, design) {
  const all = design
    ? [...designChoiceLists(design).extras, ...(design.product?.extra_options || product?.extra_options || [])]
    : [...(product?.extra_options || []), product?.default_extra];
  const out = [];
  all.map(norm).filter(Boolean).forEach((n) => { if (!out.some((x) => same(x, n))) out.push(n); });
  return out;
}

/** What a design's price rules add for an extra on this choice (0 = no rule names it). */
const ruleAmount = (design, choice, extra) => {
  const at = (x) => priceOf({ basePrice: design.product?.base_price, rules: rulesFromRows(design.rules) }, { ...choice, extra: x }).price;
  return at(extra) - at("");
};

/**
 * The extras to offer, in the order of the extras list, each with its price:
 * the design's own price rule, else the extras list, else no charge.
 * @param {{name: string, price: number}[]} all the `extras` table
 */
export function extrasOnOffer({ product, design = null, all = [], choice = {}, noPrice = false }) {
  const at = (n) => { const i = all.findIndex((x) => same(x.name, n)); return i < 0 ? all.length : i; };
  return productExtraNames(product, design)
    .sort((a, b) => at(a) - at(b))
    .map((name) => {
      const listed = all.find((x) => same(x.name, name));
      const price = (design && ruleAmount(design, choice, name)) || Number(listed?.price) || 0;
      return { name: listed?.name || name, price: noPrice ? 0 : price };
    });
}

/**
 * Which of the chosen extras makes the combination ("" = the combination
 * without one; the extras are then add-ons and never make the line Custom).
 * A ready piece stays the ready piece when an extra is only added to it.
 */
export function combinationExtra(design, choice, extras, ready = false) {
  if (!design) return "";
  const own = designChoiceLists(design).extras;
  const picked = (extras || []).map((x) => own.find((n) => same(n, x?.name))).filter(Boolean);
  if (!picked.length) return "";
  const plain = { ...choice, extra: "" };
  const listed = picked.find((n) => isListedCombination(design.variations, { ...choice, extra: n }));
  if (listed && !(ready && readyCount(design, plain) > 0 && !readyCount(design, { ...choice, extra: listed }))) return listed;
  return isListedCombination(design.variations, plain) ? "" : picked[0];
}

/** The extra this outfit is only sold with, when it is not chosen yet (else ""). */
export function extraStillNeeded(design, choice, extras) {
  if (!design || combinationExtra(design, choice, extras)) return "";
  if (isListedCombination(design.variations, { ...choice, extra: "" })) return "";
  return designChoiceLists(design).extras.find((n) => isListedCombination(design.variations, { ...choice, extra: n })) || "";
}

/** The extras a combination starts with: its own, unless it is also sold without. */
export function startingExtras(design, variation, offer, colour, always = false) {
  const name = norm(variation?.extra);
  if (!name) return [];
  if (!always && isListedCombination(design.variations, { ...variation, extra: "" })) return [];
  const row = (offer || []).find((x) => same(x.name, name));
  return [{ name: row?.name || name, color: colour?.name ? colour : { name: "", hex: "" }, price: Number(row?.price) || 0 }];
}
