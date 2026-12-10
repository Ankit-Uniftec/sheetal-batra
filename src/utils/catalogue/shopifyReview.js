// ============================================================
// Catalogue step 8 (10 Dec 2026): the Shopify review list.
// Compares the Shopify catalogue (read by shopify-inventory-v2, action
// "catalogue") with what the app links to it. Read only: it only lists.
//
//   new      Shopify products nothing in the app points at (no design colour,
//            no old product): a new product on the website, to add as a design
//            colour or to ignore.
//   missing  design colours whose Shopify product is gone or archived: the
//            design's ready stock for that colour can no longer sync.
//   sizes    Shopify sizes of a linked product that no design size is linked
//            to (a size added on Shopify later): its stock is not counted.
// ============================================================

const PRODUCT = "gid://shopify/Product/";
const VARIANT = "gid://shopify/ProductVariant/";

/** Shopify id in GID form, from a GID or a plain number ("" when neither). */
export function gid(value, type) {
  const s = String(value ?? "").trim();
  if (!s) return "";
  if (s.startsWith("gid://shopify/")) return s;
  return /^\d+$/.test(s) ? `gid://shopify/${type}/${s}` : "";
}

/**
 * @param {object}   args
 * @param {Array}    args.shopify      products from the catalogue read: { id, title, status, sizes: [{ size, style, variant_id }] }
 * @param {Array}    args.colourLinks  design colours: { shopify_product_id, design, colour }
 * @param {Array}    args.sizeLinks    design size links: { shopify_variant_id }
 * @param {Array}    args.products     app products (any kind): { shopify_product_id }
 * @returns {{ new: Array, missing: Array, sizes: Array }}
 */
export function reviewShopify({ shopify = [], colourLinks = [], sizeLinks = [], products = [] }) {
  const byId = new Map(shopify.map((p) => [gid(p.id, "Product"), p]));
  const linkedProducts = new Set([
    ...colourLinks.map((l) => gid(l.shopify_product_id, "Product")),
    ...products.map((p) => gid(p.shopify_product_id, "Product")),
  ].filter(Boolean));
  const linkedVariants = new Set(sizeLinks.map((l) => gid(l.shopify_variant_id, "ProductVariant")).filter(Boolean));
  const status = (p) => String(p?.status || "").toUpperCase();

  const fresh = shopify
    .filter((p) => status(p) !== "ARCHIVED" && !linkedProducts.has(gid(p.id, "Product")))
    .map((p) => ({ id: gid(p.id, "Product"), title: p.title || "", status: status(p), sizes: (p.sizes || []).length }))
    .sort((a, b) => a.title.localeCompare(b.title));

  const missing = [];
  const sizes = [];
  const seen = new Set();
  for (const l of colourLinks) {
    const id = gid(l.shopify_product_id, "Product");
    if (!id.startsWith(PRODUCT) || seen.has(id)) continue;
    seen.add(id);
    const p = byId.get(id);
    if (!p || status(p) === "ARCHIVED") {
      missing.push({ id, design: l.design || "", colour: l.colour || "", why: p ? "Archived on Shopify" : "Not on Shopify any more" });
      continue;
    }
    const open = (p.sizes || []).filter((s) => {
      const v = gid(s.variant_id, "ProductVariant");
      return v.startsWith(VARIANT) && !linkedVariants.has(v);
    });
    if (open.length) {
      sizes.push({
        id, design: l.design || "", colour: l.colour || "", title: p.title || "",
        sizes: open.map((s) => (s.style ? `${s.size} (${s.style})` : s.size)),
      });
    }
  }
  const byName = (a, b) => `${a.design} ${a.colour}`.localeCompare(`${b.design} ${b.colour}`);
  return { new: fresh, missing: missing.sort(byName), sizes: sizes.sort(byName) };
}
