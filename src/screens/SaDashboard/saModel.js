// ============================================================
// SA dashboard — the rules behind every number, in one place (Release 39).
// Copied from the old AssociateDashboard so both agree to the rupee:
//   revenue      isRevenueOrder + net_total ?? grand_total_after_discount ?? grand_total
//   displayable  alterations only when made In-Store; sa_services count own orders
//   balance      total − (total_paid ?? advance_payment), via canUpdatePayment
//   edit window  ≤ 36 h after the order and still "order received"
// ============================================================
import { isRevenueOrder } from "../../utils/revenue";
import { getOrderStatusLabel } from "../../utils/barcodeService";

export const DAY = 86400000;
export const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
export const plural = (n, w, many) => `${Number(n || 0).toLocaleString("en-IN")} ${Number(n) === 1 ? w : many || `${w}s`}`;

/** DD - MM - YYYY (the dashboards' date style). */
export function fmtDate(v) {
  if (!v) return "";
  const s = String(v);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : new Date(s);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getDate()).padStart(2, "0")} - ${String(d.getMonth() + 1).padStart(2, "0")} - ${d.getFullYear()}`;
}

export const orderAmount = (o) => Number(o?.net_total ?? o?.grand_total_after_discount ?? o?.grand_total ?? 0) || 0;
export const paidOf = (o) => Number(o?.total_paid ?? o?.advance_payment ?? 0) || 0;
export const balanceOf = (o) => Math.max(0, Math.round(orderAmount(o) - paidOf(o)));
export const isRevenue = (o) => !!o?.created_at && isRevenueOrder(o);

export const normStatus = (s) => {
  const v = String(s || "").toLowerCase().trim();
  return !v || v === "pending" ? "order_received" : v;
};
const CLOSED = new Set(["delivered", "completed", "cancelled", "exchange_return", "revoked", "returned", "return_store_credit"]);
export const isClosed = (o) => CLOSED.has(normStatus(o.status)) || !!o.delivered_at;
export const isCancelled = (o) => ["cancelled", "revoked"].includes(normStatus(o.status));

/** What an SA calls the order's state. */
export function statusLabel(o) {
  const s = normStatus(o.status);
  if (s === "cancelled") return "Cancelled";
  if (s === "revoked") return "Revoked"; // also when it had been delivered before
  if (s === "exchange_return") return "Exchange / Return";
  if (s === "return_store_credit" || s === "returned") return "Returned";
  if (s === "partial_return") return "Part Returned";
  if (s === "refund_requested") return "Refund Requested";
  if (s === "delivered" || o.delivered_at) return "Delivered";
  if (o.warehouse_stage === "dispatched") return "Dispatched";
  if (s === "completed") return "Ready";
  if (s === "order_received") return "Order Received";
  return getOrderStatusLabel(s);
}
/** Badge look for a state (brand state colours). */
export function statusTone(o) {
  const l = statusLabel(o);
  if (l === "Delivered") return "done";
  if (l === "Cancelled" || l === "Revoked") return "problem";
  if (["Exchange / Return", "Returned", "Part Returned", "Refund Requested"].includes(l)) return "vendor";
  if (l === "Ready" || l === "Dispatched") return "progress";
  return "waiting";
}

/** Whole days from today to the client's delivery date (negative = past it). */
export function daysToDelivery(o, today = startOfDay()) {
  if (!o?.delivery_date) return null;
  const d = new Date(`${String(o.delivery_date).slice(0, 10)}T00:00:00`);
  return Math.round((d - today) / DAY);
}
export const isOverdue = (o) => !isClosed(o) && (daysToDelivery(o) ?? 1) < 0;

/** Hours left to edit (≤ 36 h after placing, still "order received"), or null. */
export function editHoursLeft(o) {
  if (!["order_received"].includes(normStatus(o.status))) return null;
  const left = 36 - (Date.now() - new Date(o.created_at).getTime()) / 3600000;
  return left > 0 ? Math.floor(left) : null;
}

export const isOwn = (o, email) => String(o.salesperson_email || "").toLowerCase() === String(email || "").toLowerCase();

/** Orders an SA's numbers count: alterations only when made in the store; sa_services count their own. */
export function displayable(orders, { email, services }) {
  return orders.filter((o) => {
    if (services && !isOwn(o, email)) return false;
    if (o.is_alteration && o.alteration_location !== "In-Store") return false;
    return true;
  });
}

export const productsOf = (o) => (o.items || []).filter((i) => !i.is_charge).map((i) => i.product_name).filter(Boolean).join(", ");
export const firstItem = (o) => (o.items || []).find((i) => !i.is_charge) || (o.items || [])[0] || {};
export const colourName = (c) => (c && typeof c === "object" ? c.name || c.hex || "" : c || "");
export const colourHex = (c) => (c && typeof c === "object" ? c.hex || "" : "");

/** "in 3 days" / "today" / "2 days late" under a delivery date. */
export function dueNote(o) {
  if (isClosed(o)) return "";
  const d = daysToDelivery(o);
  if (d == null) return "";
  if (d === 0) return "Due today";
  if (d === 1) return "Due tomorrow";
  if (d > 1) return `In ${d} days`;
  return `${plural(-d, "day")} late`;
}

/** The client book: one row per client (user_id), from orders and draft profiles. */
export function buildClients(orders, draftProfiles = []) {
  const map = new Map();
  orders.forEach((o) => {
    if (!o.user_id || o.is_stock_order) return;
    const c = map.get(o.user_id) || { user_id: o.user_id, name: "", phone: "", email: "", orders: [], spend: 0, balance: 0, last: null };
    c.name = c.name || o.delivery_name || "";
    c.phone = c.phone || o.delivery_phone || "";
    c.email = c.email || o.delivery_email || "";
    c.orders.push(o);
    if (isRevenue(o)) c.spend += orderAmount(o);
    if (!isCancelled(o)) c.balance += balanceOf(o);
    if (!c.last || new Date(o.created_at) > new Date(c.last)) c.last = o.created_at;
    map.set(o.user_id, c);
  });
  draftProfiles.forEach((p) => {
    if (!p?.id || map.has(p.id)) return;
    map.set(p.id, { user_id: p.id, name: p.full_name || "", phone: p.phone || "", email: p.email || "", orders: [], spend: 0, balance: 0, last: null, draftOnly: true });
  });
  return [...map.values()];
}
