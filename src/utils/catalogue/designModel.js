// ============================================================
// Catalogue upgrade (Release 40), step 3: the design being edited.
//
// Pure functions (no Supabase) behind the new Design editor: which
// combinations a design sells, its full price table, the checks before saving,
// and the rows to write. Old products are not touched by any of this.
//
// A draft design:
//   { id, sku, name, storeCategory, basePrice, noDiscount, advanceStandard,
//     advanceCustom, sizes: [], imageUrl,
//     colours: [{ id, colour, topColor, bottomColor, dupattaColor, imageUrl }],
//     options: { fabric: [], top: [], bottom: [], dupatta: [], extra: [] },
//     off: ["<combo key>", ...],          // combinations switched off
//     rules: [{ id, kind, match, amount, discountExempt, note }] }
// ============================================================

import { cleanGenders, cleanTags } from "./productTags";
import { buildDesignName, findClashes, hasDupatta, priceOf } from "./designPrice";

export const OPTION_KINDS = ["fabric", "top", "bottom", "dupatta", "extra"];
export const OPTION_LABELS = { fabric: "Fabric or work", top: "Top", bottom: "Bottom", dupatta: "Dupatta", extra: "Extra" };
export const NO_DUPATTA = "Without Dupatta";
// "Sold without this part", as an option of its own: a dress with no bottom next to a kurta with one.
// Saved as an empty value, like every combination without that part.
export const NO_PART = { fabric: "No fabric named", top: "No top", bottom: "No bottom", dupatta: NO_DUPATTA };

const norm = (v) => String(v ?? "").trim().replace(/\s+/g, " ");
const low = (v) => norm(v).toLowerCase();
const isNoPart = (k, v) => k !== "dupatta" && !!NO_PART[k] && low(v) === low(NO_PART[k]);
/** The options that are garments, without the "No bottom" kind. */
export const realOptions = (kind, values = []) => (values || []).filter((v) => !isNoPart(kind, v));

/** One key per combination, case and spaces ignored ("" parts kept). */
export function comboKey(c) {
  return OPTION_KINDS.map((k) => (k === "dupatta" && !hasDupatta(c?.[k]) ? "" : low(c?.[k]))).join("|");
}

/**
 * Every combination of the ticked options. An option kind with nothing ticked
 * counts as "" (not part of the name). Extras are optional: each combination
 * comes without one and with each ticked one. Switched-off combinations are marked
 * active: false, not dropped, so they can be switched back on.
 */
export function buildCombos(options = {}, off = []) {
  const offSet = new Set(off);
  let combos = [{}];
  for (const k of OPTION_KINDS) {
    const vals = [...new Set((options[k] || []).map(norm).filter(Boolean))];
    const list = !vals.length ? [""] : k === "extra" ? ["", ...vals] : [...new Set(vals.map((v) => (isNoPart(k, v) ? "" : v)))];
    combos = combos.flatMap((c) => list.map((v) => ({ ...c, [k]: v })));
  }
  return combos.map((c) => ({ ...c, key: comboKey(c), active: !offSet.has(comboKey(c)) }));
}

/** "Velvet Long Kurta with Palazzo and Light Dupatta" (no design or colour). */
export function comboLabel(c) {
  const name = buildDesignName("", c).replace(/^\s*-\s*/, "");
  return [name || "Standard", norm(c?.extra)].filter(Boolean).join(" + ");
}

/** Price rule rows in the shape priceOf expects. */
export function rulesForPricing(rules = []) {
  return rules.map((r, i) => ({
    id: r.id || `new-${i}`,
    kind: r.kind,
    match: cleanMatch(r.match),
    amount: Number(r.amount) || 0,
    discount_exempt_amount: r.discountExempt === "" || r.discountExempt === null || r.discountExempt === undefined ? null : Number(r.discountExempt),
    active: r.active !== false,
  }));
}

/** A rule's values without empty ones. */
export function cleanMatch(match = {}) {
  const out = {};
  Object.entries(match || {}).forEach(([k, v]) => { if (norm(v)) out[k] = norm(v); });
  return out;
}

/**
 * The full price table: one row per colour and sold combination (and per size
 * when any rule names a size). Shown before saving, so a rule's effect on every
 * combination is seen.
 */
