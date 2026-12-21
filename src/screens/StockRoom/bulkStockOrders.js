// ============================================================
// Bulk stock orders — the CSV rules.
//
// Pure functions only: no Supabase, no React. The screen uses these to show a
// preview before anything is written, and db/stock_room/07_bulk_stock_orders.sql
// re-checks the same rules when it writes. The SQL is the authority; this half
// exists so a person sees every mistake in their file at once instead of one
// per attempt.
//
// THE RULES (client, 2026-09-25):
//   * EXACT MATCHES ONLY. Product, size, colour, garment option, extra, head
//     and channel must match a known value exactly — ends trimmed, letter case
//     ignored, nothing else. Nothing is guessed or auto-corrected. An error may
//     NAME a close value as a hint; it is never applied.
//   * WHOLE ORDERS, OR NOTHING. One bad line fails its whole order, so no order
//     reaches the floor missing a line. Other orders in the file are unaffected.
//   * 6 UNITS PER ORDER, counted across its lines.
//   * REPEATED LINES ARE NEVER MERGED. Two identical rows are two pieces of
//     work: same order_ref → two lines on one order; no order_ref → two orders.
//   * NO STOCK CHECKS. Made-to-order, unlimited and out-of-stock designs are
//     all valid — a stock order is a request to make or buy pieces.
// ============================================================

import { AMBAWATTA_HEAD_DESIGNATION, isAmbawattaHead } from "../../utils/ambawattaProduction";

export const MAX_UNITS_PER_ORDER = 6;
export const MAX_ORDERS_PER_FILE = 100;
export const MAX_LINES_PER_FILE = 500;

// Column order of the template and of the errors file. Order-level columns
// first, then the line, so a file reads left to right the way an order does.
export const BULK_COLUMNS = [
  "channel", "order_ref", "production_head", "order_flag", "urgent_reason", "comments", "delivery_notes",
  "sku_id", "design", "size", "quantity", "color",
  "top", "top_color", "bottom", "bottom_color",
  "includes_dupatta", "dupatta_type", "dupatta_color", "design_extra", "extras", "category",
  "delivery_date", "notes",
];

// Values that must appear exactly on an order's every row: they describe the
// ORDER, so two rows disagreeing is a mistake we cannot resolve.
const ORDER_LEVEL = ["channel", "production_head", "order_flag", "urgent_reason", "comments", "delivery_notes"];

export const CHANNELS = [
  { value: "retail", label: "Retail stock (SB-STOCK-…)" },
  { value: "b2b", label: "B2B stock (SB-B2BSTOCK-…)" },
  { value: "ambawatta", label: "Ambawatta stock (SB-AMBSTOCK-…)" },
];

// Ambawatta stock is made by the Ambawatta production team only, and that team
// makes no other stock: channel "ambawatta" always goes to the Ambawatta
// Production Head (a blank head is filled in), and that head takes no other
// channel. db/meeting_points/r53_03_ambawatta_stock_channel.sql applies the same rule.
const channelList = () => CHANNELS.map((c) => c.value).join(", ").replace(/, ([^,]*)$/, " or $1");

const clean = (v) => String(v ?? "").trim();
const same = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();
const isBlank = (v) => clean(v) === "";

// A garment option that is really absent. Mirrors hasGarmentOption()
// (barcodeService.js): staff type "NA" for a line with no top or bottom, and a
// phantom barcode for one blocks the whole order at packaging.
const ABSENT = ["na", "n/a", "n.a.", "none", "-"];
export const isAbsentOption = (v) => isBlank(v) || ABSENT.includes(clean(v).toLowerCase());

// The one place a list is searched. Exact, case-insensitive, and it returns the
// LIBRARY's spelling so the order stores the canonical value.
export const matchExact = (list, value) => {
  const hit = (list || []).find((x) => same(x, value));
  return hit === undefined ? null : hit;
};

// A hint for the message only — never applied. Deliberately crude: the first
// value sharing the first two letters, nearest in length. It helps a person
// spot a typo; it does not let the import "fix" one.
export const hintFor = (list, value) => {
  const v = clean(value).toLowerCase();
  if (v.length < 2) return null;
  const near = (list || [])
    .filter((x) => clean(x).toLowerCase().slice(0, 2) === v.slice(0, 2))
    .sort((a, b) => Math.abs(a.length - v.length) - Math.abs(b.length - v.length) || a.localeCompare(b));
  return near[0] || null;
};

const notFound = (what, value, list) => {
  const hint = hintFor(list, value);
  return `${what} "${clean(value)}" was not found.` +
    (hint ? ` Did you mean ${hint}? The value must match exactly.` : " The value must match exactly.");
};

// Sizes a design can be ordered in: LXRTS from its size rows, everything else
// from available_size. Stock is deliberately not consulted.
export const sizesForProduct = (row) => {
  const product = row?.product || row || {};
  if (product.sync_enabled && row?.variantSizes) return row.variantSizes.filter(Boolean);
  return (Array.isArray(product.available_size) ? product.available_size : []).filter(Boolean);
};

