import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  canonicalRow, chunk, colourKey, coloursForShopifyProducts, deltaFor, designsForShopifyProducts, planDesignUpdates, hintForProduct, inventoryMap, isStale,
  nextBatch, normaliseHint, pickLevel, planUpdates, PRODUCTS_PER_QUERY, readingsFromProduct,
  ROTATION_BATCH, rowForDupatta, SET_ROLES, SHOPIFY_API_VERSION, soldProductIds,
  soldShopifyProductGids, toGid, VARIANTS_FIRST_READ, VARIANTS_PER_PAGE,
} from "./logic.ts";

// ============================================================
// shopify-inventory-v2 — LXRTS stock between the app and Shopify.
//
// Shopify holds the true LXRTS count; product_variants.inventory is the
// app's copy of it. Replaces the old `shopify-inventory` function, which had
// no login check, adjusted "whichever location came first", and asked for a
// retired API version (served today as 2026-01; from 16 Jan 2027 it would fall
// forward to 2026-04, where its adjust call is rejected).
//
// Actions (POST JSON):
//   { action: "fetch",  product_id }                           any staff
//       Read Shopify, copy each linked size's count (and price) into
//       product_variants, return { success, inventory: { size: qty } }.
//   { action: "adjust", product_id, size, change, source, order_no?, dupatta? }   any staff
//       A real movement: + adds, − removes (sales, cancellations, receiving).
//       dupatta ("with" | "without" | "light" | "heavy") picks the Shopify
//       variant when a size has one per dupatta style; left out, it is read
//       from the design's name and has_dupatta (8 Dec 2026).
//
// 8 Dec 2026 sync repairs: every variant of a design is read (was the first 30);
// "Kurta Size" and "Age" count as the size option; a sale or cancellation goes
// to the variant matching the dupatta; designs sold on the website are found by
// their Shopify product id, so they refresh on the next run (about a minute).
//   { action: "set",    product_id, size, quantity, source }  SET_ROLES only
//       A manual correction to an exact number.
//   { action: "retry",  log_id }                               SET_ROLES only
//       Send a failed change again.
//   { action: "sync" }                                         scheduled job only
//       Refresh designs sold on the website since the last run plus a
//       rotating batch, so Shopify-side changes reach the app. Also releases
//       expired piece holds (Release 35) and puts their Shopify count back.
//   { action: "hold",    code }                                any staff
//       Release 35: a scanned piece label (NAS-RED-ST-L-001). Holds the piece
//       for HOLD_MINUTES and lowers Shopify by 1 (LXRTS) so no one else can
//       sell it. Returns the piece, its product and the result.
//   { action: "release", code, force? }                        holder (force: SET_ROLES)
//       Puts a held piece back on sale and Shopify back up by 1.
//   { action: "catalogue", cursor? }                           SET_ROLES only
//       Release 36, READ ONLY: one page of Shopify products (title, handle,
//       status, tags, sizes with variant ids, price and stock). Call again with
//       the returned next_cursor until it is null.
//   Add "dry_run": true to fetch/adjust/set/hold to do every read and return
//   the plan without writing to Shopify or the database.
//
// Webhook (optional, OFF until SHOPIFY_INVENTORY_WEBHOOK_SECRET is set):
//   Shopify "inventory_levels/update" — used as a trigger only: the design is
//   re-read from Shopify, exactly like a fetch.
//
// Every change to Shopify uses compare-and-swap (changeFromQuantity = the
// number just read) and an idempotency key, so a change can never apply twice
// and never lands on a number that moved underneath it. A stale read is
// re-read and tried again, up to 3 times.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   SHOPIFY_ACCESS_TOKEN               Admin API token (read_inventory, write_inventory, read_products)
//   SHOPIFY_STOCK_SYNC_SECRET          shared with the scheduled job (any long random string)
//   SHOPIFY_LOCATION_ID                optional; the Shopify location holding LXRTS stock
//   SHOPIFY_INVENTORY_WEBHOOK_SECRET   optional; turns the webhook on
// Deploy with Supabase's JWT verification ON for now (callers send the user's
// login or, for the scheduled job, the public key): an extra layer on top of
// the function's own checks. Turn it OFF only when the Shopify webhook is added
// (Shopify cannot send a Supabase login):
//   supabase functions deploy shopify-inventory-v2 --project-ref qlqvchcvuwjnfranqcmx
// ============================================================

const SHOPIFY_STORE = "sheetalbatraindia.myshopify.com";
const GRAPHQL_URL = `https://${SHOPIFY_STORE}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`;

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SHOPIFY_ACCESS_TOKEN = Deno.env.get("SHOPIFY_ACCESS_TOKEN") || "";
const SYNC_SECRET = Deno.env.get("SHOPIFY_STOCK_SYNC_SECRET") || "";
const WEBHOOK_SECRET = Deno.env.get("SHOPIFY_INVENTORY_WEBHOOK_SECRET") || "";
const LOCATION_ID = toGid(Deno.env.get("SHOPIFY_LOCATION_ID") || "", "Location");

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-secret",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// ─── Shopify ────────────────────────────────────────────────

type GqlResult = { data?: any; errors?: any[]; extensions?: any };

