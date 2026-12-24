import React, { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import formatIndianNumber from "../../utils/formatIndianNumber";
import { b2bPricing } from "../../utils/b2bPricing";
import { b2bCodeSplit, skipFromLines } from "../../utils/codeScope";
import { checkB2bRole } from "../../utils/b2bRoleGuard";
import { clearB2bOrderFlow, B2B_STOCK_DELIVERY } from "../../utils/b2bStockOrder";
import { FlowTop } from "../OrderForm/OrderFormUi";
import "../OrderForm/orderForm.css";
import "./b2bForm.css";

// ============================================================
// B2B order form: what its four steps share (partner, products, details,
// review). The look is the store order form's (OrderForm/orderForm.css).
// Display only: prices come from b2bPricing, the steps keep state and checks.
// ============================================================

const STEPS = ["Partner", "Products", "Details", "Review"];
export const rupees = (n) => `₹${formatIndianNumber(Math.round(Number(n) || 0))}`;

/** Top bar with the steps. A stock order has no partner step. */
export function B2bTop({ title, step, stock, onBack, onLogo }) {
  return <FlowTop title={title} steps={stock ? STEPS.slice(1) : STEPS} step={stock ? step - 1 : step} onBack={onBack} onLogo={onLogo} />;
}

/** Whom the order is for, in one line above the cards. */
export function ForWhom({ vendorData, stock }) {
  if (stock) return <p className="of-who"><b>Internal stock</b><span>{B2B_STOCK_DELIVERY.delivery_address}</span></p>;
  const v = vendorData?.vendor;
  if (!v) return null;
  return (
    <p className="of-who">
      <b>{v.store_brand_name}</b>
      {v.vendor_code && <span>{v.vendor_code}</span>}
      {v.location && <span>{v.location}</span>}
      {vendorData.orderType && <span>{vendorData.orderType}</span>}
      {vendorData.poNumber && <span>{/^PO/i.test(vendorData.poNumber) ? "" : "PO "}{vendorData.poNumber}</span>}
    </p>
  );
}

/**
 * Markdown, then the collector code. With the order's lines, the code comes off
 * only the products it is ticked for (utils/codeScope.js; an edited order keeps
 * its ticks from the saved lines). Without them, the whole order as before.
 */
export function b2bMoney(grandTotal, vendorData, items, skip) {
  const md = Number(vendorData?.discountPercent) || 0;
  const col = Number(vendorData?.collectorDiscount) || 0;
  if (!Array.isArray(items) || !items.length) return b2bPricing(grandTotal, md, col);
  const code = vendorData?.collectorCode || "";
  const s = b2bCodeSplit(items, md, { code, pct: col }, skip || skipFromLines(items, [code]) || {});
  // The order's own total stays the base (as b2bPricing); only the code's share moves.
  const { markdownAmount } = b2bPricing(grandTotal, md, 0);
  return { markdownAmount, collectorDiscountAmount: s.collectorAmount, finalTotal: (Number(grandTotal) || 0) - markdownAmount - s.collectorAmount, split: s };
}

const Line = ({ label, children, total }) => <div className={total ? "is-total" : undefined}><dt>{label}</dt><dd>{children}</dd></div>;

/**
 * The money of the order. `amounts`: { subtotal, taxes, grandTotal, pieces }.
 * A stock order has no prices; a gift shows its value and a total of ₹0.
 */
export function B2bTotals({ amounts, vendorData, stock, gifting, items, skip }) {
  const { subtotal = 0, taxes = 0, grandTotal = 0, pieces = 0 } = amounts;
  const md = Number(vendorData?.discountPercent) || 0;
  const col = Number(vendorData?.collectorDiscount) || 0;
  const { markdownAmount, collectorDiscountAmount, finalTotal } = b2bMoney(grandTotal, vendorData, items, skip);
  return (
    <dl className="of-totals">
      <Line label="Pieces">{formatIndianNumber(pieces)}</Line>
      {stock ? <Line label="Internal stock" total>No charge</Line> : gifting ? (
        <>
          <Line label="Gift value, for the record">{rupees(grandTotal)}</Line>
          <Line label="Order total" total>₹0</Line>
        </>
      ) : (
        <>
          <Line label="Before tax">{rupees(subtotal)}</Line>
          <Line label="GST (18%, included)">{rupees(taxes)}</Line>
          {(md > 0 || col > 0) && <Line label="Total at MRP">{rupees(grandTotal)}</Line>}
          {md > 0 && <Line label={`Markdown (${md}%)`}>− {rupees(markdownAmount)}</Line>}
          {col > 0 && <Line label={`Collector code (${col}%)`}>− {rupees(collectorDiscountAmount)}</Line>}
          <Line label="Order total" total>{rupees(finalTotal)}</Line>
        </>
      )}
    </dl>
  );
}

/** The amount next to the buttons on a tablet or phone, where the totals are further up. */
export function ActionsTotal({ grandTotal, vendorData, stock, gifting, pieces, items, skip }) {
  const pays = b2bMoney(grandTotal, vendorData, items, skip).finalTotal;
  return (
    <p className="of-actions-total">
      <small>{stock ? "Pieces" : gifting ? "Gift, no charge" : "Order total"}</small>
      <b>{stock ? formatIndianNumber(pieces) : gifting ? "₹0" : rupees(pays)}</b>
    </p>
  );
}

/** Anything chosen or added in the order now being filled in. */
function started() {
  const read = (k) => { try { return JSON.parse(sessionStorage.getItem(k) || "{}"); } catch { return {}; } };
  return read("b2bProductFormData").orderItems?.length > 0 || !!read("b2bVendorData").selectedVendorId;
}

/** Back to the dashboard of the person signed in, asking first when something would be lost. */
export function useLeaveB2b(showPopup, pending = false) {
  const navigate = useNavigate();
  const leave = useCallback(async () => {
    const { role = "" } = await checkB2bRole();
    clearB2bOrderFlow();
    navigate(role === "merchandiser" ? "/b2b-merchandiser-dashboard" : role === "production" ? "/b2b-production-dashboard" : "/b2b-executive-dashboard");
  }, [navigate]);
  return () => {
    if (!pending && !started()) { leave(); return; }
    const edit = !!sessionStorage.getItem("b2bEditingOrderId");
    showPopup({
      title: edit ? "Leave this edit?" : "Leave this order?",
      message: edit ? "The order stays as it was saved. The changes made now are lost." : "The partner, products and details entered so far will be lost.",
      type: "confirm", confirmText: "Leave", cancelText: "Stay", onConfirm: leave,
    });
  };
}
