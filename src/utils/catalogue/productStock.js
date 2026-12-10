// ============================================================
// Stock and "sold" rules for the dashboards' product lists (Release 40).
//
// A catalogue design (products.is_design) keeps its ready stock in
// product_variants, one row per combination AND size — like LXRTS, but with
// many rows for the same size. Its order lines carry product_id = the design,
// and a long generated name ("Raha - Emerald Green, Velvet, …"), so a design
// is "sold" when a line points at it, never by matching its name.
// ============================================================

/** True when the product's stock is the sum of its product_variants rows. */
export const usesVariantStock = (p) => !!p && (p.sync_enabled === true || p.is_design === true);

/** Type label for the inventory tables. */
export const stockTypeLabel = (p) => {
  if (p?.is_design === true) return "Design";
  if (p?.sync_enabled) return "LXRTS";
  return p?.inventory === 9999 ? "MTO" : "Regular";
};

/**
 * { product id: { size: qty } } from product_variants rows, for the given
 * products only. LXRTS keeps one row per size (the last one wins, as before);
 * a design adds up every combination of a size.
 */
export function variantStockMap(variants, products) {
  const ids = new Set((products || []).map((p) => p.id));
  const designs = new Set((products || []).filter((p) => p.is_design === true).map((p) => p.id));
  const out = {};
  (variants || []).forEach((v) => {
    if (!v || !ids.has(v.product_id)) return;
    const m = out[v.product_id] || (out[v.product_id] = {});
    const qty = Number(v.inventory) || 0;
    m[v.size] = designs.has(v.product_id) ? (m[v.size] || 0) + qty : qty;
  });
  return out;
}

/** What the given orders sold: product ids and product names. */
export function soldKeys(orders) {
  const ids = new Set();
  const names = new Set();
  (orders || []).forEach((o) => (o?.items || []).forEach((it) => {
    if (!it) return;
    if (it.product_id) ids.add(String(it.product_id));
    if (it.is_design === true && it.design_id) ids.add(String(it.design_id));
    if (it.product_name) names.add(it.product_name);
  }));
  return { ids, names };
}

/** True when a product was sold in those orders (by id, or by name for old lines). */
export const wasSold = (p, sold) => !!p && (sold.ids.has(String(p.id)) || sold.names.has(p.name));