const asList = (v) => (Array.isArray(v) ? v.filter(Boolean).map(clean) : []);

/**
 * Parse the `extras` cell: "Potli:Gold; Belt:Ivory" -> [{name, color}].
 * A pair without a colour is reported, because every extra becomes its own
 * barcoded piece and a piece needs a colour like any other.
 */
export const parseExtras = (cell) => {
  if (isBlank(cell)) return [];
  return clean(cell).split(";").map((part) => {
    const [name, ...rest] = part.split(":");
    return { name: clean(name), color: clean(rest.join(":")) };
  }).filter((e) => e.name !== "");
};

// ---- design combinations (11 Dec 2026) ----
// A design's combinations are Stock Room rows with product.design_combo. One
// listed per colour has its own SKU; one made in every colour carries the
// design's SKU. A line names a combination by its own SKU, or by the design's
// SKU (or name) plus colour, top, bottom, dupatta_type and design_extra.
const NO_DUPATTA_WORDS = ["", "without dupatta", "no dupatta", "none", "na", "n/a"];
export const comboHasDupatta = (v) => !NO_DUPATTA_WORDS.includes(clean(v).toLowerCase());
const optionOf = (v) => (isAbsentOption(v) ? "" : clean(v).toLowerCase());
const comboText = (c) => [c.top, c.bottom, comboHasDupatta(c.dupatta) ? c.dupatta : "no dupatta", c.extra].filter((x) => clean(x)).join(", ");

/**
 * Which row a line means.
 * @returns {{ row?, design?: {sku, name, combos}, error? }}
 */
export function findLineRow(rows, raw) {
  const all = rows || [];
  const combos = all.filter((r) => r.product?.design_combo);
  const old = all.filter((r) => !r.product?.design_combo);
  if (!isBlank(raw.sku_id)) {
    const own = combos.filter((r) => same(r.product.combo?.sku, raw.sku_id));
    if (own.length === 1) return { row: own[0] };          // a combination's own SKU (wins over an old product with that SKU)
    const ofDesign = combos.filter((r) => same(r.product.design_sku, raw.sku_id));
    if (ofDesign.length) return { design: { sku: ofDesign[0].product.design_sku, name: ofDesign[0].product.design_name, combos: ofDesign } };
    const hits = old.filter((r) => same(r.product.sku_id, raw.sku_id));
    if (!hits.length) return { error: `no product with SKU "${clean(raw.sku_id)}".` };
    return { row: hits[0] };
  }
  if (!isBlank(raw.design)) {
    const ofDesign = combos.filter((r) => same(r.product.design_name, raw.design));
    const designSkus = [...new Set(ofDesign.map((r) => r.product.design_sku))];
    if (designSkus.length > 1) return { error: `design "${clean(raw.design)}" is the name of more than one design. Use the SKU.` };
    if (ofDesign.length) return { design: { sku: designSkus[0], name: ofDesign[0].product.design_name, combos: ofDesign } };
    const named = combos.filter((r) => same(r.product.name, raw.design));
    if (named.length === 1) return { row: named[0] };
    const hits = old.filter((r) => same(r.product.name, raw.design));
    if (hits.length > 1) return { error: `design "${clean(raw.design)}" matches more than one product. Use the SKU.` };
    if (!hits.length) return { error: notFound("design", raw.design, [...new Set([...combos.map((r) => r.product.design_name), ...old.map((r) => r.product.name)])]) };
    return { row: hits[0] };
  }
  return { error: "give a sku_id (or a design name)." };
}

/** The combination of a design a line describes, by its values. */
export function pickCombination(design, raw, colour) {
  const wantDupatta = same(raw.includes_dupatta, "yes") || same(raw.includes_dupatta, "true");
  const saidNo = same(raw.includes_dupatta, "no") || same(raw.includes_dupatta, "false");
  const fits = design.combos.filter((r) => {
    const c = r.product.combo || {};
    if (optionOf(c.top) !== optionOf(raw.top)) return false;
    if (optionOf(c.bottom) !== optionOf(raw.bottom)) return false;
    if (optionOf(c.extra) !== optionOf(raw.design_extra)) return false;
    if (!isBlank(raw.dupatta_type)) {
      if (comboHasDupatta(raw.dupatta_type) ? !same(c.dupatta, raw.dupatta_type) : comboHasDupatta(c.dupatta)) return false;
    } else if (wantDupatta && !comboHasDupatta(c.dupatta)) return false;
    else if ((saidNo || isBlank(raw.includes_dupatta)) && comboHasDupatta(c.dupatta)) return false;
    // its colour, or made in every colour
    return !r.product.design_colour || same(r.product.design_colour, colour);
  });
  // the colour's own row wins over one made in every colour (as the order form)
  const coloured = fits.filter((r) => r.product.design_colour);
  const list = coloured.length ? coloured : fits;
  if (list.length === 1) {
    if (list[0].product.combo?.active === false) return { error: `${list[0].product.name.replace(/ \(switched off\)$/, "")} is switched off. Switch it on in the design form to order it.` };
    return { row: list[0] };
  }
  if (list.length > 1) return { error: `${design.name} has ${list.length} combinations like this (${list.slice(0, 3).map((r) => comboText(r.product.combo || {})).join(" · ")}). Give dupatta_type and design_extra, or use the combination's SKU.` };
  const listed = [...new Set(design.combos.filter((r) => r.product.combo?.active !== false && (!r.product.design_colour || same(r.product.design_colour, colour)))
    .map((r) => comboText(r.product.combo || {})))];
  return { error: `${design.name} in ${colour} has no listed combination ${[clean(raw.top), clean(raw.bottom), clean(raw.dupatta_type) || (wantDupatta ? "with dupatta" : "no dupatta"), clean(raw.design_extra)].filter(Boolean).join(", ")}. Listed: ${listed.slice(0, 6).join(" · ") || "none"}${listed.length > 6 ? " …" : ""}. A stock order makes listed combinations only.` };
}