export function priceTable(draft) {
  const combos = buildCombos(draft.options, draft.off).filter((c) => c.active);
  const rules = rulesForPricing(draft.rules);
  const sizeRules = rules.some((r) => r.match.size);
  const sizes = sizeRules ? (draft.sizes || []) : [""];
  const colours = (draft.colours || []).filter((c) => norm(c.colour));
  const colourList = colours.length ? colours.map((c) => norm(c.colour)) : [""];
  const design = { basePrice: draft.basePrice, baseExempt: draft.noDiscount, rules };
  const rows = [];
  for (const colour of colourList) {
    for (const combo of combos) {
      for (const size of sizes) {
        const choice = { colour, fabric: combo.fabric, top: combo.top, bottom: combo.bottom, dupatta: combo.dupatta, extra: combo.extra, size };
        const p = priceOf(design, choice);
        rows.push({ colour, size, combo: comboLabel(combo), name: buildDesignName(draft.name, choice), price: p.price, discountExempt: p.discountExempt, parts: p.parts, clash: p.clash });
      }
    }
  }
  return rows;
}

/** Every value a rule could name, for the rule editor's pick-lists. */
export function ruleChoices(draft) {
  return {
    colour: (draft.colours || []).map((c) => norm(c.colour)).filter(Boolean),
    fabric: realOptions("fabric", draft.options?.fabric),
    top: realOptions("top", draft.options?.top),
    bottom: realOptions("bottom", draft.options?.bottom),
    dupatta: draft.options?.dupatta || [],
    extra: draft.options?.extra || [],
    size: draft.sizes || [],
  };
}

// Words a design name must not contain: it is built from the choices instead
// (decision of 4 Dec 2026: no colour or garment in the design name).
const NAME_WORDS = /\b(kurta|palazzo|salwar|dupatta|sharara|lehenga|dhoti|pants|choga|anarkali|lxrts)\b/i;

/**
 * Checks before saving. Returns a list of plain-language problems (empty = ok).
 * @param existingNames names of other live designs in the same store listing
 */
export function validateDesign(draft, { existingNames = [], colourNames = [] } = {}) {
  const errors = [];
  const name = norm(draft.name);
  if (!name) errors.push("Give the design a name, e.g. Raha.");
  // An accessory is called what it is ("Separate Potli"), r62_01.
  if (!draft.accessoryType && NAME_WORDS.test(name)) errors.push("The design name should be the design only (e.g. Raha). Garments, dupatta and colour are chosen below and added to the name automatically.");
  if (!draft.accessoryType && colourNames.some((c) => c && low(name).includes(low(c)) && low(c).length > 3)) errors.push("The design name contains a colour. Add colours in the Colours part instead.");
  if (existingNames.some((n) => low(n) === low(name))) errors.push(`Another design in this store listing is already called "${name}".`);
  const base = Number(draft.basePrice);
  if (!(base > 0)) errors.push("Enter a starting price above 0.");
  const nd = Number(draft.noDiscount || 0);
  if (nd < 0 || nd > base) errors.push("The no-discount amount must be between 0 and the starting price.");
  ["advanceStandard", "advanceCustom"].forEach((k) => {
    const v = draft[k];
    if (v !== "" && v !== null && v !== undefined && !(Number(v) >= 0 && Number(v) <= 100)) errors.push("Advance percentages must be from 0 to 100, or left empty to use the setting.");
  });
  const colours = (draft.colours || []).filter((c) => norm(c.colour));
  if (!colours.length) errors.push("Add at least one colour.");
  const seen = new Set();
  colours.forEach((c) => { if (seen.has(low(c.colour))) errors.push(`The colour "${norm(c.colour)}" is listed twice.`); seen.add(low(c.colour)); });
  if (!(draft.options?.top || []).length) errors.push("Tick at least one top.");
  if (!(draft.sizes || []).length) errors.push("Choose the sizes this design is offered in.");
  const combos = buildCombos(draft.options, draft.off);
  if (!combos.some((c) => c.active)) errors.push("Every combination is switched off. Switch at least one on.");

  const rules = rulesForPricing(draft.rules);
  rules.forEach((r, i) => {
    if (r.kind === "fixed" && !Object.keys(r.match).length) errors.push(`Price rule ${i + 1}: a fixed price must name at least one value.`);
    if (!Number.isFinite(Number(r.amount))) errors.push(`Price rule ${i + 1}: enter an amount.`);
    if (r.kind === "fixed" && Number(r.amount) <= 0) errors.push(`Price rule ${i + 1}: a fixed price must be above 0.`);
  });
  const table = priceTable(draft);
  const choiceList = [];
  const colourList = colours.length ? colours.map((c) => norm(c.colour)) : [""];
  const sizeList = rules.some((r) => r.match.size) ? (draft.sizes || []) : [""];
  colourList.forEach((colour) => combos.filter((c) => c.active).forEach((c) => sizeList.forEach((size) => choiceList.push({ colour, ...c, size }))));
  findClashes(rules, choiceList).forEach((cl) => {
    const a = rules.findIndex((r) => r.id === cl.a) + 1;
    const b = rules.findIndex((r) => r.id === cl.b) + 1;
    errors.push(`Price rules ${a} and ${b} both set a fixed price for ${buildDesignName(draft.name, cl.choice)}. Make one more specific or give them the same amount.`);
  });
  if (table.some((row) => row.price <= 0)) errors.push("Some combinations come to ₹0 or less. Check the price rules.");
  return [...new Set(errors)];
}

