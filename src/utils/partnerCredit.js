// ============================================================
// A B2B partner's credit used (vendors.current_credit_used).
//
// Every APPROVED Buyout order counts, at what the partner pays, whoever placed
// or approved it (user's decision, 2026-12-14). What the partner has paid for
// the order is taken off (recordPayment), so is what they returned
// (postDispatch), and a cancelled order counts no more (cancelOrder). All of
// them save through updatePartnerCredit below.
// ============================================================
import { supabase } from "../lib/supabaseClient";
import { fetchAllRows } from "./fetchAllRows";

/** The columns a saved order needs here. */
export const CREDIT_COLUMNS = "id, vendor_id, b2b_order_type, approval_status, net_total, grand_total_after_discount, grand_total, total_paid, advance_payment";

const payable = (o) => Number(o?.net_total ?? o?.grand_total_after_discount ?? o?.grand_total ?? 0) || 0;
/** What was received for this order so far. */
export const paidOn = (o) => Number(o?.total_paid ?? o?.advance_payment) || 0;

/** What this order adds to its partner's credit used. */
export const creditCounted = (o) =>
  (o?.vendor_id && o.b2b_order_type === "Buyout" && o.approval_status === "approved" ? Math.max(0, payable(o) - paidOn(o) - (Number(o.returned_amount) || 0)) : 0);

/** How each partner's credit moves when an order goes from `before` (null if new) to `after`. */
export function creditChanges(before, after) {
  const by = {};
  const add = (o, sign) => { const v = creditCounted(o); if (v) by[o.vendor_id] = (by[o.vendor_id] || 0) + sign * v; };
  add(before, -1);
  add(after, 1);
  return Object.entries(by).filter(([, delta]) => delta !== 0).map(([vendorId, delta]) => ({ vendorId, delta }));
}

/** Value of the returned pieces by order id, from the Post Dispatch Actions. */
export const returnedByOrder = (actions) => (actions || []).reduce((m, a) => {
  if (a.action_type === "return" && Number(a.returned_amount) > 0) m[a.order_id] = (m[a.order_id] || 0) + Number(a.returned_amount);
  return m;
}, {});

/** The same read from the database, for every order or only one. Never throws: without it the orders still show, at their full balance. */
export async function fetchReturned(orderId) {
  const { data, error } = await fetchAllRows("b2b_post_dispatch_actions", (q) => {
    const rows = q.select("id, order_id, action_type, returned_amount").eq("action_type", "return").gt("returned_amount", 0);
    return (orderId ? rows.eq("order_id", orderId) : rows).order("id");
  });
  if (error) console.warn("Returned amounts not loaded:", error.message);
  return returnedByOrder(error ? [] : data);
}

/** The orders with `returned_amount` on those that have one; the balance screens take it off what is owed. */
export const addReturned = (orders, byOrder) => orders.map((o) => (byOrder[o.id] ? { ...o, returned_amount: byOrder[o.id] } : o));

/** The order with the value returned from it, so a later payment or edit never counts that again. */
async function withReturned(o) {
  if (!o?.id || !creditCounted(o) || o.returned_amount != null) return o;
  const { data, error } = await supabase.from("b2b_post_dispatch_actions").select("returned_amount").eq("order_id", o.id).eq("action_type", "return");
  if (error?.code === "42703") return o; // before r47_01 runs no return has a value
  if (error) throw error;
  return { ...o, returned_amount: (data || []).reduce((s, r) => s + (Number(r.returned_amount) || 0), 0) };
}

/**
 * Save the change. Never throws: the order is already saved by now.
 * @returns {Promise<string>} "" or what went wrong, for the person to read
 */
export async function updatePartnerCredit(before, after) {
  let changes;
  try {
    changes = creditChanges(await withReturned(before), await withReturned(after));
  } catch (err) {
    return `The partner's credit used could not be updated: ${err.message}`;
  }
  for (const { vendorId, delta } of changes) {
    const { data, error } = await supabase.from("vendors").select("current_credit_used").eq("id", vendorId).single();
    const { error: saveError } = error ? { error } : await supabase.from("vendors")
      .update({ current_credit_used: Math.max(0, (Number(data?.current_credit_used) || 0) + delta) }).eq("id", vendorId);
    if (saveError) return `The partner's credit used could not be updated: ${saveError.message}`;
  }
  return "";
}
