import { supabase } from "../lib/supabaseClient";
import { birthdayDate } from "./birthdays";

// ============================================================
// Changing a client's name on one order, and a client's profile (r58_01). The
// database functions do the change, the rules and the record in one step, so
// they can never drift apart. The phone number can not be changed.
// ============================================================

const FAILED = "This could not be saved. Please check the internet and try again.";
const NOT_READ = "The details could not be loaded. Please check the internet and try again.";

const call = async (fn, params) => {
  const said = params.p_check ? NOT_READ : FAILED;
  try {
    const { data, error } = await supabase.rpc(fn, params);
    if (!error && data) return data;
    console.error(fn, error);
  } catch (err) { console.error(fn, err); }
  return { success: false, message: said };
};

const DELIVERED = ["delivered", "exchange_return", "return_store_credit", "returned", "partial_return", "refund_requested"];

/** Can this order's client name change? The database checks the same rules again, and who is asking. */
export const canRenameOrder = (order, afterDelivery = false) => {
  const status = String(order.status || "").toLowerCase();
  if (order.is_b2b || order.is_stock_order || ["cancelled", "revoked"].includes(status)) return false;
  return !!afterDelivery || !(order.delivered_at || DELIVERED.includes(status));
};

/** May this order's client name be changed, and what is it now? Changes nothing. */
export const checkOrderName = (orderId) => call("change_order_client_name", { p_order_id: orderId, p_name: "", p_reason: "", p_check: true });
/** Change the client's name on one order only. */
export const changeOrderName = ({ orderId, name, reason }) => call("change_order_client_name", { p_order_id: orderId, p_name: name, p_reason: reason, p_check: false });

const profileCall = (profileId, d, reason, oldOrders, check) => call("update_client_profile", {
  p_profile_id: profileId, p_name: d.name || "", p_email: d.email || "", p_gender: d.gender || "", p_dob: d.dob || null,
  p_reason: reason, p_old_orders: oldOrders, p_check: check,
});
/** The client's details now, how many old orders could follow, and whether `email` is another client's. Changes nothing. */
export const checkProfile = (profileId, email = "") => profileCall(profileId, { email }, "", false, true);
/** Save all four details as given; with oldOrders, a new name or email goes to the old orders too. */
export const updateProfile = ({ profileId, details, reason, oldOrders }) => profileCall(profileId, details, reason, !!oldOrders, false);

/** Every recorded change for a client or for one order, newest first. Throws when it cannot be read. */
export async function fetchNameChanges({ profileId, orderId }) {
  let query = supabase.from("client_name_changes").select("id, scope, old_name, new_name, changes, old_orders, orders, reason, changed_by, changed_by_name, created_at");
  query = orderId ? query.contains("orders", JSON.stringify([{ id: orderId }])) : query.eq("profile_id", profileId);
  const { data, error } = await query.order("id", { ascending: false });
  if (error) throw error;
  return data || [];
}

/**
 * { client id: profile name } for every client with a recorded change. Lists take a
 * client's name from their orders, which may now carry a different one.
 * A failed read only means the order's name shows.
 */
export async function fetchProfileNames() {
  const { data, error } = await supabase.from("client_name_changes").select("profile_id").not("profile_id", "is", null);
  if (error) return {};
  const ids = [...new Set((data || []).map((r) => r.profile_id))];
  const parts = [];
  for (let k = 0; k < ids.length; k += 100) parts.push(ids.slice(k, k + 100));
  const got = await Promise.all(parts.map((p) => supabase.from("profiles").select("id, full_name").in("id", p)));
  return Object.fromEntries(got.flatMap((g) => g.data || []).filter((p) => p.full_name).map((p) => [p.id, p.full_name]));
}

/** The orders after a saved change `r`; the old PDFs of changed ones are made again when opened. */
export const withNewDetails = (orders, r) => {
  const names = new Set(r.name_ids); const mails = new Set(r.email_ids);
  return orders.map((o) => (names.has(o.id) || mails.has(o.id) ? {
    ...o,
    ...(names.has(o.id) && { delivery_name: r.name }),
    ...(mails.has(o.id) && { delivery_email: r.email }),
    customer_url: null, warehouse_url: null, warehouse_urls: null,
  } : o));
};

/** What to say after a profile is saved. */
export const savedPopup = (r) => ({
  type: "success", title: "Profile Updated", confirmText: "Ok",
  message: `The profile of ${r.name} is saved${r.orders ? `, and ${r.orders} old ${r.orders === 1 ? "order is" : "orders are"} updated` : ""}.`,
});

/** One line on what a recorded change covered. */
export const changeScope = (r) => {
  const list = r.orders || [];
  if (r.scope === "order") return `Only order ${list[0]?.order_no || ""}`.trim();
  if (list.length) return `Profile and ${list.length} old ${list.length === 1 ? "order" : "orders"}`;
  // Gender and birthday are not on orders, so there is nothing to say about them.
  const onOrders = r.new_name || (r.changes || []).some((c) => c.field === "email");
  return onOrders ? "Profile and future orders" : "Profile";
};

/** The details a record changed, as lines to show. `orderId`: what that order had before. The year of birth is never shown. */
export const changeLines = (r, orderId) => {
  const line = (label, was, now) => ({ label, text: `${was || "Not given"} → ${now || "Not given"}` });
  const mine = orderId && (r.orders || []).find((o) => o.id === orderId);
  const mail = (r.changes || []).find((c) => c.field === "email");
  if (mine) {
    // A record that only brought old orders up to date does not repeat the new value.
    return [
      "old_name" in mine && (r.new_name ? line("Name", mine.old_name, r.new_name) : { label: "Name", text: `${mine.old_name} → the profile's name` }),
      "old_email" in mine && (mail ? line("Email", mine.old_email, mail.new) : { label: "Email", text: `${mine.old_email} → the profile's email` }),
    ].filter(Boolean);
  }
  const out = r.new_name && r.new_name !== r.old_name ? [line("Name", r.old_name, r.new_name)] : [];
  (r.changes || []).forEach((c) => {
    if (c.field === "email") out.push(line("Email", c.old, c.new));
    if (c.field === "gender") out.push(line("Gender", c.old, c.new));
    if (c.field === "dob") {
      const was = birthdayDate(c.old); const now = birthdayDate(c.new);
      out.push(was && was === now ? { label: "Birthday", text: `${now}, year of birth corrected` } : line("Birthday", was, now));
    }
  });
  return out.length ? out : [{ label: "", text: "Old orders brought up to date" }];
};