async function shopify(query: string, variables: Record<string, unknown>): Promise<GqlResult> {
  const res = await fetch(GRAPHQL_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": SHOPIFY_ACCESS_TOKEN },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`Shopify HTTP ${res.status}`);
  return await res.json();
}

const throttled = (r: GqlResult) => (r.errors || []).some((e: any) => e?.extensions?.code === "THROTTLED");

// One location configured → read that level; otherwise read the item's levels
// and let pickLevel insist on exactly one.
const LEVEL_FIELDS = LOCATION_ID
  ? `inventoryLevel(locationId: "${LOCATION_ID}") { location { id } quantities(names: ["available"]) { name quantity } }`
  : `inventoryLevels(first: 3) { nodes { location { id } quantities(names: ["available"]) { name quantity } } }`;

const VARIANT_QUERY = `query variantStock($id: ID!) {
  productVariant(id: $id) { id inventoryItem { id tracked ${LEVEL_FIELDS} } }
}`;

const VARIANT_FIELDS = `id price selectedOptions { name value } inventoryItem { id tracked ${LEVEL_FIELDS} }`;

const PRODUCTS_QUERY = `query productsStock($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Product {
      id
      variants(first: ${VARIANTS_FIRST_READ}) {
        pageInfo { hasNextPage endCursor }
        nodes { ${VARIANT_FIELDS} }
      }
    }
  }
}`;

// The rest of one design's variants, a page at a time (designs with more than
// VARIANTS_FIRST_READ variants: e.g. 11 sizes × 3 dupatta styles + Custom).
const MORE_VARIANTS_QUERY = `query moreVariants($id: ID!, $after: String) {
  product(id: $id) {
    variants(first: ${VARIANTS_PER_PAGE}, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { ${VARIANT_FIELDS} }
    }
  }
}`;

/**
 * Read the remaining variant pages of one product node in place, so the node
 * holds every variant. Returns false when Shopify asked us to slow down
 * (the node then keeps what was read, and the caller treats the run as stopped
 * early, so nothing is reported missing).
 */
async function readAllVariants(node: any): Promise<boolean> {
  let page = node?.variants?.pageInfo;
  while (page?.hasNextPage && page.endCursor) {
    const r = await shopify(MORE_VARIANTS_QUERY, { id: node.id, after: page.endCursor });
    if (throttled(r)) return false;
    if (r.errors?.length) throw new Error(r.errors[0]?.message || "Shopify read failed");
    const more = r.data?.product?.variants;
    node.variants.nodes.push(...(more?.nodes || []));
    page = more?.pageInfo;
  }
  return true;
}

const ADJUST_MUTATION = `mutation adjustStock($input: InventoryAdjustQuantitiesInput!, $idempotencyKey: String!) {
  inventoryAdjustQuantities(input: $input) @idempotent(key: $idempotencyKey) {
    userErrors { field message code }
    inventoryAdjustmentGroup { reason changes { name delta } }
  }
}`;

/** Current available stock of one variant at the LXRTS location. */
async function readVariant(variantGid: string) {
  const r = await shopify(VARIANT_QUERY, { id: variantGid });
  if (r.errors?.length) throw new Error(r.errors[0]?.message || "Shopify read failed");
  const item = r.data?.productVariant?.inventoryItem;
  if (!item?.id) throw new Error("Shopify has no inventory item for this size.");
  if (item.tracked === false) throw new Error("Shopify does not track stock for this size (made to order): nothing to change.");
  const picked = pickLevel(LOCATION_ID, item.inventoryLevel, item.inventoryLevels?.nodes);
  if ("error" in picked) throw new Error(picked.error);
  return { inventoryItemId: item.id as string, locationId: picked.locationId, available: picked.available };
}

/** Read several designs; returns readings per Shopify product GID. */
async function readProducts(productGids: string[]) {
  const byProduct = new Map<string, ReturnType<typeof readingsFromProduct>>();
  let stoppedEarly = false;
  for (const ids of chunk(productGids, PRODUCTS_PER_QUERY)) {
    const r = await shopify(PRODUCTS_QUERY, { ids });
    if (throttled(r)) { stoppedEarly = true; break; }
    if (r.errors?.length) throw new Error(r.errors[0]?.message || "Shopify read failed");
    for (const node of r.data?.nodes || []) {
      if (!node?.id) continue;
      // A design only half read must not be compared (its last sizes would
      // look unlinked): leave it out and stop, it is read again next run.
      if (!await readAllVariants(node)) { stoppedEarly = true; break; }
      byProduct.set(node.id, readingsFromProduct(node, LOCATION_ID));
    }
    if (stoppedEarly) break;
    // Leave room for order sync and the store: stop when the bucket runs low.
    const left = r.extensions?.cost?.throttleStatus?.currentlyAvailable;
    if (typeof left === "number" && left < 400) { stoppedEarly = true; break; }
  }
  return { byProduct, stoppedEarly };
}

// ─── Database helpers ───────────────────────────────────────

const VARIANT_COLS = "id, product_id, size, inventory, price, shopify_variant_id, shopify_inventory_item_id";

/**
 * Re-read designs from Shopify and copy differences into product_variants.
 * @returns per-design results for the caller to report.
 */
async function refreshProducts(productIds: string[], dryRun = false) {
  const results: Record<string, { name?: string; updated: number; unlinked: string[]; failed: string[]; changes: unknown[]; linked?: Array<{ id: string; size: string; variantId: string }> }> = {};
  if (!productIds.length) return { results, stoppedEarly: false };
  const { data: products, error: pErr } = await supabase.from("products").select("id, name, shopify_product_id").in("id", productIds);
  if (pErr) throw new Error(pErr.message);
  const gidOf = new Map<string, string>();
  const nameOf = new Map<string, string>((products || []).map((p: any) => [p.id, p.name || p.id]));
  for (const p of products || []) {
    const gid = toGid(p.shopify_product_id, "Product");
    if (gid.startsWith("gid://shopify/Product/")) gidOf.set(p.id, gid);
    else results[p.id] = { updated: 0, unlinked: [], failed: ["Design has no valid Shopify product id"], changes: [] };
  }
  const { byProduct, stoppedEarly } = await readProducts([...new Set(gidOf.values())]);
  const { data: rows, error: vErr } = await supabase.from("product_variants").select(VARIANT_COLS).in("product_id", [...gidOf.keys()]);
  if (vErr) throw new Error(vErr.message);
  const now = new Date().toISOString();
  for (const [productId, gid] of gidOf) {
    const readings = byProduct.get(gid);
    if (!readings) { if (!stoppedEarly) results[productId] = { updated: 0, unlinked: [], failed: ["Shopify did not return this design"], changes: [] }; continue; }
    const mine = (rows || []).filter((r: any) => r.product_id === productId);
    const plan = planUpdates(mine, readings);
    let updated = 0;
    if (!dryRun) {
      for (const u of plan.updates) {
        const { error } = await supabase.from("product_variants").update({ ...u.fields, last_synced_at: now }).eq("id", u.id);
        if (error) plan.failed.push(`${u.size}: ${error.message}`); else updated += 1;
      }
      // Stamp unchanged linked rows too, so "last synced" means "checked".
      const touched = new Set(plan.updates.map((u) => u.id));
      const linkedIds = mine.filter((r: any) => !touched.has(r.id) && !plan.unlinked.includes(r.size)).map((r: any) => r.id);
      if (linkedIds.length) await supabase.from("product_variants").update({ last_synced_at: now }).in("id", linkedIds);
    }
    results[productId] = { name: nameOf.get(productId), updated, unlinked: plan.unlinked, failed: plan.failed, linked: plan.linked, changes: plan.updates.filter((u) => u.to !== null).map((u) => ({ id: u.id, size: u.size, from: u.from, to: u.to })) };
  }
  return { results, stoppedEarly };
}

async function logInsert(row: Record<string, unknown>): Promise<string | null> {
  const { data, error } = await supabase.from("shopify_stock_log").insert(row).select("id").single();
  if (error) { console.error("shopify_stock_log insert failed:", error.message); return null; }
  return data?.id || null;
}
async function logUpdate(id: string | null, fields: Record<string, unknown>) {
  if (!id) return;
  const { error } = await supabase.from("shopify_stock_log").update(fields).eq("id", id);
  if (error) console.error("shopify_stock_log update failed:", error.message);
}

// ─── Writes ─────────────────────────────────────────────────

type WriteInput = {
  action: "adjust" | "set"; productId: string; size: string;
  change?: unknown; quantity?: unknown; source?: string; orderNo?: string;
  dryRun?: boolean; user: { email: string; role: string } | null; retryOf?: string;
  /** Optional "with" | "without" | "light" | "heavy"; read from the design when absent. */
  dupatta?: unknown;
  /** A design line's combination: its size row and stock link are exact (no dupatta guess). */
  variationId?: string | null;
};

/**
 * Which of a size's linked rows fits the dupatta choice. Reads the design once
 * from Shopify for each variant's style. Never throws: any problem keeps the
 * old choice (the row with stock) and says why.
 */
/**
 * Re-read design colours from Shopify (colour_shopify_links) and copy each
 * linked variant's count into its size row (variant_shopify_links, role
 * 'stock'). Catalogue step 6, 10 Dec 2026.
 * @param linkIds colour_shopify_links ids
 */
async function refreshDesignColours(linkIds: string[], dryRun = false) {
  const results: Record<string, { name?: string; updated: number; unlinked: string[]; failed: string[]; changes: Array<{ id: string; product_id: string; size: string; from: number; to: number }> }> = {};
  if (!linkIds.length) return { results, stoppedEarly: false };
  const { data: links, error: lErr } = await supabase.from("colour_shopify_links")
    .select("id, colour_id, shopify_product_id, design_colours(product_id, colour, products(name))")
    .in("id", linkIds).eq("store", "india");
  if (lErr) throw new Error(lErr.message);
  const gids = [...new Set((links || []).map((l: any) => toGid(l.shopify_product_id, "Product")).filter((g: string) => g.startsWith("gid://shopify/Product/")))];
  const { byProduct, stoppedEarly } = await readProducts(gids);
  const now = new Date().toISOString();
  for (const l of links || []) {
    const dc: any = l.design_colours || {};
    const name = `${dc.products?.name || "Design"} - ${dc.colour || ""}`;
    const readings = byProduct.get(toGid(l.shopify_product_id, "Product"));
    if (!readings) { if (!stoppedEarly) results[l.id] = { name, updated: 0, unlinked: [], failed: ["Shopify did not return this product"], changes: [] }; continue; }
    // The colour's combinations, their size rows and each row's stock link.
    const { data: vars } = await supabase.from("design_variations").select("id").eq("colour_id", l.colour_id);
    const varIds = (vars || []).map((v: any) => v.id);
    const { data: pvs } = varIds.length
      ? await supabase.from("product_variants").select("id, product_id, size, inventory, variant_shopify_links(shopify_variant_id, role, store)").in("variation_id", varIds)
      : { data: [] as any[] };
    const rows = (pvs || []).map((pv: any) => ({
      id: pv.id, product_id: pv.product_id, size: pv.size, inventory: pv.inventory,
      link: (pv.variant_shopify_links || []).find((x: any) => x.role === "stock" && (x.store || "india") === "india")?.shopify_variant_id || null,
    })).filter((r: any) => r.link);
    const plan = planDesignUpdates(rows, readings);
    let updated = 0;
    if (!dryRun) {
      for (const u of plan.updates) {
        const { error } = await supabase.from("product_variants").update({ inventory: u.to, last_synced_at: now }).eq("id", u.id);
        if (error) plan.failed.push(`${u.size}: ${error.message}`); else updated += 1;
      }
      const checked = rows.filter((r: any) => !plan.missing.includes(r.size)).map((r: any) => r.id);
      if (checked.length) {
        await supabase.from("variant_shopify_links").update({ last_synced_at: now }).in("product_variant_id", checked).eq("role", "stock");
        const stamp = checked.filter((id: string) => !plan.updates.some((u) => u.id === id));
        if (stamp.length) await supabase.from("product_variants").update({ last_synced_at: now }).in("id", stamp);
      }
    }
    const pid = new Map(rows.map((r: any) => [r.id, r.product_id]));
    results[l.id] = { name, updated, unlinked: plan.missing, failed: plan.failed,
      changes: plan.updates.map((u) => ({ id: u.id, product_id: String(pid.get(u.id)), size: u.size, from: u.from, to: u.to })) };
  }
  return { results, stoppedEarly };
}

/** The Shopify variant counted as this design size's ready stock (or ""). */
async function designStockLink(productVariantId: string): Promise<string> {
  const { data } = await supabase.from("variant_shopify_links").select("shopify_variant_id")
    .eq("product_variant_id", productVariantId).eq("role", "stock").eq("store", "india").maybeSingle();
  return toGid(data?.shopify_variant_id, "ProductVariant");
}

async function rowByDupatta(productId: string, rows: any[], explicit: unknown) {
  try {
    const { data: product } = await supabase.from("products")
      .select("name, has_dupatta, shopify_product_id").eq("id", productId).maybeSingle();
    const hint = normaliseHint(explicit) || hintForProduct(product);
    if (!hint) return { row: null, note: null };
    const gid = toGid(product?.shopify_product_id, "Product");
    if (!gid.startsWith("gid://shopify/Product/")) return { row: null, note: null };
    const { byProduct } = await readProducts([gid]);
    const styles = new Map((byProduct.get(gid) || []).map((r) => [r.variantId, r.style]));
    return rowForDupatta(rows, styles, hint);
  } catch (e) {
    return { row: null, note: `Dupatta check skipped: ${(e as Error).message}` };
  }
}

/**
 * Change one size on Shopify, then copy Shopify's new number into the app.
 * Always resolves (never throws) with { success, ... } so callers can report.
 */
async function write(input: WriteInput) {
  const { action, productId, size, dryRun } = input;
  if (!productId || !size) return { success: false, error: "product_id and size are required." };

  // A size can have two Shopify variants (two rows), usually one per dupatta
  // style. Change the one that fits the order line's dupatta when it can be
  // told apart (8 Dec 2026); otherwise, as before, the one holding stock.
  let variant: any = null;
  let variantGid = "";
  let dupattaNote: string | null = null;
  const design = !!input.variationId;
  if (design) {
    // A design: the combination's own size row and its stored stock link.
    const { data: rows } = await supabase.from("product_variants").select("id, inventory")
      .eq("product_id", productId).eq("variation_id", input.variationId).eq("size", size).limit(1);
    variant = rows?.[0] || null;
    if (variant) variantGid = await designStockLink(variant.id);
  } else {
    const { data: sameSize } = await supabase.from("product_variants")
      .select("id, inventory, shopify_variant_id").eq("product_id", productId).eq("size", size);
    variant = canonicalRow(sameSize || []);
    const linkedSameSize = (sameSize || []).filter((r: any) => toGid(r.shopify_variant_id, "ProductVariant"));
    if (linkedSameSize.length > 1) {
      const picked = await rowByDupatta(productId, linkedSameSize, input.dupatta);
      if (picked.row) variant = picked.row;
      dupattaNote = picked.note;
    }
    variantGid = toGid(variant?.shopify_variant_id, "ProductVariant");
  }
  if (!design && variant && !variantGid) {
    // Not linked yet (a new design entered with only its product id): read the
    // design from Shopify, which links its sizes by name, then use that link.
    const { results } = await refreshProducts([productId], dryRun);
    const link = (results[productId]?.linked || []).find((l) => l.id === variant.id);
    if (link) variantGid = link.variantId;
  }

  const base = {
    action, source: input.source || null, order_no: input.orderNo || null,
    product_id: productId, size, shopify_variant_id: variantGid || null,
    requested_change: action === "adjust" ? Number(input.change) : null,
    requested_quantity: action === "set" ? Number(input.quantity) : null,
    user_email: input.user?.email || null, retry_of: input.retryOf || null,
    // only design lines carry it (column added by r43_01), so old writes never need the column
    ...(design ? { variation_id: input.variationId } : {}),
  };

  if (!variant || !variantGid.startsWith("gid://shopify/ProductVariant/")) {
    const error = design ? "This size of the design is not linked to a Shopify variant." : "This size is not linked to a Shopify variant.";
    if (!dryRun) await logInsert({ ...base, status: "failed", retryable: false, error });
    return { success: false, error };
  }

  const logId = dryRun ? null : await logInsert({ ...base, status: "pending", retryable: false });
  let lastError = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    let read;
    try {
      read = await readVariant(variantGid);
    } catch (e) {
      lastError = (e as Error).message;
      await logUpdate(logId, { status: "failed", retryable: true, error: lastError });
      return { success: false, error: lastError, log_id: logId };
    }
    const d = deltaFor(action, read.available, input.change, input.quantity);
    if ("error" in d) {
      await logUpdate(logId, { status: "failed", retryable: false, error: d.error, before_qty: read.available });
      return { success: false, error: d.error, log_id: logId };
    }
    const after = read.available + d.delta;
    if (dryRun) {
      return { success: true, dry_run: true, before: read.available, delta: d.delta, after, location_id: read.locationId, variant_id: variantGid, dupatta_note: dupattaNote };
    }
    if (d.delta === 0) {
      await supabase.from("product_variants").update({ inventory: read.available, shopify_inventory_item_id: read.inventoryItemId, last_synced_at: new Date().toISOString() }).eq("id", variant.id);
      await logUpdate(logId, { status: "sent", before_qty: read.available, delta: 0, after_qty: read.available, location_id: read.locationId });
      return { success: true, before: read.available, delta: 0, after: read.available, log_id: logId, dupatta_note: dupattaNote };
    }

    let r: GqlResult;
    try {
      r = await shopify(ADJUST_MUTATION, {
        idempotencyKey: `${logId}-${attempt}`,
        input: {
          reason: "correction",
          name: "available",
          referenceDocumentUri: `sheetalbatra://stock/${input.source || action}/${logId}`,
          changes: [{
            delta: d.delta,
            inventoryItemId: read.inventoryItemId,
            locationId: read.locationId,
            changeFromQuantity: read.available,
          }],
        },
      });
    } catch (e) {
      // The request may or may not have reached Shopify. Do not offer a blind
      // retry of a relative change; ask for the number to be checked instead.
      lastError = (e as Error).message;
      await logUpdate(logId, { status: "unknown", retryable: false, before_qty: read.available, delta: d.delta, location_id: read.locationId,
        error: `No answer from Shopify (${lastError}). Check this size on Shopify before changing it again.` });
      return { success: false, error: lastError, log_id: logId };
    }

    const userErrors = r.data?.inventoryAdjustQuantities?.userErrors || [];
    if (!r.errors?.length && !userErrors.length && r.data?.inventoryAdjustQuantities) {
      await supabase.from("product_variants").update({ inventory: after, shopify_inventory_item_id: read.inventoryItemId, last_synced_at: new Date().toISOString() }).eq("id", variant.id);
      await logUpdate(logId, { status: "sent", before_qty: read.available, delta: d.delta, after_qty: after, location_id: read.locationId, error: null });
      return { success: true, before: read.available, delta: d.delta, after, log_id: logId, dupatta_note: dupattaNote };
    }
    if (isStale(userErrors) && attempt < 3) continue; // stock moved since we read it: read again
    lastError = userErrors.map((e: any) => e.message).join("; ") || r.errors?.[0]?.message || "Shopify rejected the change.";
    await logUpdate(logId, { status: "failed", retryable: true, before_qty: read.available, delta: d.delta, location_id: read.locationId, error: lastError });
    return { success: false, error: lastError, log_id: logId };
  }
  await logUpdate(logId, { status: "failed", retryable: true, error: "Stock kept changing on Shopify; try again." });
  return { success: false, error: "Stock kept changing on Shopify; try again.", log_id: logId };
}

