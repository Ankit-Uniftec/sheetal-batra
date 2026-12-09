import { buildDesignName, priceOf, isListedCombination, advancePctFor, hasDupatta } from "./designPrice";
import { cleanMatch, NO_DUPATTA } from "./designModel";

// ============================================================
// Catalogue upgrade (Release 40), step 4: one order line for a new-style design.
//
// Pure helpers shared by the order form (adding a line) and the cart (changing
// a line). A "design" here is what loadSellableDesigns() returns:
//   { product, colours, variations, rules, stock }
// and a choice is { colour, fabric, top, bottom, dupatta, extra, size }.
//
// Old products never reach this file: every caller checks isDesignLine /
// the design map first, so the old order flow is unchanged.
// ============================================================

const norm = (v) => String(v ?? "").trim().replace(/\s+/g, " ");
const same = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();

/** design_price_rules rows (as stored) in the shape priceOf expects. */
export const rulesFromRows = (rows = []) => (rows || []).map((r) => ({
  id: r.id, kind: r.kind, match: cleanMatch(r.match), amount: Number(r.amount) || 0,
  discount_exempt_amount: r.discount_exempt_amount === null || r.discount_exempt_amount === undefined ? null : Number(r.discount_exempt_amount),
  active: r.active !== false,
}));

/** Order lines made from a new-style design carry is_design = true. */
export const isDesignLine = (line) => line?.is_design === true;

/** The design's fabric and dupatta choices, in the order staff saw them in the editor. */
export function designChoiceLists(design) {
  const vars = (design?.variations || []).filter((v) => v.active !== false);
  const uniq = (k) => {
    const out = [];
    vars.forEach((v) => { const n = norm(v[k]); if (n && !out.some((x) => same(x, n))) out.push(n); });
    return out;
  };
  const dupattas = uniq("dupatta").map((d) => (hasDupatta(d) ? d : NO_DUPATTA));
  return {
    fabrics: uniq("fabric"),
    dupattas: dupattas.filter((d, i) => dupattas.findIndex((x) => same(x, d)) === i),
    extras: uniq("extra"),
  };
}

/** The design colour with this name, or null (a colour the design does not have). */
export const designColour = (design, name) => (design?.colours || []).find((c) => c.active !== false && same(c.colour, name)) || null;

/** The listed combination for a choice (colour and size ignored), or null. */
export function variationFor(design, choice = {}) {
  const k = (v, f) => (f === "dupatta" && !hasDupatta(v) ? "" : norm(v).toLowerCase());
  return (design?.variations || []).find((v) => v.active !== false
    && ["fabric", "top", "bottom", "dupatta", "extra"].every((f) => k(v[f], f) === k(choice[f], f))) || null;
}

/**
 * Ready pieces in stock for this choice: product_variants rows of the design
 * tied to the listed combination (variation_id) in that size. Stock rows are
 * filled from step 6 (Shopify linking); until then this is 0 and every line
 * is made to order.
 */
export function readyCount(design, choice = {}) {
  const v = variationFor(design, choice);
  if (!v || !choice.size) return 0;
  return (design?.stock || [])
    .filter((s) => s.variation_id === v.id && same(s.size, choice.size))
    .reduce((n, s) => n + Math.max(0, Number(s.inventory) || 0), 0);
}

/** Ready pieces per size for the current choice (shown beside each size). */
export function readyBySize(design, choice = {}, sizes = []) {
  const out = {};
  sizes.forEach((size) => { out[size] = readyCount(design, { ...choice, size }); });
  return out;
}

/**
 * Everything a design line needs, worked out from the choice.
 *
 * @param design   from loadSellableDesigns()
 * @param choice   { colour, fabric, top, bottom, dupatta, extra, size }
 * @param settings catalogue_settings row (advance defaults)
 * @param opts     { kidsPct, additionals, ready }
 *   kidsPct      % taken off the final price of the choice (kids sizes)
 *   additionals  [{ name, price }] customisations, added after the kids %
 *   ready        true = a ready piece from stock
 */