const pct = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

/**
 * The rows to write for a draft. The products row keeps the columns old
 * screens read (top_options, has_dupatta, …) filled from the new choices, and
 * stays a draft (hidden from the order form) until new-style designs go on sale.
 */
const pickOf = (list, want) => list.find((x) => low(x) === low(want)) || "";

export function rowsForSave(draft) {
  const opts = draft.options || {};
  const tops = realOptions("top", opts.top).map(norm).filter(Boolean);
  const bottoms = realOptions("bottom", opts.bottom).map(norm).filter(Boolean);
  const dupattas = (opts.dupatta || []).map(norm).filter(Boolean);
  const firstColour = (draft.colours || []).find((c) => norm(c.colour));
  const addOns = [...new Set((draft.addOns || []).map(norm).filter(Boolean))];
  const product = {
    name: norm(draft.name),
    is_design: true,
    base_price: Number(draft.basePrice),
    discount_exempt_amount: Math.round(Number(draft.noDiscount || 0)),
    store_category: draft.storeCategory,
    available_size: draft.sizes || [],
    image_url: norm(draft.imageUrl) || norm(firstColour?.imageUrl) || null,
    // An accessory's piece ("Potli") is not offered as a top on other products.
    top_options: tops.length && !draft.accessoryType ? tops : null,
    ...(draft.accessoryType ? { accessory_type: draft.accessoryType } : {}),
    bottom_options: bottoms.length ? bottoms : null,
    default_top: pickOf(tops, draft.defaultTop) || tops[0] || null,
    default_bottom: pickOf(bottoms, draft.defaultBottom) || bottoms[0] || null,
    default_color: pickOf((draft.colours || []).map((c) => norm(c.colour)).filter(Boolean), draft.defaultColour) || (draft.accessoryType ? null : norm(firstColour?.colour)) || null,
    has_dupatta: dupattas.some((d) => hasDupatta(d)),
    extra_options: addOns.length ? addOns : null,
    advance_standard_pct: pct(draft.advanceStandard),
    advance_custom_pct: pct(draft.advanceCustom),
    // Only where the database has the two fields (r60_01).
    ...(draft.genders ? { genders: cleanGenders(draft.genders), categories: cleanTags(draft.categories) } : {}),
  };
  const colours = (draft.colours || []).filter((c) => norm(c.colour)).map((c, i) => ({
    id: c.id || undefined,
    colour: norm(c.colour),
    top_color: c.topColor || null,
    bottom_color: c.bottomColor || null,
    dupatta_color: c.dupattaColor || null,
    image_url: norm(c.imageUrl) || null,
    sort_order: (i + 1) * 10,
    active: true,
  }));
  const variations = buildCombos(opts, draft.off).map((c) => ({
    fabric: c.fabric, top: c.top, bottom: c.bottom,
    dupatta: hasDupatta(c.dupatta) ? c.dupatta : (dupattas.length ? NO_DUPATTA : ""),
    extra: c.extra, active: c.active, key: c.key,
  }));
  const rules = rulesForPricing(draft.rules).map((r, i) => ({
    id: draft.rules[i].id || undefined,
    kind: r.kind, match: r.match, amount: r.amount,
    discount_exempt_amount: r.discount_exempt_amount,
    note: norm(draft.rules[i].note) || null,
    active: true,
  }));
  return { product, colours, variations, rules };
}

/**
 * The options behind saved combinations. A part some combinations have and
 * others do not (a Dress with no bottom beside a Kurta with Salwar) gives the
 * "No bottom" option too: without it, saving the design would drop those.
 */
