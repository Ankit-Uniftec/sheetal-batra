import React, { useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { staffEmail } from "../../lib/tabLogin";
import { lineTotalOf } from "../../utils/orderLine";
import { returnForStoreCredit } from "../../utils/storeCredit";
import ExchangeModal from "../../components/ExchangeModal";
import { exchangeEligibility } from "../../utils/exchange";
import formatIndianNumber from "../../utils/formatIndianNumber";
import { downloadCustomerPdf, downloadWarehousePdf } from "../../utils/pdfLazy";
import { NOTIFICATION_TYPES, sendNotification } from "../../utils/notificationService";
import { sendWhatsApp, WA_TEMPLATES } from "../../utils/whatsappService";
import { cancelOrder } from "../../utils/cancelOrder";
import EditOrderModal from "../../components/EditOrderModal";
import UpdatePaymentModal from "../../components/UpdatePaymentModal";
import { canUpdatePayment, recordPayment, paymentRecordedPopup } from "../../utils/recordPayment";
import DeliveryPaymentModal from "../../components/DeliveryPaymentModal";
import { canMarkDelivered, isDirectDelivery, markOrderDelivered, confirmDelivery } from "../../utils/deliverOrder";
import Reasons from "./Reasons";
import NameWindow from "../ClientName/NameWindow";
import { canRenameOrder, withNewDetails } from "../../utils/clientName";
import { REVOKE_DAYS_AFTER_DELIVERY, revokeDay, revokeLastDay, revokeWindowOver } from "../../utils/revokeWindow";
import "./windows.css";

// ============================================================
// Everything that can be done to a placed order, in one place: the client page
// (OrderHistory) and the order page (OrderDetailPage) use it, so both follow
// the same rules. Moved out of OrderHistory without changing a rule, an amount
// or a notification.
// ============================================================

// Time calculation helpers
const getHoursSinceOrder = (createdAt) => {
  const orderDate = new Date(createdAt);
  const now = new Date();
  return (now - orderDate) / (1000 * 60 * 60);
};

/** Hours left to edit an order (36 from placing, before production starts); 0 when it can't be edited. */
export const editHoursLeft = (order) => {
  const left = 36 - getHoursSinceOrder(order.created_at);
  return left >= 0 && ["pending", "order_received"].includes(order.status?.toLowerCase()) ? Math.max(1, Math.floor(left)) : 0;
};
/** The person's own client order, still open for editing. The GM edits only what they placed. */
export const canEditOwn = (order, email) => !!email && !order.is_b2b && !order.is_stock_order
  && String(order.salesperson_email || "").trim().toLowerCase() === String(email).trim().toLowerCase() && editHoursLeft(order) > 0;

const getHoursSinceDelivery = (deliveredAt) => {
  if (!deliveredAt) return Infinity;
  const deliveryDate = new Date(deliveredAt);
  const now = new Date();
  return (now - deliveryDate) / (1000 * 60 * 60);
};

// Get days since purchase for gifting orders (30-day return window)
const getDaysSincePurchase = (createdAt) => {
  if (!createdAt) return Infinity;
  const orderDate = new Date(createdAt);
  const now = new Date();
  return (now - orderDate) / (1000 * 60 * 60 * 24);
};

// Check if order is non-returnable/non-exchangeable
// Refund is still applicable for brand-fault cases
const checkNonReturnable = (order) => {
  const item = order.items?.[0] || {};
  const reasons = [];

  // 1. Custom orders (order_type is "Custom")
  const isCustomOrder = order.payment_order_type === "Custom";
  if (isCustomOrder) reasons.push("Custom order");

  // 2. International orders
  const isInternational = order.delivery_country &&
    order.delivery_country.toLowerCase() !== "india";
  if (isInternational) reasons.push("International order");

  // 3. Orders paid with store credits (skip for gifting orders — they have separate rules)
  const paidWithStoreCredit = Number(order.store_credit_used) > 0;
  if (paidWithStoreCredit && !order.is_gifting) reasons.push("Store credit order");

  // 4. Gift certificate orders (different from gifting orders)
  const isGiftCertificate = order.is_gift_certificate || item.is_gift_certificate;
  if (isGiftCertificate && !order.is_gifting) reasons.push("Gift certificate");

  // 5. Orders with extras (customized items)
  const hasExtras = item.extras && item.extras.length > 0;
  if (hasExtras) reasons.push("Customized with extras");

  return {
    isNonReturnable: reasons.length > 0,
    reasons
  };
};

// Reason Options
const CANCEL_REASONS = [
  { value: "new_order_placed", label: "New order placed" },
  { value: "change_in_requirement", label: "Change in requirement" },
  { value: "delivery_timeline_not_suitable", label: "Delivery timeline not suitable" },
  { value: "other", label: "Other" },
];

// Asked only where the caller wants it (the CEO dashboard); an SA's revoke keeps the fixed reason.
const REVOKE_REASONS = [
  { value: "Cannot make it in time", label: "Cannot make it in time" },
  { value: "Fabric or work not available", label: "Fabric or work not available" },
  { value: "other", label: "Other" },
];
const FIXED_REVOKE_REASON = "Brand-Initiated (Pre-Delivery) - Unable to fulfil order";

const RETURN_REASONS = [
  { value: "fit_not_meet_expectations", label: "Fit did not meet expectations" },
  { value: "style_preference_changed", label: "Style preference changed" },
  { value: "fabric_or_finish_concern", label: "Fabric or finish concern" },
  { value: "delivery_timeline_concern", label: "Delivery timeline concern" },
  { value: "change_in_requirement", label: "Change in requirement" },
  { value: "other", label: "Other" },
];

const REFUND_REASONS = [
  { value: "product_was_faulty", label: "Product was faulty" },
  { value: "incorrect_product_delivered", label: "Incorrect product delivered" },
  { value: "delivery_delayed", label: "Delivery delayed" },
  { value: "other", label: "Other" },
];

const BEFORE_DISPATCH = new Set(["pending", "order_received", "in_production"]);
const REVOCABLE = new Set([...BEFORE_DISPATCH, "completed", "dispatched", "delivered"]);
const TITLES = { cancel: "Cancel this order?", revoke: "Revoke this order?", return: "Return for store credit", refund: "Ask for a refund" };
const CONFIRM = { cancel: "Cancel the order", revoke: "Revoke the order", return: "Give store credit", refund: "Send the request" };

/**
 * @param {object} p
 * @param {(fn: (orders: object[]) => object[]) => void} p.setOrders updates the caller's orders
 * @param {Function} [p.setProfile] the client's profile (its store credit changes on a return)
 * @param {string} [p.clientPhone]
 * @param {boolean} p.staff opened by staff, not by the customer
 * @param {boolean} [p.readOnly]
 * @param {string} [p.saEmail] when set, only this SA's own orders can be changed
 * @param {boolean} [p.noExchange] leave Exchange out: it books the new order on
 *   the signed-in SA's store, so a login that is not an SA (the CEO) cannot use it
 * @param {boolean} [p.askRevokeReason] a revoke needs a reason too, saved where a cancel's is
 * @param {boolean} [p.stockRules] a stock order has no client and no payment: leave out
 *   payment, edit, return, refund and the customer PDF for it
 * @param {boolean} [p.nameAfterDelivery] the CEO and store managers may still change the client's name once delivered
 */
export default function useOrderActions({ setOrders, setProfile, clientPhone, staff, readOnly, saEmail, noExchange, askRevokeReason, stockRules, nameAfterDelivery, showPopup }) {
  const [actionLoading, setActionLoading] = useState(null);
  const [pdfLoading, setPdfLoading] = useState(null);
  const [warehousePdfLoading, setWarehousePdfLoading] = useState(null);
  const [attachmentLoading, setAttachmentLoading] = useState(null);
  const [editingOrder, setEditingOrder] = useState(null);
  const [paymentOrder, setPaymentOrder] = useState(null);
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [deliveryOrder, setDeliveryOrder] = useState(null);
  const [deliverySaving, setDeliverySaving] = useState(false);
  const [actionModal, setActionModal] = useState(null); // { type: "cancel"|"revoke"|"return"|"refund", order }
  const [actionReason, setActionReason] = useState("");
  const [actionOtherReason, setActionOtherReason] = useState("");
  const [exchangeFor, setExchangeFor] = useState(null);
  const [nameFor, setNameFor] = useState(null);
  const [selectedReturnItems, setSelectedReturnItems] = useState([]); // item indexes of a partial return

  // ==================== PERMISSION HELPERS ====================

  // 1. Edit - within 36 hrs, Pending only
  const canEdit = (order) => {
    const hoursSince = getHoursSinceOrder(order.created_at);
    const status = order.status?.toLowerCase();
    return hoursSince <= 36 && (status === "pending" || status === "order_received");
  };

  // 2. Cancel - within 24 hrs, Pending only
  const canCancel = (order) => {
    const hoursSince = getHoursSinceOrder(order.created_at);
    const status = order.status?.toLowerCase();
    return hoursSince <= 24 && (status === "pending" || status === "order_received");
  };

  // 3. Revoke - after 24 hrs (Cancel before that) until 15 days after the
  // delivery date, delivered or not (client, 31 Dec 2026). Not once the order is
  // stopped, exchanged or asked back. A delivered stock order is in stock, so it stays.
  const couldRevoke = (order) => {
    const status = order.status?.toLowerCase();
    return getHoursSinceOrder(order.created_at) > 24 && REVOCABLE.has(status) && !order.exchange_requested_at
      && (BEFORE_DISPATCH.has(status) || (!order.is_stock_order && !!revokeLastDay(order)));
  };
  const canRevoke = (order) => couldRevoke(order) && !revokeWindowOver(order);


  // 4. Check if within 72 hrs post delivery
  const isWithin72HrsPostDelivery = (order) => {
    if (order.status?.toLowerCase() !== "delivered" || !order.delivered_at) return false;
    const hoursSinceDelivery = getHoursSinceDelivery(order.delivered_at);
    return hoursSinceDelivery <= 72;
  };

  // 6. Return for Store Credit - within 72 hrs post delivery (or 30 days for gifting), NOT for non-returnable items
  const canReturn = (order) => {
    const withinWindow = order.is_gifting
      ? isGiftingWithinReturnWindow(order)
      : isWithin72HrsPostDelivery(order);
    if (!withinWindow) return false;
    const { isNonReturnable } = checkNonReturnable(order);
    return !isNonReturnable;
  };

  // 7. Refund - within 72 hrs post delivery, available for ALL items (brand-fault only)
  const canRefund = (order) => {
    return isWithin72HrsPostDelivery(order);
  };

  // Gifting-specific: 30-day return/exchange window from purchase date
  const isGiftingWithinReturnWindow = (order) => {
    if (!order.is_gifting) return false;
    if (order.status?.toLowerCase() !== "delivered" || !order.delivered_at) return false;
    const daysSincePurchase = getDaysSincePurchase(order.created_at);
    return daysSincePurchase <= 30;
  };

  // Open action modal
  const openActionModal = (type, order) => {
    setActionModal({ type, order });
    setActionReason("");
    setActionOtherReason("");
    // For multi-item orders, default to all items selected
    const items = order.items || [];
    if (items.length > 1) {
      setSelectedReturnItems(items.map((_, idx) => idx));
    } else {
      setSelectedReturnItems([0]);
    }
  };

  // Close action modal
  const closeActionModal = () => {
    setActionModal(null);
    setActionReason("");
    setActionOtherReason("");
    setSelectedReturnItems([]);
  };

  // Handle Cancel Order
  const handleCancelOrder = async () => {
    if (!actionModal?.order) return;

    if (!actionReason) {
      showPopup({ type: "warning", title: "Selection Required", message: "Please select a reason", confirmText: "OK" });
      return;
    }

    if (actionReason === "other" && !actionOtherReason.trim()) {
      showPopup({ type: "warning", title: "Input Required", message: "Please provide a reason in the text field", confirmText: "OK" });
      return;
    }

    const order = actionModal.order;
    const finalReason = actionReason === "other" ? `Other: ${actionOtherReason}` : actionReason;
    setActionLoading(order.id);
    try {
      // Whole cancellation (status, components off the production floor,
      // inventory, B2B credit) lives in utils/cancelOrder — it throws on the
      // status write, so a failed cancel can never reach the success popup or
      // the ORDER_CANCELLED notification below. notify:false because this
      // screen sends its own, with the customer PDF attached.
      await cancelOrder(order, finalReason, {
        cancelledBy: order.salesperson || "",
        email: staffEmail() || "",
        notify: false,
      });

      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, status: "cancelled", cancellation_reason: finalReason } : o));
      closeActionModal();
      showPopup({ type: "success", title: "Order Cancelled", message: "Order has been cancelled successfully!", confirmText: "OK" });

      // WhatsApp to client — Order Cancelled
      sendWhatsApp({
        customerName: order.delivery_name,
        customerPhone: order.delivery_phone,
        customerCountry: order.delivery_country,
        template: WA_TEMPLATES.ORDER_CANCELLED,
      }).catch(err => console.error("WA cancelled error:", err));

      // Notify production — Order Cancelled (#21). Production Manager always gets
      // it (static recipient); the channel-correct production head is resolved
      // per-order and added dynamically so a non-offline order alerts the right head.
      let cancelHeadEmail = null;
      try {
        const { data: he } = await supabase.rpc("get_production_head_email", { p_order_id: order.id });
        cancelHeadEmail = he || null;
      } catch (e) { /* non-fatal — PM still gets it via the static map */ }
      sendNotification(NOTIFICATION_TYPES.ORDER_CANCELLED, {
        orderId: order.id,
        orderNo: order.order_no,
        metadata: { client_name: order.delivery_name },
        attachments: order.customer_url ? [{ type: "order_pdf", url: order.customer_url }] : [],
        extraRecipients: cancelHeadEmail ? [{ email: cancelHeadEmail.toLowerCase(), channel: "in_app" }] : [],
      }).catch(err => console.error("Notification error:", err));
    } catch (err) {
      showPopup({ type: "error", title: "Error", message: "Failed: " + err.message, confirmText: "OK" });
    } finally {
      setActionLoading(null);
    }
  };

  // Handle Revoke Order
  const handleRevokeOrder = async () => {
    if (!actionModal?.order) return;
    if (askRevokeReason && !actionReason) {
      showPopup({ type: "warning", title: "Selection Required", message: "Please select a reason", confirmText: "OK" });
      return;
    }
    if (askRevokeReason && actionReason === "other" && !actionOtherReason.trim()) {
      showPopup({ type: "warning", title: "Input Required", message: "Please provide a reason in the text field", confirmText: "OK" });
      return;
    }

    const order = actionModal.order;
    const revokeReason = !askRevokeReason ? FIXED_REVOKE_REASON
      : actionReason === "other" ? `Other: ${actionOtherReason.trim()}` : actionReason;

    setActionLoading(order.id);
    try {
      // A revoke is a cancellation the brand initiated — same physical outcome
      // (the garment is not being delivered), so it must take the pieces off
      // the production floor too. notify:false: the two revoke-specific
      // notifications below replace the generic cancellation one.
      // restoreInventory:false preserves this path's existing behaviour — revoke
      // has never restored inventory (only cancel did). Whether it should is a
      // separate question; this change is about the production floor, not stock.
      await cancelOrder(order, revokeReason, {
        status: "revoked",
        cancelledBy: order.salesperson || "",
        email: staffEmail() || "",
        notify: false,
        restoreInventory: false,
      });

      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, status: "revoked", cancellation_reason: revokeReason } : o));
      closeActionModal();
      showPopup({ type: "success", title: "Order Revoked", message: order.is_stock_order ? "The stock order is revoked and its pieces are taken off production." : "Order revoked successfully! Full refund will be initiated.", confirmText: "OK" });

      // WhatsApp to client — Order Cancelled
      sendWhatsApp({
        customerName: order.delivery_name,
        customerPhone: order.delivery_phone,
        customerCountry: order.delivery_country,
        template: WA_TEMPLATES.ORDER_CANCELLED,
      }).catch(err => console.error("WA cancelled error:", err));

      // Notify warehouse — Order Revoked
      sendNotification(NOTIFICATION_TYPES.ORDER_REVOKED_WAREHOUSE, {
        orderId: order.id,
        orderNo: order.order_no,
        metadata: { client_name: order.delivery_name, reason: "Brand-Initiated Revoke" },
        attachments: order.customer_url ? [{ type: "order_pdf", url: order.customer_url }] : [],
      }).catch(err => console.error("Notification error:", err));

      // Notify management — Order Revoked
      sendNotification(NOTIFICATION_TYPES.ORDER_REVOKED, {
        orderId: order.id,
        orderNo: order.order_no,
        metadata: {
          client_name: order.delivery_name,
          reason: revokeReason,
          sa_name: order.salesperson || "N/A",
        },
        attachments: order.customer_url ? [{ type: "order_pdf", url: order.customer_url }] : [],
      }).catch(err => console.error("Revoke notification error:", err));
    } catch (err) {
      showPopup({ type: "error", title: "Error", message: "Failed: " + err.message, confirmText: "OK" });
    } finally {
      setActionLoading(null);
    }
  };

  // Helper: calculate total value of selected items (for partial returns)
  const getSelectedItemsValue = (order, selectedIndices) => {
    const items = order.items || [];
    if (!items.length || selectedIndices.length === 0) return 0;

    // If all items selected, use order total
    if (selectedIndices.length === items.length) {
      return Number(order.net_total ?? order.grand_total_after_discount ?? order.grand_total ?? 0);
    }

    // Calculate proportional value based on item prices
    const totalItemsPrice = items.reduce((sum, item) => {
      let itemTotal = lineTotalOf(item);
      // Add additionals
      if (item.additionals?.length) {
        item.additionals.forEach(a => { itemTotal += Number(a.price || 0); });
      }
      return sum + itemTotal;
    }, 0);

    if (totalItemsPrice === 0) return 0;

    const selectedItemsPrice = selectedIndices.reduce((sum, idx) => {
      const item = items[idx];
      if (!item) return sum;
      let itemTotal = lineTotalOf(item);
      if (item.additionals?.length) {
        item.additionals.forEach(a => { itemTotal += Number(a.price || 0); });
      }
      return sum + itemTotal;
    }, 0);

    // Proportional share of the actual paid amount
    const orderTotal = Number(order.net_total ?? order.grand_total_after_discount ?? order.grand_total ?? 0);
    return Math.round((selectedItemsPrice / totalItemsPrice) * orderTotal);
  };

  // Handle Return for Store Credit
  const handleReturn = async () => {
    if (!actionModal?.order) return;

    if (!actionReason) {
      showPopup({ type: "warning", title: "Selection Required", message: "Please select a reason", confirmText: "OK" });
      return;
    }

    if (actionReason === "other" && !actionOtherReason.trim()) {
      showPopup({ type: "warning", title: "Input Required", message: "Please provide a reason in the text field", confirmText: "OK" });
      return;
    }

    const order = actionModal.order;
    const items = order.items || [];

    // Multi-item validation
    if (items.length > 1 && selectedReturnItems.length === 0) {
      showPopup({ type: "warning", title: "Selection Required", message: "Please select at least one item to return", confirmText: "OK" });
      return;
    }

    const finalReason = actionReason === "other" ? `Other: ${actionOtherReason}` : actionReason;
    const isPartialReturn = items.length > 1 && selectedReturnItems.length < items.length;

    setActionLoading(order.id);
    try {
      // Calculate credit based on selected items only
      const creditAmount = getSelectedItemsValue(order, selectedReturnItems);

      // Status and credit change together in the database, once for this order,
      // added to the client's real balance (not the one this page loaded with).
      const { balance, expiry } = await returnForStoreCredit(order, {
        amount: creditAmount,
        status: isPartialReturn ? "partial_return" : "return_store_credit",
        reason: finalReason,
        returnedItems: isPartialReturn ? selectedReturnItems.map(idx => items[idx]) : null,
      });
      setProfile?.(prev => (prev && prev.id === order.user_id ? { ...prev, store_credit: balance, store_credit_expiry: expiry } : prev));

      const newStatus = isPartialReturn ? "partial_return" : "return_store_credit";
      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, status: newStatus, return_reason: finalReason } : o));
      closeActionModal();

      const partialNote = isPartialReturn
        ? ` (Partial return: ${selectedReturnItems.length} of ${items.length} items)`
        : "";
      const giftingNote = order.is_gifting ? "\n Credited to original purchaser's profile." : "";

      showPopup({
        type: "success",
        title: "Return Processed",
        message: `₹${formatIndianNumber(creditAmount)} store credits added to account. Valid for 12 months.${partialNote}${giftingNote}`,
        confirmText: "OK"
      });

      // WhatsApp to client — Store Credit Issued
      sendWhatsApp({
        customerName: order.delivery_name,
        customerPhone: order.delivery_phone,
        customerCountry: order.delivery_country,
        template: WA_TEMPLATES.STORE_CREDIT,
      }).catch(err => console.error("WA store credit error:", err));
    } catch (err) {
      showPopup({ type: "error", title: "Error", message: "Failed: " + err.message, confirmText: "OK" });
    } finally {
      setActionLoading(null);
    }
  };

  // Handle Refund Request
  const handleRefund = async () => {
    if (!actionModal?.order) return;

    if (!actionReason) {
      showPopup({ type: "warning", title: "Selection Required", message: "Please select a reason", confirmText: "OK" });
      return;
    }

    if (actionReason === "other" && !actionOtherReason.trim()) {
      showPopup({ type: "warning", title: "Input Required", message: "Please provide a reason in the text field", confirmText: "OK" });
      return;
    }

    const order = actionModal.order;
    const finalReason = actionReason === "other" ? `Other: ${actionOtherReason}` : actionReason;

    setActionLoading(order.id);
    try {
      const { error: refundErr } = await supabase.from("orders").update({
        status: "refund_requested",
        refund_reason: finalReason,
        refund_status: "pending",
        exchange_requested_at: new Date().toISOString(),
      }).eq("id", order.id);
      if (refundErr) throw refundErr;

      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, status: "refund_requested", refund_reason: finalReason } : o));
      closeActionModal();
      showPopup({ type: "success", title: "Refund Submitted", message: "Refund request submitted successfully! Subject to approval.", confirmText: "OK" });
    } catch (err) {
      showPopup({ type: "error", title: "Error", message: "Failed: " + err.message, confirmText: "OK" });
    } finally {
      setActionLoading(null);
    }
  };

  // Same Update Payment as the Associate dashboard — this is the only order
  // screen a store manager reaches, so without it they could never record a
  // balance payment.
  const handleUpdatePaymentConfirm = async (payment) => {
    const order = paymentOrder;
    if (!order) return;
    setPaymentSaving(true);
    try {
      const result = await recordPayment(order, payment, staffEmail());
      const { fresh } = result;
      if (fresh) setOrders(prev => prev.map(o => o.id === order.id ? { ...o, ...fresh } : o));
      setPaymentOrder(null);
      // Shared wording (utils/recordPayment): the DB-computed balance, plus
      // any payment proofs attached or that failed to upload.
      showPopup({ ...paymentRecordedPopup(result), confirmText: "OK" });
    } catch (err) {
      showPopup({ type: "error", title: "Failed", message: "Could not record payment: " + err.message, confirmText: "OK" });
    } finally {
      setPaymentSaving(false);
    }
  };

  // Same Mark Delivered as the Associate dashboard, for the same reason as
  // Update Payment above — a store manager has no other order screen.
  const handleMarkDelivered = (order) => {
    if (!isDirectDelivery(order)) { setDeliveryOrder(order); return; }
    showPopup({
      type: "confirm",
      title: "Mark as Delivered",
      message: "Mark this order as delivered?",
      confirmText: "Yes, Deliver",
      cancelText: "Cancel",
      onConfirm: async () => {
        setActionLoading(order.id);
        try {
          const patch = await markOrderDelivered(order);
          setOrders(prev => prev.map(o => o.id === order.id ? { ...o, ...patch } : o));
          showPopup({ type: "success", title: "Order Delivered", message: "Order marked as delivered!", confirmText: "OK" });
        } catch (err) {
          showPopup({ type: "error", title: "Error", message: "Failed to update: " + err.message, confirmText: "OK" });
        } finally {
          setActionLoading(null);
        }
      },
    });
  };

  const handleDeliveryConfirm = async (delivery) => {
    const order = deliveryOrder;
    if (!order) return;
    setDeliverySaving(true);
    try {
      const { patch, title, message } = await confirmDelivery(order, delivery, staffEmail());
      setOrders(prev => prev.map(o => o.id === order.id ? { ...o, ...patch } : o));
      setDeliveryOrder(null);
      showPopup({ type: "success", title, message, confirmText: "OK" });
    } catch (err) {
      showPopup({ type: "error", title: "Failed", message: "Could not complete delivery: " + err.message, confirmText: "OK" });
    } finally {
      setDeliverySaving(false);
    }
  };

  // Download all attachments
  const handleDownloadAttachments = async (order) => {
    if (!order.attachments || order.attachments.length === 0) return;

    setAttachmentLoading(order.id);
    try {
      for (let i = 0; i < order.attachments.length; i++) {
        const url = order.attachments[i];
        const response = await fetch(url);
        const blob = await response.blob();

        const fileName = url.split("/").pop() || `attachment_${i + 1}`;
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `${order.order_no}_${fileName}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(link.href);

        if (i < order.attachments.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 300));
        }
      }
    } catch (err) {
      console.error("Download failed:", err);
      showPopup({ type: "error", title: "Download Failed", message: "Failed to download attachments. Please try again.", confirmText: "OK" });
    } finally {
      setAttachmentLoading(null);
    }
  };

  // Handle PDF download
  const handlePrintPdf = async (order) => {
    setPdfLoading(order.id);
    try {
      await downloadCustomerPdf(order);
    } catch (error) {
      console.error("PDF download failed:", error);
      showPopup({ type: "error", title: "PDF Not Ready", message: "The PDF could not be opened. Please try again.", confirmText: "OK" });
    } finally {
      setPdfLoading(null);
    }
  };

  // Handle PDF download
  const handlePrintWarehousePdf = async (order, fresh = false) => {
    setWarehousePdfLoading(order.id);
    try {
      // fresh: made again, so a changed delivery date is on it (as the stock pages do).
      await downloadWarehousePdf(order, null, fresh);
    } catch (error) {
      console.error("PDF download failed:", error);
      showPopup({ type: "error", title: "PDF Not Ready", message: "The PDF could not be opened. Please try again.", confirmText: "OK" });
    } finally {
      setWarehousePdfLoading(null);
    }
  };

  /** What can be done to this order now, and what to tell the SA about it. */
  const can = (order) => {
    const mine = !readOnly && (!saEmail || order.salesperson_email?.toLowerCase() === saEmail.toLowerCase());
    const { isNonReturnable, reasons } = checkNonReturnable(order);
    const giftOpen = isGiftingWithinReturnWindow(order);
    if (stockRules && order.is_stock_order) {
      return { stock: true, deliver: staff && mine && canMarkDelivered(order), cancel: mine && canCancel(order), revoke: mine && canRevoke(order), revokeOver: mine && couldRevoke(order) && !canRevoke(order) };
    }
    return {
      edit: mine && canEdit(order),
      editHours: Math.floor(36 - getHoursSinceOrder(order.created_at)),
      pay: mine && canUpdatePayment(order),
      // Staff only: a customer must not be able to close their own order.
      deliver: staff && mine && canMarkDelivered(order),
      rename: staff && mine && canRenameOrder(order, nameAfterDelivery),
      cancel: mine && canCancel(order),
      revoke: mine && canRevoke(order),
      revokeOver: mine && couldRevoke(order) && !canRevoke(order),
      exchange: !noExchange && mine && exchangeEligibility(order).canOpen,
      return: mine && canReturn(order),
      refund: mine && canRefund(order),
      note: [
        giftOpen && `Gift order: return or exchange is open for ${Math.ceil(30 - getDaysSincePurchase(order.created_at))} more days.`,
        (isWithin72HrsPostDelivery(order) || giftOpen) && isNonReturnable && `Return is not available: ${reasons.join(", ")}.`,
      ].filter(Boolean).join(" "),
    };
  };

  /** The buttons of one order. The two used most are first; the rest open under "More". */
  const buttons = (order) => {
    const c = can(order);
    const files = order.attachments?.length || 0;
    const busy = actionLoading === order.id;
    const main = [
      c.pay && { key: "pay", label: "Update payment", run: () => setPaymentOrder(order) },
      c.deliver && { key: "deliver", label: busy ? "Saving" : "Mark delivered", run: () => handleMarkDelivered(order), disabled: busy },
      c.edit && { key: "edit", label: `Edit, ${c.editHours}h left`, run: () => setEditingOrder(order) },
    ].filter(Boolean);
    const more = [
      !c.stock && { key: "cpdf", label: pdfLoading === order.id ? "Opening" : "Customer PDF", run: () => handlePrintPdf(order), disabled: pdfLoading === order.id },
      { key: "wpdf", label: warehousePdfLoading === order.id ? "Opening" : "Warehouse PDF", run: () => handlePrintWarehousePdf(order, c.stock), disabled: warehousePdfLoading === order.id },
      files > 0 && { key: "files", label: attachmentLoading === order.id ? "Downloading" : `Attachments (${files})`, run: () => handleDownloadAttachments(order), disabled: attachmentLoading === order.id },
      c.rename && { key: "name", label: "Change client name", run: () => setNameFor(order) },
      c.exchange && { key: "exchange", label: order.is_gifting ? "Exchange gift" : "Exchange", run: () => setExchangeFor(order) },
      c.return && { key: "return", label: "Return for store credit", run: () => openActionModal("return", order) },
      c.refund && { key: "refund", label: "Refund request", run: () => openActionModal("refund", order) },
      c.cancel && { key: "cancel", label: "Cancel order", run: () => openActionModal("cancel", order), danger: true },
      c.revoke && { key: "revoke", label: "Revoke order", run: () => openActionModal("revoke", order), danger: true },
      c.revokeOver && { key: "revoke", label: `Revoke closed on ${revokeDay(revokeLastDay(order))}`, title: `An order can be revoked until ${REVOKE_DAYS_AFTER_DELIVERY} days after its delivery date.`, disabled: true },
    ].filter(Boolean);
    return { main, more, note: c.note };
  };

  const act = actionModal;
  const actItems = act?.order?.items || [];
  const working = !!act && actionLoading === act.order?.id;
  const confirmAction = () => ({ cancel: handleCancelOrder, revoke: handleRevokeOrder, return: handleReturn, refund: handleRefund }[act.type]());

  const windows = (
    <>
      {editingOrder && (
        <EditOrderModal order={editingOrder} onClose={() => setEditingOrder(null)} showPopup={showPopup}
          onSaved={(fresh) => setOrders((prev) => prev.map((o) => (o.id === fresh.id ? fresh : o)))} />
      )}
      {paymentOrder && (
        <UpdatePaymentModal order={paymentOrder} saving={paymentSaving} onConfirm={handleUpdatePaymentConfirm}
          onCancel={() => { if (!paymentSaving) setPaymentOrder(null); }} />
      )}
      {deliveryOrder && (
        <DeliveryPaymentModal order={deliveryOrder} saving={deliverySaving} onConfirm={handleDeliveryConfirm}
          onCancel={() => { if (!deliverySaving) setDeliveryOrder(null); }} />
      )}
      {exchangeFor && (
        <ExchangeModal
          order={exchangeFor}
          salesperson={(() => { try { return JSON.parse(sessionStorage.getItem("currentSalesperson") || "{}"); } catch { return {}; } })()}
          clientPhone={clientPhone || exchangeFor.delivery_phone}
          onClose={() => setExchangeFor(null)}
          onDone={(row) => {
            const original = exchangeFor;
            setExchangeFor(null);
            setOrders((prev) => [row, ...prev.map((o) => (o.id === original.id ? { ...o, exchange_requested_at: new Date().toISOString() } : o))]);
            showPopup({
              type: "success",
              title: "Exchange order created",
              message: `${row.order_no} is created for the new size and goes to production now. When the original piece comes back, open ${original.order_no} and mark it received.`,
              confirmText: "OK",
            });
          }}
        />
      )}
      {nameFor && (
        <NameWindow order={nameFor} onClose={() => setNameFor(null)}
          onDone={(r) => {
            setOrders((prev) => withNewDetails(prev, r));
            setNameFor(null);
            showPopup({ type: "success", title: "Name Changed", message: `Order ${nameFor.order_no} is now under ${r.name}. Its PDFs will show the new name.`, confirmText: "Ok" });
          }} />
      )}
      {act && (
        <div className="of ov-layer">
          <div className="of-veil is-centre" onMouseDown={(e) => { if (e.target === e.currentTarget && !working) closeActionModal(); }}>
            <div className="of-ask ov-ask" role="dialog" aria-modal="true" aria-label={TITLES[act.type]}>
              <h2>{TITLES[act.type]}</h2>
              <p>{act.order?.order_no}{act.order?.is_stock_order ? "" : `, ₹${formatIndianNumber(act.order?.net_total ?? act.order?.grand_total_after_discount ?? act.order?.grand_total ?? 0)}`}</p>
              {act.type === "cancel" && <Reasons options={CANCEL_REASONS} value={actionReason} onPick={setActionReason} other={actionOtherReason} onOther={setActionOtherReason} />}
              {act.type === "revoke" && (
                <ul className="ov-points">
                  {act.order?.status?.toLowerCase() === "delivered"
                    ? <li><b>This order is marked delivered.</b> Revoke it only when Sheetal Batra takes the order back.</li>
                    : <li>Use this only when Sheetal Batra cannot make the order in time.</li>}
                  {!act.order?.is_stock_order && <li>The client is refunded in full, the way they paid.</li>}
                  {act.order?.status?.toLowerCase() !== "delivered" && <li>The warehouse is told to stop production.</li>}
                </ul>
              )}
              {act.type === "revoke" && askRevokeReason && <Reasons options={REVOKE_REASONS} value={actionReason} onPick={setActionReason} other={actionOtherReason} onOther={setActionOtherReason} />}
              {act.type === "return" && (
                <>
                  {actItems.length > 1 && (
                    <div className="ov-picks">
                      {actItems.map((item, idx) => (
                        <label key={idx}>
                          <input type="checkbox" checked={selectedReturnItems.includes(idx)}
                            onChange={(e) => setSelectedReturnItems((prev) => (e.target.checked ? [...prev, idx] : prev.filter((i) => i !== idx)))} />
                          <span>{item.product_name}<small>Size {item.size}</small></span>
                          <b>₹{formatIndianNumber((Number(item.price) || 0) * (item.quantity || 1))}</b>
                        </label>
                      ))}
                    </div>
                  )}
                  <Reasons options={RETURN_REASONS} value={actionReason} onPick={setActionReason} other={actionOtherReason} onOther={setActionOtherReason} />
                  <div className="of-note">
                    <span><b>₹{formatIndianNumber(getSelectedItemsValue(act.order, selectedReturnItems))} store credit</b><br />
                      Goes to the {act.order?.is_gifting ? "original buyer" : "client"} and is valid for 12 months.
                      {actItems.length > 1 && selectedReturnItems.length < actItems.length ? ` Only ${selectedReturnItems.length} of ${actItems.length} products are returned.` : ""}
                      {act.order?.is_gifting ? " Gift orders are never refunded in cash." : ""}
                    </span>
                  </div>
                </>
              )}
              {act.type === "refund" && (
                <>
                  <p>Only when the fault is ours. The request needs approval.</p>
                  <Reasons options={REFUND_REASONS} value={actionReason} onPick={setActionReason} other={actionOtherReason} onOther={setActionOtherReason} />
                </>
              )}
              <div className="ov-ask-foot">
                <button type="button" className="of-btn" onClick={closeActionModal} disabled={working}>Go back</button>
                <button type="button" className={`of-btn ${act.type === "cancel" || act.type === "revoke" ? "is-danger-fill" : "is-primary"}`} onClick={confirmAction} disabled={working}>
                  {working ? "Saving" : CONFIRM[act.type]}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );

  /**
   * Open the cancel (first 24 hours) or revoke (after) window for an order, by
   * the same rules as the buttons. False when neither is allowed any more.
   */
  const startCancel = (order) => {
    const c = can(order);
    if (c.cancel) { openActionModal("cancel", order); return true; }
    if (c.revoke) { openActionModal("revoke", order); return true; }
    return false;
  };

  return { buttons, windows, startCancel };
}

/** The buttons of an order: the main ones, and the rest behind "More". */
export function OrderButtons({ set, primary, openAll = false }) {
  const [open, setOpen] = useState(false);
  const all = openAll || open;
  const btn = (b, strong) => (
    <button key={b.key} type="button" className={`of-btn${strong ? " is-strong" : ""}${b.danger ? " is-danger" : ""}`} onClick={b.run} disabled={b.disabled} title={b.title}>{b.label}</button>
  );
  return (
    <>
      <div className="ov-buttons">
        {primary}
        {set.main.map((b) => btn(b, true))}
        {all && set.more.map((b) => btn(b))}
        {!openAll && set.more.length > 0 && <button type="button" className="of-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Less" : "More"}</button>}
      </div>
      {set.note && <p className="of-muted ov-small">{set.note}</p>}
    </>
  );
}
