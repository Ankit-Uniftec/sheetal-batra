import { supabase } from "../../lib/supabaseClient";
import { fetchAllRowsFast } from "../../utils/fetchAllRows";

// ============================================================
// Sales recorded before a product became part of a design.
//
// An order keeps the product it was placed on. When old products were replaced
// by designs (Dec 2026) those orders still named the old product, so a design
// looked as if it had never sold. old_product_map says which design and
// combination replaced each one. A website order names only Shopify's size id;
// variant_shopify_links says which combination that is.
// Orders are not changed: only the copy read here is.
// ============================================================

const sale = (item, product_id, variation_id) => ({ ...item, product_id, design_id: product_id, is_design: true, ...(variation_id ? { variation_id } : {}) });

/**
 * @param orders rows with `items`
 * @param byOld  { [old product id]: { product_id, variation_id } }
 * @param byShop { [Shopify variant id]: { product_id, variation_id } }
 */
export function linkSales(orders, { byOld = {}, byShop = {} } = {}) {
  return (orders || []).map((o) => {
    if (!Array.isArray(o?.items)) return o;
    let changed = false;
    const items = o.items.map((it) => {
      if (!it || it.variation_id) return it;
      const to = it.product_id ? byOld[it.product_id] : byShop[it.shopify_variant_id];
      if (!to) return it;
      changed = true;
      return sale(it, to.product_id, to.variation_id);
    });
    return changed ? { ...o, items } : o;
  });
}

let links = null;
async function readLinks() {
  const [old, shop] = await Promise.all([
    fetchAllRowsFast("old_product_map", (q) => q.select("old_product_id, product_id, variation_id").order("old_product_id"), 4),
    fetchAllRowsFast("variant_shopify_links", (q) => q.select("shopify_variant_id, product_variants(product_id, variation_id)").eq("role", "stock").order("id"), 5),
  ]);
  if (old.error || shop.error) throw old.error || shop.error;
  return {
    byOld: Object.fromEntries(old.data.map((m) => [m.old_product_id, m])),
    byShop: Object.fromEntries(shop.data.filter((m) => m.product_variants?.variation_id).map((m) => [m.shopify_variant_id, m.product_variants])),
  };
}

/** The same orders, with replaced products named by their design. Unchanged if the links can't be read. */
export async function withLinkedSales(orders) {
  try {
    links = links || readLinks();
    return linkSales(orders, await links);
  } catch (e) {
    links = null;
    return orders;
  }
}
