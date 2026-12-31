// ============================================================
// One way to search products everywhere (order forms, Stock Room, stock pages):
// every word typed must be found, in any order, and dashes, spaces and capital
// letters do not matter ("sku1234" finds "SKU-1234").
// ============================================================

const plain = (v) => String(v ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const wordsOf = (v) => String(v ?? "").toLowerCase().split(/\s+/).filter(Boolean);

/** Does the text hold every word of the search? An empty search finds all. */
export function matchesSearch(text, query) {
  const wanted = wordsOf(query);
  if (!wanted.length) return true;
  const raw = [].concat(text).flat().filter((v) => v !== null && v !== undefined && v !== "").join(" ").toLowerCase();
  const joined = wordsOf(raw).map(plain).join(" ");
  return wanted.every((w) => raw.includes(w) || (plain(w) !== "" && joined.includes(plain(w))));
}

/** Everything a stock or product row can be found by. */
export const productSearchText = (p) => (!p ? [] : [
  p.name, p.sku_id, p.design_sku, p.design_name, p.design_colour, p.default_color, p.accessory_type, p.shopify_product_id, p.categories, p.genders,
]);

/**
 * The hidden search words of a product on the order forms: its SKU, the SKU of
 * every colour and combination (old products merged into a design keep theirs
 * there), its colours, and the names given (celebrities).
 */
export function orderSearchWords(product, design, more = []) {
  const live = (list) => (list || []).filter((x) => x && x.active !== false);
  const words = [product?.sku_id, ...live(design?.variations).map((v) => v.sku), ...live(design?.colours).map((c) => c.colour),
    product?.default_color, product?.accessory_type, ...(product?.categories || []), ...more];
  return [...new Set(words.map((w) => String(w ?? "").trim()).filter(Boolean))].join(" ");
}
