import { celebsFor } from "./celebrities";
import { buildDesignName, priceOf, isListedCombination, advancePctFor, hasDupatta } from "./designPrice";
import { cleanMatch, NO_DUPATTA } from "./designModel";
import { combinationExtra } from "./productExtras";
import { isAccessory, pieceInName } from "./accessories";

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
  // A combination sold without a dupatta may be saved with an empty dupatta (designs
  // moved from the old catalogue): it still makes "Without Dupatta" a choice, next to
  // top and bottom, whenever the design is also sold with one.
  const withOne = vars.some((v) => hasDupatta(v.dupatta));
  const dupattas = vars.map((v) => (hasDupatta(v.dupatta) ? norm(v.dupatta) : withOne ? NO_DUPATTA : ""))
    .filter(Boolean).filter((d, i, all) => all.findIndex((x) => same(x, d)) === i);
  return {
    fabrics: uniq("fabric"),
    dupattas: dupattas.filter((d, i) => dupattas.findIndex((x) => same(x, d)) === i),
    extras: uniq("extra"),
  };
}

/** The design colour with this name, or null (a colour the design does not have). */
export const designColour = (design, name) => (design?.colours || []).find((c) => c.active !== false && same(c.colour, name)) || null;

/** The colour a design opens on: its main colour (products.default_color), else its first colour. */
export function defaultDesignColour(design) {
  const usual = designColour(design, design?.product?.default_color)?.colour;
  if (usual) return usual;
  const colours = (design?.colours || []).filter((c) => c.active !== false);
  // A "Separate Dupatta" in 75 colours has no usual one: staff choose, so a wrong colour is never ordered by itself.
  if (isAccessory(design?.product) && colours.length > 1) return "";
  return (colours[0] || design?.colours?.[0])?.colour || "";
}

/**
 * The combination a design opens on in the order forms: its usual top and
 * bottom, and without a dupatta wherever it is sold without one (client,
 * 31 Dec 2026). Only combinations of the opening colour count.
 */
export function openingVariation(design, colour = defaultDesignColour(design)) {
  const narrow = (list, keep) => { const some = list.filter(keep); return some.length ? some : list; };
  const colourId = designColour(design, colour)?.id;
  let list = narrow(design?.variations || [], (v) => v.active !== false);
  list = narrow(list, (v) => !v.colour_id || v.colour_id === colourId);
  const { default_top: top, default_bottom: bottom } = design?.product || {};
  const usual = list.find((v) => same(v.top, top) && same(v.bottom, bottom)) || list[0];
  if (!usual) return {};
  list = narrow(list.filter((v) => same(v.top, usual.top) && same(v.bottom, usual.bottom)), (v) => v.sale_paused !== true);
  return list.find((v) => !hasDupatta(v.dupatta)) || list[0];
}

/** The listed combination for a choice (colour and size ignored), or null. */
export function variationFor(design, choice = {}) {
  const k = (v, f) => (f === "dupatta" && !hasDupatta(v) ? "" : norm(v).toLowerCase());
  const matches = (design?.variations || []).filter((v) => v.active !== false
    && ["fabric", "top", "bottom", "dupatta", "extra"].every((f) => k(v[f], f) === k(choice[f], f)));
  // A combination can also be listed per colour (designs moved from the old
  // catalogue, r41): that row holds the colour's ready stock, SKU and Shopify
  // link, so the chosen colour's own row wins; a row with no colour serves
  // every colour. Another colour's row is never used.
  const colourId = designColour(design, choice.colour)?.id;
  return (colourId && matches.find((v) => v.colour_id === colourId))
    || matches.find((v) => !v.colour_id)
    || null;
}

/**
 * The photo for a choice: the combination's own photo, else the photo of its
 * colour, else the design's main photo. A colour typed by the SA (not one of
 * the design's) shows the main photo.
 */
