// ============================================================
// B2B Merchandiser dashboard: the rules behind its numbers and buttons, apart
// from the screens so they can be tested. The cancel and analytics rules are the
// ones the classic dashboard used; "late" counts approved orders only.
// ============================================================
import { getOrderProgressStatus } from "../../utils/barcodeService";
import { isPartnerGiftingRow } from "../../utils/b2bStockOrder";
import { b2bPaymentState, canUpdateB2bPayment } from "../../utils/recordPayment";
import { revokeBlock } from "../../utils/postDispatch";
import { isRevenueOrder } from "../../utils/revenue";
import { DAY, isCancelled, normStatus, orderAmount } from "../SaDashboard/saModel";
import { approvalOf, isConsignment, isRejected, typeOf } from "../B2b/b2bModel";

/** How long after an order is placed a merchandiser not on the "any time" list may cancel it. */
export const CANCEL_HOURS = 48;

const dayStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
export const hoursSince = (ts, now = Date.now()) => (ts ? (now - new Date(ts).getTime()) / 36e5 : Infinity);

/** null when the order can be cancelled, otherwise { kind, message } saying why not. Goes by where the pieces really are. */
export function cancelBlock(o, pieces, anytime, now = Date.now()) {
  if (!o) return { kind: "none", message: "" };
  const progress = getOrderProgressStatus(o, pieces);
  if (isCancelled(o) || ["Cancelled", "Revoked"].includes(progress)) {
    const word = progress === "Revoked" || normStatus(o.status) === "revoked" ? "revoked" : "cancelled";
    return { kind: "done", message: `This order is already ${word}${o.cancellation_reason ? `: "${o.cancellation_reason}"` : "."}` };
  }
  if (["Dispatched", "Delivered"].includes(progress)) return { kind: "shipped", message: `This order is already ${progress.toLowerCase()}, so it can't be cancelled.` };
  if (!anytime && hoursSince(o.created_at, now) >= CANCEL_HOURS) {
    return { kind: "window", message: `An order can be cancelled within ${CANCEL_HOURS} hours of being placed. This one was placed ${Math.floor(hoursSince(o.created_at, now))} hours ago.` };
  }
  return null;
}

/** What can be done to stop this order now: "cancel", "revoke", "done" (already stopped) or "no". */
export function stopChoice(o, pieces, anytime, now = Date.now()) {
  const block = cancelBlock(o, pieces, anytime, now);
  if (!block) return { can: "cancel", note: anytime ? "Until it is dispatched" : `${Math.max(1, Math.ceil(CANCEL_HOURS - hoursSince(o.created_at, now)))}h left to cancel` };
  if (block.kind === "done") return { can: "done", note: block.message };
  if (!revokeBlock(o, now)) return { can: "revoke", note: "Until it is dispatched" };
  return { can: "no", note: block.message };
}

const SHIPPED = new Set(["Dispatched", "Delivered", "Completed", "Cancelled", "Revoked"]);
const DONE = new Set(["delivered", "completed", "dispatched"]);

/** Whole days past its delivery date while still in production, or 0. Approved orders only. */
export function daysLate(o, pieces, now = Date.now()) {
  if (o.is_stock_order || !o.delivery_date || approvalOf(o) !== "approved" || isCancelled(o)) return 0;
  if (DONE.has(normStatus(o.status)) || o.warehouse_stage === "dispatched" || SHIPPED.has(getOrderProgressStatus(o, pieces))) return 0;
  return Math.max(0, Math.round((dayStart(now) - dayStart(o.delivery_date)) / DAY));
}

/** When the order left: the delivered date, else the date it was dispatched. */
export const finishedAt = (o) => o.delivered_at || o.dispatched_at || (o.warehouse_stage === "dispatched" ? o.warehouse_stage_updated_at : null) || null;
const isFinishedOrder = (o) => !o.is_stock_order && !isCancelled(o) && (DONE.has(normStatus(o.status)) || o.warehouse_stage === "dispatched");

/** Finished orders in the period per partner, and how many of them were late. */
export function lateDeliveries(orders, inP) {
  const by = new Map();
  let noDate = 0;
  orders.filter(isFinishedOrder).forEach((o) => {
    const at = finishedAt(o);
    if (!at) { noDate += 1; return; }
    if (!inP(at) || !o.delivery_date) return;
    const days = Math.round((dayStart(at) - dayStart(o.delivery_date)) / DAY);
    const r = by.get(o.vendor_id) || { id: o.vendor_id, done: 0, late: 0, days: 0, list: [] };
    r.done += 1;
    if (days > 0) { r.late += 1; r.days += days; r.list.push(o); }
    by.set(o.vendor_id, r);
  });
  return { rows: [...by.values()].sort((a, b) => b.late - a.late || b.done - a.done), noDate };
}

/** Not cancelled and not turned down: what the partners really ordered. */
export const isLive = (o) => !isCancelled(o) && !isRejected(o);

/** Orders placed, by type. Stock orders are internal and gifts are free, so neither has a value. */
export function byOrderType(orders) {
  const m = new Map();
  orders.filter(isLive).forEach((o) => {
    const name = typeOf(o) || "Not Set";
    const r = m.get(name) || { name, orders: 0, value: 0, list: [] };
    r.orders += 1;
    r.value += o.is_stock_order || isPartnerGiftingRow(o) ? 0 : orderAmount(o);
    r.list.push(o);
    m.set(name, r);
  });
  return [...m.values()].sort((a, b) => b.value - a.value || b.orders - a.orders);
}

