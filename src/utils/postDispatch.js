import { supabase } from "../lib/supabaseClient";
import { REVOKE_DAYS_AFTER_DELIVERY, revokeDay, revokeLastDay, revokeWindowOver } from "./revokeWindow";
import { lineTotalOf } from "./orderLine";
import { CREDIT_COLUMNS, creditCounted, updatePartnerCredit } from "./partnerCredit";

// ============================================================
// B2B Revoke and Post Dispatch Action (point #1, Release 29).
//
// A Post Dispatch Action is a RECORD: what the partner reported after dispatch,
// with text and files. It changes nothing on the order, its pieces or stock.
// A Return also says which pieces came back: their value comes off the
// partner's credit used (user's decision, 2026-12-14; db r47_01).
// Rows are never edited or deleted (db r29_01).
// ============================================================

export const POST_DISPATCH_TYPES = [
  { value: "exchange", label: "Exchange" },
  { value: "return", label: "Return" },
  { value: "alteration", label: "Alteration" },
];
export const postDispatchLabel = (value) => POST_DISPATCH_TYPES.find((t) => t.value === value)?.label || value || "";

export const POST_DISPATCH_BUCKET = "post-dispatch-files";
export const POST_DISPATCH_MAX_FILES = 5;
export const POST_DISPATCH_MAX_BYTES = 5 * 1024 * 1024;
export const POST_DISPATCH_ACCEPT = ".jpg,.jpeg,.pdf,image/jpeg,application/pdf";

const REVOKE_AFTER_HOURS = 24;
const TERMINAL = ["cancelled", "revoked"];
const statusOf = (o) => String(o?.status || "").toLowerCase();
const hoursSince = (ts, now) => (ts ? (now - new Date(ts).getTime()) / 36e5 : Infinity);

/**
 * Has this order left? Same rule as the B2B Production dashboard's Dispatched
 * group: completed orders count, because that is how most older orders closed.
 * dispatched_at is never filled on B2B orders.
 */
export const isB2bDispatched = (o) =>
  ["completed", "delivered", "dispatched"].includes(statusOf(o)) || o?.warehouse_stage === "dispatched";

/** Does the Post Dispatch Action button show? Internal stock has no partner. */
export const canPostDispatch = (o) =>
  !!o && !o.is_stock_order && !TERMINAL.includes(statusOf(o)) && isB2bDispatched(o);

/** null when the order can be revoked, otherwise why not. */
export function revokeBlock(o, now = Date.now()) {
  if (!o) return { kind: "none", message: "" };
  if (TERMINAL.includes(statusOf(o))) return { kind: "done", message: `This order is already ${statusOf(o)}.` };
  if (o.is_stock_order) return { kind: "stock", message: "Internal stock orders can't be revoked." };
  if (isB2bDispatched(o)) return { kind: "shipped", message: "This order has been dispatched. Use Post Dispatch Action instead." };
  if (hoursSince(o.created_at, now) <= REVOKE_AFTER_HOURS) {
    return { kind: "early", message: `An order can be revoked ${REVOKE_AFTER_HOURS} hours after it was placed. Until then, cancel it.` };
  }
  if (revokeWindowOver(o, now)) {
    return { kind: "late", message: `An order can be revoked until ${REVOKE_DAYS_AFTER_DELIVERY} days after its delivery date. For this order that was ${revokeDay(revokeLastDay(o))}.` };
  }
  return null;
}

/** null when the form can be saved, otherwise the message to show. */
export function validatePostDispatch({ actionType, note, files, returned }) {
  if (!POST_DISPATCH_TYPES.some((t) => t.value === actionType)) return "Choose Exchange, Return or Alteration.";
  if (!String(note || "").trim()) return "Please describe the QC failure.";
  if (actionType === "return" && !(returned || []).some((r) => r.quantity > 0)) return "Choose how many pieces came back.";
  const list = files || [];
  if (list.length > POST_DISPATCH_MAX_FILES) return `Up to ${POST_DISPATCH_MAX_FILES} files.`;
  const bad = list.find((f) => !["image/jpeg", "application/pdf"].includes(f.type));
  if (bad) return `${bad.name} is not a JPEG or PDF.`;
  const big = list.find((f) => f.size > POST_DISPATCH_MAX_BYTES);
  if (big) return `${big.name} is larger than 5 MB.`;
  return null;
}