// ─── Catalogue read (Release 36, read only) ─────────────────

const CATALOGUE_QUERY = `query catalogue($after: String) {
  products(first: 10, after: $after, sortKey: TITLE) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id title handle status productType tags totalInventory
      variants(first: ${VARIANTS_FIRST_READ}) {
        pageInfo { hasNextPage endCursor }
        nodes { ${VARIANT_FIELDS} }
      }
    }
  }
}`;

/**
 * Up to `pages` pages of 10 products from `cursor`, each with ALL its variants
 * (before 8 Dec 2026: 25 products with only their first 30 variants). Writes nothing.
 */
async function readCatalogue(cursor: string | null, pages = 15) {
  const products: unknown[] = [];
  let after = cursor;
  for (let i = 0; i < pages; i++) {
    const r = await shopify(CATALOGUE_QUERY, { after });
    if (throttled(r)) return { products, next_cursor: after, throttled: true };
    if (r.errors?.length) throw new Error(r.errors[0]?.message || "Shopify read failed");
    const page = r.data?.products;
    const pageProducts: unknown[] = [];
    for (const p of page?.nodes || []) {
      // Throttled half way through a page: return the page start, so the next
      // call reads this page again whole.
      if (!await readAllVariants(p)) return { products, next_cursor: after, throttled: true };
      pageProducts.push({
        id: p.id, title: p.title, handle: p.handle, status: p.status, type: p.productType,
        tags: p.tags, total: p.totalInventory,
        sizes: readingsFromProduct(p, LOCATION_ID).map((x) => ({ size: x.size, style: x.style, variant_id: x.variantId, price: x.price, available: x.available, error: x.error })),
      });
    }
    products.push(...pageProducts);
    if (!page?.pageInfo?.hasNextPage) return { products, next_cursor: null };
    after = page.pageInfo.endCursor;
    const left = r.extensions?.cost?.throttleStatus?.currentlyAvailable;
    if (typeof left === "number" && left < 400) return { products, next_cursor: after, throttled: true };
  }
  return { products, next_cursor: after };
}

