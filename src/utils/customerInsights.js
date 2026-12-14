import { supabase } from "../lib/supabaseClient";
import { fetchClientTiers } from "./clientTier";

// ============================================================
// What we already know about the customer of this order, for the order form:
// past orders, usual size, store credit, tier, birthday and last address.
// Read once per customer while the order screens are open.
// ============================================================
const GONE = ["cancelled", "refunded", "revoked", "returned"];
const isGone = (o) => GONE.some((s) => String(o.status || "").toLowerCase().includes(s));
const DAY = 86400000;

/** The size ordered most (the latest one wins a tie). Kids, Custom and extras lines are left out. */
export function usualSize(orders) {
  const count = {};
  const seen = [];
  (orders || []).forEach((o) => (o.items || []).forEach((it) => {
    if (it.is_charge || it.isKids || it.category === "Kids" || !it.size || /custom/i.test(it.size)) return;
    if (!count[it.size]) { count[it.size] = 0; seen.push(it.size); }
    count[it.size] += 1;
  }));
  return seen.reduce((best, s) => (!best || count[s] > count[best] ? s : best), "");
}

/** Days until the birthday (0 = today, negative = just passed), or null when more than `span` days away. */
export function birthdayIn(dob, span = 15, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dob || ""));
  if (!m) return null;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = [-1, 0, 1].map((y) => Math.round((Date.UTC(now.getFullYear() + y, Number(m[2]) - 1, Number(m[3])) - today) / DAY));
  const near = days.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
  return Math.abs(near) <= span ? near : null;
}

/** Pure part: `orders` newest first. */
export function summariseCustomer(profile, orders, tier, now = new Date()) {
  const good = (orders || []).filter((o) => !isGone(o));
  const credit = Number(profile?.store_credit) || 0;
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const creditValid = credit > 0 && !!profile?.store_credit_expiry && new Date(profile.store_credit_expiry) >= today;
  const home = good.find((o) => o.delivery_address && o.delivery_city && o.mode_of_delivery === "Home Delivery");
  return {
    name: profile?.full_name || "",
    phone: profile?.phone || "",
    orderCount: good.length,
    last: good[0] || null,
    usualSize: usualSize(good),
    storeCredit: creditValid ? credit : 0,
    birthday: birthdayIn(profile?.dob, 15, now),
    dob: profile?.dob || null,
    tier: tier?.tierName || "",
    lastAddress: home ? {
      address: home.delivery_address, city: home.delivery_city, state: home.delivery_state || "",
      pincode: home.delivery_pincode || "", country: home.delivery_country || "India",
    } : null,
  };
}

let cache = { id: null, promise: null };
export const forgetCustomerInsights = () => { cache = { id: null, promise: null }; };

/** Never throws: null when the customer cannot be read. */
export function loadCustomerInsights(customerId) {
  if (!customerId) return Promise.resolve(null);
  if (cache.id === customerId) return cache.promise;
  const promise = (async () => {
    const [{ data: profile }, { data: orders }, tiers] = await Promise.all([
      supabase.from("profiles").select("full_name, phone, dob, store_credit, store_credit_expiry").eq("id", customerId).maybeSingle(),
      supabase.from("orders")
        .select("id, order_no, created_at, status, items, mode_of_delivery, delivery_address, delivery_city, delivery_state, delivery_pincode, delivery_country")
        .eq("user_id", customerId).order("created_at", { ascending: false }).limit(50),
      fetchClientTiers([customerId]).catch(() => ({})),
    ]);
    return profile ? summariseCustomer(profile, orders || [], tiers[customerId]) : null;
  })().catch((e) => { console.warn("Customer history not loaded:", e.message); return null; });
  cache = { id: customerId, promise };
  promise.then((r) => { if (!r && cache.promise === promise) forgetCustomerInsights(); });
  return promise;
}
