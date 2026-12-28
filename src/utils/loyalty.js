import { supabase } from "../lib/supabaseClient";
import { storeNameOf, storeNamesIn } from "./stores";

// ============================================================
// Collectors Circle points (Release 39, part 30). All numbers are worked out
// by the database (db r39_30): points per order, wallet, adjustment requests
// and the programme settings. This file only calls it and holds labels.
// ============================================================

export const POINT_STATUS = {
  pending: { label: "Pending", tone: "wait" },
  available: { label: "Available", tone: "done" },
  expired: { label: "Expired", tone: "muted" },
  reversed: { label: "Reversed", tone: "problem" },
  not_eligible: { label: "Not eligible", tone: "muted" },
  before_start: { label: "Before points start", tone: "muted" },
};

export const REQUEST_STATUS = {
  pending_gm: { label: "Waiting for GM", tone: "wait" },
  pending_admin: { label: "Waiting for Jahnavi", tone: "progress" },
  approved: { label: "Approved · applied", tone: "done" },
  rejected: { label: "Rejected", tone: "problem" },
  returned: { label: "Sent back", tone: "vendor" },
};

// Published membership privileges (policy section 2).
export const BENEFITS = [
  { name: "Early Access to Launches", tiers: ["insider", "patron", "collector"] },
  { name: "Birthday Privilege", tiers: ["insider", "patron", "collector"] },
  { name: "Styling Assistance", tiers: ["insider", "patron", "collector"] },
  { name: "Home Appointments (selected cities)", tiers: ["patron", "collector"] },
  { name: "Closed-Door Appointments", tiers: ["collector"] },
  { name: "Private Collection Previews", tiers: ["collector"] },
  { name: "Meet the Designer", tiers: ["collector"] },
  { name: "Priority Production", tiers: ["collector"] },
  { name: "Priority Global Delivery", tiers: ["collector"] },
];
export const benefitsFor = (code) => BENEFITS.filter((b) => b.tiers.includes(code)).map((b) => b.name);

const num = (v) => (v == null || v === "" ? null : Number(v));

/** Settings as { key: { value, label, help, unit, kind } } plus parsed numbers. */
export async function loadSettings() {
  const { data, error } = await supabase.from("loyalty_settings").select("*").order("sort_order");
  if (error) return { error: error.message, rows: [], cfg: defaultCfg() };
  const cfg = defaultCfg();
  (data || []).forEach((r) => { cfg[r.key] = r.kind === "date" ? r.value : Number(r.value); });
  return { rows: data || [], cfg };
}

// Used only until the settings load (and if the SQL has not run yet).
export function defaultCfg() {
  return {
    earn_rate: 0.5, points_per_rupee: 10, redeem_cap_pct: 50, hold_days: 14,
    return_window_days: 3, gifting_return_window_days: 30, expiry_months: 12, points_start_date: "2026-11-18",
  };
}

export async function loadTiers() {
  const { data } = await supabase.from("loyalty_tiers").select("code, name, min_spend, sort_order").order("sort_order");
  return (data || []).map((t) => ({ ...t, min_spend: Number(t.min_spend) }));
}

export async function loadSettingsLog(limit = 200) {
  const { data, error } = await supabase.from("loyalty_settings_log").select("*").order("changed_at", { ascending: false }).limit(limit);
  return error ? [] : data || [];
}

export async function saveSetting(key, value, note) {
  const { error } = await supabase.rpc("set_loyalty_setting", { p_key: key, p_value: String(value), p_note: note || null });
  return error ? error.message : "";
}

export async function saveTierMin(code, min, note) {
  const { error } = await supabase.rpc("set_loyalty_tier_min", { p_code: code, p_min: Number(min), p_note: note || null });
  return error ? error.message : "";
}