// ─── Piece holds (Release 35) ───────────────────────────────

const HOLD_MINUTES = 30;
const PIECE_PRODUCT_COLS = "id, name, sku_id, base_price, image_url, sync_enabled, is_custom_piece, default_color, available_size, shopify_product_id";

/** True when the piece table has not been created yet (SQL not run). */
const missingPieces = (e: any) => !!e && (e.code === "PGRST202" || e.code === "PGRST205" || e.code === "42P01" || /does not exist|schema cache/i.test(e.message || ""));

async function holdPiece(rawCode: unknown, user: { email: string; role: string }, dryRun: boolean) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return { success: false, error: "No label code was scanned." };
  const { data: sp } = await supabase.from("salesperson").select("*").eq("email", user.email).maybeSingle();
  const name = (sp as any)?.saleperson || "";
  const store = (sp as any)?.store_name || (sp as any)?.store || "";

  let result: any;
  if (dryRun) {
    // Local copy of the app: read only, say what a real scan would do.
    const { data: piece, error } = await supabase.from("stock_pieces").select("*").eq("code", code).maybeSingle();
    if (error) return { success: false, error: missingPieces(error) ? "Piece labels are not set up yet (run the Release 35 SQL)." : error.message };
    if (!piece) result = { result: "not_found" };
    else {
      const { data: kp } = await supabase.from("products").select("*").eq("id", piece.product_id).maybeSingle();
      const kind = kp?.is_design ? "design" : kp?.sync_enabled ? "lxrts" : kp?.is_custom_piece ? "custom" : "mto";
      const busy = piece.status === "held" && new Date(piece.held_until) > new Date() && piece.held_by !== user.email;
      result = {
        piece, kind, need_shopify: false,
        result: piece.status === "sold" || piece.status === "void" ? piece.status : kind === "mto" ? "sample" : busy ? "held_by_other" : "held",
      };
    }
  } else {
    const { data, error } = await supabase.rpc("stock_piece_hold", { p_code: code, p_email: user.email, p_name: name, p_store: store, p_minutes: HOLD_MINUTES });
    if (error) return { success: false, error: missingPieces(error) ? "Piece labels are not set up yet (run the Release 35 SQL)." : error.message };
    result = data;
  }
  if (result.result === "not_found") return { success: true, result: "not_found", code };

  const piece = result.piece;
  const { data: product } = await supabase.from("products").select(PIECE_PRODUCT_COLS).eq("id", piece.product_id).maybeSingle();

  let shopify: { ok: boolean; error?: string } | null = null;
  if (!dryRun && result.need_shopify) {
    const w = await write({ action: "adjust", productId: piece.product_id, size: piece.size, change: -1, source: "scan-hold", orderNo: code, user });
    if (w.success) {
      await supabase.rpc("stock_piece_set_stock_held", { p_code: code });
      piece.stock_held = true;
      shopify = { ok: true };
    } else {
      // The piece is still held for this SA (no other SA can scan it); only
      // the website was not told. The order will lower Shopify as usual.
      shopify = { ok: false, error: w.error };
    }
  }
  return { success: true, result: result.result, kind: result.kind, piece, product, shopify, hold_minutes: HOLD_MINUTES, dry_run: dryRun || undefined };
}

