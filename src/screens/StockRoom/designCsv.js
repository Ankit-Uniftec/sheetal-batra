// ============================================================
// Designs in a CSV file (11 Dec 2026) — the import, its template and the two
// design exports. Pure functions: no Supabase, no React.
//
// One row per design colour. The design columns are the same on every row of
// a design (or left blank on its later rows); a row whose design columns
// disagree with the design's first row is an error, never a guess.
//
// Values are matched exactly (ends trimmed, case ignored) against the same
// lists the design form offers. An old spelling kept as an alias (r44_01:
// Choga → Chauga) is turned into the list's spelling and shown in the preview;
// anything else not in a list is refused, so the lists stay clean.
// ============================================================

import { buildCombos, comboKey, optionsOf, validateDesign, OPTION_KINDS, NO_DUPATTA, NO_PART } from "../../utils/catalogue/designModel";
import { hasDupatta } from "../../utils/catalogue/designPrice";
import { STORE_CATEGORIES, DEFAULT_STORE_CATEGORY, listingFrom } from "../../utils/storeCategory";
import { GENDERS } from "../../utils/catalogue/productTags";
import { SIZE_OPTIONS } from "../../components/AddProduct/csvHelpers";

export const DESIGN_SIZES = SIZE_OPTIONS.filter((s) => s !== "7XL" && s !== "8XL" && s !== "XXL");

export const DESIGN_COLUMNS = [
  "design_sku", "design", "store_category", "base_price", "no_discount_amount", "sizes",
  "collections", "genders", "categories", "on_sale", "advance_standard_pct", "advance_custom_pct", "design_image_url",
  "colour", "colour_image_url",
  "fabric_options", "top_options", "bottom_options", "dupatta_options", "extra_options", "add_on_extras",
  "combinations_off", "price_rules",
];
const COLOUR_COLUMNS = ["colour", "colour_image_url"];
const DESIGN_LEVEL = DESIGN_COLUMNS.filter((c) => !COLOUR_COLUMNS.includes(c));
const OPTION_COLUMN = { fabric: "fabric_options", top: "top_options", bottom: "bottom_options", dupatta: "dupatta_options", extra: "extra_options" };
const RULE_KEYS = { colour: "colour", color: "colour", fabric: "fabric", top: "top", bottom: "bottom", dupatta: "dupatta", extra: "extra", size: "size" };

const clean = (v) => String(v ?? "").trim().replace(/\s+/g, " ");
const low = (v) => clean(v).toLowerCase();
const blank = (v) => clean(v) === "";
const pipes = (v) => clean(v).split("|").map(clean).filter(Boolean);
const yes = (v) => ["yes", "y", "true", "1"].includes(low(v));
const isYesNo = (v) => blank(v) || ["yes", "y", "true", "1", "no", "n", "false", "0"].includes(low(v));
const pick = (list, v) => (list || []).find((x) => low(x) === low(v));

/** Example rows for the template: one design in two colours. */
export const DESIGN_TEMPLATE_ROWS = [
  {
    design_sku: "", design: "Raha (EXAMPLE - DELETE BEFORE IMPORT)", store_category: "All Stores", base_price: "37500", no_discount_amount: "0",
    sizes: "XS|S|M|L|XL|2XL", collections: "", genders: "Women", categories: "", on_sale: "no", advance_standard_pct: "", advance_custom_pct: "",
    design_image_url: "", colour: "Burnt Orange", colour_image_url: "https://cdn.shopify.com/s/files/example-orange.jpg",
    fabric_options: "", top_options: "Kurta|Long Kurta", bottom_options: "Palazzo|Salwar", dupatta_options: "Dupatta|Without Dupatta", extra_options: "", add_on_extras: "",
    combinations_off: "Long Kurta, Palazzo, Without Dupatta", price_rules: "top=Long Kurta:+2000; size=2XL:+1500",
  },
  { design_sku: "", design: "Raha (EXAMPLE - DELETE BEFORE IMPORT)", colour: "Mint Green", colour_image_url: "" },
];

