// ============================================================
// Catalogue step 6 (10 Dec 2026): linking a design colour to Shopify.
//
// Each colour of a design is one Shopify product. Each size of each
// combination of that colour counts the stock of ONE Shopify variant: the one
// whose size matches and whose style fits the combination's dupatta
// ("Without Dupatta", "Light Dupatta", "Heavy Dupatta", or a plain "With
// Dupatta"). Staff check the suggested match in the design form and can pick
// another variant, or none, for any size before saving (design_link_shopify,
// r43_03). After saving, the scheduled sync copies each linked variant's count
// into that size, and sales from the app change that variant on Shopify.
// ============================================================

import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../fetchAllRows";

const norm = (v) => String(v ?? "").trim().toLowerCase();

/** One spelling per size (XXL = 2XL, XXXL = 3XL), as Shopify and the app write them differently. */
export function sizeKey(size) {
  const s = norm(size).replace(/\s+/g, "");
  const map = { xxl: "2xl", xxxl: "3xl", xxxxl: "4xl", "2xs": "xxs" };
  return map[s] || s;
}

/** The dupatta a combination is sold with: "without" | "light" | "heavy" | "with". */
export function dupattaKind(dupatta) {
  const d = norm(dupatta);
  if (!d || d === "without dupatta" || d === "no dupatta" || d === "none") return "without";
  if (/\blight\b/.test(d)) return "light";
  if (/\bheavy\b/.test(d)) return "heavy";
  return "with";
}

/** Does a Shopify variant's style ("With Dupatta", "Light Dupatta"...) fit that dupatta? "" fits anything. */
export function styleFits(kind, style) {
  const s = norm(style);
  if (!s) return true;
  if (/without|no dupatta/.test(s)) return kind === "without";
  if (/\blight\b/.test(s)) return kind === "light";
  if (/\bheavy\b/.test(s)) return kind === "heavy";
  if (/dupatta|odhni/.test(s)) return kind !== "without";
  return true; // a style that is not about the dupatta
}

/**
 * Suggested link for every size of every combination of one colour.
 * @param combos   the colour's combinations: { id, dupatta, label }
 * @param sizes    sizes to link
 * @param variants Shopify variants of the colour's product: { variant_id, size, style }
 * @returns rows { variationId, size, variantId, why } (variantId "" when nothing fits or the choice is unclear)
 */
export function suggestLinks(combos, sizes, variants) {
  const used = new Set();
  const rows = [];
  // Combinations with a dupatta style first, so "With Dupatta" does not take a Light/Heavy variant.
  const order = [...(combos || [])].sort((a, b) => {
    const rank = (c) => ({ light: 0, heavy: 0, without: 1, with: 2 }[dupattaKind(c.dupatta)]);
    return rank(a) - rank(b);
  });
  const kindsBySize = {};
  (combos || []).forEach((c) => { kindsBySize[dupattaKind(c.dupatta)] = (kindsBySize[dupattaKind(c.dupatta)] || 0) + 1; });
  order.forEach((c) => {
    const kind = dupattaKind(c.dupatta);
    (sizes || []).forEach((size) => {
      const same = (variants || []).filter((v) => sizeKey(v.size) === sizeKey(size) && !used.has(v.variant_id));
      const fit = same.filter((v) => styleFits(kind, v.style));
      let pick = null;
      let why = "";
      if (!same.length) why = "No Shopify variant in this size";
      else if (kindsBySize[kind] > 1) why = "Two combinations with the same dupatta: choose";
      else if (fit.length === 1) pick = fit[0];
      else if (!fit.length) why = "No Shopify variant with this dupatta";
      else {
        // several fit: prefer the one whose style names this dupatta exactly
        const exact = fit.filter((v) => norm(v.style) && styleFits(kind, v.style) && norm(v.style) !== "");
        if (exact.length === 1) pick = exact[0]; else why = "Several Shopify variants fit: choose";
      }
      if (pick) used.add(pick.variant_id);
      rows.push({ variationId: c.id, size, variantId: pick ? pick.variant_id : "", why });
    });
  });
  // back to the screen's order: combination, then size
  const comboOrder = new Map((combos || []).map((c, i) => [c.id, i]));
  const sizeOrder = new Map((sizes || []).map((s, i) => [s, i]));
  return rows.sort((a, b) => (comboOrder.get(a.variationId) - comboOrder.get(b.variationId)) || (sizeOrder.get(a.size) - sizeOrder.get(b.size)));
}

/** "8093434970301" from a number, a gid, or a pasted admin / store link ("…/products/8093434970301?…"). "" when none. */
export function productNumberFrom(text) {
  const raw = String(text ?? "").trim();
  if (/^\d+$/.test(raw)) return raw;
  const m = raw.match(/(?:gid:\/\/shopify\/Product\/|\/products\/)(\d+)/);
  return m ? m[1] : "";
}

