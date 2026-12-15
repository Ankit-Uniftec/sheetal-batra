// ============================================================
// Release 40 (catalogue plan 14.9): a design's ready stock in the Stock Room.
//
// A design (products.is_design) keeps one product_variants row per combination
// (variation_id) and size. The Stock Room screens work on "rows" with sizes, so
// each active combination of a design becomes one row of its own:
//   id   = "<design id>~<combination id>"
//   name = "Raha - Emerald Green, Velvet, Long Kurta, Palazzo, Light Dupatta"
// Its stock is counted per size, like LXRTS (productType reads design_combo).
// A count change on a size linked to Shopify is sent to that exact variant
// (r43_02 marks it pending; stockRoomShopify.js sends it with variation_id).
//
// Sending: the row id is split back into product_id + variation_id
// (comboParts) — see stockRoomData.js toLines / adjustStock / assignSale.
// ============================================================

import { SIZE_SCALE, canonicalSize } from "./stockRoomModel";
import { priceOf } from "../../utils/catalogue/designPrice";

const SEP = "~";

export const comboId = (productId, variationId) => `${productId}${SEP}${variationId}`;

/** { productId, variationId } of a row id; variationId is null for an old product. */
export function comboParts(id) {
  const s = String(id || "");
  const i = s.indexOf(SEP);
  return i < 0 ? { productId: s, variationId: null } : { productId: s.slice(0, i), variationId: s.slice(i + 1) };
}

const clean = (v) => String(v ?? "").trim();

/** MRP of one piece of a row: a design combination follows its price rules (top, dupatta, size…). */
export function unitPrice(product, size = "") {
  const base = Number(product?.base_price) || 0;
  if (!product?.design_combo || !product.price_rules?.length) return base;
  const c = product.combo || {};
  return priceOf({ basePrice: base, rules: product.price_rules },
    { colour: product.design_colour, fabric: c.fabric, top: c.top, bottom: c.bottom, dupatta: c.dupatta, extra: c.extra, size }).price;
}

/** Value at MRP of { size: units }. */
export const valueOf = (product, bySize) => Object.entries(bySize || {}).reduce((a, [size, n]) => a + (Number(n) || 0) * unitPrice(product, size), 0);

/** "Raha - Emerald Green, Velvet, Long Kurta, Palazzo, Light Dupatta" */
export function comboName(designName, variation, colourName) {
  const parts = [colourName, variation?.fabric, variation?.top, variation?.bottom, variation?.dupatta, variation?.extra]
    .map(clean).filter(Boolean);
  return parts.length ? `${clean(designName)} - ${parts.join(", ")}` : clean(designName);
}

/**
 * Catalogue with designs expanded into one row per active combination.
 *
 * @param products         products_live rows
 * @param variants         product_variants rows (with variation_id)
 * @param designIds        Set/array of product ids that are designs
 * @param designVariations design_variations rows
 * @param designColours    design_colours rows ({ id, colour })
 * @returns {{ products, variants }}
 */