export const GUIDE_MARK = "#";
/** The guide closing the template: rows starting with # in the design column, skipped on upload. */
export const designGuideRows = () => DESIGN_GUIDE.map((text) => ({ design: `${GUIDE_MARK} ${text}` }));
const DESIGN_GUIDE = [
  "One row per colour of a design. Design columns may be left blank on a design's later rows; if filled, they must match its first row.",
  "Leave design_sku blank: new designs are numbered automatically. A design that already exists is changed in the design form, not here.",
  "Lists use | between values (sizes, collections, options). Garment values must be in the form's lists; colours in the colour list.",
  "combinations_off: combinations to switch off, separated by ; with their values separated by , (e.g. Long Kurta, Palazzo, Without Dupatta). Every other mix of the options is on.",
  "extra_options: an extra that makes a combination of its own, with its own stock (e.g. a Dress with Slip). The outfit is also sold without it. To switch a mix off, add the extra at the end of its combinations_off entry.",
  "add_on_extras: extras a client can add to any combination (e.g. Potli). The order forms offer these and the extra_options only.",
  "bottom_options: add No bottom when one of the tops is sold on its own (e.g. a Dress).",
  "genders: optional, any of Women, Men, Kids (e.g. Women|Kids). categories: optional, names from the category list (Products > Categories).",
  "price_rules: separated by ; as values:amount. +2000 / -500 adds to the starting price, =48000 sets the price. Values: colour, fabric, top, bottom, dupatta, extra, size, joined by & (e.g. colour=Red&top=Kurta:=48000).",
  "on_sale: yes puts the design on the order form; blank or no saves it as a draft.",
];

/** Option values by kind, plus the old spellings that point to them (option_values.aliases). */
export function optionIndex(optionRows = []) {
  const lists = { fabric: [], top: [], bottom: [], dupatta: [], extra: [] };
  const aliases = { fabric: {}, top: {}, bottom: {}, dupatta: {}, extra: {} };
  optionRows.forEach((r) => {
    if (!lists[r.kind] || blank(r.value) || r.active === false) return;
    if (!pick(lists[r.kind], r.value)) lists[r.kind].push(clean(r.value));
    (r.aliases || []).forEach((a) => { if (!blank(a)) aliases[r.kind][low(a)] = clean(r.value); });
  });
  return { lists, aliases };
}

const parseRules = (text, design) => {
  const errors = [];
  const rules = [];
  clean(text).split(";").map(clean).filter(Boolean).forEach((entry) => {
    const at = entry.lastIndexOf(":");
    if (at < 1) { errors.push(`Price rule "${entry}" needs values:amount, e.g. top=Kurta:+2000.`); return; }
    const amountText = clean(entry.slice(at + 1));
    const m = /^([+=-])?\s*(\d+(?:\.\d+)?)$/.exec(amountText);
    if (!m) { errors.push(`Price rule "${entry}": the amount must look like +2000, -500 or =48000.`); return; }
    const match = {};
    let bad = false;
    entry.slice(0, at).split("&").map(clean).filter(Boolean).forEach((cond) => {
      const [k, ...rest] = cond.split("=");
      const key = RULE_KEYS[low(k)];
      const value = clean(rest.join("="));
      if (!key || !value) { errors.push(`Price rule "${entry}": "${cond}" should be like top=Kurta (colour, fabric, top, bottom, dupatta, extra or size).`); bad = true; return; }
      const allowed = key === "colour" ? design.colours.map((c) => c.colour) : key === "size" ? design.sizes : design.options[key];
      const hit = pick(allowed, value);
      if (!hit) { errors.push(`Price rule "${entry}": this design has no ${key} "${value}".`); bad = true; return; }
      match[key] = hit;
    });
    if (bad) return;
    const fixed = m[1] === "=";
    rules.push({ kind: fixed ? "fixed" : "add", match, amount: (m[1] === "-" ? -1 : 1) * Number(m[2]), discountExempt: "", note: "Imported" });
  });
  return { rules, errors };
};

const comboParts = (c) => OPTION_KINDS.map((k) => (k === "dupatta" ? (hasDupatta(c.dupatta) ? low(c.dupatta) : (c.dupatta ? low(NO_DUPATTA) : "")) : low(c[k]))).filter(Boolean).sort().join("|");

