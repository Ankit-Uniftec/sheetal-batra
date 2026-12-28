import { STORES, storeByName } from "./stores";

// ============================================================
// Store category — divides products by retail location.
//
// Products carry a `store_category` of one of these values. "All Stores"
// products are visible to every store; the others are location-specific.
// ============================================================

// "Factory One" is a holding location, not a shop floor: normalizeStore never
// returns it (no salesperson's store_name resolves there), so by the rule in
// isProductVisibleForStore a product tagged Factory One is deliberately absent
// from every SA's order form. That is the point — it is stock at the factory,
// not stock anyone can sell yet. Move it to a store category to put it on sale.
// "Delhi" is the GK Delhi Store (the saved value keeps its old name).
export const STORE_CATEGORIES = ["All Stores", "Delhi", "Ambawatta", "Ludhiana", "Factory One"];
export const DEFAULT_STORE_CATEGORY = "All Stores";

/**
 * Normalize a salesperson's (messy) store_name to a store category:
 * "Delhi" (GK Delhi Store), "Ambawatta", "Ludhiana", or null when it can't
 * confidently classify. The spellings live in stores.js (storeByName).
 */
export const normalizeStore = (storeName) => storeByName(storeName)?.category || null;

/**
 * Should this product be visible to an SA at the given store?
 *
 * - "All Stores" products are always visible.
 * - Store-specific products are visible only at their store.
 * - If the SA's store can't be classified (saStore=null), FAIL OPEN —
 *   show everything rather than hide products from an unknown store.
 * - A product with no/blank store_category is treated as "All Stores"
 *   (covers rows created before this column existed and any gaps).
 */
export const isProductVisibleForStore = (product, saStore) => {
  if (saStore == null) return true; // fail open for unrecognized SA store
  const cat = (product?.store_category || "").trim();
  if (!cat || cat === "All Stores") return true;
  return cat === saStore;
};

/** The name to show for a product's store listing: "Delhi" reads "GK Delhi". */
export const listingName = (category) => {
  const c = String(category || "").trim() || DEFAULT_STORE_CATEGORY;
  return STORES.find((s) => s.category === c)?.short || c;
};

/** A listing typed in a CSV, as saved: "delhi", "GK Delhi" and "GK Delhi Store" are "Delhi". null when unknown. */
export const listingFrom = (text) => {
  const t = String(text || "").trim().toLowerCase();
  return STORE_CATEGORIES.find((c) => c.toLowerCase() === t)
    || STORES.find((s) => [s.short, s.label].some((v) => v.toLowerCase() === t))?.category || null;
};
