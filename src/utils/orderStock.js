import { supabase } from "../lib/supabaseClient";
import { changeShopifyStock } from "./shopifyInventory";

// ============================================================
// Release 40 (catalogue step 5): which stock an order line moves when the
// order is placed (−) or cancelled (+).
//
// Old lines keep exactly what ReviewDetail / restoreOrderInventory did before
// ("lxrts" = the product's size row + Shopify, "product" = products.inventory).
// A new-style design line:
//   - "design-ready": a ready piece — that size of that exact combination
//     (product_variants row with the line's variation_id) and the matching
//     Shopify variant (picked by dupatta);
//   - "none": made to order — nothing exists yet, so nothing is lowered
//     (before step 5 a design line would have lowered the design's
//     products.inventory, which is the "unlimited" marker for designs).
// ============================================================

/** Shopify dupatta choice of a design line: "light" / "heavy" / "without" (null = not a design). */
export function dupattaHintOf(item) {
  if (item?.is_design !== true) return null;
  if (item.includes_dupatta === false || !item.dupatta_type) return "without";
  const t = String(item.dupatta_type).toLowerCase();
  if (/\bheavy\b/.test(t)) return "heavy";
  if (/\blight\b/.test(t)) return "light";
  return "with";
}

/**
 * @returns {{ kind: "design-ready"|"none"|"lxrts"|"product", qty: number }}
 */
export function stockActionFor(item) {
  const qty = Math.max(1, Number(item?.quantity) || 1);
  if (!item?.product_id) return { kind: "none", qty };
  if (item.is_design === true) {
    return item.fulfilment === "ready" && item.variation_id ? { kind: "design-ready", qty } : { kind: "none", qty };
  }
  return { kind: item.sync_enabled ? "lxrts" : "product", qty };
}

/**
 * Move a design line's ready piece: its size row in the app, then Shopify.
 * Never throws; failures are logged (the order is never blocked), as for LXRTS.
 *
 * @param sign  -1 when the order is placed, +1 when it is cancelled
 */
export async function moveDesignReadyStock(item, sign, { source, orderNo } = {}) {
  const qty = Math.max(1, Number(item?.quantity) || 1);
  try {
    const { data: rows, error } = await supabase
      .from("product_variants")
      .select("id, inventory")
      .eq("product_id", item.product_id)
      .eq("variation_id", item.variation_id)
      .eq("size", item.size)
      .order("inventory", { ascending: sign < 0 ? false : true })
      .limit(1);
    if (error) console.error("Design stock read failed:", error.message);
    const row = rows?.[0];
    if (row) {
      const next = Math.max(0, (Number(row.inventory) || 0) + sign * qty);
      const { error: upErr } = await supabase.from("product_variants").update({ inventory: next }).eq("id", row.id);
      if (upErr) console.error("Design stock update failed:", upErr.message);
    }
  } catch (e) {
    console.error("Design stock error:", e.message);
  }
  try {
    const sync = await changeShopifyStock(item.product_id, item.size, sign * qty, { source, orderNo, variationId: item.variation_id });
    if (!sync.ok) console.error("Shopify design stock change failed:", sync.error);
  } catch (e) {
    console.error("Shopify design stock error:", e.message);
  }
}
