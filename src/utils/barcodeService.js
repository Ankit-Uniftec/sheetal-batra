import { STORES, storeByName, storeByPrefix } from "./stores";
import { supabase } from "../lib/supabaseClient";
import { fetchAllRows } from "./fetchAllRows";
import { fetchAllRowsParallel, runLimited } from "./fetchAllRowsParallel";
import { isAssignedToHead } from "./stockProductionHead";
import { ambawattaProductionScope, isAmbawattaHead } from "./ambawattaProduction";

/**
 * BarcodeService
 * 
 * All Supabase interactions for the barcode tracking system.
 * Each function calls an RPC (database function) which runs atomically —
 * no partial updates, no data loss.
 */

// ============================================================
// STAGE DEFINITIONS (mirrors the database enum)
// ============================================================
// V2 model: 10 logical stages. `step` = logical step (1..10), matching the
// DB get_stage_step(). `mandatory: true` = always required; otherwise the
// stage is skippable (Dyeing, Pattern Cutting, and QC 1). Dry Cleaning is now
// MANDATORY (client rule). Two QCs: the existing qc_* values are QC 1 (after
// Embroidery), OPTIONAL — a piece may go Embroidery -> Stitching directly;
// final_qc_* are QC 2 (before Packaging), which remains mandatory. The
// authoritative skippable set lives in the DB is_step_skippable(); `mandatory`
// here is descriptive metadata only (not queried in JS).
//
// Stages marked `legacy: true` were removed from the active flow
// (pattern_printing / trims / cutting / finishing) but are KEPT here so
// historical / in-flight components still render with a proper label.
// They never appear as a scan station and are excluded from the new flow.
export const PRODUCTION_STAGES = [
  { value: "order_received", label: "Order Received", step: 0, color: "#9e9e9e", maxDays: 0 },
  { value: "cloth_issued", label: "Cloth Issued", step: 1, color: "#795548", maxDays: 1, mandatory: true },
  { value: "dyeing_in_progress", label: "Dyeing In-Progress", step: 2, color: "#e91e63", maxDays: 1 },
  { value: "dyeing_completed", label: "Dyeing Completed", step: 2, color: "#e91e63" },
  { value: "pattern_cutting_in_progress", label: "Pattern Cutting In-Progress", step: 3, color: "#9c27b0", maxDays: 1 },
  { value: "pattern_cutting_completed", label: "Pattern Cutting Completed", step: 3, color: "#9c27b0" },
  { value: "embroidery_in_progress", label: "Embroidery In-Progress", step: 4, color: "#3f51b5", maxDays: 21, mandatory: true },
  { value: "embroidery_completed", label: "Embroidery Completed", step: 4, color: "#3f51b5", mandatory: true },
  { value: "dry_cleaning_in_progress", label: "Dry Cleaning In-Progress", step: 5, color: "#00bcd4", maxDays: 1, mandatory: true },
  { value: "dry_cleaning_completed", label: "Dry Cleaning Completed", step: 5, color: "#00bcd4", mandatory: true },
  { value: "qc_in_progress", label: "QC 1 In-Progress", step: 6, color: "#f44336", maxDays: 1 },
  { value: "qc_passed", label: "QC 1 Passed", step: 6, color: "#4caf50" },
  { value: "qc_failed", label: "QC 1 Failed", step: 6, color: "#d32f2f" },
  { value: "stitching_in_progress", label: "Stitching In-Progress", step: 7, color: "#ef6c00", maxDays: 2, mandatory: true },
  { value: "stitching_completed", label: "Stitching Completed", step: 7, color: "#ef6c00", mandatory: true },
  { value: "hemming_in_progress", label: "Hemming In-Progress", step: 8, color: "#ff5722", maxDays: 1, mandatory: true },
  { value: "hemming_completed", label: "Hemming Completed", step: 8, color: "#ff5722", mandatory: true },
  { value: "final_qc_in_progress", label: "Final QC In-Progress", step: 9, color: "#c2185b", maxDays: 1, mandatory: true },
  { value: "final_qc_passed", label: "Final QC Passed", step: 9, color: "#388e3c", mandatory: true },
  { value: "final_qc_failed", label: "Final QC Failed", step: 9, color: "#b71c1c", mandatory: true },
  // Set ONLY by "Mark as Completed" (no scan pair). Sits between Final QC and
  // Packaging. Badge reads "Completed"; Packaging & Dispatch requires it.
  { value: "production_complete", label: "Completed", step: 10, color: "#388e3c", mandatory: true },
  { value: "packaging_dispatch", label: "Packaging & Dispatch", step: 10, color: "#2e7d32", maxDays: 1, mandatory: true },
  { value: "dispatched", label: "Dispatched", step: 10, color: "#1b5e20", mandatory: true },
  // Disposed is NOT terminal: the piece restarts by being scanned at Cloth
  // Issue, which re-issues its cloth and returns it to production (see
  // db/…/v2/52_dispose_restarts_at_cloth_issue.sql). step 0 because it sits
  // outside the numbered flow while it waits, not because it is finished.
  { value: "disposed", label: "Disposed", step: 0, color: "#424242" },
  // RETIRED (52): Scrap is no longer an outcome — record_qc_result rejects it.
  // Kept only so pre-52 scrapped rows still render. Do not reintroduce.
  { value: "scrapped", label: "Scrapped", step: 0, color: "#616161", legacy: true },
  // ── Legacy (removed from active flow; kept for historical rendering) ──
  { value: "pattern_printing_in_progress", label: "Pattern Printing In-Progress", step: 0, color: "#673ab7", maxDays: 1, legacy: true },
  { value: "pattern_printing_completed", label: "Pattern Printing Completed", step: 0, color: "#673ab7", legacy: true },
  { value: "trims_in_progress", label: "Trims In-Progress", step: 0, color: "#009688", maxDays: 1, legacy: true },
  { value: "trims_completed", label: "Trims Completed", step: 0, color: "#009688", legacy: true },
  { value: "cutting_in_progress", label: "Cutting In-Progress", step: 0, color: "#ff9800", maxDays: 1, legacy: true },
  { value: "cutting_completed", label: "Cutting Completed", step: 0, color: "#ff9800", legacy: true },
  { value: "cutting_stitching_in_progress", label: "Cutting & Stitching In-Progress", step: 0, color: "#ef6c00", maxDays: 2, legacy: true },
  { value: "cutting_stitching_completed", label: "Cutting & Stitching Completed", step: 0, color: "#ef6c00", legacy: true },
  { value: "finishing_in_progress", label: "Finishing In-Progress", step: 0, color: "#607d8b", maxDays: 1, legacy: true },
  { value: "finishing_completed", label: "Finishing Completed", step: 0, color: "#607d8b", legacy: true },
];

// Stages available for re-journey restart (Production Head dropdown).
// Only active V2 stages — legacy/removed stages are not offered.
export const REJOURNEY_STAGES = [
  { value: "cloth_issued", label: "Cloth Issue" },
  { value: "dyeing_in_progress", label: "Dyeing" },
  { value: "pattern_cutting_in_progress", label: "Pattern Cutting" },
  { value: "embroidery_in_progress", label: "Embroidery" },
  { value: "dry_cleaning_in_progress", label: "Dry Cleaning" },
  { value: "stitching_in_progress", label: "Stitching" },
  { value: "hemming_in_progress", label: "Hemming" },
];

// Scan stations — each maps to the stage it transitions TO. `step` mirrors
// the logical step. QC 1 and Final QC (QC 2) are separate stations.
export const SCAN_STATIONS = [
  { value: "cloth_issue", label: "Cloth Issue", inStage: "cloth_issued", outStage: null, step: 1 },
  { value: "dyeing", label: "Dyeing", inStage: "dyeing_in_progress", outStage: "dyeing_completed", step: 2 },
  { value: "pattern_cutting", label: "Pattern Cutting", inStage: "pattern_cutting_in_progress", outStage: "pattern_cutting_completed", step: 3 },
  { value: "embroidery", label: "Embroidery", inStage: "embroidery_in_progress", outStage: "embroidery_completed", step: 4 },
  { value: "dry_cleaning", label: "Dry Cleaning", inStage: "dry_cleaning_in_progress", outStage: "dry_cleaning_completed", step: 5 },
  { value: "qc", label: "QC 1", inStage: "qc_in_progress", outStage: null, step: 6 },
  { value: "stitching", label: "Stitching", inStage: "stitching_in_progress", outStage: "stitching_completed", step: 7 },
  { value: "hemming", label: "Hemming", inStage: "hemming_in_progress", outStage: "hemming_completed", step: 8 },
  { value: "final_qc", label: "Final QC", inStage: "final_qc_in_progress", outStage: null, step: 9 },
  { value: "packaging", label: "Packaging & Dispatch", inStage: "packaging_dispatch", outStage: null, step: 10 },
  { value: "security_gate", label: "Security Gate", inStage: null, outStage: null, step: 0 },
];

// ============================================================
// STAGE GROUPS — the 10 logical V2 stages, each collapsing its
// in-progress/completed enum values into one group. Used for stage
// filtering and stage-count cards (one entry per logical stage).
// `key` is the group id used by filters; `members` are the raw
// production_stage enum values that map into this group.
// ============================================================
// `external` = pieces can be sent OUT to a vendor for this stage (steps 2..9,
// mirroring EXTERNAL_ELIGIBLE_STEPS). On the always-internal stages (order
// received, cloth issue, production complete, packaging) the stage cards hide
// the in-house/vendor split (there's never a "vendor" count).
export const STAGE_GROUPS = [
  { key: "order_received", label: "Order Received", step: 0, color: "#9e9e9e", external: false, members: ["order_received"] },
  { key: "cloth_issue", label: "Cloth Issue", step: 1, color: "#795548", external: false, members: ["cloth_issued"] },
  { key: "dyeing", label: "Dyeing", step: 2, color: "#e91e63", external: true, members: ["dyeing_in_progress", "dyeing_completed"] },
  { key: "pattern_cutting", label: "Pattern Cutting", step: 3, color: "#9c27b0", external: true, members: ["pattern_cutting_in_progress", "pattern_cutting_completed"] },
  { key: "embroidery", label: "Embroidery", step: 4, color: "#3f51b5", external: true, members: ["embroidery_in_progress", "embroidery_completed"] },
  { key: "dry_cleaning", label: "Dry Cleaning", step: 5, color: "#00bcd4", external: true, members: ["dry_cleaning_in_progress", "dry_cleaning_completed"] },
  { key: "qc1", label: "QC 1", step: 6, color: "#f44336", external: true, members: ["qc_in_progress", "qc_passed", "qc_failed"] },
  { key: "stitching", label: "Stitching", step: 7, color: "#ef6c00", external: true, members: ["stitching_in_progress", "stitching_completed"] },
  { key: "hemming", label: "Hemming", step: 8, color: "#ff5722", external: true, members: ["hemming_in_progress", "hemming_completed"] },
  { key: "final_qc", label: "Final QC", step: 9, color: "#c2185b", external: true, members: ["final_qc_in_progress", "final_qc_passed", "final_qc_failed"] },
  { key: "production_complete", label: "Production Completed", step: 10, color: "#388e3c", external: false, members: ["production_complete"] },
  { key: "packaging", label: "Packaging & Dispatch", step: 10, color: "#2e7d32", external: false, members: ["packaging_dispatch", "dispatched"] },
];