/** A variant picked twice in one colour (would count one Shopify stock for two sizes). */
export function duplicatePicks(rows) {
  const seen = new Map();
  const dup = new Set();
  (rows || []).forEach((r) => { if (r.variantId) { if (seen.has(r.variantId)) dup.add(r.variantId); seen.set(r.variantId, true); } });
  return dup;
}

/**
 * The design's colours with their Shopify product, combinations, and each
 * combination's size rows (ready count and linked variant).
 */
export async function loadDesignShopify(productId) {
  const [colours, variations, colourLinks, sizeRows] = await Promise.all([
    supabase.from("design_colours").select("id, colour, active, sort_order").eq("product_id", productId).order("sort_order"),
    supabase.from("design_variations").select("id, colour_id, fabric, top, bottom, dupatta, extra, active").eq("product_id", productId),
    supabase.from("colour_shopify_links").select("id, colour_id, shopify_product_id, design_colours!inner(product_id)").eq("design_colours.product_id", productId).eq("store", "india"),
    fetchAllRows("product_variants", (q) => q.select("id, variation_id, size, inventory, last_synced_at, variant_shopify_links(shopify_variant_id, role, store)").eq("product_id", productId).order("id")),
  ]);
  // fetchAllRows also answers { data, error } (not a plain list)
  for (const r of [colours, variations, colourLinks, sizeRows]) if (r.error) throw new Error(r.error.message);
  const linkOf = Object.fromEntries((colourLinks.data || []).map((l) => [l.colour_id, l]));
  const rowsByVar = {};
  (sizeRows.data || []).forEach((r) => {
    const link = (r.variant_shopify_links || []).find((x) => x.role === "stock" && (x.store || "india") === "india");
    (rowsByVar[r.variation_id] || (rowsByVar[r.variation_id] = [])).push({ ...r, link: link?.shopify_variant_id || "" });
  });
  const label = (v) => [v.fabric, v.top, v.bottom, v.dupatta, v.extra].map((x) => String(x || "").trim()).filter(Boolean).join(", ") || "Standard";
  const live = (variations.data || []).filter((v) => v.active !== false);
  return (colours.data || []).filter((c) => c.active !== false).map((c) => {
    const own = live.filter((v) => v.colour_id === c.id);
    const ownKeys = new Set(own.map(optionKey));
    // A design made in the form lists each combination once for every colour (no colour of its own).
    // Those are offered here too; saving this colour's links gives it its own copy (template: true).
    const templates = live.filter((v) => !v.colour_id && !ownKeys.has(optionKey(v)));
    return {
      ...c,
      productId,
      shopifyLink: linkOf[c.id] || null,
      combos: [
        ...own.map((v) => ({ ...v, label: label(v), sizes: rowsByVar[v.id] || [] })),
        ...templates.map((v) => ({ ...v, label: label(v), sizes: [], template: true })),
      ],
    };
  });
}

const optionKey = (v) => ["fabric", "top", "bottom", "dupatta", "extra"].map((k) => String(v[k] || "").trim().toLowerCase()).join("|");

/**
 * This colour's own copy of every combination it only shares (made in every colour), so its sizes
 * can hold stock and a Shopify link (11 Dec 2026). Returns { [template id]: own copy id }.
 */
export async function ensureColourCombos(productId, colourId, combos) {
  const templates = (combos || []).filter((c) => c.template);
  if (!templates.length) return {};
  const { data, error } = await supabase.from("design_variations").insert(templates.map((t) => ({
    product_id: productId, colour_id: colourId, fabric: t.fabric || "", top: t.top || "", bottom: t.bottom || "",
    dupatta: t.dupatta || "", extra: t.extra || "", active: true,
  }))).select("id, fabric, top, bottom, dupatta, extra");
  if (error) throw new Error(`Could not give this colour its own combinations: ${error.message}`);
  const byKey = Object.fromEntries((data || []).map((v) => [optionKey(v), v.id]));
  return Object.fromEntries(templates.map((t) => [t.id, byKey[optionKey(t)]]));
}

/** Save one colour's Shopify product and size links (all or nothing, in the database). */
export async function saveDesignShopify(colourId, shopifyProductId, rows, variantsById = {}, colour = null) {
  // combinations this colour only shares get their own copy first
  const own = colour ? await ensureColourCombos(colour.productId, colourId, colour.combos) : {};
  const links = rows.map((r) => ({
    variation_id: own[r.variationId] || r.variationId, size: r.size, shopify_variant_id: r.variantId || "",
    inventory_item_id: variantsById[r.variantId]?.inventory_item_id || "",
  }));
  const { data, error } = await supabase.rpc("design_link_shopify", { p_colour: colourId, p_shopify_product: shopifyProductId || "", p_links: links });
  if (error) throw new Error(/design_link_shopify/.test(error.message) && /does not exist|schema cache/i.test(error.message)
    ? "Shopify linking is not set up yet (run r43_03)." : error.message);
  return data;
}