/**
 * Validate one file and group it into orders.
 *
 * @param {{headers: string[], data: object[]}} parsed  from parseCsv()
 * @param {object} ctx
 *   ctx.rows          catalogue rows: { product, variantSizes? }
 *   ctx.colors        [{name, hex}]
 *   ctx.dupattaColors [name]
 *   ctx.extras        [name]
 *   ctx.heads         [{name, designation}]
 *   ctx.today         "YYYY-MM-DD" in IST (so "today" means the user's today)
 * @returns {{orders: object[], failures: object[], fileErrors: string[], counts: object}}
 *   orders    ready for the RPC — only orders whose every line is valid
 *   failures  [{ row, raw, error }] one per failed source row
 */
export function validateBulkFile(parsed, ctx) {
  const { headers = [], data: allRows = [] } = parsed || {};
  const fileErrors = [];

  const missing = ["channel", "quantity", "color", "delivery_date"].filter((h) => !headers.includes(h));
  if (missing.length) {
    fileErrors.push(`The file is missing the ${missing.join(", ")} column${missing.length > 1 ? "s" : ""}. Download the template to see the expected columns.`);
    return { orders: [], failures: [], fileErrors, counts: empty() };
  }

  // The template ends with a guide block listing the accepted values. Those
  // lines start with "#", so the file can be filled in and uploaded exactly as
  // downloaded, guide and all. Their position is kept, so a row number in an
  // error always matches the row number in the person's spreadsheet.
  const data = allRows
    .map((raw, i) => ({ raw, sourceRow: i + 2 }))   // +1 header, +1 for 1-based rows
    .filter(({ raw }) => !isGuideRow(raw));

  if (!data.length) {
    fileErrors.push("The file has no rows.");
    return { orders: [], failures: [], fileErrors, counts: empty() };
  }
  if (data.length > MAX_LINES_PER_FILE) {
    fileErrors.push(`A file may hold up to ${MAX_LINES_PER_FILE} lines. This one has ${data.length}.`);
    return { orders: [], failures: [], fileErrors, counts: empty() };
  }

  const colorNames = (ctx.colors || []).map((c) => c.name).filter(Boolean);
  const dupattaNames = (ctx.dupattaColors || []).filter(Boolean);
  const extraNames = (ctx.extras || []).filter(Boolean);
  const headNames = (ctx.heads || []).flatMap((h) => [h.name, h.designation]).filter(Boolean);

  // ---- group rows into orders, keeping the file's own order ----
  const groups = [];
  const byRef = new Map();
  data.forEach(({ raw, sourceRow }) => {
    const ref = clean(raw.order_ref);
    let group;
    if (ref === "") {
      group = { ref: "", key: `__row_${sourceRow}`, rows: [] };   // its own order
      groups.push(group);
    } else if (byRef.has(ref.toLowerCase())) {
      group = byRef.get(ref.toLowerCase());
    } else {
      group = { ref, key: ref.toLowerCase(), rows: [] };
      byRef.set(ref.toLowerCase(), group);
      groups.push(group);
    }
    group.rows.push({ sourceRow, raw });
  });

  if (groups.length > MAX_ORDERS_PER_FILE) {
    fileErrors.push(`A file may raise up to ${MAX_ORDERS_PER_FILE} orders. This one would raise ${groups.length}.`);
    return { orders: [], failures: [], fileErrors, counts: empty() };
  }

  const orders = [];
  const failures = [];

  for (const group of groups) {
    const label = group.ref || `row ${group.rows[0].sourceRow}`;
    const head = group.rows[0].raw;

    // -- order level: every row must agree, then the values must be valid --
    let orderError = null;
    for (const field of ORDER_LEVEL) {
      const differing = group.rows.find((r) => !same(r.raw[field], head[field]));
      if (differing) {
        orderError = `Rows ${group.rows[0].sourceRow} and ${differing.sourceRow} of order ${label} give different ${field.replace(/_/g, " ")} values. Every row of one order must match.`;
        break;
      }
    }

    if (!orderError) {
      const channel = clean(head.channel).toLowerCase();
      if (!CHANNELS.some((c) => c.value === channel)) {
        orderError = `Order ${label}: channel "${clean(head.channel)}" is not valid. Use ${channelList()}.`;
      }
    }

    let headDesignation = null;
    if (!orderError && !isBlank(head.production_head)) {
      const hit = (ctx.heads || []).find((h) => same(h.name, head.production_head) || same(h.designation, head.production_head));
      if (!hit) orderError = `Order ${label}: ${notFound("production head", head.production_head, headNames)}`;
      else headDesignation = hit.designation;
    }
    if (!orderError) {
      const ambawattaChannel = same(head.channel, "ambawatta");
      if (ambawattaChannel && headDesignation && !isAmbawattaHead(headDesignation)) {
        orderError = `Order ${label}: channel ambawatta is made by the Ambawatta Production Head. Leave production_head blank or use Mehreen Islam.`;
      } else if (!ambawattaChannel && isAmbawattaHead(headDesignation)) {
        orderError = `Order ${label}: Ambawatta stock uses channel ambawatta, not ${clean(head.channel).toLowerCase()}.`;
      } else if (ambawattaChannel) {
        headDesignation = AMBAWATTA_HEAD_DESIGNATION;
      }
    }

    let flag = "Normal";
    if (!orderError && !isBlank(head.order_flag)) {
      if (same(head.order_flag, "Urgent")) flag = "Urgent";
      else if (!same(head.order_flag, "Normal")) orderError = `Order ${label}: order_flag must be Normal or Urgent.`;
    }
    if (!orderError && flag === "Urgent" && isBlank(head.urgent_reason)) {
      orderError = `Order ${label}: an urgent order needs urgent_reason.`;
    }

    // -- lines --
    const lines = [];
    const lineErrors = [];
    let units = 0;

    if (!orderError) {
      for (const { sourceRow, raw } of group.rows) {
        const err = (msg) => { lineErrors.push({ row: sourceRow, raw, error: `Row ${sourceRow}: ${msg}` }); };

        // product: an old product, a design combination by its own SKU, or a design + the combination's values
        const found = findLineRow(ctx.rows, raw);
        if (found.error) { err(found.error); continue; }
        let row = found.row || null;
        let lineColour = null;
        if (found.design) {
          // design SKU or name: the colour and values pick the combination
          if (isBlank(raw.color)) { err("color is required."); continue; }
          const designColours = found.design.combos[0].product.design_colours || [];
          lineColour = matchExact(designColours.length ? designColours : colorNames, raw.color);
          if (!lineColour) { err(`${found.design.name} is not made in "${clean(raw.color)}". Its colours: ${designColours.join(", ") || "none listed"}.`); continue; }
          const pickedCombo = pickCombination(found.design, raw, lineColour);
          if (pickedCombo.error) { err(pickedCombo.error); continue; }
          row = pickedCombo.row;
        } else if (row.product.design_combo) {
          // a combination's own SKU: the row's values, if given, must be the combination's
          const c = row.product.combo || {};
          if (c.active === false) { err(`${row.product.name.replace(/ \(switched off\)$/, "")} is switched off. Switch it on in the design form to order it.`); continue; }
          const clash = [["top", c.top], ["bottom", c.bottom], ["design_extra", c.extra]].find(([k, v]) => !isBlank(raw[k]) && optionOf(raw[k]) !== optionOf(v));
          if (clash) { err(`SKU ${clean(raw.sku_id)} is ${row.product.name}: its ${clash[0].replace("_", " ")} is ${clash[1] || "none"}, not "${clean(raw[clash[0]])}". Leave it blank or match it.`); continue; }
          if (!isBlank(raw.dupatta_type) && (comboHasDupatta(raw.dupatta_type) ? !same(raw.dupatta_type, c.dupatta) : comboHasDupatta(c.dupatta))) { err(`SKU ${clean(raw.sku_id)} is ${row.product.name}: its dupatta is ${c.dupatta || "none"}.`); continue; }
          const own = row.product.design_colour;
          if (own) {
            if (!isBlank(raw.color) && !same(raw.color, own)) { err(`SKU ${clean(raw.sku_id)} is the ${own} combination, not ${clean(raw.color)}.`); continue; }
            lineColour = own;
          } else {
            if (isBlank(raw.color)) { err("color is required."); continue; }
            lineColour = matchExact(row.product.design_colours || [], raw.color);
            if (!lineColour) { err(`${row.product.design_name} is not made in "${clean(raw.color)}".`); continue; }
          }
        }
        const product = row.product;
        const combo = product.design_combo ? (product.combo || {}) : null;

        // size — real sizes only, stock never consulted
        const sizes = sizesForProduct(row);
        let size = "";
        if (sizes.length === 0) {
          size = "";                                    // design has no sizes: "One size"
        } else if (isBlank(raw.size)) {
          err(`size is required. ${product.name} has sizes: ${sizes.join(", ")}.`); continue;
        } else {
          const hit = matchExact(sizes, raw.size);
          if (!hit) { err(`${product.name} has no size "${clean(raw.size)}". Its sizes are: ${sizes.join(", ")}.`); continue; }
          size = hit;
        }

        // quantity
        const qty = Number(clean(raw.quantity));
        if (!Number.isInteger(qty) || qty < 1) { err("quantity must be a whole number of 1 or more."); continue; }
        units += qty;

        // delivery date — never defaulted
        if (isBlank(raw.delivery_date)) { err("delivery_date is required."); continue; }
        const date = clean(raw.delivery_date);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
          err(`delivery_date "${date}" is not a date. Use YYYY-MM-DD.`); continue;
        }
        if (ctx.today && date < ctx.today) { err(`delivery date ${date} is in the past.`); continue; }

        // colours — required on every line (a combination's own SKU gives its colour)
        if (!combo && isBlank(raw.color)) { err("color is required."); continue; }
        const color = matchExact(colorNames, combo ? lineColour : raw.color);
        if (!color) { err(notFound("colour", combo ? lineColour : raw.color, colorNames)); continue; }

        // garment options must belong to this design, and carry their colour
        const tops = asList(product.top_options);
        const bottoms = asList(product.bottom_options);
        let top = null, topColor = null, bottom = null, bottomColor = null;

        if (combo) {
          // the combination's garments; their colours default to the line's colour, as on the order form
          const pieceColour = (field) => (isBlank(raw[field]) ? color : matchExact(colorNames, raw[field]));
          if (clean(combo.top)) { top = combo.top; topColor = pieceColour("top_color"); if (!topColor) { err(notFound("top colour", raw.top_color, colorNames)); continue; } }
          if (clean(combo.bottom)) { bottom = combo.bottom; bottomColor = pieceColour("bottom_color"); if (!bottomColor) { err(notFound("bottom colour", raw.bottom_color, colorNames)); continue; } }
        } else if (!isAbsentOption(raw.top)) {
          top = matchExact(tops, raw.top);
          if (!top) { err(`"${clean(raw.top)}" is not a top option for ${product.name}.${hintFor(tops, raw.top) ? ` Did you mean ${hintFor(tops, raw.top)}?` : ""}`); continue; }
          if (isBlank(raw.top_color)) { err("top_color is required when top is given."); continue; }
          topColor = matchExact(colorNames, raw.top_color);
          if (!topColor) { err(notFound("top colour", raw.top_color, colorNames)); continue; }
        }
        if (!combo && !isAbsentOption(raw.bottom)) {
          bottom = matchExact(bottoms, raw.bottom);
          if (!bottom) { err(`"${clean(raw.bottom)}" is not a bottom option for ${product.name}.${hintFor(bottoms, raw.bottom) ? ` Did you mean ${hintFor(bottoms, raw.bottom)}?` : ""}`); continue; }
          if (isBlank(raw.bottom_color)) { err("bottom_color is required when bottom is given."); continue; }
          bottomColor = matchExact(colorNames, raw.bottom_color);
          if (!bottomColor) { err(notFound("bottom colour", raw.bottom_color, colorNames)); continue; }
        }

        // dupatta — its own barcode, so it needs its own colour (a combination says whether it has one)
        if (!isBlank(raw.includes_dupatta) && !same(raw.includes_dupatta, "yes") && !same(raw.includes_dupatta, "true")
            && !same(raw.includes_dupatta, "no") && !same(raw.includes_dupatta, "false")) {
          err("includes_dupatta must be yes or no."); continue;
        }
        const wantsDupatta = combo ? comboHasDupatta(combo.dupatta) : (same(raw.includes_dupatta, "yes") || same(raw.includes_dupatta, "true"));
        if (combo && !isBlank(raw.includes_dupatta) && (same(raw.includes_dupatta, "yes") || same(raw.includes_dupatta, "true")) !== wantsDupatta) {
          err(`${product.name} ${wantsDupatta ? "has" : "has no"} dupatta: includes_dupatta must be ${wantsDupatta ? "yes" : "no"} or blank.`); continue;
        }
        if (!combo && (!isBlank(raw.dupatta_type) || !isBlank(raw.design_extra))) {
          err("dupatta_type and design_extra are for new designs only. Leave them blank for this product."); continue;
        }
        let dupattaColor = null;
        if (wantsDupatta) {
          if (isBlank(raw.dupatta_color)) { err("dupatta_color is required when the line includes a dupatta."); continue; }
          dupattaColor = matchExact(dupattaNames, raw.dupatta_color);
          if (!dupattaColor) { err(notFound("dupatta colour", raw.dupatta_color, dupattaNames)); continue; }
        }

        // extras — each becomes its own piece
        const extrasIn = parseExtras(raw.extras);
        const extras = [];
        let extraFailed = false;
        for (const e of extrasIn) {
          const name = matchExact(extraNames, e.name);
          if (!name) { err(notFound("extra", e.name, extraNames)); extraFailed = true; break; }
          if (isBlank(e.color)) { err(`the colour for extra "${name}" is required. Write it as ${name}:Colour.`); extraFailed = true; break; }
          const ec = matchExact(colorNames, e.color);
          if (!ec) { err(notFound(`colour for extra "${name}"`, e.color, colorNames)); extraFailed = true; break; }
          extras.push({ name, color: ec });
        }
        if (extraFailed) continue;

        if (!isBlank(raw.category) && !same(raw.category, "Women") && !same(raw.category, "Kids")) {
          err("category must be Women or Kids."); continue;
        }

        lines.push({
          source_row: sourceRow,
          sku_id: product.sku_id || null,
          design: product.sku_id ? null : product.name,
          // a design combination: the server writes it on the order line so received pieces land on it
          ...(combo ? {
            sku_id: combo.sku || product.design_sku || null, design: null,
            design_id: product.design_product_id, variation_id: product.variation_id,
            dupatta_type: comboHasDupatta(combo.dupatta) ? combo.dupatta : null, design_extra: clean(combo.extra) || null,
          } : {}),
          size,
          quantity: qty,
          color,
          top, top_color: topColor,
          bottom, bottom_color: bottomColor,
          includes_dupatta: wantsDupatta,
          dupatta_color: dupattaColor,
          extras,
          category: same(raw.category, "Kids") ? "Kids" : "Women",
          delivery_date: date,
          notes: isBlank(raw.notes) ? null : clean(raw.notes),
          // preview only — not sent to the server
          _product: { id: product.id, name: product.name },
        });
      }

      if (!lineErrors.length && units > MAX_UNITS_PER_ORDER) {
        orderError = `Order ${label}: asks for ${units} units. An order may hold up to ${MAX_UNITS_PER_ORDER} units across its lines.`;
      }
    }

    // -- whole orders, or nothing --
    if (orderError) {
      group.rows.forEach(({ sourceRow, raw }) => failures.push({ row: sourceRow, raw, error: orderError }));
      continue;
    }
    if (lineErrors.length) {
      const first = lineErrors[0];
      group.rows.forEach(({ sourceRow, raw }) => {
        const own = lineErrors.find((e) => e.row === sourceRow);
        failures.push({
          row: sourceRow,
          raw,
          error: own ? own.error : `Not created — another line in order ${label} failed (row ${first.row}).`,
        });
      });
      continue;
    }

    orders.push({
      order_ref: group.ref || null,
      channel: clean(head.channel).toLowerCase(),
      production_head: headDesignation,
      order_flag: flag,
      urgent_reason: isBlank(head.urgent_reason) ? null : clean(head.urgent_reason),
      comments: isBlank(head.comments) ? null : clean(head.comments),
      delivery_notes: isBlank(head.delivery_notes) ? null : clean(head.delivery_notes),
      lines,
    });
  }

  failures.sort((a, b) => a.row - b.row);
  return {
    orders,
    failures,
    fileErrors,
    counts: {
      rows: data.length,
      orders: orders.length,
      lines: orders.reduce((n, o) => n + o.lines.length, 0),
      units: orders.reduce((n, o) => n + o.lines.reduce((u, l) => u + l.quantity, 0), 0),
      failedRows: failures.length,
      failedOrders: groups.length - orders.length,
    },
  };
}