const orderValue = (o) => Number(o?.net_total ?? o?.grand_total_after_discount ?? o?.grand_total) || 0;
const qtyOf = (it) => Math.max(1, Number(it?.quantity) || 1);

/**
 * The order's products with how many pieces can still come back.
 * @param {object}   order
 * @param {object[]} actions  what is recorded on this order so far
 */
export function returnableLines(order, actions) {
  const back = {};
  (actions || []).filter((a) => a.action_type === "return").forEach((a) =>
    (a.returned_items || []).forEach((r) => { back[r.index] = (back[r.index] || 0) + (Number(r.quantity) || 0); }));
  return (order?.items || [])
    .map((it, index) => ({ it, index }))
    .filter(({ it }) => !it?.is_charge)
    .map(({ it, index }) => ({
      index, name: it?.product_name || `Product ${index + 1}`, size: it?.size || "", ordered: qtyOf(it), left: Math.max(0, qtyOf(it) - (back[index] || 0)),
    }));
}

export const returnedSoFar = (actions) => (actions || []).reduce((s, a) => s + (a.action_type === "return" ? Number(a.returned_amount) || 0 : 0), 0);

/**
 * What the returned pieces cost the partner: their share of what the order
 * costs after the markdown and the collector code. The last pieces to come back
 * take the rest, so the returns of an order add up to its value exactly.
 */
export function returnValue(order, returned, actions = []) {
  const total = orderValue(order);
  const all = (order?.items || []).reduce((s, it) => s + lineTotalOf(it), 0);
  const rest = Math.max(0, total - returnedSoFar(actions));
  if (!(total > 0) || !(all > 0)) return 0;
  const picked = Object.fromEntries((returned || []).map((r) => [r.index, Number(r.quantity) || 0]));
  if (returnableLines(order, actions).every((l) => (picked[l.index] || 0) >= l.left)) return rest;
  const share = order.items.reduce((s, it, i) => s + (lineTotalOf(it) / qtyOf(it)) * (picked[i] || 0), 0);
  return Math.min(rest, Math.round((share / all) * total));
}

/** How far the partner's credit used goes down for this return. What is already paid no longer counts in it. */
export const creditDropOf = (order, amount, actions = []) => {
  const before = returnedSoFar(actions);
  return creditCounted({ ...order, returned_amount: before }) - creditCounted({ ...order, returned_amount: before + amount });
};

/**
 * Totals for the analytics. The same order can have several actions, so value
 * counts each order once per group it appears in.
 * @param {object[]} actions
 * @param {object}   ordersById
 * @param {object}   vendorMap  vendor id → vendors row
 */
export function summarisePostDispatch(actions, ordersById, vendorMap) {
  const rows = (actions || []).map((a) => {
    const o = ordersById?.[a.order_id];
    return {
      ...a,
      value: orderValue(o),
      partner: vendorMap?.[o?.vendor_id]?.store_brand_name || "—",
      merchandiser: String(o?.merchandiser_name || "").trim() || "—",
      po: o?.po_number || "",
    };
  });
  const groupBy = (keyOf) => {
    const map = new Map();
    rows.forEach((r) => {
      const key = keyOf(r);
      const g = map.get(key) || { key, count: 0, value: 0, orders: new Set() };
      g.count += 1;
      if (!g.orders.has(r.order_id)) { g.orders.add(r.order_id); g.value += r.value; }
      map.set(key, g);
    });
    return [...map.values()].map(({ orders, ...g }) => g).sort((a, b) => b.count - a.count);
  };
  const orderIds = new Set(rows.map((r) => r.order_id));
  return {
    rows,
    count: rows.length,
    orders: orderIds.size,
    value: [...orderIds].reduce((s, id) => s + orderValue(ordersById?.[id]), 0),
    byType: POST_DISPATCH_TYPES.map((t) => {
      const mine = groupBy((r) => r.action_type).find((g) => g.key === t.value);
      return { key: t.label, count: mine?.count || 0, value: mine?.value || 0 };
    }),
    byPartner: groupBy((r) => r.partner),
    byMerchandiser: groupBy((r) => r.merchandiser),
  };
}