async function releasePiece(rawCode: unknown, user: { email: string; role: string }, force: boolean, dryRun: boolean) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return { success: false, error: "code is required." };
  if (force && !SET_ROLES.includes(user.role)) return { success: false, error: "You are not allowed to release another person's hold." };
  if (dryRun) return { success: true, dry_run: true, released: false };
  const { data, error } = await supabase.rpc("stock_piece_release", { p_code: code, p_email: user.email, p_force: force });
  if (error) return { success: false, error: error.message };
  let shopify: unknown = null;
  if (data?.released && data.kind === "lxrts" && data.stock_held) {
    const w = await write({ action: "adjust", productId: data.product_id, size: data.size, change: 1, source: "scan-release", orderNo: code, user });
    shopify = w.success ? { ok: true } : { ok: false, error: w.error };
  }
  return { success: true, ...data, shopify };
}

/** Expired holds → back on sale, Shopify +1 each. Never throws. */
async function releaseExpiredHolds() {
  try {
    const { data, error } = await supabase.rpc("stock_pieces_release_expired");
    if (error) { if (!missingPieces(error)) console.error("release expired holds:", error.message); return 0; }
    for (const row of data || []) {
      const w = await write({ action: "adjust", productId: row.product_id, size: row.size, change: 1, source: "scan-hold-expired", orderNo: row.code, user: null });
      if (!w.success) console.error(`hold expiry +1 failed for ${row.code}:`, w.error);
    }
    return (data || []).length;
  } catch (e) {
    console.error("release expired holds:", (e as Error).message);
    return 0;
  }
}