function empty() {
  return { rows: 0, orders: 0, lines: 0, units: 0, failedRows: 0, failedOrders: 0 };
}

// The payload the RPC takes: the preview-only fields are dropped here so the
// server never sees anything it did not ask for.
export const toRpcOrders = (orders) => orders.map((o) => ({
  ...o,
  lines: o.lines.map(({ _product, ...line }) => line),
}));

// ---------------- the files ----------------

/** Failed rows: the file's own columns, plus where and why. */
export const errorRows = (failures) => failures.map(({ row, raw, error }) => ({
  ...BULK_COLUMNS.reduce((acc, h) => ({ ...acc, [h]: raw[h] ?? "" }), {}),
  error_row: row,
  error,
}));

export const ERROR_COLUMNS = [...BULK_COLUMNS, "error_row", "error"];

export const SUMMARY_COLUMNS = [
  "order_no", "order_id", "order_ref", "channel", "line_no",
  "sku_id", "design", "size", "quantity", "color",
  "top", "top_color", "bottom", "bottom_color",
  "includes_dupatta", "dupatta_color", "extras", "category",
  "delivery_date", "production_head", "order_flag", "urgent_reason",
  "notes", "comments", "delivery_notes",
  "barcodes", "pieces", "source_row", "batch_id", "created_at", "created_by",
];