export function optionsOf(variations = []) {
  const opts = { fabric: [], top: [], bottom: [], dupatta: [], extra: [] };
  variations.forEach((v) => OPTION_KINDS.forEach((k) => { const n = norm(v[k]); if (n && !opts[k].some((x) => low(x) === low(n))) opts[k].push(n); }));
  Object.keys(NO_PART).forEach((k) => {
    if (opts[k].length && variations.some((v) => !norm(v[k])) && !(k === "dupatta" && opts[k].some((d) => !hasDupatta(d)))) opts[k].push(NO_PART[k]);
  });
  return opts;
}

/**
 * Combinations to add per colour. Stock, SKU and Shopify links are kept per
 * colour, so a combination or a colour added in the form needs a row for each
 * colour; before, only the colourless row was written and the Stock Room had
 * nothing to count on. A gap that was there before (a colour never made in one
 * mix) is left alone.
 *
 * @param combos     rowsForSave().variations
 * @param colourIds  the design's colours that are on
 * @param saved      design_variations rows before this save, with and without a colour
 */
export function colourRowsToAdd(combos, colourIds, saved = []) {
  const coloured = saved.filter((v) => v.colour_id);
  const have = new Set(coloured.map((v) => `${comboKey(v)}#${v.colour_id}`));
  const keyHasColour = new Set(coloured.map(comboKey));
  const colourHasRows = new Set(coloured.map((v) => v.colour_id));
  const soldBefore = new Set(saved.filter((v) => v.active !== false).map(comboKey));
  const out = [];
  combos.filter((c) => c.active !== false).forEach(({ key, active, ...fields }) => colourIds.forEach((id) => {
    if (have.has(`${key}#${id}`)) return;
    if (!keyHasColour.has(key) || !colourHasRows.has(id) || !soldBefore.has(key)) out.push({ ...fields, colour_id: id, active: true });
  }));
  return out;
}

/**
 * A draft from saved rows (for editing).
 * @param product    products row
 * @param colours    design_colours rows
 * @param variations design_variations rows
 * @param rules      design_price_rules rows
 */
export function draftFromRows(product, colours = [], variations = [], rules = []) {
  // Every combination of the design's options is sold (client, 15 Dec 2026): the
  // options are what its combinations that are ON use, so one switched off on
  // purpose (e.g. "Without Dupatta" on a design that always has one) stays off.
  const opts = optionsOf(variations.filter((v) => v.active !== false));
  const off = [];
  return {
    id: product.id,
    sku: product.sku_id || "",
    name: product.name || "",
    storeCategory: product.store_category || "All Stores",
    basePrice: product.base_price ?? "",
    noDiscount: product.discount_exempt_amount ?? 0,
    advanceStandard: product.advance_standard_pct ?? "",
    advanceCustom: product.advance_custom_pct ?? "",
    ...(product.genders ? { genders: product.genders, categories: product.categories || [] } : {}),
    ...(product.accessory_type ? { accessoryType: product.accessory_type } : {}),
    sizes: product.available_size || [],
    imageUrl: product.image_url || "",
    // The design's default top, bottom and colour: a line that changes the top or
    // the bottom from these is Custom (the old catalogue's rule).
    defaultTop: product.default_top || "",
    defaultBottom: product.default_bottom || "",
    defaultColour: product.default_color || "",
    colours: colours.filter((c) => c.active !== false).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)).map((c) => ({
      id: c.id, colour: c.colour, topColor: c.top_color, bottomColor: c.bottom_color, dupattaColor: c.dupatta_color, imageUrl: c.image_url || "",
    })),
    options: opts,
    addOns: (product.extra_options || []).map(norm).filter(Boolean),
    off,
    rules: rules.filter((r) => r.active !== false).map((r) => ({
      id: r.id, kind: r.kind, match: r.match || {}, amount: r.amount, discountExempt: r.discount_exempt_amount ?? "", note: r.note || "",
    })),
  };
}

export const blankDraft = (storeCategory = "All Stores") => ({
  id: null, sku: "", name: "", storeCategory, basePrice: "", noDiscount: 0, advanceStandard: "", advanceCustom: "",
  sizes: ["XS", "S", "M", "L", "XL", "2XL"], imageUrl: "",
  colours: [{ colour: "", topColor: null, bottomColor: null, dupattaColor: null, imageUrl: "" }],
  options: { fabric: [], top: [], bottom: [], dupatta: [], extra: [] }, addOns: [], off: [], rules: [],
  defaultTop: "", defaultBottom: "", defaultColour: "",
});
