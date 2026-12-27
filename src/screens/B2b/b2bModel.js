// ============================================================
// B2B screens: the rules behind every label, number and button, in one place.
// Used by the B2B Executive dashboard, the order history, a partner's orders
// and the order page, so the same order never reads differently on two screens.
// ============================================================
import { isSaleOrder } from "../../utils/revenue";
import { isB2bStockOrderRow, isPartnerGiftingRow } from "../../utils/b2bStockOrder";
import { normStatus, orderAmount, productsOf, statusLabel } from "../SaDashboard/saModel";

/** What the lists need. One order is always read again in full when it is opened. */
export const B2B_ORDER_COLUMNS = [
  "id", "order_no", "created_at", "delivery_date", "delivered_at", "status", "warehouse_stage", "approval_status", "rejection_reason",
  "submitted_for_approval_at", "b2b_order_type", "po_number", "merchandiser_name", "vendor_id", "salesperson", "salesperson_email",
  "net_total", "grand_total_after_discount", "grand_total", "total_paid", "advance_payment", "total_quantity", "items",
  "is_b2b", "is_stock_order", "is_gifting", "is_alteration", "refund_status", "order_flag", "credit_exceeded", "gift_recipient_name",
].join(", ");

export const EDIT_HOURS = 30;

const FINISHED = ["completed", "delivered", "cancelled", "revoked"]; // nothing left to approve (same as the Merchandiser dashboard)
const NO_EDIT = ["delivered", "cancelled", "revoked", "returned", "exchange_return", "return_store_credit", "partial_return", "refund_requested"];

export const approvalOf = (o) => String(o?.approval_status || "pending").toLowerCase();
export const isFinished = (o) => FINISHED.includes(normStatus(o?.status));
export const awaitsApproval = (o) => approvalOf(o) === "pending" && !isFinished(o);
export const isRejected = (o) => approvalOf(o) === "rejected" && !isFinished(o);

export const typeOf = (o) => (isB2bStockOrderRow(o) ? "Stock" : o?.b2b_order_type || "");
export const isConsignment = (o) => o?.b2b_order_type === "Consignment";
/** Counts as a sale: not stock, a gift, rejected, cancelled or returned; consignment is counted on its own. */
export const isB2bSale = (o) => isSaleOrder(o) && !isRejected(o) && !isConsignment(o);
export const isB2bConsignment = (o) => isSaleOrder(o) && !isRejected(o) && isConsignment(o);
/** A stock order or a gift has no price to show. */
export const hasPrice = (o) => !isB2bStockOrderRow(o) && !isPartnerGiftingRow(o);
export const sumOf = (list) => list.reduce((s, o) => s + orderAmount(o), 0);

/** Where a B2B order stands: the approval first, then the same words the store dashboards use. */
export function b2bState(o) {
  if (isRejected(o)) return "Rejected";
  if (awaitsApproval(o)) return "Awaiting Approval";
  const label = normStatus(o?.status) === "revoked" ? "Cancelled" : statusLabel(o);
  return label === "Order Received" ? "Approved" : label;
}
export function b2bTone(o) {
  const l = b2bState(o);
  if (l === "Delivered") return "done";
  if (l === "Rejected" || l === "Cancelled") return "problem";
  if (l === "Awaiting Approval") return "waiting";
  if (["Exchange / Return", "Returned", "Part Returned", "Refund Requested"].includes(l)) return "vendor";
  return "progress";
}

export const hoursSinceSubmitted = (o, now = Date.now()) => {
  const at = o?.submitted_for_approval_at || o?.created_at;
  return at ? (now - new Date(at).getTime()) / 3600000 : Infinity;
};
/** Whole hours left to edit an order that waits for approval, or null. */
export function editHoursLeft(o, now = Date.now()) {
  if (!awaitsApproval(o) || isB2bStockOrderRow(o)) return null;
  const left = EDIT_HOURS - hoursSinceSubmitted(o, now);
  return left > 0 ? Math.ceil(left) : null;
}

/**
 * Can this person open the order for editing?
 * Rejected: always. Awaiting approval: within 30 hours. Approved: merchandisers.
 * Never a finished or sent order, and never an internal stock order (the form has no edit for it).
 */
export function canEditB2b(o, role, now = Date.now()) {
  if (!o || !["executive", "merchandiser"].includes(role) || isB2bStockOrderRow(o)) return false;
  if (NO_EDIT.includes(normStatus(o.status)) || o.production_status === "dispatched") return false;
  const approval = approvalOf(o);
  if (approval === "rejected") return true;
  if (approval === "pending") return hoursSinceSubmitted(o, now) <= EDIT_HOURS;
  return approval === "approved" && role === "merchandiser";
}

/** Search: order number, PO, partner, product, merchandiser, or the client where the page reads it. */
export const matchesSearch = (o, q, partner) => {
  const t = q.trim().toLowerCase();
  return !t || [o.order_no, o.legacy_order_no, o.po_number, partner?.store_brand_name, partner?.vendor_code, o.gift_recipient_name, productsOf(o), o.merchandiser_name, o.delivery_name]
    .some((v) => String(v || "").toLowerCase().includes(t));
};

/** Partners in a set of orders, biggest sales first. */
export function buildPartners(orders, partners) {
  const map = new Map();
  orders.forEach((o) => {
    if (!o.vendor_id) return;
    const p = partners[o.vendor_id] || {};
    const row = map.get(o.vendor_id) || {
      id: o.vendor_id, name: p.store_brand_name || "Partner", code: p.vendor_code || "", location: p.location || "",
      orders: 0, waiting: 0, sales: 0, consignment: 0, last: null,
    };
    row.orders += 1;
    if (awaitsApproval(o)) row.waiting += 1;
    if (isB2bSale(o)) row.sales += orderAmount(o);
    if (isB2bConsignment(o)) row.consignment += orderAmount(o);
    if (!row.last || new Date(o.created_at) > new Date(row.last)) row.last = o.created_at;
    map.set(o.vendor_id, row);
  });
  return [...map.values()].sort((a, b) => b.sales - a.sales || b.orders - a.orders);
}

/**
 * The note typed for the delivery is also saved at the end of `comments`. Taking
 * it off before an edit stops it being added again on every save.
 */
export function remarksWithoutNotes(comments, notes) {
  const n = String(notes || "").trim();
  let text = String(comments || "").trim();
  if (!n) return text;
  while (text === n || text.endsWith(`\n\n${n}`)) text = text.slice(0, text.length - n.length).trim();
  return text;
}