// ─── Scheduled sync ─────────────────────────────────────────

async function runSync() {
  const now = new Date();
  // Take the run lock (one UPDATE, so two overlapping runs cannot both win).
  const { data: lock } = await supabase.from("shopify_stock_sync_state")
    .update({ running_until: new Date(now.getTime() + 55_000).toISOString() })
    .eq("id", 1)
    .or(`running_until.is.null,running_until.lt."${now.toISOString()}"`)
    .select("last_run_at, cursor").maybeSingle();
  if (!lock) return { success: true, skipped: "another sync run is still going" };

  try {
    const holdsReleased = await releaseExpiredHolds();
    const since = new Date((lock.last_run_at ? new Date(lock.last_run_at).getTime() : now.getTime() - 10 * 60_000) - 2 * 60_000);
    const { data: orders } = await supabase.from("orders").select("items")
      .like("order_no", "SB-SHOP%")
      .or(`created_at.gte."${since.toISOString()}",updated_at.gte."${since.toISOString()}"`).limit(500);
    // Only designs linked to Shopify (Release 36: LXRTS rows without a Shopify
    // LXRTS product yet exist with 0 stock and are skipped, not reported).
    const { data: syncedAll } = await supabase.from("products").select("id, shopify_product_id, merged_into").eq("sync_enabled", true).not("shopify_product_id", "is", null);
    // Old LXRTS rows moved into a design (merged_into) are read through the design colour instead.
    const synced = (syncedAll || []).filter((p: any) => !p.merged_into);
    const { data: colourLinks } = await supabase.from("colour_shopify_links").select("id, shopify_product_id").eq("store", "india");
    const allIds = [...synced.map((p: any) => p.id), ...(colourLinks || []).map((l: any) => colourKey(l.id))];
    // Designs sold on the website: lines carry product_id only when the app
    // filled it in, but always shopify_product_id (8 Dec 2026: read that too).
    const soldGids = soldShopifyProductGids(orders || []);
    const sold = [...new Set([
      ...soldProductIds(orders || []),
      ...designsForShopifyProducts(soldGids, synced),
      ...coloursForShopifyProducts(soldGids, colourLinks || []).map(colourKey),
    ])];
    const { batch, cursor } = nextBatch(allIds.filter((id: string) => !sold.includes(id)), lock.cursor, ROTATION_BATCH);
    const targets = [...new Set([...sold.filter((id) => allIds.includes(id)), ...batch])];

    const productTargets = targets.filter((k) => !k.startsWith("c:"));
    const colourTargets = targets.filter((k) => k.startsWith("c:")).map((k) => k.slice(2));
    const first = await refreshProducts(productTargets);
    const second = first.stoppedEarly ? { results: {}, stoppedEarly: true } : await refreshDesignColours(colourTargets);
    const results: Record<string, any> = { ...first.results, ...second.results };
    const stoppedEarly = first.stoppedEarly || second.stoppedEarly;
    const changed = Object.values(results).reduce((s, r) => s + r.updated, 0);
    const problems = Object.values(results)
      .filter((r) => r.failed.length || r.unlinked.length)
      .map((r) => `${r.name}: ${[...r.failed, ...(r.unlinked.length ? [`no Shopify size for ${r.unlinked.join(", ")}`] : [])].join(", ")}`);
    if (changed) {
      const rows = Object.entries(results).flatMap(([productId, r]) => (r.changes as any[]).map((c) => ({
        action: "sync", source: "scheduled-sync", product_id: c.product_id || productId, size: c.size,
        before_qty: c.from, after_qty: c.to, delta: (c.to ?? 0) - c.from, status: "received",
      })));
      if (rows.length) await supabase.from("shopify_stock_log").insert(rows);
    }
    await supabase.from("shopify_stock_sync_state").update({
      last_run_at: now.toISOString(), last_ok_at: new Date().toISOString(), running_until: null,
      cursor: stoppedEarly ? lock.cursor : cursor,
      last_checked: targets.length, last_changed: changed,
      last_error: problems.length ? problems.slice(0, 20).join(" | ") : (stoppedEarly ? "Stopped early to stay within Shopify's API limit" : null),
    }).eq("id", 1);
    return { success: true, checked: targets.length, sold: sold.length, changed, stoppedEarly, problems: problems.length, holdsReleased };
  } catch (e) {
    await supabase.from("shopify_stock_sync_state").update({ running_until: null, last_run_at: now.toISOString(), last_error: (e as Error).message }).eq("id", 1);
    throw e;
  }
}