const nameOfColour = (c) => String((c && typeof c === "object" ? c.name || c.label || c.color || c.value : c) || "").replace(/\s+/g, " ").trim();
const hexOfColour = (c) => (c && typeof c === "object" ? c.hex || "" : "");

/** An order's value shared over its products by price, so the shares add up to what the partner pays. */
export function productShares(o) {
  const items = (o.items || []).filter((it) => it && !it.is_charge);
  const list = items.map((it) => (Number(it.price) || 0) * (Number(it.quantity) || 1));
  const sum = list.reduce((a, b) => a + b, 0);
  const total = orderAmount(o);
  return items.map((it, i) => ({ it, qty: Number(it.quantity) || 1, value: sum > 0 ? (list[i] / sum) * total : total / items.length }));
}

/** Pieces and value for each colour (top, bottom, dupatta, extras). A colour counts once for each product. */
export function byColour(orders) {
  const m = new Map();
  orders.forEach((o) => productShares(o).forEach(({ it, qty, value }) => {
    const seen = new Set();
    [it.top_color, it.bottom_color, it.dupatta_color, ...(it.extras || []).map((e) => e?.color)].forEach((c) => {
      const name = nameOfColour(c);
      if (!name || /^(n\/?a|none|-)$/i.test(name) || seen.has(name)) return;
      seen.add(name);
      const r = m.get(name) || { name, hex: "", pieces: 0, value: 0 };
      r.hex = r.hex || hexOfColour(c);
      r.pieces += qty;
      r.value += value;
      m.set(name, r);
    });
  }));
  return [...m.values()].sort((a, b) => b.pieces - a.pieces);
}

/** @param {object} collectionsOf  product id → its collection names */
export function byCollection(orders, collectionsOf) {
  const m = new Map();
  orders.forEach((o) => productShares(o).forEach(({ it, qty, value }) => {
    (collectionsOf[it.product_id] || ["No collection"]).forEach((name) => {
      const r = m.get(name) || { name, pieces: 0, value: 0, ids: new Map() };
      r.pieces += qty;
      r.value += value;
      r.ids.set(o.id, o);
      m.set(name, r);
    });
  }));
  return [...m.values()].map(({ ids, ...r }) => ({ ...r, orders: ids.size, list: [...ids.values()] })).sort((a, b) => b.value - a.value);
}

/** Orders that count in a partner's growth: everything sold or sent, not stock, cancelled or rejected. */
export const isBusiness = (o) => !o.is_stock_order && !isCancelled(o) && isRevenueOrder(o) && approvalOf(o) !== "rejected";

/** This period against the one before it, per partner. `growth` is null when there is nothing to compare with. */
export function partnerGrowth(orders, period) {
  const m = new Map();
  orders.forEach((o) => {
    const now = period.inP(o.created_at);
    if (!o.vendor_id || !isBusiness(o) || (!now && !period.prev.inP(o.created_at))) return;
    const r = m.get(o.vendor_id) || { id: o.vendor_id, value: 0, orders: 0, before: 0, ordersBefore: 0 };
    if (now) { r.value += orderAmount(o); r.orders += 1; } else { r.before += orderAmount(o); r.ordersBefore += 1; }
    m.set(o.vendor_id, r);
  });
  return [...m.values()].filter((r) => r.value > 0 || r.before > 0)
    .map((r) => ({ ...r, growth: r.before > 0 ? ((r.value - r.before) / r.before) * 100 : null }))
    .sort((a, b) => b.value - a.value || b.before - a.before);
}

/** What the partner owes, order by order, oldest first. Consignment is apart: it is paid when the piece sells. */
export function owedBy(orders) {
  const owing = orders.filter(canUpdateB2bPayment).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const sum = (list) => list.reduce((s, o) => s + b2bPaymentState(o).balance, 0);
  const due = owing.filter((o) => !isConsignment(o));
  const consignment = owing.filter(isConsignment);
  return { due, consignment, outstanding: sum(due), consignmentDue: sum(consignment) };
}

export function creditOf(v) {
  const limit = Number(v?.credit_limit) || 0;
  const used = Number(v?.current_credit_used) || 0;
  return { limit, used, left: limit - used, pct: limit > 0 ? Math.round((used / limit) * 100) : 0 };
}

/** Counts toward the merchandiser's monthly target: approved, and not stock or cancelled. Consignment counts, as before. */
export const countsForTarget = (o) => approvalOf(o) === "approved" && !o.is_stock_order && !isCancelled(o);

/** null when the payment can be recorded, otherwise what to correct. `picked`: order id → amount typed. */
export function paymentProblem(due, picked, paidOn, today) {
  if (!Object.keys(picked).length) return "Tick at least one order.";
  for (const o of due) {
    if (!(o.id in picked)) continue;
    const amount = Number(picked[o.id]);
    const { balance } = b2bPaymentState(o);
    if (!(amount > 0)) return `Enter an amount for ${o.order_no}.`;
    if (amount > balance + 0.5) return `${o.order_no} owes only ₹${Math.round(balance).toLocaleString("en-IN")}.`;
  }
  if (!paidOn) return "Choose the date the money was received.";
  if (paidOn > today) return "The date can't be in the future.";
  return null;
}