/**
 * Summary of what was created: one row per created line, carrying the order
 * number and the tags the warehouse will scan.
 *
 * @param created  the RPC's created[] — { order_ref, order_no, order_id, barcodes[] }
 * @param orders   the same orders that were sent, for the line detail
 * @param meta     { batch_id, created_at, created_by }
 */
export function summaryRows(created, orders, meta = {}) {
  const sent = new Map(orders.map((o) => [String(o.order_ref ?? "") + "|" + o.lines[0]?.source_row, o]));
  const out = [];
  (created || []).forEach((c) => {
    const order = orders.find((o) =>
      (o.order_ref ?? null) === (c.order_ref ?? null) &&
      (c.rows ? o.lines.some((l) => c.rows.includes(l.source_row)) : true))
      || sent.get(String(c.order_ref ?? "") + "|" + (c.rows || [])[0]);
    if (!order) return;
    order.lines.forEach((line, i) => {
      out.push({
        order_no: c.order_no,
        order_id: c.order_id,
        order_ref: order.order_ref || "",
        channel: order.channel,
        line_no: i + 1,
        sku_id: line.sku_id || "",
        design: line._product?.name || line.design || "",
        size: line.size || "",
        quantity: line.quantity,
        color: line.color,
        top: line.top || "",
        top_color: line.top_color || "",
        bottom: line.bottom || "",
        bottom_color: line.bottom_color || "",
        includes_dupatta: line.includes_dupatta ? "yes" : "no",
        dupatta_color: line.dupatta_color || "",
        extras: (line.extras || []).map((e) => `${e.name}:${e.color}`).join("; "),
        category: line.category,
        delivery_date: line.delivery_date,
        production_head: order.production_head || "",
        order_flag: order.order_flag,
        urgent_reason: order.urgent_reason || "",
        notes: line.notes || "",
        comments: order.comments || "",
        delivery_notes: order.delivery_notes || "",
        // Barcodes are minted per ORDER; the line they belong to is visible in
        // the tag itself (…-TOP2 is product 2), so the order's set is listed.
        barcodes: (c.barcodes || []).join("; "),
        pieces: (c.barcodes || []).length,
        source_row: line.source_row,
        batch_id: meta.batch_id || "",
        created_at: meta.created_at || "",
        created_by: meta.created_by || "",
      });
    });
  });
  return out;
}

