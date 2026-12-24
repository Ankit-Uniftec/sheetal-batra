import { STOCK_CHANNEL_KEYS, getOrderChannelKey, getOrderProgressStatus } from "../../utils/barcodeService";
import { isAmbawattaProductionOrder, AMBAWATTA_HEAD_DESIGNATION } from "../../utils/ambawattaProduction";
import { STOCK_HEAD_OPTIONS, getAssignedHeadDesignation } from "../../utils/stockProductionHead";

// ============================================================
// Stock orders on the CEO dashboard: garments made for our own shelves. They
// carry no client and no money, so they are never part of any sales figure.
// ============================================================

const DAY = 864e5;

export const isStockOrder = (o) => STOCK_CHANNEL_KEYS.includes(getOrderChannelKey(o)) && !o.is_alteration;

export const STOCK_STATUS_TABS = [
  { value: "all", label: "All" },
  { value: "received", label: "Not Started" },
  { value: "production", label: "In Production" },
  { value: "completed", label: "Completed" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
];

const TAB_OF = {
  "Order Received": "received", "In Production": "production", Completed: "completed", Dispatched: "completed",
  Delivered: "delivered", Cancelled: "cancelled", Revoked: "cancelled", "Exchange Return": "cancelled",
};

export const stockTabOf = (progress) => TAB_OF[progress] || "received";

export const stockQty = (o) => Number(o.total_quantity) || (o.items || []).reduce((s, it) => s + (Number(it?.quantity) || 1), 0) || 1;

/** Who makes it: the head chosen on the order, else the head its kind of stock goes to. */
export function stockHeadOf(o) {
  const key = getOrderChannelKey(o);
  const designation = getAssignedHeadDesignation(o)
    || (isAmbawattaProductionOrder(o) ? AMBAWATTA_HEAD_DESIGNATION : null)
    || { retail_stock: "Offline Production Head", b2b_stock: "B2B Production Head" }[key] || "";
  const head = STOCK_HEAD_OPTIONS.find((h) => h.designation === designation);
  return { designation, name: head?.name || designation };
}

/** "overdue", "week" (due within 7 days) or null. Finished and cancelled orders are neither. */
export function stockDue(o, progress, now = Date.now()) {
  if (!o.delivery_date || !["received", "production"].includes(stockTabOf(progress))) return null;
  const due = new Date(`${String(o.delivery_date).slice(0, 10)}T00:00:00`).getTime();
  if (Number.isNaN(due)) return null;
  const today = new Date(now).setHours(0, 0, 0, 0);
  if (due < today) return "overdue";
  return due < today + 8 * DAY ? "week" : null;
}

/** One row per stock order, with what the page filters and counts on. */
export function stockRows(orders, piecesByOrder, now) {
  return orders.filter(isStockOrder).map((order) => {
    const progress = getOrderProgressStatus(order, piecesByOrder?.[order.id]);
    return { id: order.id, order, progress, tab: stockTabOf(progress), qty: stockQty(order), head: stockHeadOf(order), due: stockDue(order, progress, now) };
  });
}