// ─── Webhook (off until its secret is set) ──────────────────

async function verifyHmac(rawBody: string, header: string | null): Promise<boolean> {
  if (!header || !WEBHOOK_SECRET) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const expected = btoa(String.fromCharCode(...new Uint8Array(sig)));
  if (expected.length !== header.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ header.charCodeAt(i);
  return diff === 0;
}

async function handleWebhook(rawBody: string, req: Request) {
  if (!await verifyHmac(rawBody, req.headers.get("X-Shopify-Hmac-Sha256"))) return json({ error: "Webhook not verified" }, 401);
  const payload = JSON.parse(rawBody || "{}");
  if (LOCATION_ID && payload.location_id && toGid(payload.location_id, "Location") !== LOCATION_ID) return json({ success: true, ignored: "other location" });
  const itemGid = toGid(payload.inventory_item_id, "InventoryItem");
  if (!itemGid) return json({ success: true, ignored: "no inventory item" });
  const { data: rows } = await supabase.from("product_variants").select("product_id").eq("shopify_inventory_item_id", itemGid);
  const ids = [...new Set((rows || []).map((r: any) => r.product_id))];
  // A design size: find its colour's Shopify product through the stock link.
  const { data: dl } = await supabase.from("variant_shopify_links")
    .select("product_variants(design_variations(colour_id))").eq("inventory_item_id", itemGid).eq("role", "stock");
  const colourIds = [...new Set((dl || []).map((x: any) => x.product_variants?.design_variations?.colour_id).filter(Boolean))];
  const { data: cl } = colourIds.length
    ? await supabase.from("colour_shopify_links").select("id").in("colour_id", colourIds).eq("store", "india")
    : { data: [] as any[] };
  const linkIds = (cl || []).map((x: any) => x.id);
  if (!ids.length && !linkIds.length) return json({ success: true, ignored: "not an LXRTS size" });
  const { results } = await refreshProducts(ids);
  const { results: designResults } = await refreshDesignColours(linkIds);
  return json({ success: true, results: { ...results, ...designResults } });
}

// ─── Who is calling ─────────────────────────────────────────

async function staffFrom(req: Request): Promise<{ email: string; role: string } | null> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await supabase.auth.getUser(token);
  const email = data?.user?.email?.toLowerCase();
  if (error || !email) return null;
  const { data: sp } = await supabase.from("salesperson").select("role").eq("email", email).maybeSingle();
  return sp?.role ? { email, role: sp.role } : null;
}