/**
 * Read a designs file.
 * @param parsed { headers, data } from parseCsv
 * @param ctx    { options: optionIndex(), colours: [name], designNames: [{name, store_category}],
 *                 skus: Set(upper SKU), collections: [{id, name}] }
 * @returns {{ designs: object[], fileErrors: string[] }}
 *   designs[] = { key, rows: [line], name, draft, onSale, collectionIds, notes: [text], errors: [text] }
 */
export function readDesignFile(parsed, ctx) {
  const { headers = [], data = [] } = parsed || {};
  const fileErrors = [];
  const missing = ["design", "base_price", "colour", "top_options"].filter((h) => !headers.includes(h));
  if (missing.length) {
    fileErrors.push(`The file is missing the ${missing.join(", ")} column${missing.length > 1 ? "s" : ""}. Download the template for the expected columns.`);
    return { designs: [], fileErrors };
  }
  // the template's guide lines start with # in the design column and are skipped (row numbers keep their place)
  const rows = data.map((raw, i) => ({ raw, line: i + 2 }))
    .filter(({ raw }) => !Object.values(raw).every(blank) && !clean(raw.design).startsWith(GUIDE_MARK));
  if (!rows.length) { fileErrors.push("The file has no rows."); return { designs: [], fileErrors }; }

  // group rows into designs: by design_sku if given, else name + store listing
  const groups = [];
  const byKey = new Map();
  let current = null;
  rows.forEach((r) => {
    const name = clean(r.raw.design);
    const key = !blank(r.raw.design_sku) ? `sku:${low(r.raw.design_sku)}` : name ? `name:${low(name)}|${low(r.raw.store_category || (current && current.first.store_category) || DEFAULT_STORE_CATEGORY)}` : current?.key;
    if (!key) { groups.push({ key: `row:${r.line}`, rows: [r], first: r.raw, orphan: true }); return; }
    let g = byKey.get(key);
    if (!g) { g = { key, rows: [], first: r.raw }; byKey.set(key, g); groups.push(g); }
    g.rows.push(r);
    current = g;
  });

  const takenNames = [...(ctx.designNames || [])];
  const colourNames = ctx.colours || [];
  const { lists, aliases } = ctx.options || optionIndex([]);

  const designs = groups.map((g) => {
    const errors = [];
    const notes = [];
    const head = g.first;
    const lines = g.rows.map((r) => r.line);
    const at = (r) => `Row ${r.line}`;
    if (g.orphan) return { key: g.key, rows: lines, name: "", errors: [`Row ${lines[0]}: give the design name.`], notes };

    // design columns agree on every row
    g.rows.slice(1).forEach((r) => {
      DESIGN_LEVEL.forEach((c) => {
        if (!blank(r.raw[c]) && low(r.raw[c]) !== low(head[c])) errors.push(`${at(r)}: ${c} "${clean(r.raw[c])}" differs from row ${g.rows[0].line} ("${clean(head[c])}"). Every row of a design must match, or be left blank.`);
      });
    });

    if (/DELETE BEFORE IMPORT/i.test(head.design)) errors.push("This is the template's example design. Delete it, or put your own design in its place.");
    if (!blank(head.design_sku)) {
      errors.push(ctx.skus?.has(clean(head.design_sku).toUpperCase())
        ? `${clean(head.design_sku)} already exists. Change an existing design in the design form.`
        : `Leave design_sku blank for a new design: it is numbered automatically.`);
    }

    const store = blank(head.store_category) ? DEFAULT_STORE_CATEGORY : listingFrom(head.store_category);
    if (!store) errors.push(`store_category "${clean(head.store_category)}" is not one of ${STORE_CATEGORIES.join(", ")}.`);

    const sizes = [];
    pipes(head.sizes).forEach((s) => {
      const hit = pick(DESIGN_SIZES, s);
      if (!hit) errors.push(`Size "${s}" is not one of ${DESIGN_SIZES.join(", ")}.`);
      else if (!sizes.includes(hit)) sizes.push(hit);
    });
    const orderedSizes = DESIGN_SIZES.filter((s) => sizes.includes(s));

    const options = { fabric: [], top: [], bottom: [], dupatta: [], extra: [] };
    OPTION_KINDS.forEach((k) => {
      pipes(head[OPTION_COLUMN[k]]).forEach((v) => {
        let hit = pick(NO_PART[k] ? [...lists[k], NO_PART[k]] : lists[k], v);
        if (!hit && aliases[k][low(v)]) { hit = aliases[k][low(v)]; notes.push(`${k} "${v}" read as "${hit}".`); }
        if (!hit) errors.push(`${k} "${v}" is not in the ${k} list. Check the spelling, or add it in the design form first.`);
        else if (!pick(options[k], hit)) options[k].push(hit);
      });
    });

    const addOns = [];
    pipes(head.add_on_extras).forEach((v) => {
      const hit = pick(lists.extra, v);
      if (!hit) errors.push(`add_on_extras "${v}" is not in the extras list. Check the spelling, or add it in the design form first.`);
      else if (!pick(addOns, hit)) addOns.push(hit);
    });

    if (!isYesNo(head.on_sale)) errors.push("on_sale must be yes or no.");
    const nums = {};
    [["base_price", true], ["no_discount_amount", false], ["advance_standard_pct", false], ["advance_custom_pct", false]].forEach(([c, required]) => {
      if (blank(head[c])) { nums[c] = required ? NaN : ""; return; }
      const n = Number(String(head[c]).replace(/[,₹\s]/g, ""));
      if (!Number.isFinite(n)) errors.push(`${c} "${clean(head[c])}" is not a number.`);
      nums[c] = n;
    });

    const collectionIds = [];
    pipes(head.collections).forEach((name) => {
      const c = (ctx.collections || []).find((x) => low(x.name) === low(name));
      if (!c) errors.push(`No collection called "${name}". Create it in the design form first.`);
      else if (!collectionIds.includes(c.id)) collectionIds.push(c.id);
    });

    const genders = [];
    pipes(head.genders).forEach((v) => {
      const hit = pick(GENDERS, v);
      if (!hit) errors.push(`genders "${v}" is not one of ${GENDERS.join(", ")}.`);
      else if (!genders.includes(hit)) genders.push(hit);
    });
    const categories = [];
    pipes(head.categories).forEach((v) => {
      const hit = pick(ctx.tags?.categories, v);
      if (!hit) errors.push(`No category called "${v}". Add it first: Products, then Categories.`);
      else if (!categories.includes(hit)) categories.push(hit);
    });

    const colours = [];
    g.rows.forEach((r) => {
      if (blank(r.raw.colour)) { errors.push(`${at(r)}: colour is required.`); return; }
      const hit = pick(colourNames, r.raw.colour);
      if (!hit) { errors.push(`${at(r)}: colour "${clean(r.raw.colour)}" is not in the colour list.`); return; }
      if (colours.some((c) => low(c.colour) === low(hit))) { errors.push(`${at(r)}: colour ${hit} is listed twice for this design.`); return; }
      colours.push({ colour: hit, topColor: null, bottomColor: null, dupattaColor: null, imageUrl: clean(r.raw.colour_image_url) });
    });

    const draft = {
      id: null, sku: "", name: clean(head.design), storeCategory: store || DEFAULT_STORE_CATEGORY,
      basePrice: nums.base_price, noDiscount: nums.no_discount_amount === "" ? 0 : nums.no_discount_amount,
      advanceStandard: nums.advance_standard_pct, advanceCustom: nums.advance_custom_pct,
      sizes: orderedSizes, imageUrl: clean(head.design_image_url), colours, options, addOns, off: [], rules: [],
      ...(ctx.tags?.ready ? { genders, categories } : {}),
    };

    // combinations to switch off
    const combos = buildCombos(options, []);
    clean(head.combinations_off).split(";").map(clean).filter(Boolean).forEach((entry) => {
      const want = entry.split(",").map(low).filter(Boolean).sort().join("|");
      const hit = combos.find((c) => comboParts(c) === want);
      if (!hit) errors.push(`combinations_off: "${entry}" is not a combination of this design's options.`);
      else draft.off.push(comboKey(hit));
    });

    const pr = parseRules(head.price_rules, draft);
    errors.push(...pr.errors);
    draft.rules = pr.rules;

    if (!errors.length) {
      const sameStore = takenNames.filter((n) => low(n.store_category || DEFAULT_STORE_CATEGORY) === low(draft.storeCategory)).map((n) => n.name);
      errors.push(...validateDesign(draft, { existingNames: sameStore, colourNames }));
    }
    if (!errors.length) takenNames.push({ name: draft.name, store_category: draft.storeCategory });
    return {
      key: g.key, rows: lines, name: draft.name, draft, onSale: yes(head.on_sale), collectionIds,
      combos: combos.length - draft.off.length, notes, errors: [...new Set(errors)],
    };
  });
  return { designs, fileErrors };
}

