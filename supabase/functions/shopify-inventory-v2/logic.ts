// ============================================================
// shopify-inventory-v2 — pure logic (no Deno, no network).
//
// Kept apart from index.ts so it can be unit-tested in Node
// (logic.test.js transpiles this file with Babel and runs it).
// ============================================================

/** Roles allowed to SET an exact LXRTS count by hand (dashboard editors). */
export const SET_ROLES = [
  "inventory", "admin", "assistant_cmo", "gm", "coo", "ceo", "store_manager",
];

/** Shopify API version. 2026-10 is supported until 16 Oct 2027. */
export const SHOPIFY_API_VERSION = "2026-10";

/**
 * How many designs one Shopify read asks for, and how many variants per design
 * on that first read. Kept small so one query stays well under Shopify's cost
 * limit. A design with more variants is read to the end page by page
 * (VARIANTS_PER_PAGE each); before 8 Dec 2026 only the first 30 were read, so
 * the last sizes of large designs were never synced.
 */
export const PRODUCTS_PER_QUERY = 3;
export const VARIANTS_FIRST_READ = 40;
export const VARIANTS_PER_PAGE = 60;

/** Designs re-checked each sync run besides the ones just sold on the website. */
export const ROTATION_BATCH = 20;

/**
 * Put a Shopify id into GID form. A GID is returned untouched; a bare number
 * becomes gid://shopify/<type>/<n>; anything else comes back trimmed, unchanged.
 */
export function toGid(value: unknown, type: string): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (/^gid:\/\/shopify\/[A-Za-z]+\/\d+$/.test(raw)) return raw;
  if (/^\d+$/.test(raw)) return `gid://shopify/${type}/${raw}`;
  return raw;
}

/** The "available" number in a quantities list, or null when absent. */
export function availableOf(quantities: any): number | null {
  const q = (Array.isArray(quantities) ? quantities : []).find((x: any) => x?.name === "available");
  return q && Number.isFinite(Number(q.quantity)) ? Number(q.quantity) : null;
}

/**
 * Choose the Shopify location to read and write for one inventory item.
 *
 * - A configured location (SHOPIFY_LOCATION_ID) always wins; an item not
 *   stocked there is an error rather than a silent fallback.
 * - With none configured, the item must be stocked at exactly ONE location.
 *   Several means we cannot know which one holds LXRTS stock, so we refuse
 *   instead of guessing (the old function took "whichever came first" and
 *   compared it with the total of all locations).
 *
 * @param level   the item's inventoryLevel(locationId:) node, when configured
 * @param levels  the item's inventoryLevels nodes, when not configured
 */
export function pickLevel(
  configuredLocation: string,
  level: any,
  levels: any[] | null | undefined,
): { locationId: string; available: number } | { error: string } {
  if (configuredLocation) {
    if (!level) return { error: "This size is not stocked at the Shopify location set for LXRTS." };
    const available = availableOf(level.quantities);
    if (available === null) return { error: "Shopify did not return an available quantity." };
    return { locationId: level.location?.id || configuredLocation, available };
  }
  const list = (levels || []).filter(Boolean);
  if (!list.length) return { error: "This size is not stocked at any Shopify location." };
  if (list.length > 1) {
    return { error: "This size is stocked at several Shopify locations. Set SHOPIFY_LOCATION_ID so the right one is used." };
  }
  const available = availableOf(list[0].quantities);
  if (available === null) return { error: "Shopify did not return an available quantity." };
  return { locationId: list[0].location?.id || "", available };
}

/**
 * Whether a Shopify option name is the size option. Shopify designs call it
 * "Size", "Kurta Size" or, for kids, "Age", sometimes with a stray space
 * ("Size "). Before 8 Dec 2026 only "Size" was read, so the others were skipped.
 */