/** Every action, newest first. Throws if the table is not there yet. */
export async function fetchPostDispatchActions() {
  const { data, error } = await supabase.from("b2b_post_dispatch_actions")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export const groupActionsByOrder = (actions) =>
  (actions || []).reduce((m, a) => {
    (m[a.order_id] = m[a.order_id] || []).push(a);
    return m;
  }, {});

/** The order and its returns as they are now, and what this return adds to them. */
async function planReturn(orderId, returned) {
  const [now, sofar] = await Promise.all([
    supabase.from("orders").select(`items, ${CREDIT_COLUMNS}`).eq("id", orderId).single(),
    supabase.from("b2b_post_dispatch_actions").select("action_type, returned_items, returned_amount").eq("order_id", orderId),
  ]);
  if (sofar.error?.code === "42703") throw new Error("returns need a database update first (SQL file r47_01). Please tell the admin.");
  if (now.error || sofar.error) throw now.error || sofar.error;
  const picked = returned.filter((r) => r.quantity > 0).map(({ index, name, size, quantity }) => ({ index, name, size, quantity }));
  const lines = returnableLines(now.data, sofar.data);
  if (picked.some((r) => r.quantity > (lines.find((l) => l.index === r.index)?.left ?? 0))) {
    throw new Error("some of these pieces are already recorded as returned. Close this window and refresh the page.");
  }
  return { order: now.data, actions: sofar.data, items: picked, amount: returnValue(now.data, picked, sofar.data) };
}

/**
 * Files first, then the row. If the row fails nothing points at the files.
 * @returns the saved row; for a return also `creditDrop` and `creditWarning`
 */
export async function savePostDispatchAction({ order, actionType, note, files, by, returned }) {
  const problem = validatePostDispatch({ actionType, note, files, returned });
  if (problem) throw new Error(problem);
  const back = actionType === "return" ? await planReturn(order.id, returned) : null;
  const stored = [];
  for (const file of files || []) {
    const ext = file.type === "application/pdf" ? "pdf" : "jpg";
    const path = `${order.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await supabase.storage.from(POST_DISPATCH_BUCKET).upload(path, file, { contentType: file.type });
    if (error) throw error;
    stored.push({ path, name: file.name, type: file.type, size: file.size });
  }
  const { data, error } = await supabase.from("b2b_post_dispatch_actions").insert({
    order_id: order.id,
    order_no: order.order_no,
    action_type: actionType,
    note: note.trim(),
    files: stored,
    created_by: by,
    ...(back ? { returned_items: back.items, returned_amount: back.amount } : {}),
  }).select("*").single();
  if (error) throw error;
  if (!back) return data;
  const before = returnedSoFar(back.actions);
  const creditWarning = await updatePartnerCredit({ ...back.order, returned_amount: before }, { ...back.order, returned_amount: before + back.amount });
  return { ...data, creditDrop: creditWarning ? 0 : creditDropOf(back.order, back.amount, back.actions), creditWarning };
}

/** A link that opens the file for 10 minutes. */
export async function postDispatchFileUrl(path) {
  const { data, error } = await supabase.storage.from(POST_DISPATCH_BUCKET).createSignedUrl(path, 600);
  if (error) throw error;
  return data.signedUrl;
}
