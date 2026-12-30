import { getOrderChannelLabel } from "../../utils/barcodeService";
import { reasonKey, stageBucket } from "../../utils/cancellationAnalytics";
import { grossOf } from "./ceoInsights";
import { isStockOrder, stockQty } from "./ceoStock";

// ============================================================
// Revoked orders: taken back by the brand after the first 24 hours, before
// they were sent. Kept apart from cancellations. An order counts in the period
// it was REVOKED in, whenever it was placed. Orders for our own stock are no
// sale, so they are counted separately. No screen code here.
// ============================================================

/** revoked_at can remain on an order that was put back; the status decides. */
export const isRevoked = (o) => String(o?.status || "").toLowerCase() === "revoked";
export const revokedAtOf = (o) => o.revoked_at || o.cancelled_at || o.updated_at || o.created_at;
const DAY = 864e5;

export const revokedIn = (orders, inPeriod) => (orders || []).filter((o) => isRevoked(o) && !o.is_alteration && inPeriod(revokedAtOf(o)))
  .sort((a, b) => String(revokedAtOf(b)).localeCompare(String(revokedAtOf(a))));

/**
 * One row per order, in the shape summariseCancellations reads.
 * `trail` = { stages: { orderId: [stage] }, who: { orderId: name } }.
 */
export function revokeRows(orders, trail = {}, { personOf = (o) => o.salesperson, clientOf = (o) => o.delivery_name } = {}) {
  return (orders || []).map((o) => {
    const stages = trail.stages?.[o.id] || (o.warehouse_stage ? [o.warehouse_stage] : []);
    const at = revokedAtOf(o);
    return {
      id: o.id, order: o, orderNo: o.order_no || "", channel: getOrderChannelLabel(o) || "Other", stock: isStockOrder(o),
      customer: clientOf(o) || "", salesperson: personOf(o) || "", cancelledAt: at, orderedAt: o.created_at,
      days: Math.max(0, Math.floor((new Date(at) - new Date(o.created_at)) / DAY)),
      value: grossOf(o), pieces: stockQty(o), reason: o.cancellation_reason || "", reasonKey: reasonKey(o.cancellation_reason),
      stage: stageBucket(stages), cancelledBy: trail.who?.[o.id] || "",
      products: (o.items || []).filter((it) => it && !it.is_charge).map((it) => it.product_name).filter(Boolean),
    };
  });
}

/** Revoked client orders by store or by person. */
export function revokeBoard(orders, keyOf) {
  const map = {};
  (orders || []).filter((o) => !isStockOrder(o) && !o.is_b2b).forEach((o) => {
    const name = keyOf(o);
    if (!name) return;
    const g = map[name] || (map[name] = { name, value: 0, orders: [] });
    g.value += grossOf(o);
    g.orders.push(o);
  });
  return Object.values(map).map((g) => ({ ...g, count: g.orders.length })).sort((a, b) => b.count - a.count || b.value - a.value);
}