export async function loadCircleList() {
  const { data, error } = await supabase.rpc("client_circle_list");
  if (error) return { error: error.message, rows: [] };
  return {
    rows: (data || []).map((r) => ({
      id: r.id, name: r.name || "—", phone: r.phone || "", store: storeNameOf(r.store) || "—", channels: storeNamesIn(r.channels),
      first: r.first, last: r.last, spend: Number(r.spend) || 0, orders: r.orders || 0,
      tier: { tierCode: r.tier_code, tierName: r.tier_name, nextTierName: r.next_tier_name, toNext: num(r.to_next), spend: Number(r.spend) || 0 },
      earned: r.earned || 0, pending: r.pending || 0, available: r.available || 0, redeemed: r.redeemed || 0,
      reversed: r.reversed || 0, adjusted: r.adjusted || 0, expired: r.expired || 0,
      lastActivity: r.last_activity, openRequests: r.open_requests || 0,
    })),
  };
}

/**
 * Order times are saved in India time without saying so, and the database hands
 * them over as UTC, which moved evening orders to the next day. Read them as the
 * rest of the app does. Delivery times are saved in UTC, so they stay.
 */
export function withOrderDates(d) {
  const local = (t) => (typeof t === "string" ? t.replace(/(\+00:00|Z)$/, "") : t);
  const orders = (d?.orders || []).map((o) => ({ ...o, channel: storeNameOf(o.channel), order_date: local(o.order_date) }));
  const last = d?.wallet?.last_activity;
  const wallet = last && (d.orders || []).some((o) => o.order_date === last) ? { ...d.wallet, last_activity: local(last) } : d?.wallet;
  return d ? { ...d, orders, wallet } : d;
}

export async function loadClientDetail(profileId) {
  const { data, error } = await supabase.rpc("client_loyalty_detail", { p_profile_id: profileId });
  return error ? { error: error.message } : { data: withOrderDates(data) };
}

export async function loadPointsHistory(from, to) {
  // At most 1,000 rows per call: read in pages, in a fixed order.
  const all = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await supabase.rpc("loyalty_points_history", { p_from: from, p_to: to })
      .order("order_id").range(start, start + 999);
    if (error) return { error: error.message, rows: [] };
    all.push(...(data || []).map((r) => ({ ...r, channel: storeNameOf(r.channel) })));
    if (!data || data.length < 1000) return { rows: all };
  }
}

export async function loadAdjustments() {
  const { data, error } = await supabase.rpc("loyalty_adjustment_list");
  return error ? { error: error.message, rows: [] } : { rows: data || [] };
}

export async function requestAdjustment(profileId, points, reason, evidence) {
  const { error } = await supabase.rpc("loyalty_request_adjustment", {
    p_profile_id: profileId, p_points: Math.trunc(Number(points)), p_reason: reason, p_evidence: evidence || null,
  });
  return error ? error.message : "";
}

export async function reviewAdjustment(id, action, note) {
  const { error } = await supabase.rpc("loyalty_review_adjustment", { p_id: id, p_action: action, p_note: note || null });
  return error ? error.message : "";
}

export async function resubmitAdjustment(id, points, reason, evidence) {
  const { error } = await supabase.rpc("loyalty_resubmit_adjustment", {
    p_id: id, p_points: Math.trunc(Number(points)), p_reason: reason, p_evidence: evidence || null,
  });
  return error ? error.message : "";
}

/** The signed-in staff member: { email, role, name, store }. */
export async function loadMe() {
  const { data: { session } } = await supabase.auth.getSession();
  const email = session?.user?.email || "";
  if (!email) return { email: "", role: "" };
  const { data } = await supabase.from("salesperson").select("saleperson, role, store_name, email").ilike("email", email).maybeSingle();
  return { email: email.toLowerCase(), role: data?.role || "", name: data?.saleperson || "", store: data?.store_name || "" };
}

// ---------- formatting ----------
export const pts = (v) => `${Math.round(Number(v) || 0).toLocaleString("en-IN")}`;
export const ptsValue = (points, cfg) => (Number(points) || 0) / ((cfg && cfg.points_per_rupee) || 10);
export const dmy = (d) => {
  if (!d) return "—";
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return "—";
  const p = (n) => String(n).padStart(2, "0");
  return `${p(x.getDate())} - ${p(x.getMonth() + 1)} - ${x.getFullYear()}`;
};