export function isSizeOption(name: unknown): boolean {
  const n = String(name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return n === "size" || n === "age" || n.endsWith(" size") || n === "sizes";
}

/** The size option of a Shopify variant ("" when there is none). */
export function sizeOf(variant: any): string {
  const opt = (variant?.selectedOptions || []).find((o: any) => isSizeOption(o?.name));
  return String(opt?.value || "").trim();
}

/**
 * The other options of a variant, joined: "With Light Dupatta", "Without Dupatta",
 * "With Pants". "" when the design has only a size. "Title / Default Title"
 * (Shopify's placeholder for a design with no options) is ignored.
 */
export function styleOf(variant: any): string {
  return (variant?.selectedOptions || [])
    .filter((o: any) => !isSizeOption(o?.name) && String(o?.name || "").trim().toLowerCase() !== "title")
    .map((o: any) => String(o?.value || "").trim())
    .filter(Boolean)
    .join(" / ");
}

/**
 * Turn one Shopify product node into per-variant readings.
 * Custom-size variants are skipped (as the old function did).
 */
export function readingsFromProduct(product: any, configuredLocation: string) {
  const out: Array<{
    variantId: string; size: string; style: string; price: number | null; inventoryItemId: string;
    available: number | null; error: string | null;
  }> = [];
  for (const v of product?.variants?.nodes || []) {
    const size = sizeOf(v);
    if (!size || size.toLowerCase().includes("custom")) continue;
    const item = v.inventoryItem || {};
    // A size Shopify does not track (made to order) still keeps an old stored number, e.g. 100:
    // it is not stock, so it is never copied into the app (11 Dec 2026, Aashina).
    const picked = item.tracked === false
      ? { error: "not tracked on Shopify (made to order): not stock" }
      : pickLevel(configuredLocation, item.inventoryLevel, item.inventoryLevels?.nodes);
    const price = Number.parseFloat(v.price);
    out.push({
      variantId: v.id,
      size,
      style: styleOf(v),
      price: Number.isFinite(price) ? price : null,
      inventoryItemId: item.id || "",
      available: "error" in picked ? null : picked.available,
      error: "error" in picked ? picked.error : null,
    });
  }
  return out;
}

// ─── Dupatta choice (8 Dec 2026) ─────────────────────────────
// Many Shopify designs sell each size in two or more styles (With / Without
// Dupatta, Light / Heavy Dupatta), and the app keeps one row per Shopify
// variant, so a size such as M has two rows. A sale used to come off the row
// with the most stock, which can be the other style. The caller now says which
// dupatta the order line has, and the matching variant is used when it can be
// told apart.

/** The dupatta choice an order line asks for. */
export type DupattaHint = "with" | "without" | "light" | "heavy";

export function normaliseHint(value: unknown): DupattaHint | null {
  const v = String(value ?? "").trim().toLowerCase();
  return v === "with" || v === "without" || v === "light" || v === "heavy" ? v : null;
}

const DUPATTA_WORD = /dup+at+a+|dupata|odhni|stole/; // spellings seen on Shopify: Dupatta, Dupata, Dupataa

/** Whether a variant's style text fits the dupatta choice. */
export function styleFits(hint: DupattaHint, style: string): boolean {
  const s = String(style || "").toLowerCase();
  const hasDupatta = DUPATTA_WORD.test(s);
  const without = /\bwithout\b|\bno\b/.test(s);
  if (hint === "without") return hasDupatta && without;
  if (!hasDupatta || without) return false;
  if (hint === "light") return /\blight\b/.test(s);
  if (hint === "heavy") return /\bheavy\b/.test(s);
  return true; // "with": any dupatta style (refused below if Light and Heavy both fit)
}

/**
 * The dupatta choice of an app design, from its name and has_dupatta flag (an
 * order line's includes_dupatta is copied from has_dupatta). Name and flag that
 * disagree (18 rows say "dupatta" but are marked without) give null: no guess.
 */
export function hintForProduct(product: { name?: unknown; has_dupatta?: unknown } | null): DupattaHint | null {
  if (!product) return null;
  const name = String(product.name ?? "").toLowerCase();
  const nameHasDupatta = DUPATTA_WORD.test(name) && !/\bwithout\b/.test(name);
  if (/\bheavy\s+dup/.test(name)) return "heavy";
  if (/\blight\s+dup/.test(name)) return "light";
  const flag = product.has_dupatta === true ? true : product.has_dupatta === false ? false : null;
  if (flag === true) return "with";
  if (flag === false) return nameHasDupatta ? null : "without";
  return nameHasDupatta ? "with" : null;
}

/**
 * Of the rows holding one size, the row whose Shopify variant fits the dupatta
 * choice. Returns null (caller keeps the old choice) when there is no hint, when
 * no row or more than one row fits, or when the fitting row has no stock while
 * another row does: never worse than before, and the reason is returned.
 *
 * @param rows   the size's rows, each with its linked shopify_variant_id
 * @param styles Shopify variant GID → style text, read from Shopify
 */
export function rowForDupatta<T extends { id: string; inventory?: unknown; shopify_variant_id?: unknown }>(
  rows: T[], styles: Map<string, string>, hint: DupattaHint | null,
): { row: T | null; note: string | null } {
  if (!hint || (rows || []).length < 2) return { row: null, note: null };
  const fits = rows.filter((r) => {
    const style = styles.get(toGid(r.shopify_variant_id, "ProductVariant"));
    return style !== undefined && styleFits(hint, style);
  });
  if (fits.length !== 1) {
    return { row: null, note: fits.length ? `More than one Shopify variant fits "${hint}" dupatta; used the size with stock.` : `No Shopify variant of this size is marked "${hint}" dupatta; used the size with stock.` };
  }
  const hit = fits[0];
  const othersHaveStock = rows.some((r) => r.id !== hit.id && (Number(r.inventory) || 0) > 0);
  if ((Number(hit.inventory) || 0) <= 0 && othersHaveStock) {
    return { row: null, note: `The "${hint}" dupatta variant shows no stock; used the size with stock.` };
  }
  return { row: hit, note: null };
}

/**
 * The row a change for one size goes to when the size is stored more than once
 * (Shopify has two variants per size on many designs): linked to Shopify
 * first, then the most stock, then id — so a sale comes off the variant that
 * actually holds the stock.
 */
export function canonicalRow<T extends { id: string; inventory?: unknown; shopify_variant_id?: unknown }>(rows: T[]): T | null {
  const sorted = [...(rows || [])].sort((a, b) =>
    (toGid(b.shopify_variant_id, "ProductVariant") ? 1 : 0) - (toGid(a.shopify_variant_id, "ProductVariant") ? 1 : 0)
    || (Number(b.inventory) || 0) - (Number(a.inventory) || 0)
    || String(a.id).localeCompare(String(b.id)));
  return sorted[0] || null;
}

export const sizeKey = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const isCustom = (s: unknown) => sizeKey(s).includes("custom");

/**
 * Shopify's variant for an app size, matched by size name (S = s = " S ").
 * Two candidate variants with the same size name → no match (never guess).
 */
export function matchBySize<T extends { size: string }>(size: unknown, readings: T[]): T | null {
  const hits = (readings || []).filter((r) => sizeKey(r.size) === sizeKey(size));
  return hits.length === 1 ? hits[0] : null;
}

/**
 * Compare the app's size rows for ONE design with Shopify's readings.
 *
 * Each app row mirrors ONE Shopify variant, so the app's per-size total equals
 * Shopify's (a size with two Shopify variants keeps two rows). A row with no
 * variant id, or one not on this product, is linked by size name to a Shopify
 * variant no other row holds. A row that copies another row's variant, or
 * cannot be linked while its size is covered by another row, is kept at 0 so
 * the size is not counted twice. Custom sizes are ignored.
 *
 * @returns updates (only rows that differ), sizes with no Shopify match,
 *          failed readings, and the rows newly linked.
 */
export function planUpdates(rows: any[], readings: ReturnType<typeof readingsFromProduct>) {
  const byVariant = new Map(readings.map((r) => [r.variantId, r]));
  const updates: Array<{ id: string; fields: Record<string, unknown>; size: string; from: number; to: number | null }> = [];
  const unlinked: string[] = [];
  const failed: string[] = [];
  const linked: Array<{ id: string; size: string; variantId: string }> = [];
  const real = (rows || []).filter((r) => !isCustom(r.size));
  // Most stock first, so when two rows copy one variant the stocked one keeps it.
  const ordered = [...real].sort((a, b) => (Number(b.inventory) || 0) - (Number(a.inventory) || 0) || String(a.id).localeCompare(String(b.id)));
  const claimed = new Set<string>();
  const holder = new Map<string, ReturnType<typeof readingsFromProduct>[number]>(); // row id → reading
  for (const row of ordered) {
    const gid = toGid(row.shopify_variant_id, "ProductVariant");
    if (gid && byVariant.has(gid) && !claimed.has(gid)) { claimed.add(gid); holder.set(row.id, byVariant.get(gid)!); }
  }
  for (const row of ordered) {
    if (holder.has(row.id)) continue;
    const free = readings.filter((r) => !claimed.has(r.variantId));
    const m = matchBySize(row.size, free);
    if (m) { claimed.add(m.variantId); holder.set(row.id, m); linked.push({ id: row.id, size: row.size, variantId: m.variantId }); }
  }
  const covered = new Set(real.filter((r) => holder.has(r.id)).map((r) => sizeKey(r.size)));
  const reported = new Set<string>();
  for (const row of real) {
    const r = holder.get(row.id);
    let target: number;
    const fields: Record<string, unknown> = {};
    if (r) {
      if (r.error || r.available === null) { failed.push(`${row.size}: ${r.error || "no quantity"}`); continue; }
      target = r.available;
      // Release 36: prices are NOT copied from Shopify any more. The app sells at
      // the client's catalogue price (products.base_price); Shopify only gives stock.
      if (r.inventoryItemId && row.shopify_inventory_item_id !== r.inventoryItemId) fields.shopify_inventory_item_id = r.inventoryItemId;
      if (toGid(row.shopify_variant_id, "ProductVariant") !== r.variantId) fields.shopify_variant_id = r.variantId;
    } else if (covered.has(sizeKey(row.size))) {
      target = 0; // a copy: another row already mirrors this size on Shopify
    } else {
      if (!reported.has(sizeKey(row.size))) { unlinked.push(row.size); reported.add(sizeKey(row.size)); }
      continue;
    }
    if (Number(row.inventory) !== target) fields.inventory = target;
    if (Object.keys(fields).length) {
      updates.push({ id: row.id, fields, size: row.size, from: Number(row.inventory) || 0, to: fields.inventory === undefined ? null : target });
    }
  }
  return { updates, unlinked, failed, linked };
}

/** { size: qty } of sizes in stock — the shape every app caller already reads. */
export function inventoryMap(rows: Array<{ size: string; inventory: number }>) {
  const map: Record<string, number> = {};
  for (const r of rows || []) {
    const n = Number(r.inventory) || 0;
    if (r.size && n > 0) map[r.size] = (map[r.size] || 0) + n;
  }
  return map;
}

/**
 * The delta to send for a write.
 *  adjust: `change` as given (+ adds, − removes); must be a non-zero integer.
 *  set:    target − current; target must be a whole number ≥ 0.
 */
export function deltaFor(action: string, current: number, change: unknown, target: unknown): { delta: number } | { error: string } {
  if (action === "adjust") {
    const d = Number(change);
    if (!Number.isInteger(d) || d === 0) return { error: "change must be a whole number other than 0." };
    return { delta: d };
  }
  if (action === "set") {
    const t = Number(target);
    if (!Number.isInteger(t) || t < 0) return { error: "quantity must be a whole number, 0 or more." };
    return { delta: t - current };
  }
  return { error: `Unknown write action: ${action}` };
}

/** Whether a Shopify userErrors list says the expected quantity was stale. */
export function isStale(userErrors: any[]): boolean {
  return (userErrors || []).some((e) => e?.code === "CHANGE_FROM_QUANTITY_STALE"
    || /change.?from.?quantity|stale/i.test(String(e?.message || "")));
}

/** Product ids of synced lines in website orders (for the sync run). */
export function soldProductIds(orders: Array<{ items: any }>): string[] {
  const ids = new Set<string>();
  for (const o of orders || []) {
    for (const it of Array.isArray(o.items) ? o.items : []) {
      if (it?.product_id && (it.sync_enabled === true || it.sync_enabled === "true")) ids.add(String(it.product_id));
    }
  }
  return [...ids];
}

/**
 * Shopify product GIDs of the lines in website orders. Website lines are saved
 * with product_id null (the app design is not known when the order arrives) but
 * with shopify_product_id, so the sync finds the design through that. Before
 * 8 Dec 2026 only product_id was read, so the quick refresh after a website
 * sale never ran and stock waited for the rotation (30 minutes or more).
 */
export function soldShopifyProductGids(orders: Array<{ items: any }>): string[] {
  const ids = new Set<string>();
  for (const o of orders || []) {
    for (const it of Array.isArray(o.items) ? o.items : []) {
      const gid = toGid(it?.shopify_product_id, "Product");
      if (gid.startsWith("gid://shopify/Product/")) ids.add(gid);
    }
  }
  return [...ids];
}

/**
 * App design ids for a list of Shopify product GIDs.
 * @param products app designs with their stored shopify_product_id (GID or number)
 */
export function designsForShopifyProducts(gids: string[], products: Array<{ id: string; shopify_product_id: unknown }>): string[] {
  const wanted = new Set(gids || []);
  return (products || [])
    .filter((p) => wanted.has(toGid(p.shopify_product_id, "Product")))
    .map((p) => p.id);
}

/**
 * The next rotation batch: `size` ids after `cursor` in id order, wrapping
 * to the start. Returns the batch and the cursor to store for next time.
 */
export function nextBatch(allIds: string[], cursor: string | null, size: number) {
  const ids = [...allIds].sort();
  if (!ids.length) return { batch: [] as string[], cursor: null as string | null };
  let start = cursor ? ids.findIndex((id) => id > cursor) : 0;
  if (start < 0) start = 0;
  const batch: string[] = [];
  for (let i = 0; i < Math.min(size, ids.length); i++) batch.push(ids[(start + i) % ids.length]);
  return { batch, cursor: batch[batch.length - 1] };
}

/** Split a list into chunks of n. */
export function chunk<T>(list: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

// ─── Designs (catalogue step 6, 10 Dec 2026) ─────────────────
// A design keeps one Shopify product per colour (colour_shopify_links) and, for
// each size of a combination, the exact Shopify variant whose count is its
// ready stock (variant_shopify_links, role 'stock'). Nothing is matched by
// size or name: only the stored variant link counts.

/** Rotation key of a design colour's Shopify product (LXRTS rows use their bare id). */
export const colourKey = (linkId: string) => `c:${linkId}`;

/**
 * Size rows of one design colour against Shopify's readings of its product.
 * @param rows  { id, size, inventory, link }: link = the stored Shopify variant id (GID or number)
 * @returns updates for rows whose linked variant was read with a different count;
 *          missing = sizes whose linked variant is not on that Shopify product any more;
 *          failed = linked variants Shopify gave no count for.
 */
export function planDesignUpdates(
  rows: Array<{ id: string; size: string; inventory: unknown; link: unknown }>,
  readings: ReturnType<typeof readingsFromProduct>,
) {
  const byVariant = new Map(readings.map((r) => [r.variantId, r]));
  const updates: Array<{ id: string; size: string; from: number; to: number; inventoryItemId: string }> = [];
  const missing: string[] = [];
  const failed: string[] = [];
  const unchanged: string[] = [];
  for (const row of rows || []) {
    const gid = toGid(row.link, "ProductVariant");
    const r = gid ? byVariant.get(gid) : undefined;
    if (!r) { missing.push(row.size); continue; }
    if (r.error || r.available === null) { failed.push(`${row.size}: ${r.error || "no quantity"}`); continue; }
    const from = Number(row.inventory) || 0;
    if (from !== r.available) updates.push({ id: row.id, size: row.size, from, to: r.available, inventoryItemId: r.inventoryItemId });
    else unchanged.push(row.id);
  }
  return { updates, missing, failed, unchanged };
}

/** Design colour links whose Shopify product was sold on the website. */
export function coloursForShopifyProducts(gids: string[], links: Array<{ id: string; shopify_product_id: unknown }>): string[] {
  const wanted = new Set(gids || []);
  return (links || []).filter((l) => wanted.has(toGid(l.shopify_product_id, "Product"))).map((l) => l.id);
}