const ruleText = (r) => {
  const conds = Object.entries(r.match || {}).map(([k, v]) => `${k}=${v}`).join("&");
  const n = Number(r.amount) || 0;
  return `${conds}:${r.kind === "fixed" ? "=" : n < 0 ? "-" : "+"}${Math.abs(n)}`;
};

/**
 * Designs in the import columns (one row per colour; the design columns repeat).
 * @param designs [{ product, colours, variations, rules, collections: [name] }]
 */
export function designExportRows(designs) {
  const out = [];
  designs.forEach(({ product: p, colours = [], variations = [], rules = [], collections = [] }) => {
    const opts = optionsOf(variations);
    const onKeys = new Set(variations.filter((v) => v.active !== false).map((v) => comboKey(v)));
    const off = (variations.length ? buildCombos(opts, []) : []).filter((c) => !onKeys.has(c.key))
      .map((c) => OPTION_KINDS.map((k) => clean(c[k])).filter(Boolean).join(", "));
    const head = {
      design_sku: p.sku_id || "", design: p.name, store_category: p.store_category || DEFAULT_STORE_CATEGORY,
      base_price: Math.round(Number(p.base_price) || 0), no_discount_amount: Math.round(Number(p.discount_exempt_amount) || 0),
      sizes: (p.available_size || []).join("|"), collections: collections.join("|"), genders: (p.genders || []).join("|"), categories: (p.categories || []).join("|"), on_sale: p.is_draft ? "no" : "yes",
      advance_standard_pct: p.advance_standard_pct ?? "", advance_custom_pct: p.advance_custom_pct ?? "", design_image_url: p.image_url || "",
      fabric_options: opts.fabric.join("|"), top_options: opts.top.join("|"), bottom_options: opts.bottom.join("|"),
      dupatta_options: opts.dupatta.join("|"), extra_options: opts.extra.join("|"), add_on_extras: (p.extra_options || []).join("|"),
      combinations_off: off.join("; "), price_rules: rules.filter((r) => r.active !== false).map(ruleText).join("; "),
    };
    const live = colours.filter((c) => c.active !== false).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    (live.length ? live : [{}]).forEach((c) => out.push({ ...head, colour: c.colour || "", colour_image_url: c.image_url || "" }));
  });
  return out;
}