// ─── HTTP ───────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    if (!SHOPIFY_ACCESS_TOKEN) throw new Error("SHOPIFY_ACCESS_TOKEN not configured");
    const rawBody = await req.text();
    if (req.headers.get("X-Shopify-Hmac-Sha256")) return await handleWebhook(rawBody, req);

    const body = JSON.parse(rawBody || "{}");
    const action = String(body.action || "");

    if (action === "sync") {
      if (!SYNC_SECRET || req.headers.get("x-sync-secret") !== SYNC_SECRET) return json({ error: "Not allowed" }, 401);
      return json(await runSync());
    }

    const user = await staffFrom(req);
    if (!user) return json({ error: "Please sign in again." }, 401);
    const dryRun = body.dry_run === true;

    if (action === "fetch") {
      if (!body.product_id) return json({ error: "product_id is required" }, 400);
      const { results } = await refreshProducts([body.product_id], dryRun);
      const r = results[body.product_id];
      const { data: rows } = await supabase.from("product_variants").select("id, size, inventory").eq("product_id", body.product_id);
      if (r?.failed?.includes("Design has no valid Shopify product id")) return json({ error: "Product not found or not a sync product" }, 400);
      // A dry run wrote nothing, so lay Shopify's numbers over the stored ones.
      const shown = dryRun
        ? (rows || []).map((row: any) => {
          const c = (r?.changes as any[] || []).find((x) => x.id === row.id);
          return c ? { ...row, inventory: c.to } : row;
        })
        : rows || [];
      return json({ success: true, inventory: inventoryMap(shown), unlinked: r?.unlinked || [], failed: r?.failed || [], changes: r?.changes || [], dry_run: dryRun });
    }

    if (action === "adjust" || action === "set") {
      if (action === "set" && !SET_ROLES.includes(user.role)) return json({ error: "You are not allowed to set LXRTS stock." }, 403);
      const result = await write({
        action, productId: body.product_id, size: body.size, change: body.change, quantity: body.quantity,
        source: body.source, orderNo: body.order_no, dupatta: body.dupatta, variationId: body.variation_id || null, dryRun, user,
      });
      return json(result, result.success ? 200 : 400);
    }

    // Catalogue step 6: the design form reads one Shopify product to link a colour's sizes (read only).
    if (action === "product") {
      if (!SET_ROLES.includes(user.role)) return json({ error: "You are not allowed to read Shopify products." }, 403);
      const gid = toGid(body.shopify_product_id, "Product");
      if (!gid.startsWith("gid://shopify/Product/")) return json({ error: "That is not a Shopify product id." }, 400);
      const r = await shopify(`query one($id: ID!) { product(id: $id) { id title status } }`, { id: gid });
      if (r.errors?.length) return json({ error: r.errors[0]?.message || "Shopify read failed" }, 400);
      if (!r.data?.product) return json({ error: "Shopify has no product with that id." }, 404);
      const { byProduct } = await readProducts([gid]);
      return json({ success: true, product: { id: gid, title: r.data.product.title, status: r.data.product.status },
        variants: (byProduct.get(gid) || []).map((x) => ({ variant_id: x.variantId, size: x.size, style: x.style, available: x.available, inventory_item_id: x.inventoryItemId, error: x.error })) });
    }

    // After linking a colour: copy its Shopify counts now instead of waiting for the rotation.
    if (action === "refresh_colour") {
      if (!SET_ROLES.includes(user.role)) return json({ error: "You are not allowed to refresh Shopify stock." }, 403);
      if (!body.colour_link_id) return json({ error: "colour_link_id is required" }, 400);
      const { results } = await refreshDesignColours([String(body.colour_link_id)], dryRun);
      return json({ success: true, result: results[String(body.colour_link_id)] || null, dry_run: dryRun });
    }

    if (action === "catalogue") {
      if (!SET_ROLES.includes(user.role)) return json({ error: "You are not allowed to read the Shopify catalogue." }, 403);
      return json({ success: true, ...(await readCatalogue(body.cursor ? String(body.cursor) : null)) });
    }

    if (action === "hold") {
      const result = await holdPiece(body.code, user, dryRun);
      return json(result, result.success ? 200 : 400);
    }

    if (action === "release") {
      const result = await releasePiece(body.code, user, body.force === true, dryRun);
      return json(result, result.success ? 200 : 400);
    }

    if (action === "retry") {
      if (!SET_ROLES.includes(user.role)) return json({ error: "You are not allowed to retry Shopify changes." }, 403);
      const { data: row } = await supabase.from("shopify_stock_log").select("*").eq("id", body.log_id).maybeSingle();
      if (!row) return json({ error: "Change not found" }, 404);
      if (row.status !== "failed" || !row.retryable || row.retried_at) return json({ error: "This change cannot be retried." }, 400);
      if (row.source === "stock-room") return json({ error: "Retry Stock Room changes from its own list (Shopify changes not sent)." }, 400);
      const result = await write({
        action: row.action, productId: row.product_id, size: row.size,
        change: row.requested_change, quantity: row.requested_quantity,
        source: row.source, orderNo: row.order_no, variationId: row.variation_id || null, user, retryOf: row.id,
      });
      await supabase.from("shopify_stock_log").update({ retried_at: new Date().toISOString(), retried_by: user.email, retry_log_id: result.log_id || null }).eq("id", row.id);
      return json(result, result.success ? 200 : 400);
    }

    return json({ error: "Unknown action. Use fetch, adjust, set, retry, hold, release, catalogue, product, refresh_colour or sync." }, 400);
  } catch (e) {
    console.error("shopify-inventory-v2:", (e as Error).message);
    return json({ error: (e as Error).message }, 500);
  }
});