// Map a raw stage value (e.g. "embroidery_completed") to its group key
// (e.g. "embroidery"). Returns null for stages OFF the production flow
// (order_received / disposed / scrapped / legacy). NOTE: order_received is
// intentionally excluded here even though it now has a STAGE_GROUPS entry (for
// the stage cards) — order-LEVEL logic (getStageBucket, order filters) relies
// on this returning null for a not-yet-in-production order. Piece-level card
// bucketing uses classifyComponentForStageCard, which DOES place it.
export function getStageGroupKey(stageValue) {
  if (!stageValue || stageValue === "order_received") return null;
  const g = STAGE_GROUPS.find(grp => grp.members.includes(stageValue));
  return g ? g.key : null;
}

// Map a logical step number (1..10) to its stage group key (e.g. 4 ->
// "embroidery"). Used to bucket an out-at-vendor piece into the stage card
// for the stage it went OUT for (external_movements.stages_outside is steps).
export function getGroupKeyForStep(step) {
  const g = STAGE_GROUPS.find((grp) => grp.step === step);
  return g ? g.key : null;
}


// Which stage-card bucket a single component belongs to, and whether it's an
// INTERNAL (in-house at a stage) or EXTERNAL (out at a vendor) piece. One place
// so every dashboard's split cards agree.
//   comp         the component (needs current_stage, is_outside_wh, stages_outside)
//   orderStatus  optional status of the piece's ORDER. If the order is done
//                (completed/delivered/dispatched/cancelled), the piece counts as
//                Packaging & Dispatch even if its current_stage never advanced
//                (bypass completions leave current_stage stalled).
//   returns { key, kind: 'internal' | 'external' } or null (not on the flow).
// External pieces are bucketed by the EARLIEST stage they went out for.
export function classifyComponentForStageCard(comp, orderStatus) { // eslint-disable-line no-unused-vars
  if (!comp) return null;
  // Bucket by the COMPONENT's own stage. (This used to force every piece of a
  // "completed"/"delivered" order into the packaging bucket — which was needed
  // when completion bypassed the stages. Now completion moves pieces to a real
  // production_complete stage, and dispatch to dispatched, so the piece's own
  // stage is the truth: a production_complete piece shows under Production
  // Completed, a dispatched piece under Packaging & Dispatch.)
  // Card key for a raw stage, INCLUDING order_received (which getStageGroupKey
  // deliberately maps to null for order-level logic; the cards want its bucket).
  const cardKey = (stage) => (stage === "order_received" ? "order_received" : getStageGroupKey(stage));
  if (comp.is_outside_wh) {
    const steps = Array.isArray(comp.stages_outside) ? comp.stages_outside : [];
    const earliest = steps.length ? Math.min(...steps) : null;
    const key = earliest != null ? getGroupKeyForStep(earliest) : null;
    // Fall back to current_stage's group if stages_outside is missing, so the
    // piece still lands somewhere sensible and is still marked external.
    return { key: key || cardKey(comp.current_stage), kind: "external" };
  }
  return { key: cardKey(comp.current_stage), kind: "internal" };
}

// Text color for a stage badge. Stage colors are mid/dark tones, so we use
// white text consistently across all stage badges for a uniform look.
export function getStageTextColor() {
  return "#ffffff";
}

// ============================================================
// Production Head → channel scoping (analytics only)
// ============================================================
// Mirrors db/barcode_system/v2/14_production_head_resolver.sql
// (get_head_designation_for_source): which order channel a Production Head
// "owns", so we can scope their stage cards + overview to their own workload.
// This is for ANALYTICS ONLY — it must NOT be used to hide orders from an
// order-history list (offline heads still look up any order).
//
// Returns the channel key for an order, matching the designation buckets:
//   'comms' | 'b2b' | 'private' | 'exhibition' | 'offline' (= store)
//   | 'retail_stock' | 'b2b_stock' | 'shopify_stock'
//
// The ORDER NUMBER PREFIX is the authoritative signal — SB-<PREFIX>-MMYY-NNNNNN
// — because it is stamped at placement from the store the order was raised in
// and never drifts afterwards. Flags (is_b2b, is_comms…) and salesperson_store
// are only a fallback for rows with a missing/unknown prefix.
//
// TWO SEPARATE THINGS, easily confused — read both before editing:
//
//   1. LXRTS (items[].sync_enabled) is an order TYPE, not a channel. It means
//      "the product is Shopify-synced". Such a product can be sold by an SA in
//      Delhi, through B2B, at an exhibition — the order reports under whichever
//      channel it was PLACED in. There is still deliberately NO
//      sync_enabled → channel rule, and none must be reintroduced.
//
//   2. SHOPIFY is a real channel: an order the CUSTOMER placed on
//      sheetalbatraindia.com, ingested by the shopify-order-sync edge function.
//      It is a genuine sales channel like the stores or B2B, so it gets its own
//      prefix (SB-SHOPIFY-MMYY-NNNNNN), label and revenue segment.
//
// These are orthogonal. A Shopify web order is BOTH LXRTS-type (its products
// are synced) AND SHOPIFY-channel (that's where it was placed). Collapsing them
// would either hide website revenue inside store revenue (if SHOPIFY were
// dropped) or misreport an in-store LXRTS sale as a website sale (if rule 1
// returned).
//
// Once ingested, a Shopify order is an ordinary order — same production flow,
// warehouse stages, dispatch and delivery as every other channel. Only its
// arrival path is different.
// INTERNAL STOCK IS PER-CHANNEL. Stock is an order for warehouse inventory (no
// customer, no pricing) and each channel raises its own, with its own prefix so
// the printed barcode says which channel it belongs to:
//   STOCK        — retail/SA stock, raised from the Associate dashboard
//   B2BSTOCK     — B2B stock, raised by the merchandiser
//   SHOPIFYSTOCK — Shopify stock
//   AMBSTOCK     — Ambawatta stock, made by the Ambawatta production team
//                  (Stock Room bulk import, channel "ambawatta"; Dec 2026)
// Each maps to its OWN key (retail_stock | b2b_stock | shopify_stock |
// ambawatta_stock) and its own
// revenue segment. They used to collapse into one 'stock' key, with the is_b2b
// flag telling B2B stock apart wherever it mattered; that workaround is gone —
// the three are distinct businesses and each reports on its own line.
// The bare 'stock' key is RETIRED: nothing returns it. See
// db/barcode_system/v2/68_split_stock_channel_keys.sql.
//
// A stock order raised through a store's NORMAL flow keeps that store's prefix
// (SB-LDHC-…) while being stock. It resolves to retail_stock — never to the
// store — so it can never be counted as store revenue. That protection is the
// entire reason db/…/v2/61 stores the channel instead of inferring it in JS.
//
// Only the SEGMENT COUNT matters to the parsers here — getOrderPrefix and
// generateOrderComponents read order_no by dash position, never by character
// offset — so a store code may be any length as long as it contains no dash.
// SHOPIFY (7) and B2BSTOCK (8) both work for exactly that reason.
const CHANNEL_BY_ORDER_PREFIX = {
  GK2: "offline",     // GK Delhi Store (renamed from Delhi Store, Dec 2026)
  DLC: "offline",     // GK Delhi Store, orders before the rename
  AMB: "offline",     // Ambawatta Store (Dec 2026)
  LDHC: "offline",    // Ludhiana store
  EXB: "exhibition",
  PVT: "private",
  B2B: "b2b",
  COM: "comms",
  SHOPIFY: "shopify", // customer-placed website orders (Shopify)
  // LEGACY ALIAS — DO NOT REMOVE. Website orders were minted as SB-SHOP- before
  // the code was renamed to SHOPIFY (db/barcode_system/v2/55, 56). Orders that
  // had already been SCANNED were deliberately left on the old prefix, because
  // rewriting a scanned barcode orphans its stage history and makes the printed
  // label unscannable. Drop this line and every such order falls through to
  // "offline" and reports as Delhi/Ludhiana STORE revenue — the GEN trap
  // described in db/website_orders.sql.
  SHOP: "shopify",
  // Internal stock — not customer channels. One key per flavour (see above).
  STOCK: "retail_stock",
  B2BSTOCK: "b2b_stock",
  SHOPIFYSTOCK: "shopify_stock",
  AMBSTOCK: "ambawatta_stock",
};

// The stock channel keys, in display order. Used by the resolvers below to tell
// a stock prefix from a store prefix without re-listing the keys at each site.
export const STOCK_CHANNEL_KEYS = ["retail_stock", "b2b_stock", "shopify_stock", "ambawatta_stock"];

// The stock orders the Stock Room and the inventory dashboard's Stock Orders
// tab manage: retail stock and Ambawatta stock. B2B and Shopify stock belong
// to their own dashboards.
export const STOCK_ROOM_CHANNEL_KEYS = ["retail_stock", "ambawatta_stock"];

// "SB-DLC-0726-003625" → "DLC"
export function getOrderPrefix(order) {
  const parts = String(order?.order_no || "").split("-");
  return parts.length > 1 ? parts[1].toUpperCase() : "";
}

// LXRTS is an order TYPE (product synced from Shopify), not a channel — an
// LXRTS order is placed through a store/B2B/etc and reports under that channel.
export const isLxrtsOrder = (order) => order?.items?.[0]?.sync_enabled === true;

// "pending" is legacy for "order_received" — the same state, written by older
// code paths and still sitting in old rows (with mixed casing: "Pending").
// Nothing branches on the difference; every consumer already maps one to the
// other, so normalise once here rather than repeating the ternary at each
// display site (where it kept getting missed — the delivery-report CSV showed
// a raw "Pending" next to "order_received" for identical orders).
export function normalizeOrderStatus(status) {
  const s = (status || "").trim().toLowerCase();
  if (!s || s === "pending") return "order_received";
  return s;
}