export const COMBINATION_COLUMNS = [
  "sku_id", "design_sku", "design", "combination", "color", "fabric", "top", "bottom", "dupatta_type", "design_extra",
  "sizes", "on_hand", "mrp", "stock_value", "status", "genders", "categories",
];

/**
 * Every design combination as the Stock Room shows it: the values a bulk
 * stock order line names it by. A combination with no colour of its own is
 * made in any of the design's colours (listed in color, separated by |).
 */
export function combinationExportRows(rows) {
  return rows.filter((r) => r.product?.design_combo).map((r) => {
    const p = r.product;
    const c = p.combo || {};
    return {
      sku_id: c.sku || "", design_sku: p.design_sku || "", design: p.design_name || "",
      combination: p.name, color: p.design_colour || (p.design_colours || []).join("|"),
      fabric: c.fabric || "", top: c.top || "", bottom: c.bottom || "",
      dupatta_type: c.dupatta || "", design_extra: c.extra || "",
      sizes: (r.stock?.sizes || []).join("|"), on_hand: r.stock?.total ?? 0, mrp: Math.round(r.price || 0), stock_value: Math.round(r.value || 0),
      status: c.active === false ? "Not sold any more" : p.is_draft ? "Draft" : p.sale_paused || p.combo_paused ? "Switched off" : r.status || "",
      genders: (p.genders || []).join("|"), categories: (p.categories || []).join("|"),
    };
  });
}