// ---------------- the guide block in the template ----------------

// A guide line is marked in the first column so the parser can skip it. The
// template can then be filled in and uploaded exactly as downloaded.
export const GUIDE_MARK = "#";
export const isGuideRow = (raw) => String(raw?.channel ?? "").trim().startsWith(GUIDE_MARK);

// Long lists (every SKU, every colour) would bury the file, so they are cut off
// with a pointer to the reference list, which holds all of them.
const LIST_LIMIT = 12;
const listOf = (values, { limit = LIST_LIMIT } = {}) => {
  const all = [...new Set((values || []).map((v) => String(v).trim()).filter(Boolean))];
  if (!all.length) return "(none set up yet)";
  const shown = all.slice(0, limit).join(" | ");
  return all.length > limit ? `${shown} | …and ${all.length - limit} more (see the reference list)` : shown;
};

/**
 * The guide rows that close the template: what each column means and, for the
 * columns checked against the system, exactly which values are accepted.
 *
 * Nothing in the import is guessed, so this is the list people work from. It is
 * built from the same catalogue the validation uses, so it cannot go stale.
 */
export function guideRows(ctx = {}) {
  const products = (ctx.rows || []).map((r) => r.product).filter((p) => p && !p.design_combo);
  const combos = (ctx.rows || []).map((r) => r.product).filter((p) => p && p.design_combo && p.combo?.active !== false);
  const designSkus = [...new Set(combos.filter((p) => !p.combo?.sku).map((p) => `${p.design_sku} (${p.design_name})`))];
  const ownSkus = combos.filter((p) => p.combo?.sku).map((p) => p.combo.sku);
  const sizes = (ctx.rows || []).flatMap((r) => sizesForProduct(r));
  const tops = products.flatMap((p) => asList(p.top_options));
  const bottoms = products.flatMap((p) => asList(p.bottom_options));

  const lines = [
    "HOW TO FILL THIS IN — these lines are ignored when you upload, so leave them in place.",
    "",
    "One row is one line of an order. Rows sharing an order_ref become ONE order with several lines.",
    "Leave order_ref blank and that row is an order on its own. Repeated rows are never merged.",
    `An order may hold up to ${MAX_UNITS_PER_ORDER} units across its lines. A file may hold up to ${MAX_LINES_PER_FILE} lines and ${MAX_ORDERS_PER_FILE} orders.`,
    "Values are matched EXACTLY (spaces at the ends are trimmed, upper/lower case does not matter).",
    "Nothing is corrected for you: a value that does not match fails its whole order.",
    "",
    "MUST MATCH A SYSTEM VALUE",
    `channel — required, one of: ${CHANNELS.map((c) => c.value).join(" | ")}`,
    `production_head — optional, one of: ${listOf((ctx.heads || []).map((h) => h.name))}. Leave blank to let the channel decide.`,
    "sku_id — required (or design). Three kinds:",
    `   • a design combination's own SKU — the combination is fixed by it; color / top / bottom may be left blank: ${listOf(ownSkus)}`,
    `   • a design's SKU — then color, top, bottom, dupatta_type and design_extra say which listed combination: ${listOf(designSkus)}`,
    `   • an old product's SKU (the old catalogue): ${listOf(products.map((p) => p.sku_id))}`,
    "   A SKU that is both a combination's and an old product's means the combination.",
    `design — only when sku_id is blank. A design's exact name (then as a design's SKU) or an old product's: ${listOf([...new Set(combos.map((p) => p.design_name)), ...products.map((p) => p.name)])}`,
    "dupatta_type — design lines: the combination's dupatta (e.g. Light Dupatta, Without Dupatta). Blank: includes_dupatta yes / no decides, if that leaves one combination.",
    "design_extra — design lines: the combination's extra (e.g. Jacket). Blank means none.",
    "Design lines: top_color and bottom_color may be left blank, and then take the line's color (as on the order form).",
    `size — must be one of that design's own sizes. In use across the catalogue: ${listOf(sizes)}`,
    `color — required on every line. Accepted: ${listOf((ctx.colors || []).map((c) => c.name))}`,
    `top — optional, must be a top of that design. In use: ${listOf(tops)}`,
    `bottom — optional, must be a bottom of that design. In use: ${listOf(bottoms)}`,
    `dupatta_color — required when includes_dupatta is yes. Accepted: ${listOf(ctx.dupattaColors)}`,
    `extras — optional, written as Name:Colour and separated by ; — e.g. Potli:Gold; Belt:Ivory. Accepted names: ${listOf(ctx.extras)}`,
    "",
    "FIXED VALUES",
    "order_flag — Normal or Urgent (blank means Normal)",
    "urgent_reason — required when order_flag is Urgent",
    "includes_dupatta — yes or no (blank means no)",
    "category — Women or Kids (blank means Women)",
    "",
    "FREE TEXT AND NUMBERS",
    "order_ref — your own label for grouping rows into one order. Not stored.",
    `quantity — a whole number of 1 or more, within the ${MAX_UNITS_PER_ORDER}-unit order total`,
    "delivery_date — required on every line, written as YYYY-MM-DD, today or later. Never filled in for you.",
    "comments, delivery_notes — notes for the whole order; must match on every row of that order",
    "notes — a note for this line only",
    "",
    "The reference list download holds every accepted value in full, one per row.",
  ];

  return lines.map((text) => ({ channel: text ? `${GUIDE_MARK} ${text}` : GUIDE_MARK }));
}