// Human label for an order status: "order_received" -> "Order Received".
export function getOrderStatusLabel(status) {
  return normalizeOrderStatus(status)
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// ==================== ORDER STATUS LADDER ====================
// The ONE definition of "where is this order", for every Status column in the
// app (order cards, calendar, all-orders list, reports).
//
//   Order Received -> In Production -> Completed -> Dispatched -> Delivered
//
// Derived from the order's COMPONENTS, not from orders.status alone: an order
// sits at status='order_received' while its pieces are already being stitched,
// so status by itself under-reports progress. The moment any piece moves past
// order_received the ORDER is in production.
//
// This is deliberately NOT the per-component warehouse stage. A stage
// ("Cloth Issued", "Embroidery In-Progress") describes one piece; an order with
// four pieces has four stages at once, so a stage badge cannot answer "where is
// the order". Screens that want the stage should show it in its own column,
// beside the status — never instead of it.
//
// Cancelled / Exchange Return are terminal states outside the ladder and are
// returned as-is.
const ORDER_RECEIVED_STAGES = new Set(["order_received"]);
// Pieces that have left the flow entirely — they must not make an order look
// like it is still in production, nor block it from reading as completed.
const STATUS_IGNORED_STAGES = new Set(["disposed", "scrapped"]);
// Component stages that mean production is finished with that piece.
const COMPONENT_DONE_STAGES = new Set([
  "production_complete", "final_qc_passed", "packaging_dispatch", "dispatched",
]);

export const ORDER_STATUS_STEPS = [
  "Order Received", "In Production", "Completed", "Dispatched", "Delivered",
];

/**
 * Where an order stands, as one of ORDER_STATUS_STEPS (or Cancelled /
 * Exchange Return).
 *
 * @param {object}   order
 * @param {object[]} [components]  the order's own order_components rows. Omit
 *                                 and the ladder falls back to order-level
 *                                 signals only (so callers without components
 *                                 still get a sane answer, just a coarser one).
 * @returns {string} display-ready label
 */
export function getOrderProgressStatus(order, components) {
  const s = normalizeOrderStatus(order?.status);

  // Terminal / outside the ladder — these are true regardless of pieces.
  // Revoked before delivered on purpose: a revoke can land on an already-
  // delivered order (brand-initiated, post-delivery), and the revoke is the
  // later, more specific fact. delivered_at stays set on the row either way.
  if (s === "cancelled") return "Cancelled";
  if (s === "revoked") return "Revoked";
  if (s === "exchange_return") return "Exchange Return";
  if (s === "delivered") return "Delivered";
  if (s === "dispatched" || order?.warehouse_stage === "dispatched") return "Dispatched";
  if (s === "completed") return "Completed";

  const live = Array.isArray(components)
    ? components.filter((c) => !STATUS_IGNORED_STAGES.has(c.current_stage))
    : [];

  if (live.length > 0) {
    // All pieces finished production but the order was never marked completed —
    // report what the floor actually did rather than a stale order row.
    if (live.every((c) => COMPONENT_DONE_STAGES.has(c.current_stage))) return "Completed";
    // Any piece past Order Received means work has started.
    if (live.some((c) => !ORDER_RECEIVED_STAGES.has(c.current_stage))) return "In Production";
    return "Order Received";
  }

  // No components supplied/minted: fall back to the order's own stage.
  if (order?.warehouse_stage && order.warehouse_stage !== "order_received") return "In Production";
  return "Order Received";
}

/**
 * The ladder as a STAGE KEY, for screens that bucket/filter orders by status
 * rather than just printing a label (Accountant, Head of Design, GM …).
 *
 * Extends the ladder with the states those screens track outside production —
 * refunds, returns and revokes — which take precedence because they describe
 * what happened to the ORDER, not where its pieces are.
 *
 * Returns one of:
 *   refund_requested | exchange_return | revoked | cancelled |
 *   delivered | dispatched | completed | in_production | order_received
 *
 * @param {object}   order
 * @param {object[]} [components]  the order's order_components; omit for the
 *                                 order-level fallback (see getOrderProgressStatus)
 */
export function getOrderProgressStatusStage(order, components) {
  // Commercial exceptions first — an order that was refunded/returned is not
  // meaningfully "in production" regardless of where its pieces sit.
  if (order?.refund_status === "pending" || order?.refund_reason) return "refund_requested";
  if (order?.exchange_reason || order?.return_reason) return "exchange_return";
  if (order?.revoked_at) return "revoked";

  switch (getOrderProgressStatus(order, components)) {
    case "Cancelled": return "cancelled";
    // Belt-and-braces with the revoked_at guard above: the status dropdowns
    // write status='revoked' without stamping revoked_at, so the label is the
    // only signal for those rows.
    case "Revoked": return "revoked";
    case "Exchange Return": return "exchange_return";
    case "Delivered": return "delivered";
    case "Dispatched": return "dispatched";
    case "Completed": return "completed";
    case "In Production": return "in_production";
    default: return "order_received";
  }
}

// CSS-class suffix for the status badge, so every screen colours the ladder
// identically. Pair with a `.<prefix>-status-<key>` rule in the screen's CSS.
export function getOrderProgressStatusKey(label) {
  switch (label) {
    case "Delivered": return "delivered";
    case "Dispatched": return "dispatched";
    case "Completed": return "completed";
    case "In Production": return "inprod";
    case "Cancelled": return "cancelled";
    case "Revoked": return "revoked";
    case "Exchange Return": return "exchange";
    default: return "received";
  }
}

// Display label for revenue/channel breakdowns — same prefix authority as
// getOrderChannelKey, but the two physical stores split out. Every dashboard's
// channel breakdown must use this so the labels (and the numbers behind them)
// can't drift between screens.
export function getOrderChannelLabel(order) {
  // Stock flag first — see getOrderChannelKey; a stock order raised through a
  // store keeps that store's prefix but must not report as store revenue.
  // Which stock is a prefix question, so defer to the one resolver.
  if (order?.is_stock_order === true) {
    return CHANNEL_KEY_LABELS[getOrderChannelKey(order)] || "Retail Stock";
  }
  const byPrefix = storeByPrefix(getOrderPrefix(order));
  if (byPrefix) return byPrefix.label;
  const key = getOrderChannelKey(order);
  if (key === "b2b") return "B2B";
  if (key === "comms") return "Comms";
  if (key === "private") return "Private";
  if (key === "exhibition") return "Exhibition";
  if (key === "shopify") return "Shopify";
  // Stock by PREFIX but without the flag — a row whose is_stock_order was never
  // set. The number is the authoritative signal, so label it as the key says
  // rather than falling through to the store fallback below and reporting a
  // SB-B2BSTOCK- order as "Store".
  if (STOCK_CHANNEL_KEYS.includes(key)) return CHANNEL_KEY_LABELS[key];
  // offline with an unknown/missing prefix — try the store name.
  const byName = storeByName(order?.salesperson_store);
  return byName ? byName.label : "Store";
}

// Display labels for the STORED channel_key column (order_components.channel_key,
// qc_records.channel_key), written by resolve_order_channel_key() —
// db/…/v2/61 + 62. Labels are exactly the CHANNEL_SEGMENTS strings so a stored
// key renders identically to a computed getOrderChannelLabel() anywhere else.
//
// The two physical stores are stored SEPARATELY (delhi/ludhiana) rather than as
// one 'offline' key: getOrderChannelLabel already splits them everywhere, and a
// stored key needing the prefix re-parsed to render its own label would defeat
// the point of storing it.
export const CHANNEL_KEY_LABELS = {
  ...Object.fromEntries(STORES.map((st) => [st.key, st.label])),
  shopify: "Shopify",
  b2b: "B2B",
  private: "Private",
  comms: "Comms",
  exhibition: "Exhibition",
  retail_stock: "Retail Stock",
  b2b_stock: "B2B Stock",
  shopify_stock: "Shopify Stock",
  ambawatta_stock: "Ambawatta Stock",
  store: "Store", // offline with an unrecognised prefix
};

// Fixed display order + colors for channel breakdowns, shared app-wide.
export const CHANNEL_SEGMENTS = [
  ...STORES.map((st) => ({ label: st.label, color: st.color })),
  { label: "Shopify", color: "#0288d1" },
  { label: "B2B", color: "#d5b85a" },
  { label: "Private", color: "#8e24aa" },
  { label: "Comms", color: "#1565c0" },
  { label: "Exhibition", color: "#6d4c41" },
  // Internal stock, one segment per flavour. Retail keeps the original slate.
  { label: "Retail Stock", color: "#546e7a" },
  { label: "B2B Stock", color: "#8d6e63" },
  { label: "Shopify Stock", color: "#5c6bc0" },
  { label: "Ambawatta Stock", color: "#7b6a58" },
  { label: "Store", color: "#2e7d32" }, // offline fallback (unknown prefix)
];

// The channels a USER may pick from — CHANNEL_SEGMENTS minus "Store".
//
// "Store" is not a channel anyone places an order in. It is the fallback label
// for an offline order whose order_no prefix we couldn't recognise (missing or
// malformed number), so it is a DATA-QUALITY bucket, not a business one, and
// offering it as a filter just adds a dead option to every dropdown.
//
// It stays in CHANNEL_SEGMENTS on purpose: breakdowns and revenue charts must
// still account for such an order, or their parts stop summing to the total.
// Show it in a BREAKDOWN, hide it from a PICKER.
export const CHANNEL_FILTER_SEGMENTS = CHANNEL_SEGMENTS.filter(
  (s) => s.label !== "Store"
);

// Distinct channels present in a set of rows carrying channel_key, as
// { key, label }, ordered by the CHANNEL_SEGMENTS sequence so every channel
// dropdown in the app reads in the same order. NULL keys are skipped — a row
// whose order no longer resolves has no channel, and the UI must show it under
// "All channels" rather than invent one.
export function distinctChannelKeys(rows = []) {
  const present = new Set(rows.map((r) => r?.channel_key).filter(Boolean));
  const order = CHANNEL_SEGMENTS.map((s) => s.label);
  return [...present]
    .map((key) => ({ key, label: CHANNEL_KEY_LABELS[key] || key }))
    .sort((a, b) => {
      const ia = order.indexOf(a.label), ib = order.indexOf(b.label);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.label.localeCompare(b.label);
    });
}

export function getOrderChannelKey(order) {
  if (!order) return null;

  // The stock FLAG outranks the prefix, but WHICH stock is a prefix question.
  // Internal stock is sometimes raised through a store's normal flow, so it
  // carries that store's prefix (e.g. SB-LDHC-…) while being stock: such an
  // order is RETAIL stock, and must never fall through to the store branches
  // below and report as store revenue. See db/…/v2/61 header.
  if (order.is_stock_order === true) {
    const stockKey = CHANNEL_BY_ORDER_PREFIX[getOrderPrefix(order)];
    return STOCK_CHANNEL_KEYS.includes(stockKey) ? stockKey : "retail_stock";
  }

  const byPrefix = CHANNEL_BY_ORDER_PREFIX[getOrderPrefix(order)];
  if (byPrefix) return byPrefix;

  // Fallback only — order_no missing or an unrecognised prefix.
  const store = (order.salesperson_store || "").trim();
  if (store === "COMMS" || order.is_comms) return "comms";
  if (store === "B2B" || order.is_b2b) return "b2b";
  if (store === "Private" || order.is_private_order) return "private";
  // A web order always carries a shopify_order_id, so it stays classified even
  // if order_no were somehow missing.
  if (store === "Shopify" || order.shopify_order_id) return "shopify";
  return "offline";
}

// The channel key a Production Head owns, from their designation. Returns null
// for roles that aren't a single-channel head (e.g. Production Manager sees
// all channels — caller should skip scoping when this is null).
export function getChannelKeyForDesignation(designation) {
  const d = (designation || "").trim().toLowerCase();
  if (d === "communications executive") return "comms";
  if (d === "b2b production head") return "b2b";
  if (d === "private sa") return "private";
  // Store + exhibition are one production workload (the offline head owns both).
  if (d === "offline production head") return "offline";
  return null; // not a single-channel head → no scoping
}

// Channels a designation owns. Exhibition is its own channel for badges and
// revenue, but it is not its own production workload — the offline head runs
// store AND exhibition, so scoping must accept both.
//
// STOCK IS SPLIT BY WHO RUNS IT, not by the fact that it's stock:
//   b2b_stock     → the B2B head, alongside their ordinary B2B orders. It is
//                   placed by the merchandiser and reviewed on the B2B
//                   dashboards, so the B2B head is who actually runs it.
//   retail_stock  → the offline head, as before.
//   shopify_stock → the offline head. There is no Shopify production head
//                   designation, and an unowned channel is a queue nobody
//                   watches. Revisit if that designation is ever created.
//
// ambawatta_stock is in no bucket on purpose: Ambawatta production is exclusive
// (utils/ambawattaProduction.js) and is taken out before these rules run.
//
// Every other stock key must appear in exactly one bucket here. Drop one and those
// orders vanish from every head's queue with no error — nothing throws, the
// list is just quietly shorter.
const CHANNELS_OWNED_BY_DESIGNATION = {
  offline: ["offline", "exhibition", "retail_stock", "shopify_stock"],
  b2b: ["b2b", "b2b_stock"],
};

// Filter orders to the channel(s) a designation owns. If the designation isn't
// a single-channel head, returns the list without Ambawatta orders and
// otherwise unchanged (no channel scoping).
//
// The Online Production Head is special: "website" no longer exists as a
// channel, but the warehouse workload split is real — the online head runs the
// LXRTS-TYPE orders (whatever channel they were placed in) and the offline
// head runs the rest of store/exhibition. Scoping by type here keeps exactly
// who-sees-what from before the channel model changed.
export function scopeOrdersToDesignation(orders, designation) {
  if (!Array.isArray(orders)) return [];
  // Ambawatta production is exclusive (utils/ambawattaProduction.js): its head
  // sees only Ambawatta orders, and every other designation — scoped or not —
  // loses them before any of the rules below run.
  if (isAmbawattaHead(designation)) return ambawattaProductionScope(orders, designation);
  orders = ambawattaProductionScope(orders, designation);
  const d = (designation || "").trim().toLowerCase();

  // A stock order EXPLICITLY assigned to this head is always in scope, whatever
  // channel it was raised in — that is the whole point of the override (see
  // utils/stockProductionHead.js). Held separately and merged at the end so it
  // survives every filter below: the offline head's LXRTS exclusion would
  // otherwise drop an assigned LXRTS-type stock order, and the online head
  // returns early before the channel map is ever consulted.
  //
  // ADDITIVE: this only ever ADDS orders to a head's queue. Nothing here
  // removes an order from the head who owns it by channel — an assigned order
  // shows to both, by design.
  const assigned = orders.filter((o) => isAssignedToHead(o, designation));
  const withAssigned = (list) => {
    if (!assigned.length) return list;
    const have = new Set(list.map((o) => o.id));
    return list.concat(assigned.filter((o) => !have.has(o.id)));
  };

  if (d === "online production head") return withAssigned(orders.filter(isLxrtsOrder));

  const channel = getChannelKeyForDesignation(designation);
  if (!channel) return orders;
  const owned = CHANNELS_OWNED_BY_DESIGNATION[channel] || [channel];
  let scoped = orders.filter((o) => owned.includes(getOrderChannelKey(o)));
  // LXRTS-type pieces are the online head's workload, not the offline head's.
  if (channel === "offline") scoped = scoped.filter((o) => !isLxrtsOrder(o));
  return withAssigned(scoped);
}

// ============================================================
// HELPER: Get stage info by value
// ============================================================
export function getStageInfo(stageValue) {
  return PRODUCTION_STAGES.find(s => s.value === stageValue) || null;
}

export function getStageLabel(stageValue) {
  return getStageInfo(stageValue)?.label || stageValue;
}

export function getStageColor(stageValue) {
  return getStageInfo(stageValue)?.color || "#9e9e9e";
}

// ============================================================
// HELPER: "waiting for cloth" vs "cloth issued"
// ============================================================
// Cloth Issue is the one SINGLE-SCAN stage: cloth_issued IS its completed
// state, so unlike every other stage there is no cloth_issued_in_progress enum
// value to sit in while the piece waits. That left two genuinely different
// situations rendering the identical "Cloth Issued" label:
//
//   QC re-journeyed it here, cloth NOT yet re-issued  -> was "Cloth Issued (2)"
//   worker actually re-issued the cloth               -> also "Cloth Issued (2)"
//
// previous_stage tells them apart, and both writers already set it:
//   * re-journey  (record_qc_result)        previous_stage = the QC stage
//   * re-issue    (advance_component_stage) previous_stage = current_stage,
//                                           i.e. 'cloth_issued' itself
//
// stage_pass_counts scopes this to RE-JOURNEYS ONLY — it is non-zero only for a
// stage QC explicitly sent the piece back to — so a first-pass piece awaiting
// its very first cloth is untouched and still reads "Order Received".
export const CLOTH_ISSUE_PENDING_LABEL = "Cloth Issue In-Progress";

export function isAwaitingClothReissue(comp) {
  if (!comp || comp.current_stage !== "cloth_issued") return false;
  if (comp.previous_stage === "cloth_issued") return false;
  return Number(comp.stage_pass_counts?.cloth_issued) > 0;
}

// Stage label for a COMPONENT (needs the row, not just the stage value).
// Prefer this over getStageLabel(comp.current_stage) anywhere a component
// object is in hand, so the cloth-issue distinction is never re-implemented.
export function getComponentStageLabel(comp) {
  return isAwaitingClothReissue(comp)
    ? CLOTH_ISSUE_PENDING_LABEL
    : getStageLabel(comp?.current_stage);
}

// Allowed days for a stage (its SLA). Used to derive an expected return/
// due-back date for components sent out to a vendor (exit date + maxDays).
// Returns null when the stage has no defined SLA.
export function getStageMaxDays(stageValue) {
  const d = getStageInfo(stageValue)?.maxDays;
  return typeof d === "number" ? d : null;
}

// Logical steps a component can be sent OUT to an external vendor for: stages
// 2..9 (Dyeing through Final QC). Single source for the Production Head's
// movement picker and the Production Manager's vendor-request form, so a vendor
// is always requested for a stage the picker can actually offer.
// Cloth Issue (1) and Packaging & Dispatch (10) are in-house only — a piece
// never leaves the warehouse for them, and step_completed_stage() has no
// completed enum to record against them on return (25_external_stage_completion).
export const EXTERNAL_ELIGIBLE_STEPS = SCAN_STATIONS
  .filter((s) => s.step >= 2 && s.step <= 9)
  .map((s) => ({ step: s.step, label: s.label }));

// Label for a logical STEP number (1..10) — e.g. 2 -> "Dyeing". Used to name
// the stage a component went out to a vendor for (external_movements.stages_outside).
export function getStepLabel(step) {
  return STAGE_GROUPS.find((g) => g.step === step)?.label || null;
}

// Labels for a stages_outside array, e.g. [2] -> "Dyeing", [2,4] -> "Dyeing, Embroidery".
export function getStagesOutsideLabel(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return null;
  const labels = steps.map(getStepLabel).filter(Boolean);
  return labels.length ? labels.join(", ") : null;
}

// ------------------------------------------------------------
// buildStagePassMap — the pass number each transition row belongs to, so a
// timeline can read "Dyeing (2)" exactly where the badge does.
//
// The badge takes its number from order_components.stage_pass_counts, a stored
// tally that only ever describes the piece RIGHT NOW. A timeline needs the
// number as it was at each historical row, so we rebuild it from the same
// event the DB counts: a `rejourney` transition INTO a stage is what bumps
// that stage's tally (51_per_stage_rejourney_count.sql). Walking the rows in
// scan order and counting those re-entries per to_stage reproduces the stored
// tally exactly by the last row — so the newest number in the timeline always
// agrees with the badge, and no extra fetch is needed.
//
// ONLY the re-journey TARGET is counted, never a stage merely passed through
// again on the way forward — the client's rule, and the same one the SQL
// applies. So a piece re-journeyed to Cloth Issue that then walks forward to
// Dyeing shows "Cloth Issue (2)" and a plain "Dyeing".
//
//   transitions  the component's stage_transitions rows in ASCENDING scan
//                order (what fetchTransitionHistory returns)
//
// Returns a Map of transition id -> pass number (2, 3, …) for rows that sit on
// a repeat pass of their stage. First-pass rows are absent, so a normal piece's
// timeline renders exactly as before.
// ------------------------------------------------------------
export function buildStagePassMap(transitions) {
  const passById = new Map();
  if (!Array.isArray(transitions)) return passById;

  // How many times each stage has been re-journeyed to SO FAR in the walk.
  const rejourneysByStage = new Map();

  for (const t of transitions) {
    if (!t) continue;

    // The security gate doesn't change the stage — a vendor trip is part of
    // whatever pass is already running, so it never bumps a count. Number it
    // by the stage it went out for, which is its unchanged current stage.
    const isGate = t.transition_type === "security_exit" || t.transition_type === "security_entry";

    if (t.transition_type === "rejourney" && t.to_stage && !isGate) {
      rejourneysByStage.set(t.to_stage, (rejourneysByStage.get(t.to_stage) || 0) + 1);
    }

    // The row is on pass N+1 of the stage it lands in (or, for a gate scan,
    // the stage it is sitting at). Rows that land in a stage never re-journeyed
    // to stay unnumbered.
    const stage = isGate ? (t.to_stage || t.from_stage) : t.to_stage;
    const n = rejourneysByStage.get(stage) || 0;
    if (n > 0 && t.id != null) passById.set(t.id, n + 1);
  }

  return passById;
}

// ------------------------------------------------------------
// describeTransition — the ONE place that classifies a stage_transitions row
// as an INTERNAL production scan vs an EXTERNAL vendor movement, and builds its
// human headline. Every timeline (journey modal, scan station, overrides) uses
// this so internal/external segregation is identical everywhere.
//
//   t         a stage_transitions row (needs transition_type, from_stage,
//             to_stage, scanned_at)
//   movements optional external_movements[] for this component — lets us name
//             the stage a vendor trip was for ("Sent to Vendor (Dyeing)") by
//             matching the scan time to the movement's exit/entry_scan_at.
//   passMap   optional Map from buildStagePassMap(transitions) — appends the
//             pass number to the stage this row landed in ("Dyeing (2)"), so a
//             re-journeyed pass is visible on the row itself and not only on
//             the component's badge. Omit it and headlines read as before.
//
// Returns { kind: 'internal' | 'external', headline, tagLabel, showType, pass }.
//   kind      drives the Internal (green) / External (orange) tag
//   headline  the primary line ("Cloth Issued → Dyeing" or "Sent to Vendor (Dyeing)")
//   tagLabel  "Internal Scan" | "External / Vendor"
//   showType  whether to append the raw "(manual_override)" etc. suffix
// ------------------------------------------------------------
export function describeTransition(t, movements, passMap) {
  const isExit = t.transition_type === "security_exit";
  const isEntry = t.transition_type === "security_entry";
  // Release 6: the SB WH Delhi (2) guard's two scans on a trip there.
  // Release 11: a garment-breakdown correction on this piece.
  const isBreakdown = t.transition_type === "breakdown_change" || t.transition_type === "breakdown_retired";
  // Release 15: Half Made Inventory.
  const isHalfMade = t.transition_type === "half_made" || t.transition_type === "half_made_used";
  const isF2Arrival = t.transition_type === "f2_arrival";
  const isF2Departure = t.transition_type === "f2_departure";
  const isF2Release = t.transition_type === "f2_dispatch_release";
  const external = isExit || isEntry || isF2Arrival || isF2Departure || isF2Release;

  let stageForTrip = null;
  let toWh2 = false;
  if ((isExit || isEntry) && Array.isArray(movements)) {
    const field = isExit ? "exit_scan_at" : "entry_scan_at";
    const scanTime = new Date(t.scanned_at).getTime();
    const mov = movements
      .filter((m) => m[field])
      .map((m) => ({ m, diff: Math.abs(new Date(m[field]).getTime() - scanTime) }))
      .filter((x) => x.diff < 120000)
      .sort((a, b) => a.diff - b.diff)[0]?.m;
    stageForTrip = mov ? getStagesOutsideLabel(mov.stages_outside) : null;
    toWh2 = !!mov && (mov.is_factory2 || /^sb wh delhi \(2\)$/i.test(String(mov.vendor_name || "").trim()));
  }

  // Cloth Issue is single-scan, so a piece waiting for re-issued cloth and one
  // whose cloth IS issued both sit at 'cloth_issued'. Rendering the raw values
  // produced "Cloth Issued → Cloth Issued", which reads as a no-op. Name the
  // waiting side "Cloth Issue In-Progress" on the two rows where it occurs.
  //
  // Deliberately narrow — cloth issue only. A general same-stage rule would
  // also rewrite legitimate X → X rows (e.g. the security gate, which doesn't
  // change the stage); those are handled by the isExit/isEntry branches above.
  const clothIn = t.from_stage === "cloth_issued" && t.to_stage === "cloth_issued";
  const clothRejourney = t.to_stage === "cloth_issued"
    && t.from_stage !== "cloth_issued"
    && t.transition_type === "rejourney";

  const fromLabel = clothIn ? CLOTH_ISSUE_PENDING_LABEL : getStageLabel(t.from_stage);
  const toLabel = clothRejourney ? CLOTH_ISSUE_PENDING_LABEL : getStageLabel(t.to_stage);

  // Which pass of its stage this row is on — 2, 3, … on a re-journeyed piece,
  // undefined on a first pass. Rendered as the same "(2)" the badge shows, so
  // the floor reads one number in both places.
  const pass = passMap instanceof Map ? passMap.get(t.id) : undefined;
  const passTag = pass ? ` (${pass})` : "";

  const trip = stageForTrip ? ` (${stageForTrip})` : "";
  const headline = isHalfMade
    ? (t.transition_type === "half_made" ? "Moved to Half Made Inventory" : `Continues from a Half Made piece — at ${toLabel}`)
    : isBreakdown
    ? (t.transition_type === "breakdown_retired" ? "Taken off the floor — breakdown changed" : `Breakdown changed — now ${t.barcode}`)
    : isF2Arrival
    ? `Arrived at SB WH Delhi (2)${passTag}`
    : isF2Release
      ? `Dispatched directly from SB WH Delhi (2)${passTag}`
    : isF2Departure
      ? `Left SB WH Delhi (2)${passTag}`
      : isExit
        ? `${toWh2 ? "Sent to SB WH Delhi (2)" : "Sent to Vendor"}${trip}${passTag}`
        : isEntry
          ? `${toWh2 ? "Back at SB WH Delhi (1)" : "Returned to Warehouse"}${trip}${passTag}`
          : `${t.from_stage ? `${fromLabel} → ` : ""}${toLabel}${passTag}`;

  return {
    kind: external ? "external" : "internal",
    headline,
    pass,
    tagLabel: external ? "External / Vendor" : "Internal Scan",
    // only show the raw type suffix for non-scan internal rows (e.g. manual_override)
    showType: !external && !isBreakdown && !isHalfMade && t.transition_type && t.transition_type !== "scan",
  };
}

// ============================================================
// 1. ADVANCE STAGE — Main scan handler
// ============================================================
export async function advanceComponentStage(barcode, toStage, scannedBy, stationName = null, notes = null, transitionType = "scan") {
  const { data, error } = await supabase.rpc("advance_component_stage", {
    p_barcode: barcode,
    p_to_stage: toStage,
    p_scanned_by: scannedBy,
    p_station_name: stationName,
    p_notes: notes,
    p_transition_type: transitionType,
  });

  if (error) throw error;
  return data;
}

// ============================================================
// 2. ACTIVATE COMPONENTS — Step 2: Production Head
// ============================================================
export async function activateComponents(componentIds, activatedBy) {
  const { data, error } = await supabase.rpc("activate_components", {
    p_component_ids: componentIds,
    p_activated_by: activatedBy,
  });

  if (error) throw error;
  return data;
}

// ============================================================
// 3. RECORD QC RESULT — Step 12
// ============================================================
export async function recordQcResult({
  barcode,
  result,
  inspectedBy,
  whichQc = "qc1", // "qc1" (after Embroidery) | "final" (before Packaging)
  failReason = null,
  outcome = null,
  rejourneyToStage = null,
  scrapLossAmount = 0,
  scrapLocation = null,
  usableMaterial = null,
  notes = null,
}) {
  const { data, error } = await supabase.rpc("record_qc_result", {
    p_barcode: barcode,
    p_result: result,
    p_inspected_by: inspectedBy,
    p_which_qc: whichQc,
    p_fail_reason: failReason,
    p_outcome: outcome,
    p_rejourney_to_stage: rejourneyToStage,
    p_scrap_loss_amount: scrapLossAmount,
    p_scrap_location: scrapLocation,
    p_usable_material: usableMaterial,
    p_notes: notes,
  });

  if (error) throw error;
  return data;
}

// ============================================================
// 4. SECURITY GUARD SCAN — Steps 3 & 7
// ============================================================
export async function securityGuardScan({
  barcode,
  scanType, // 'exit' or 'entry'
  scannedBy,
  vendorName = null,
  vendorLocation = null,
  notes = null,
  force = false, // PM Forced Vendor Return only: skips the SB WH Delhi (2) return check (r6_01)
}) {
  const { data, error } = await supabase.rpc("security_guard_scan", {
    p_barcode: barcode,
    p_scan_type: scanType,
    p_scanned_by: scannedBy,
    p_vendor_name: vendorName,
    p_vendor_location: vendorLocation,
    p_notes: notes,
    // Sent only when set, so a guard's scan matches the function's signature
    // whether or not Release 6's SQL (which adds p_force) has been run.
    ...(force ? { p_force: true } : {}),
  });

  if (error) throw error;
  return data;
}

// ============================================================
// 5. VERIFY PACKAGING — Step 13
// ============================================================
// itemIndex scopes verification to ONE product of a multi-product order, so a
// finished product can ship without waiting for the rest. null = whole order.
// Since 85: scannedBarcodes may be a SUBSET of the scope (component-wise
// checkbox dispatch) — unsubmitted pieces are held back, not "missing". Every
// submitted piece must be marked Completed; wrong/terminal pieces still fail.
export async function verifyPackagingComponents(orderId, scannedBarcodes, itemIndex = null) {
  const { data, error } = await supabase.rpc("verify_packaging_components", {
    p_order_id: orderId,
    p_scanned_barcodes: scannedBarcodes,
    p_item_index: itemIndex,
  });

  if (error) throw error;
  return data;
}

// Dispatch directly from SB WH Delhi (2) (Release 14, db r14_01): closes the
// pieces' trip there so the normal packaging steps can run. Only an SB WH
// Delhi (2) login may call it; all-or-nothing.
export async function releaseF2ForDispatch(barcodes, by) {
  const { data, error } = await supabase.rpc("release_f2_for_dispatch", {
    p_barcodes: barcodes,
    p_by: by,
  });
  if (error) throw error;
  return data;
}

// ============================================================
// 5b. SHIPMENTS — the box that leaves the building
// ============================================================
// Mirrors db/barcode_system/v2/78_shipments.sql.
//
// A shipment is one box: the unit that is dispatched, delivered and paid for. It is
// created at the packaging station from exactly the components that went in, keyed on
// order_components.id — NEVER item_index, which is a position in a mutable JSONB array
// (see 78's header for why that is unsafe for money).
//
// The RPC is atomic and refuses to put a component in two live shipments, so a
// double-click cannot ship the same garment twice.
export async function createShipment(orderId, componentIds, by = null) {
  const { data, error } = await supabase.rpc("create_shipment", {
    p_order_id: orderId,
    p_component_ids: componentIds,
    p_by: by,
  });

  if (error) throw error;
  return data;
}

// The single seam for "this box reached the customer". Called by the SA today; the
// Blitz webhook will call the same RPC later, firing the same trigger that promotes
// the ORDER to delivered once its last outstanding box lands.
export async function markShipmentDelivered(shipmentId, at = null) {
  const { data, error } = await supabase.rpc("mark_shipment_delivered", {
    p_shipment_id: shipmentId,
    p_at: at,
  });

  if (error) throw error;
  return data;
}

// Shipments for an order, with their contents. Returns [] when the order predates
// shipments — every caller must treat "no shipments" as the normal legacy case.
export async function fetchOrderShipments(orderId) {
  const { data, error } = await supabase
    .from("shipments")
    .select("*, shipment_components(component_id)")
    .eq("order_id", orderId)
    .order("created_at", { ascending: true });

  if (error) throw error;
  return data || [];
}

// ============================================================
// 6. FETCH COMPONENTS — Get all components for an order
// ============================================================
export async function fetchOrderComponents(orderId) {
  const { data, error } = await supabase
    .from("order_components")
    .select("*")
    .eq("order_id", orderId)
    .order("component_type", { ascending: true });

  if (error) throw error;
  return data;
}

// ============================================================
// 7. FETCH COMPONENT BY BARCODE — Quick lookup after scan
// ============================================================
// delivery_name is deliberately absent: this select feeds the scan stations and
// override screens, which are production surfaces — client identity is withheld
// there (utils/productionPrivacy.js). delivery_date stays because the screens
// render it through getWarehouseDate (T-2), never raw.
const COMPONENT_SELECT =
  "*, orders(order_no, delivery_date, created_at, salesperson, salesperson_email, status)";

// A prefix-less barcode a worker might type: a FULL 6-digit sequence, a dash,
// then the component tail. The component tail is letters+digits, optionally
// with a trailing "-N" for an extra of product N (e.g. "EX1-2"):
//   002773-BTM   002773-TOP2   002773-DUP3   002773-EX1   002773-EX1-2
// The 6-digit anchor is deliberate: a SHORTER number (e.g. "2773") could be
// the tail of a real sequence ("002773") and match the wrong piece, so we
// only accept the complete sequence.
const PREFIXLESS_BARCODE = /^\d{6}-[A-Za-z]+\d*(?:-\d+)?$/;

// Resolve a possibly-PREFIX-LESS barcode to its true full barcode.
//   "002773-BTM"     -> "B2B-002773-BTM"   (recovered — exactly one match)
//   "B2B-002773-BTM" -> unchanged           (already prefixed)
//   ambiguous / unknown / anything odd -> returned UNCHANGED, so the caller's
//   exact lookup raises the normal not-found / duplicate error. We NEVER guess
//   a match: a wrong guess would scan the wrong garment.
// The sequence is globally unique, so a bare "<6-digit seq>-<comp>" is one piece.
export async function resolveFullBarcode(barcode) {
  const raw = (barcode || "").trim();
  if (!raw) return barcode;

  // Already prefixed (starts with a store code: B2B-, DLC-, LDHC-, …).
  if (/^[A-Za-z]/.test(raw)) return raw;

  // Only touch strings that look like a bare full-sequence barcode.
  if (!PREFIXLESS_BARCODE.test(raw)) return raw;

  // Match "<anything>-<the exact tail>". The leading "-" anchors the sequence
  // so the % cannot swallow extra leading digits of a longer sequence.
  const { data, error } = await supabase
    .from("order_components")
    .select("barcode")
    .ilike("barcode", `%-${raw}`);
  if (error) return raw;               // network/RLS issue → caller handles it
  if (data && data.length === 1) return data[0].barcode;
  return raw;                          // 0 or >1 → don't guess; caller errors clearly
}

export async function fetchComponentByBarcode(barcode) {
  // NOTE: intentionally NOT .single() — that throws PostgREST's cryptic
  // "Cannot coerce the result to a single JSON object" (PGRST116) when the
  // barcode matches 0 rows (wrong/mistyped scan) OR >1 row (a duplicate
  // barcode). Fetch the rows and give the worker a plain-English error instead.
  const { data, error } = await supabase
    .from("order_components")
    .select(COMPONENT_SELECT)
    .eq("barcode", barcode);

  if (error) throw error;

  if (data && data.length === 1) return data[0];

  if (data && data.length > 1) {
    const e = new Error(`Barcode "${barcode}" matches more than one piece — it can't be scanned safely. Report this to the Production Head.`);
    e.code = "BARCODE_DUPLICATE";
    throw e;
  }

  // No exact match. If the input is a PREFIX-LESS barcode — a bare full
  // sequence + component like "002773-BTM" (the store prefix omitted, which
  // workers do when typing) — recover it. The sequence is globally unique, so
  // "…-002773-BTM" can only be one piece. Match on the suffix, but ONLY accept
  // it when EXACTLY one row matches: ambiguous or none, we must NOT guess.
  // (Same strict pattern as resolveFullBarcode — a partial sequence is refused
  // so it can never latch onto the wrong garment.)
  if (PREFIXLESS_BARCODE.test((barcode || "").trim())) {
    const { data: fuzzy, error: fErr } = await supabase
      .from("order_components")
      .select(COMPONENT_SELECT)
      .ilike("barcode", `%-${barcode.trim()}`);
    if (fErr) throw fErr;
    if (fuzzy && fuzzy.length === 1) return fuzzy[0];
    if (fuzzy && fuzzy.length > 1) {
      const e = new Error(`"${barcode}" matches more than one piece — scan the full tag (with its store prefix) so the right one is picked.`);
      e.code = "BARCODE_DUPLICATE";
      throw e;
    }
  }

  // An old label (Release 11): the piece it now means, or a plain "retired".
  const alias = await resolveBarcodeAlias(barcode);
  if (alias?.status === "converted" && alias.current_barcode && alias.current_barcode !== barcode) {
    return fetchComponentByBarcode(alias.current_barcode);
  }
  if (alias?.status === "retired") {
    const e = new Error(`Barcode "${barcode}" is no longer used — the garment breakdown was changed and this piece is not made any more. Discard this label.`);
    e.code = "BARCODE_RETIRED";
    throw e;
  }

  const e = new Error(`Barcode "${barcode}" was not found. Check the tag and scan again.`);
  e.code = "BARCODE_NOT_FOUND";
  throw e;
}

// ============================================================
// 7b. OLD LABELS (meeting point 8, Release 11)
// ============================================================
// When a wrong garment breakdown is corrected, a piece can be CONVERTED (Top →
// Extra: same piece, new barcode) or RETIRED. Labels already printed still
// carry the old barcode, so barcode_aliases (db r11_01) maps old → piece.
//
// Returns null when the barcode is a live piece of its own (a barcode that was
// re-created always wins over its old link) or is unknown; otherwise
//   { status: "converted", current_barcode, ... }  scan the converted piece
//   { status: "retired", reason, created_at, ... } the piece is no longer made
// Any read error → null, i.e. scanning behaves exactly as before.
export async function resolveBarcodeAlias(barcode) {
  const raw = (barcode || "").trim();
  if (!raw) return null;
  const { data: live } = await supabase
    .from("order_components").select("id").eq("barcode", raw).is("cancelled_at", null).limit(1);
  if (live?.length) return null;
  const { data: alias, error } = await supabase
    .from("barcode_aliases")
    .select("old_barcode, status, component_id, new_barcode, order_no, reason, created_at")
    .eq("old_barcode", raw)
    .maybeSingle();
  if (error || !alias) return null;
  if (alias.status === "converted" && alias.component_id) {
    // Follow the piece, not the stored text: it may have been converted again.
    const { data: c } = await supabase
      .from("order_components").select("barcode, component_label").eq("id", alias.component_id).maybeSingle();
    return { ...alias, current_barcode: c?.barcode || alias.new_barcode, current_label: c?.component_label || "" };
  }
  return alias;
}

// ============================================================
// 8. FETCH TRANSITION HISTORY — Full scan audit trail
// ============================================================
export async function fetchTransitionHistory(componentId) {
  const { data, error } = await supabase
    .from("stage_transitions")
    .select("*")
    .eq("component_id", componentId)
    .order("scanned_at", { ascending: true });

  if (error) throw error;
  return data;
}

// ============================================================
// 9. FETCH QC HISTORY — All QC attempts for a component
// ============================================================
export async function fetchQcHistory(componentId) {
  const { data, error } = await supabase
    .from("qc_records")
    .select("*")
    .eq("component_id", componentId)
    .order("created_at", { ascending: true });

  if (error) throw error;
  return data;
}

// ============================================================
// 10. GENERATE COMPONENTS FOR ORDER — Called when order is created
// Derives components from order items (top, bottom, dupatta, extras)
// ============================================================
// A garment option is "absent" when it's blank or an explicit not-applicable
// marker. Staff type "NA"/"N/A" for line items that genuinely have no top or
// bottom — a standalone dupatta, for example. Those strings are truthy, so a
// plain `if (item.top)` check used to mint a component for a garment that does
// not physically exist: an unscannable phantom barcode that blocks the order
// (packaging requires every active component to clear Final QC).
const hasGarmentOption = (v) => {
  const s = (v ?? "").toString().trim();
  return s !== "" && !["na", "n/a", "n.a.", "none", "-"].includes(s.toLowerCase());
};

// Barcode root ("<STORE>-<SEQ>") for an order number.
//
// Regular:     SB-DLC-0425-000376    → DLC-000376
// Alteration:  SB-DLC-0425-000376-A  → DLC-000376A
//              SB-DLC-0425-000376-A2 → DLC-000376A2
// Exchange:    SB-DLC-0425-000376-E  → DLC-000376E
//
// Alterations append "-A"/"-A<n>" to the parent order_no, so the naive
// `split("-").pop()` returns "A" instead of the sequence — which would mint
// DLC-A-TOP and collide across every alteration in the store. Parse by dash
// position (never by character offset — store codes vary in length) and fold
// the alteration suffix into the sequence so the alteration's pieces stay
// visibly tied to their parent while remaining globally unique.
export function getBarcodeRoot(orderNo) {
  const parts = (orderNo || "").split("-");
  // ["SB", "DLC", "0425", "000376"] or [..., "000376", "A2"]
  const storeCode = parts[1] || "SB";
  const last = parts[parts.length - 1] || "";
  // Exchange orders append "-E"/"-E<n>" the same way (SB-DLC-0425-000376-E2 →
  // DLC-000376E2), and an alteration of an exchange order stacks both
  // (…-000376-E-A → DLC-000376EA). Every part after the sequence must be such
  // a suffix; anything else keeps the old "last part" rule.
  const suffixes = parts.slice(4);
  const isChildSuffix = parts.length > 4 && suffixes.every((x) => /^[AE]\d*$/i.test(x));
  const seqPart = isChildSuffix
    ? `${parts[3] || "000000"}${suffixes.join("").toUpperCase()}`
    : (last || "000000");
  return { storeCode, seqPart };
}

// Builds the component ROWS for an order without touching the database. Split
// out of generateOrderComponents so ensureOrderComponents can work out what is
// missing using the very same rules — two copies of "what pieces does this
// order have" would drift, and the copy that drifted would mint wrong barcodes.
export function buildOrderComponents(order) {
  const components = [];
  const orderNo = order.order_no;
  const { storeCode, seqPart } = getBarcodeRoot(orderNo);

  const items = Array.isArray(order.items) ? order.items : [order.items];

  items.forEach((item, itemIndex) => {
    // Does this item name any real garment piece at all? If a line item has an
    // explicit "NA" top AND "NA" bottom (e.g. a standalone dupatta), we must not
    // fall back to product_name for the TOP — that's what created the phantoms.
    // But an item that names no top/bottom at ALL still needs one piece to track,
    // so the product_name fallback stays for that case.
    const namesNoPiece =
      !hasGarmentOption(item?.top) &&
      !hasGarmentOption(item?.bottom) &&
      !item?.includes_dupatta &&
      // Extras count too: an extras-only line is tracked by its EX barcode,
      // so the product_name TOP fallback would mint a phantom garment.
      !(Array.isArray(item?.extras) && item.extras.length > 0);

    // TOP component — if item has a top option selected
    if (hasGarmentOption(item?.top) || (namesNoPiece && item?.product_name)) {
      components.push({
        order_id: order.id,
        order_no: orderNo,
        barcode: `${storeCode}-${seqPart}-TOP${itemIndex > 0 ? itemIndex + 1 : ""}`,
        component_type: "top",
        component_label: hasGarmentOption(item?.top) ? item.top : (item.product_name || "Top"),
        item_index: itemIndex,
        extra_index: null,
      });
    }

    // BOTTOM component — if item has a bottom option selected
    if (hasGarmentOption(item?.bottom)) {
      components.push({
        order_id: order.id,
        order_no: orderNo,
        barcode: `${storeCode}-${seqPart}-BTM${itemIndex > 0 ? itemIndex + 1 : ""}`,
        component_type: "bottom",
        component_label: item.bottom || "Bottom",
        item_index: itemIndex,
        extra_index: null,
      });
    }

    // DUPATTA component — when the order item is flagged as including a
    // dupatta. `includes_dupatta` is set at order-build time from the
    // product's `has_dupatta` flag (with a staff override toggle). The
    // dupatta then runs the same production flow as the top/bottom.
    if (item?.includes_dupatta) {
      components.push({
        order_id: order.id,
        order_no: orderNo,
        barcode: `${storeCode}-${seqPart}-DUP${itemIndex > 0 ? itemIndex + 1 : ""}`,
        component_type: "dupatta",
        // A dupatta sold ALONE is the whole order, and for a typed draft-order
        // line the product name is the only description of it that exists
        // ("LIghter Dupatta"). Label it with that, the same way the TOP branch
        // above falls back to product_name — otherwise the work order and the
        // scan station both just say "Dupatta". When the dupatta accompanies a
        // top/bottom the bare label is right: it distinguishes the piece.
        component_label:
          !hasGarmentOption(item?.top) && !hasGarmentOption(item?.bottom)
            ? (item?.product_name || "Dupatta")
            : "Dupatta",
        item_index: itemIndex,
        extra_index: null,
      });
    }

    // EXTRAS — each extra gets its own component
    if (item?.extras && Array.isArray(item.extras)) {
      item.extras.forEach((extra, extraIndex) => {
        components.push({
          order_id: order.id,
          order_no: orderNo,
          barcode: `${storeCode}-${seqPart}-EX${extraIndex + 1}${itemIndex > 0 ? "-" + (itemIndex + 1) : ""}`,
          component_type: "extra",
          component_label: extra.name || `Extra ${extraIndex + 1}`,
          item_index: itemIndex,
          extra_index: extraIndex,
        });
      });
    }
  });

  if (components.length === 0) {
    // Fallback: at minimum create one TOP component
    components.push({
      order_id: order.id,
      order_no: orderNo,
      barcode: `${storeCode}-${seqPart}-TOP`,
      component_type: "top",
      component_label: items[0]?.product_name || "Main Component",
      item_index: 0,
      extra_index: null,
    });
  }

  return components;
}

// A web order in Needs Review has a breakdown nobody trusts yet; minting from
// it guesses (the product-name TOP fallback put a TOP barcode on a potli,
// SB-SHOPIFY-1026-010023). The sync edge function already refuses; this is
// the same rule for the app's paths (Warehouse PDF on a review card).
const assertMintable = (order) => {
  if (order?.web_order_status === "needs_review") {
    throw new Error(
      `${order.order_no} is in Needs Review, so its barcodes cannot be created yet. ` +
      `Resolve the issues listed on the order first.`
    );
  }
};

export async function generateOrderComponents(order) {
  assertMintable(order);
  const { data, error } = await supabase
    .from("order_components")
    .insert(buildOrderComponents(order))
    .select();

  if (error) throw error;
  return data;
}

// ============================================================
// 10b. ENSURE COMPONENTS — idempotent wrapper around generateOrderComponents.
// Safe to call more than once for the same order (e.g. B2B orders whose
// approval can fire from multiple paths, or an edit→re-approve cycle).
//
// Mints the barcodes that are MISSING, keyed on the barcode itself — it does
// not bail out just because the order already has some. A piece can be added
// to an order after its first approval: the commonest case is a product whose
// `has_dupatta` was corrected to true afterwards, which flips the item's
// `includes_dupatta` and calls for a DUP barcode the order never got. The
// earlier "any row exists → return" check made that unreachable, so the
// dupatta could never be tracked or scanned no matter how the data was fixed.
//
// Never deletes and never updates. A component whose barcode is already there
// is left exactly as it is — it may have been printed, scanned and advanced
// through production, and re-minting it would reset a physical garment's
// journey. Removing a piece from an order is deliberately NOT handled here.
// ============================================================
export async function ensureOrderComponents(order) {
  const { data: existing, error } = await supabase
    .from("order_components")
    .select("*")
    .eq("order_id", order.id);

  if (error) throw error;
  if (!existing || existing.length === 0) return generateOrderComponents(order);

  const have = new Set(existing.map((c) => c.barcode));
  const missing = buildOrderComponents(order).filter((c) => !have.has(c.barcode));
  if (missing.length === 0) return existing;
  assertMintable(order);

  const { data: inserted, error: insertError } = await supabase
    .from("order_components")
    .insert(missing)
    .select();

  if (insertError) throw insertError;
  return [...existing, ...(inserted || [])];
}

// ============================================================
// REPLACEMENT JOURNEY (vendor failure) — PH initiates, PM approves
// ============================================================

// Production Head reports a vendor failure and requests a replacement journey.
export async function initiateReplacementJourney({ barcode, failureType, reason, costLoss, requestedBy }) {
  const { data, error } = await supabase.rpc("initiate_replacement_journey", {
    p_barcode: barcode,
    p_failure_type: failureType,
    p_reason: reason,
    p_cost_loss: costLoss,
    p_requested_by: requestedBy,
  });
  if (error) throw error;
  return data;
}

// Pending replacement requests (Production Manager view).
export async function fetchPendingReplacements() {
  const { data, error } = await supabase
    .from("replacement_requests")
    .select("*")
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data;
}

export async function approveReplacementJourney({ requestId, approvedBy }) {
  const { data, error } = await supabase.rpc("approve_replacement_journey", {
    p_request_id: requestId,
    p_approved_by: approvedBy,
  });
  if (error) throw error;
  return data;
}

export async function rejectReplacementJourney({ requestId, approvedBy, reason = null }) {
  const { data, error } = await supabase.rpc("reject_replacement_journey", {
    p_request_id: requestId,
    p_approved_by: approvedBy,
    p_reason: reason,
  });
  if (error) throw error;
  return data;
}

// ============================================================
// FACTORY PAUSE (Manish only) — global freeze of SLA/escalation timers
// ============================================================

// Current pause state: returns the open pause row (resumed_at IS NULL) or null.
export async function fetchFactoryPause() {
  const { data, error } = await supabase
    .from("factory_pause")
    .select("*")
    .is("resumed_at", null)
    .order("paused_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data; // null when not paused
}

// Pause the factory. Caller must be Manish (enforced in UI; pass his email).
export async function pauseFactory({ pausedBy, reason }) {
  const { data, error } = await supabase
    .from("factory_pause")
    .insert({ paused_by: pausedBy, reason })
    .select()
    .single();
  if (error) throw error;
  return data;
}

// Resume: close the open pause row.
export async function resumeFactory({ resumedBy }) {
  const { data, error } = await supabase
    .from("factory_pause")
    .update({ resumed_at: new Date().toISOString(), resumed_by: resumedBy })
    .is("resumed_at", null)
    .select();
  if (error) throw error;
  return data;
}

// ============================================================
// EXTERNAL VENDOR / MOVEMENT (Production Head)
// ============================================================

// Approved vendors selectable for external movement
export async function fetchApprovedVendors() {
  const { data, error } = await supabase
    .from("production_vendors")
    .select("id, vendor_name, vendor_location, contact_name, stage_name, stage_number, status")
    .eq("status", "approved")
    .order("vendor_name", { ascending: true });
  if (error) throw error;
  return data;
}

// All vendors (for the request/approve list view)
export async function fetchAllVendors() {
  const { data, error } = await supabase
    .from("production_vendors")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

// Production Manager requests a new vendor (pending until Manish approves).
// stageStep is REQUIRED: the Production Head's movement picker filters vendors by
// stage_number, so a vendor saved without one can never be selected for an
// external movement and shows as "Stage not set" everywhere. Fail loudly here
// rather than writing a half-formed row.
export async function requestVendor({ vendorName, vendorLocation, stageStep, requestedBy }) {
  // Number(null) and Number("") are both 0, and step 0 is Security Gate — a
  // loose lookup would silently save a stage-less vendor as a gate vendor.
  // Require a real production step (1..10) explicitly.
  const step = Number(stageStep);
  const station = Number.isInteger(step) && step >= 1 && step <= 10
    ? SCAN_STATIONS.find((s) => s.step === step)
    : null;
  if (!station) throw new Error(`Vendor stage is required and must be a valid production stage (got: ${stageStep}).`);
  const stationLabel = station.label;
  const { data, error } = await supabase
    .from("production_vendors")
    .insert({
      vendor_name: vendorName,
      vendor_location: vendorLocation,
      stage_number: step,
      stage_name: stationLabel,
      status: "pending",
      requested_by: requestedBy,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

// Pending vendors awaiting approval (COO / Manish view)
export async function fetchPendingVendors() {
  const { data, error } = await supabase
    .from("production_vendors")
    .select("*")
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data;
}

// COO (Manish) approves or rejects a pending vendor request.
export async function setVendorApproval({ vendorId, approve, approvedBy, reason = null }) {
  const { data, error } = await supabase
    .from("production_vendors")
    .update({
      status: approve ? "approved" : "rejected",
      approved_by: approvedBy,
      approval_reason: reason,
      updated_at: new Date().toISOString(),
    })
    .eq("id", vendorId)
    .eq("status", "pending")   // only act on still-pending rows
    .select()
    .single();
  if (error) throw error;
  return data;
}

// Configure an external movement for a component (Production Head).
// RPC enforces: vendor approved + return date not backdated + a reason when the
// piece is going BACK to a vendor it has already been to (80_repeat_vendor_reason).
export async function configureExternalMovement({ barcode, vendorId, returnDate, stagesOutside, createdBy, repeatReason = null }) {
  const { data, error } = await supabase.rpc("configure_external_movement", {
    p_barcode: barcode,
    p_vendor_id: vendorId,
    p_return_date: returnDate,
    p_stages_outside: stagesOutside,
    p_created_by: createdBy,
    p_repeat_reason: repeatReason,
  });
  if (error) throw error;
  return data;
}

// Vendor ids this component has ALREADY been sent to. A movement to one of
// these is a re-send (rework), so the UI must ask why before submitting — the
// RPC refuses it without a reason. Derived from the movement rows, never stored.
// excludeMovementId: when editing a movement, its own row must not count — a
// movement is never a repeat of itself (mirrors is_repeat_vendor's p_exclude_id).
export async function fetchPriorVendorIds(componentId, excludeMovementId = null) {
  let q = supabase.from("external_movements").select("vendor_id").eq("component_id", componentId);
  if (excludeMovementId) q = q.neq("id", excludeMovementId);
  const { data, error } = await q;
  if (error) { console.error("fetchPriorVendorIds failed:", error); return []; }
  return [...new Set((data || []).map((m) => m.vendor_id).filter(Boolean))];
}

// The PH-approved external movement awaiting an exit scan for this component —
// i.e. the 'configured' (not yet exited) row. The Security Gate reads THIS to
// lock the exit to the approved vendor + return date; the guard cannot choose.
// Returns null if the Production Head hasn't configured a movement yet.
export async function getConfiguredMovement(componentId) {
  const { data, error } = await supabase
    .from("external_movements")
    .select("id, vendor_name, vendor_location, return_date, status")
    .eq("component_id", componentId)
    .eq("status", "configured")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) { console.error("getConfiguredMovement failed:", error); return null; }
  return data;
}

// Full external-vendor movement history for a component — every trip (any
// status), newest first. Powers the "Vendor History" list in the journey modal
// so you can see which vendor a piece went to and when.
export async function fetchMovementHistory(componentId) {
  const { data, error } = await supabase
    .from("external_movements")
    .select("id, vendor_name, vendor_location, stages_outside, return_date, status, created_at, exit_scan_at, entry_scan_at, repeat_reason")
    .eq("component_id", componentId)
    .order("created_at", { ascending: false });
  if (error) { console.error("fetchMovementHistory failed:", error); return []; }
  return data || [];
}

// Attach `stages_outside` to any components currently out at a vendor
// (is_outside_wh === true) by reading their active 'exited' external_movements
// row. This is the ONE place every dashboard uses so the "Out to Vendor (stage)"
// badge is computed identically everywhere (no per-screen re-implementation).
// Returns a new array; components not outside are returned unchanged.
export async function enrichComponentsWithMovements(components) {
  if (!Array.isArray(components) || components.length === 0) return components || [];
  const outsideIds = components.filter((c) => c && c.is_outside_wh).map((c) => c.id);
  if (outsideIds.length === 0) return components;

  const stagesById = {};
  const chunks = [];
  for (let i = 0; i < outsideIds.length; i += 500) chunks.push(outsideIds.slice(i, i + 500));
  // Chunks side by side rather than one after another.
  const results = await runLimited(chunks.map((chunk) => () => supabase
    .from("external_movements")
    .select("component_id, stages_outside")
    .in("component_id", chunk)
    .eq("status", "exited")));
  for (const { data, error } of results) {
    if (error) { console.error("enrichComponentsWithMovements failed:", error); continue; }
    (data || []).forEach((m) => { stagesById[m.component_id] = m.stages_outside; });
  }

  return components.map((c) =>
    c && c.is_outside_wh && stagesById[c.id]
      ? { ...c, stages_outside: stagesById[c.id] }
      : c
  );
}

// All external movements (any status), newest first, with the component's
// barcode + order_no + type and the order's placement date — powers the
// "Movement History" tab on the Vendor/External page where the PH can review,
// filter and (while still 'configured') edit them.
export async function fetchAllMovements() {
  // Paged past Supabase's 1000-row cap — full movements table grows without bound.
  // Pages are fetched in parallel (same rows as one-by-one paging).
  const { data, error } = await fetchAllRowsParallel("external_movements", (q) => q
    .select("id, vendor_id, vendor_name, vendor_location, stages_outside, return_date, status, created_by, created_at, exit_scan_at, entry_scan_at, repeat_reason, component_id, order_components ( barcode, order_no, component_type, order_id, item_index )")
    .order("created_at", { ascending: false })
    .order("id"));
  if (error) { console.error("fetchAllMovements failed:", error); return []; }

  const rows = (data || []).map((m) => ({
    ...m,
    barcode: m.order_components?.barcode || null,
    order_no: m.order_components?.order_no || null,
    component_type: m.order_components?.component_type || null,
    // Which order item the piece belongs to — Vendor Delays reads the product name.
    item_index: m.order_components?.item_index ?? null,
    order_id: m.order_components?.order_id || m.order_id || null,
  }));

  // Attach each movement's ORDER date AND channel. external_movements.order_id
  // has no FK (so no nested select); batch-fetch in chunks — a single .in()
  // with a huge id list silently 400s on large data (URL length).
  // is_b2b/salesperson_store come along so callers can scope a movement to its
  // channel (retail vs B2B) — the B2B signal lives on the order, never on the
  // component, so this is the one place to resolve it. Dual signal because some
  // B2B orders carry the store but not the flag (see WarehouseDashboard's
  // isB2bOrder), so neither alone is reliable.
  const orderIds = [...new Set(rows.map((r) => r.order_id).filter(Boolean))];
  const infoById = {};
  const chunks = [];
  for (let i = 0; i < orderIds.length; i += 100) chunks.push(orderIds.slice(i, i + 100));
  // Several chunks at a time instead of one after another (dozens of chunks).
  const results = await runLimited(chunks.map((chunk) => () =>
    supabase.from("orders").select("id, created_at, is_b2b, salesperson_store").in("id", chunk)));
  for (const { data: ords, error: oErr } of results) {
    if (oErr) { console.error("fetchAllMovements order fetch failed:", oErr); break; }
    (ords || []).forEach((o) => { infoById[o.id] = o; });
  }
  return rows.map((r) => {
    const o = infoById[r.order_id] || null;
    const is_b2b = !!o && (o.is_b2b === true || (o.salesperson_store || "").trim().toUpperCase() === "B2B");
    return { ...r, order_created_at: o?.created_at || null, is_b2b };
  });
}

// Edit a still-'configured' movement (vendor / return date / stages). The RPC
// rejects edits to exited/returned movements and re-applies the vendor + stage
// guards. Returns the RPC result { success, ... }.
export async function updateExternalMovement({ movementId, vendorId, returnDate, stagesOutside, updatedBy, repeatReason = null }) {
  const { data, error } = await supabase.rpc("update_external_movement", {
    p_movement_id: movementId,
    p_vendor_id: vendorId,
    p_return_date: returnDate,
    p_stages_outside: stagesOutside,
    p_updated_by: updatedBy,
    p_repeat_reason: repeatReason,
  });
  if (error) throw error;
  return data;
}

// ============================================================
// 11. RECORD OVERRIDE — Production Head override
// ============================================================
export async function recordOverride({
  componentId,
  orderId,
  orderNo,
  barcode,
  overrideType, // 'timeline_extension' / 'skip_stage' / 'manual_advance' / 'packaging_override'
  fromStage = null,
  toStage = null,
  reason,
  overriddenBy,
  originalDeadline = null,
  newDeadline = null,
  extendedDays = null,
}) {
  const { data, error } = await supabase
    .from("stage_overrides")
    .insert({
      component_id: componentId,
      order_id: orderId,
      order_no: orderNo,
      barcode: barcode,
      override_type: overrideType,
      from_stage: fromStage,
      to_stage: toStage,
      reason: reason,
      overridden_by: overriddenBy,
      original_deadline: originalDeadline,
      new_deadline: newDeadline,
      extended_days: extendedDays,
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

// Human labels for stage_overrides.override_type. One map so the PM, Admin and
// GM override reports can't drift into three different names for one action.
export const OVERRIDE_TYPE_LABELS = {
  manual_advance: "Manual Advance",
  skip_stage: "Skip Stage",
  timeline_extension: "Timeline Extension",
  vendor_return: "Forced Vendor Return",
  packaging_override: "Packaging Override",
};

export const getOverrideTypeLabel = (t) =>
  OVERRIDE_TYPE_LABELS[t] || (t || "Override");

/**
 * Every production override, newest first — the audit trail behind the PM's
 * override actions (who, when, why, and on which piece).
 *
 * Written by recordOverride() above. Until now nothing read this table back,
 * so an override was recorded and then invisible; this is the read half.
 *
 * Paged past Supabase's 1000-row cap — overrides accumulate forever.
 *
 * @param {object}  [opts]
 * @param {string}  [opts.overriddenBy]  Filter to one person's overrides.
 * @returns {Promise<object[]>} rows, or [] when the table can't be read (the
 *          caller renders an empty report rather than crashing a dashboard).
 */
export async function fetchStageOverrides({ overriddenBy } = {}) {
  const { data, error } = await fetchAllRows("stage_overrides", (q) => {
    let query = q.select("*").order("created_at", { ascending: false });
    if (overriddenBy) query = query.eq("overridden_by", overriddenBy);
    return query;
  });

  if (error) {
    console.error("Failed to load stage overrides:", error);
    return [];
  }
  return data || [];
}

// ============================================================
// SA-FRIENDLY STAGE LABELS
// SA Dashboard shows simplified status, not full warehouse stages
// ============================================================
export function getSAStageLabel(stageValue) {
  if (!stageValue || stageValue === "order_received") return "Order Received";
  if (stageValue === "dispatched") return "Completed & Dispatched";
  if (stageValue === "packaging_dispatch") return "Ready for Dispatch";
  if (stageValue === "qc_passed") return "QC Passed";
  if (stageValue === "qc_failed") return "QC Failed";
  if (stageValue === "qc_in_progress") return "Quality Check";
  if (stageValue === "disposed") return "Disposed";
  if (stageValue === "scrapped") return "Scrapped";
  // Everything between cloth_issued and finishing_completed = In Production
  return "In Production";
}

export function getSAStageColor(stageValue) {
  if (!stageValue || stageValue === "order_received") return "#9e9e9e";
  if (stageValue === "dispatched") return "#1b5e20";
  if (stageValue === "packaging_dispatch") return "#2e7d32";
  if (stageValue === "qc_passed") return "#4caf50";
  if (stageValue === "qc_failed") return "#d32f2f";
  if (stageValue === "qc_in_progress") return "#f44336";
  if (stageValue === "disposed") return "#424242";
  if (stageValue === "scrapped") return "#616161";
  return "#3f51b5";
}

// ============================================================
// 12. FETCH DASHBOARD STATS — Component-level stats for dashboards
// ============================================================
export async function fetchComponentStats() {
  // Paged past Supabase's 1000-row cap — active pieces can exceed 1000.
  const { data, error } = await fetchAllRows("order_components", (q) => q
    .select("current_stage, is_active, is_delayed, is_outside_wh, is_rework, qc_status, re_journey_count")
    .eq("is_active", true));

  if (error) throw error;

  const stats = {
    total: data.length,
    byStage: {},
    delayed: 0,
    outsideWh: 0,
    rework: 0,
    qcPassed: 0,
    qcFailed: 0,
  };

  data.forEach(c => {
    stats.byStage[c.current_stage] = (stats.byStage[c.current_stage] || 0) + 1;
    if (c.is_delayed) stats.delayed++;
    if (c.is_outside_wh) stats.outsideWh++;
    if (c.is_rework) stats.rework++;
    if (c.qc_status === "passed") stats.qcPassed++;
    if (c.qc_status === "failed") stats.qcFailed++;
  });

  return stats;
}