// ============================================================
// A B2B partner's credit used (vendors.current_credit_used).
//
// Every APPROVED Buyout order counts, at what the partner pays, whoever placed
// or approved it (user's decision, 2026-12-14). Payments and cancellations take
// it off again (VendorPaymentModal, cancelOrder).
// ============================================================
import { supabase } from "../lib/supabaseClient";

/** The columns a saved order needs here. */
export const CREDIT_COLUMNS = "vendor_id, b2b_order_type, approval_status, net_total, grand_total_after_discount, grand_total";

const payable = (o) => Number(o?.net_total ?? o?.grand_total_after_discount ?? o?.grand_total ?? 0) || 0;

/** What this order adds to its partner's credit used. */
export const creditCounted = (o) =>
  (o?.vendor_id && o.b2b_order_type === "Buyout" && o.approval_status === "approved" ? payable(o) : 0);

/** How each partner's credit moves when an order goes from `before` (null if new) to `after`. */
export function creditChanges(before, after) {
  const by = {};
  const add = (o, sign) => { const v = creditCounted(o); if (v) by[o.vendor_id] = (by[o.vendor_id] || 0) + sign * v; };
  add(before, -1);
  add(after, 1);
  return Object.entries(by).filter(([, delta]) => delta !== 0).map(([vendorId, delta]) => ({ vendorId, delta }));
}

/**
 * Save the change. Never throws: the order is already saved by now.
 * @returns {Promise<string>} "" or what went wrong, for the person to read
 */
export async function updatePartnerCredit(before, after) {
  for (const { vendorId, delta } of creditChanges(before, after)) {
    const { data, error } = await supabase.from("vendors").select("current_credit_used").eq("id", vendorId).single();
    const { error: saveError } = error ? { error } : await supabase.from("vendors")
      .update({ current_credit_used: Math.max(0, (Number(data?.current_credit_used) || 0) + delta) }).eq("id", vendorId);
    if (saveError) return `The partner's credit used could not be updated: ${saveError.message}`;
  }
  return "";
}