export function designLineFields(design, choice = {}, settings = null, { kidsPct = 0, additionals = [], ready = false } = {}) {
  const p = design.product || {};
  const priced = priceOf({ basePrice: p.base_price, baseExempt: p.discount_exempt_amount, rules: rulesFromRows(design.rules) }, choice);
  let price = priced.price;
  if (kidsPct) price -= (price * Number(kidsPct)) / 100;
  const validAdds = (additionals || []).filter((a) => a && norm(a.name));
  validAdds.forEach((a) => { price += Number(a.price || 0); });

  const listed = isListedCombination(design.variations, choice);
  // Same rule as today: any customisation makes the line Custom.
  const custom = !listed || validAdds.length > 0;
  const variation = variationFor(design, choice);
  const colour = designColour(design, choice.colour);

  return {
    is_design: true,
    design_id: p.id,
    design_name: p.name,
    product_name: buildDesignName(p.name, choice),
    price: Math.round(price),
    discount_exempt: Math.round(priced.discountExempt || 0),
    price_parts: priced.parts,
    fabric: norm(choice.fabric) || null,
    dupatta_type: hasDupatta(choice.dupatta) ? norm(choice.dupatta) : null,
    design_colour: norm(choice.colour) || null,
    design_colour_listed: !!colour,
    variation_id: variation?.id || null,
    listed_combination: listed,
    fulfilment: ready && listed ? "ready" : "make",
    payment_order_type: custom ? "Custom" : "Standard",
    advance_pct: advancePctFor(p, settings, !custom),
  };
}

/** The choice stored on a design line (used when the cart changes it). */
export const choiceOfLine = (line) => ({
  colour: line.design_colour ?? line.color?.name ?? "",
  fabric: line.fabric || "",
  top: line.top || "",
  bottom: line.bottom || "",
  dupatta: line.includes_dupatta === false ? NO_DUPATTA : (line.dupatta_type || ""),
  extra: line.design_extra || "",
  size: line.size || "",
});

/**
 * A design line after a change in the cart: name, price, advance and
 * Standard/Custom worked out again from the new choice. A ready piece whose
 * garments or dupatta change becomes made to order.
 *
 * @param kidsPctFor (size) => % for kids sizes, 0 otherwise
 */
export function repriceDesignLine(line, design, settings, kidsPctFor = () => 0) {
  if (!isDesignLine(line) || !design) return line;
  const choice = choiceOfLine(line);
  const wasReady = line.fulfilment === "ready";
  const fields = designLineFields(design, choice, settings, {
    kidsPct: line.isKids ? kidsPctFor(line.size) : 0,
    additionals: line.additionals,
    ready: wasReady && readyCount(design, choice) > 0,
  });
  return { ...line, ...fields };
}

/**
 * Step 5b: the dupatta of a design line changed on a PLACED order (client
 * decision, 8 Dec 2026: the price follows the rules, after the user confirms).
 *
 * The line's saved price moves by the rule difference only (new choice minus
 * old choice, today's rules), so anything else in it (customisations, a
 * customisation price) stays as sold. The database does the same sum again
 * (edit_order_pieces, r40_04) and its result is what is saved.
 *
 * Refused (error text) for a ready piece (it left stock with its dupatta) and
 * for a kids line (the kids % is applied in the order form only).
 *
 * @returns {{ line?: Object, unitDelta?: number, error?: string }}
 */
export function dupattaChangeLine(oldLine, newDupatta, design, settings) {
  if (!isDesignLine(oldLine) || !design) return { error: "This design could not be read, so its dupatta can't be changed here." };
  if (oldLine.fulfilment === "ready") return { error: "A ready piece left stock with its dupatta. Cancel and order it again instead." };
  if (oldLine.isKids) return { error: "A kids piece's dupatta can't be changed here (the kids % is worked out in the order form)." };
  const before = choiceOfLine(oldLine);
  const after = { ...before, dupatta: hasDupatta(newDupatta) ? newDupatta : NO_DUPATTA };
  const p = design.product || {};
  const at = (choice) => priceOf({ basePrice: p.base_price, baseExempt: p.discount_exempt_amount, rules: rulesFromRows(design.rules) }, choice);
  const pOld = at(before);
  const pNew = at(after);
  const unitDelta = Math.round(pNew.price - pOld.price);
  const fields = designLineFields(design, after, settings, { additionals: oldLine.additionals });
  return {
    unitDelta,
    line: {
      ...oldLine,
      ...fields,
      fulfilment: oldLine.fulfilment || "make",
      includes_dupatta: hasDupatta(newDupatta),
      dupatta_type: hasDupatta(newDupatta) ? norm(newDupatta) : null,
      dupatta_color: hasDupatta(newDupatta) ? oldLine.dupatta_color : null,
      price: Math.round((Number(oldLine.price) || 0) + unitDelta),
      discount_exempt: Math.round(pNew.discountExempt || 0),
      price_parts: pNew.parts,
    },
  };
}