export function expandDesignCatalogue({ products = [], variants = [], designIds = [], designVariations = [], designColours = [] }) {
  const isDesign = new Set([...(designIds || [])].map(String));
  if (!isDesign.size) return { products, variants };
  const colourName = Object.fromEntries((designColours || []).map((c) => [String(c.id), c.colour]));
  const colourPhoto = Object.fromEntries((designColours || []).map((c) => [String(c.id), c.image_url]));
  // Each design's colours (a combination with no colour of its own is made in any of them).
  const coloursOf = {};
  (designColours || []).forEach((c) => { if (c.product_id && c.active !== false && clean(c.colour)) (coloursOf[c.product_id] || (coloursOf[c.product_id] = [])).push(clean(c.colour)); });
  // A combination switched off while it still holds ready pieces stays a row
  // (marked switched_off) until they are sold or counted out: otherwise its
  // units would silently drop out of every total.
  const holding = new Set((variants || []).filter((r) => r && r.variation_id && Number(r.inventory) > 0).map((r) => String(r.variation_id)));
  const combosByDesign = {};
  (designVariations || []).forEach((v) => {
    if (v && (v.active !== false || holding.has(String(v.id))) && isDesign.has(String(v.product_id))) {
      (combosByDesign[v.product_id] || (combosByDesign[v.product_id] = [])).push(v);
    }
  });
  // A design moved from the old catalogue (r41) lists each combination once
  // with no colour (for the editor) and once per colour (stock, SKU, Shopify).
  // Stock is always one colour, so the colourless copy is not a stock row there.
  const optionKey = (v) => ["fabric", "top", "bottom", "dupatta", "extra"].map((k) => clean(v[k]).toLowerCase()).join("|");
  Object.keys(combosByDesign).forEach((pid) => {
    const coloured = new Set(combosByDesign[pid].filter((v) => v.colour_id).map(optionKey));
    // ...unless the colourless copy itself holds stock (never hide stock)
    if (coloured.size) combosByDesign[pid] = combosByDesign[pid].filter((v) => v.colour_id || !coloured.has(optionKey(v)) || holding.has(String(v.id)));
  });

  const pausedKeys = new Set((designVariations || []).filter((v) => v && v.sale_paused === true && !v.colour_id).map((v) => `${v.product_id}#${optionKey(v)}`));

  const outProducts = [];
  const comboOf = {}; // variation id → row id
  (products || []).forEach((p) => {
    if (!isDesign.has(String(p.id))) { outProducts.push(p); return; }
    (combosByDesign[p.id] || []).forEach((v) => {
      const id = comboId(p.id, v.id);
      comboOf[v.id] = id;
      outProducts.push({
        ...p,
        id,
        name: comboName(p.name, v, colourName[String(v.colour_id)]) + (v.active === false ? " (switched off)" : ""),
        switched_off: v.active === false,
        sku_id: clean(v.sku) || p.sku_id,
        design_combo: true,
        design_product_id: p.id,
        design_name: p.name,
        design_sku: p.sku_id,
        design_colour: colourName[String(v.colour_id)] || "",
        design_image: p.image_url,
        image_url: colourPhoto[String(v.colour_id)] || p.image_url,  // each combination shows its colour's photo
        variation_id: v.id,
        // switched off for now: in this colour, or the combination in every colour
        combo_paused: v.sale_paused === true || pausedKeys.has(`${p.id}#${optionKey(v)}`),
        variation_paused: v.sale_paused === true,
        // the combination itself (bulk files name it by these values)
        combo: { colour_id: v.colour_id || null, fabric: clean(v.fabric), top: clean(v.top), bottom: clean(v.bottom), dupatta: clean(v.dupatta), extra: clean(v.extra), sku: clean(v.sku), active: v.active !== false },
        design_colours: coloursOf[p.id] || [],
        sync_enabled: false,          // never pulled from / pushed to Shopify from the Stock Room
        is_custom_piece: false,
        shopify_product_id: null,
      });
    });
  });

  const outVariants = [];
  const seen = {};
  (variants || []).forEach((r) => {
    if (!isDesign.has(String(r.product_id))) { outVariants.push(r); return; }
    const id = r.variation_id && comboOf[r.variation_id];
    if (!id) return; // a design size row without a (live) combination: not stock of any row
    // One size can have two records ("XXL" and "2XL"): the empty copy is left out, so it is one column.
    const own = seen[id] || (seen[id] = new Map());
    const key = canonicalSize(r.size) === "CUSTOM" ? r.size : canonicalSize(r.size);
    const other = own.get(key);
    if (other && !Number(r.inventory)) return;
    if (other && !Number(other.inventory)) outVariants.splice(outVariants.indexOf(other), 1);
    const line = { ...r, product_id: id };
    outVariants.push(line);
    own.set(key, line);
  });
  // Every size a combination can be received in, at 0 until stock arrives (the
  // database creates the real row on the first receipt).
  outProducts.forEach((p) => {
    if (!p.design_combo) return;
    const sizes = Array.isArray(p.available_size) && p.available_size.length ? p.available_size : SIZE_SCALE;
    const own = seen[p.id];
    const made = new Set([...(own?.keys() || [])].map(canonicalSize));
    sizes.forEach((size) => {
      if (made.has(canonicalSize(size))) return;
      made.add(canonicalSize(size));
      outVariants.push({ id: null, product_id: p.id, size, inventory: 0, shopify_variant_id: null });
    });
  });
  return { products: outProducts, variants: outVariants };
}

/** placed / movement rows of a design point at its combination row. */
export const comboLedgerRows = (rows) => (rows || []).map((r) =>
  (r && r.variation_id ? { ...r, product_id: comboId(r.product_id, r.variation_id) } : r));