/** The template: headings plus one filled row, so the shape is obvious. */
export const templateRows = (sample = {}) => [{
  channel: "retail",
  order_ref: "A1",
  production_head: sample.head || "Khushnuma Khan",
  order_flag: "Normal",
  urgent_reason: "",
  comments: "",
  delivery_notes: "",
  sku_id: sample.sku || "SB-0001",
  design: "",
  size: sample.size || "M",
  quantity: 2,
  color: sample.color || "Ivory",
  top: sample.top || "", top_color: "", bottom: sample.bottom || "", bottom_color: "",
  includes_dupatta: sample.dupattaType ? "" : "no", dupatta_type: sample.dupattaType || "", dupatta_color: "", design_extra: sample.extra || "",
  extras: "",
  category: "Women",
  delivery_date: sample.date || "",
  notes: "",
}];

/**
 * The reference list. With nothing guessed, this is what people build files
 * from: every value that must match exactly, one per row.
 */
export const REFERENCE_COLUMNS = ["kind", "value", "belongs_to"];
export function referenceRows(ctx) {
  const rows = [];
  CHANNELS.forEach((c) => rows.push({ kind: "channel", value: c.value, belongs_to: c.label }));
  (ctx.heads || []).forEach((h) => rows.push({ kind: "production_head", value: h.name, belongs_to: h.designation }));
  // design combinations: what to write in sku_id, color, top, bottom, dupatta_type, design_extra
  (ctx.rows || []).filter((r) => r.product?.design_combo && r.product.combo?.active !== false).forEach((r) => {
    const p = r.product;
    const c = p.combo || {};
    rows.push({
      kind: c.sku ? "combination_sku" : "design_sku",
      value: c.sku || p.design_sku,
      belongs_to: `${p.design_name} | color ${p.design_colour || (p.design_colours || []).join(" / ")} | top ${c.top || "-"} | bottom ${c.bottom || "-"} | dupatta_type ${c.dupatta || "-"} | design_extra ${c.extra || "-"} | sizes ${sizesForProduct(r).join(" ")}`,
    });
  });
  (ctx.rows || []).filter((r) => !r.product?.design_combo).forEach((r) => {
    const p = r.product;
    rows.push({ kind: "sku_id", value: p.sku_id || "(none)", belongs_to: p.name });
    sizesForProduct(r).forEach((s) => rows.push({ kind: "size", value: s, belongs_to: `${p.sku_id || p.name}` }));
    asList(p.top_options).forEach((t) => rows.push({ kind: "top", value: t, belongs_to: `${p.sku_id || p.name}` }));
    asList(p.bottom_options).forEach((b) => rows.push({ kind: "bottom", value: b, belongs_to: `${p.sku_id || p.name}` }));
  });
  (ctx.colors || []).forEach((c) => rows.push({ kind: "color", value: c.name, belongs_to: "" }));
  (ctx.dupattaColors || []).forEach((d) => rows.push({ kind: "dupatta_color", value: d, belongs_to: "" }));
  (ctx.extras || []).forEach((e) => rows.push({ kind: "extra", value: e, belongs_to: "" }));
  return rows;
}