export function designPhoto(design, choice = {}) {
  const v = variationFor(design, choice);
  const colour = designColour(design, choice.colour) || (design?.colours || []).find((c) => v?.colour_id && c.id === v.colour_id);
  return norm(v?.image_url) || norm(colour?.image_url) || norm(design?.product?.image_url) || null;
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

export const CUSTOM_SIZE_LABEL = "Custom";
const CHART_FIELDS = ["Bust", "Waist", "Hip", "Length"];

/**
 * True when a size-chart measurement (Bust, Waist, Hip, Length) of a standard
 * size was changed from the chart. Other fields (sleeve, shoulder...) are notes
 * on the client and do not count. Empty values do not count.
 */
export function measurementsOffChart(measurements, sizeChart) {
  if (!sizeChart) return false;
  return Object.values(measurements || {}).some((fields) => Object.entries(fields || {}).some(([k, v]) =>
    CHART_FIELDS.includes(k) && v !== "" && v != null && sizeChart[k] != null && Number(v) !== Number(sizeChart[k])));
}

/**
 * Why a choice is Custom (empty = Standard): order type AND advance. Client rule,
 * 15 Dec 2026, the four rules of the old catalogue:
 *   1. the top is not the design's default top
 *   2. the bottom is not the design's default bottom
 *   3. Additional Customisation
 *   4. Custom size, or a size-chart measurement (Bust, Waist, Hip, Length) changed
 * plus a combination the design does not sell. Colour, dupatta and extras never count.
 */
export function standardBreaks({ listed = true, additionals = [], topChanged = false, bottomChanged = false, customSize = false, offChart = false }) {
  const why = [];
  if (topChanged) why.push("Top is not the design's default");
  if (bottomChanged) why.push("Bottom is not the design's default");
  if (additionals.length) why.push("Additional customisation");
  if (customSize) why.push("Custom size");
  else if (offChart) why.push("Measurements differ from the size chart");
  if (!listed) why.push("Not a listed combination");
  return why;
}

/**
 * Everything a design line needs, worked out from the choice.
 *
 * @param design   from loadSellableDesigns()
 * @param choice   { colour, fabric, top, bottom, dupatta, extra, size }
 * @param settings catalogue_settings row (advance defaults)
 * @param opts     { kidsPct, additionals, ready, sizeChart, measurements }
 *   kidsPct      % taken off the final price of the choice (kids sizes)
 *   additionals  [{ name, price }] customisations, added after the kids %
 *   ready        true = a ready piece from stock
 *   sizeChart    the size chart row of choice.size ({ Bust, Waist, Hip, Length })
 *   measurements the line's measurements ({ category: { field: value } })
 *   extras       the line's extras: one that is also the combination's extra is
 *                charged there, so its price is taken out of the garment's
 */
export function designLineFields(design, choice = {}, settings = null, { kidsPct = 0, additionals = [], ready = false, sizeChart = null, measurements = null, extras = [] } = {}) {
  const p = design.product || {};
  const at = (c) => priceOf({ basePrice: p.base_price, baseExempt: p.discount_exempt_amount, rules: rulesFromRows(design.rules) }, c);
  const priced = at(choice);
  let price = priced.price;
  let parts = priced.parts;
  const ownExtra = norm(choice.extra) ? (extras || []).find((x) => same(x?.name, choice.extra)) : null;
  if (ownExtra) {
    const without = at({ ...choice, extra: "" });
    if (without.price !== priced.price) {
      const charged = Number(ownExtra.price) || 0;
      price = priced.price - charged;
      parts = price === without.price ? without.parts : [...priced.parts, { label: `${norm(choice.extra)} (in extras)`, amount: -charged }];
    }
  }
  if (kidsPct) price -= (price * Number(kidsPct)) / 100;
  const validAdds = (additionals || []).filter((a) => a && norm(a.name));
  validAdds.forEach((a) => { price += Number(a.price || 0); });

  const listed = isListedCombination(design.variations, choice);
  const variation = variationFor(design, choice);
  const colour = designColour(design, choice.colour);
  // Client rule (15 Dec 2026): the old catalogue's four rules (see standardBreaks).
  const changed = (want, got) => !!norm(want) && !!norm(got) && !same(want, got);
  const accessory = isAccessory(p);
  const customWhy = standardBreaks({
    listed, additionals: validAdds,
    // An accessory's other style (Scarf / Dupatta) is one it is sold in, not a changed garment.
    topChanged: !accessory && changed(p.default_top, choice.top),
    bottomChanged: changed(p.default_bottom, choice.bottom),
    customSize: same(choice.size, CUSTOM_SIZE_LABEL),
    offChart: !same(choice.size, CUSTOM_SIZE_LABEL) && measurementsOffChart(measurements, sizeChart),
  });
  const custom = customWhy.length > 0;

  return {
    is_design: true,
    design_id: p.id,
    design_name: p.name,
    product_name: buildDesignName(p.name, accessory ? { ...choice, top: pieceInName(p.name, choice.top) } : choice),
    ...(accessory ? { accessory_type: p.accessory_type } : {}),
    price: Math.round(price),
    discount_exempt: Math.round(priced.discountExempt || 0),
    price_parts: parts,
    fabric: norm(choice.fabric) || null,
    dupatta_type: hasDupatta(choice.dupatta) ? norm(choice.dupatta) : null,
    design_colour: norm(choice.colour) || null,
    design_colour_listed: !!colour,
    variation_id: variation?.id || null,
    image_url: designPhoto(design, choice),
    listed_combination: listed,
    fulfilment: ready && listed ? "ready" : "make",
    payment_order_type: custom ? "Custom" : "Standard",
    custom_why: customWhy,
    advance_pct: advancePctFor(p, settings, !custom),
    // "Worn by" names of this look (r49_01), kept on the order for staff and production
    worn_by: celebsFor(design, choice).join(", ") || null,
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
export function repriceDesignLine(line, design, settings, kidsPctFor = () => 0, sizeChartFor = () => null) {
  if (!isDesignLine(line) || !design) return line;
  // A custom piece from stock is sold as-is at its own price: never repriced.
  if (line.custom_piece_id) return line;
  const wasReady = line.fulfilment === "ready";
  // The line's extras say which combination it is. A line from before that keeps its own.
  const choice = choiceOfLine(line);
  const own = designChoiceLists(design).extras;
  if ((line.extras || []).some((x) => own.some((n) => same(n, x?.name)))) choice.extra = combinationExtra(design, choice, line.extras, wasReady);
  const fields = designLineFields(design, choice, settings, {
    kidsPct: line.isKids ? kidsPctFor(line.size) : 0,
    additionals: line.additionals,
    ready: wasReady && readyCount(design, choice) > 0,
    sizeChart: sizeChartFor(line.size, line.isKids),
    measurements: line.measurements,
    extras: line.extras,
  });
  // Release 59: a line that is no longer that ready piece is not taken from that location.
  const place = !line.stock_place ? {} : fields.fulfilment !== "ready" ? { stock_place: null }
    : fields.variation_id !== line.variation_id ? { stock_place: { id: null } } : {};
  return { ...line, ...fields, ...place, design_extra: choice.extra || null };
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
  if (oldLine.custom_piece_id) return { error: "A custom piece is sold as-is: its dupatta can't be changed." };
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
